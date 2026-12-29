import asyncio
import logging
import os
import re
import shutil
import stat
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from app.core.config import LEGACY_REPOS_DIR, settings
from app.core.database import db
from app.services.embedding_provider import embedding_signature
from app.services.file_scanner import chunk_file, is_ignored_dir, is_text_file_path, iter_code_files
from app.services.vector_store import delete_collection, delete_file_chunks, get_collection, upsert_chunks


logger = logging.getLogger("uvicorn.error")

RUNNING_STATUSES = {"importing", "indexing"}
READ_ONLY_ACCESS = "read_only"
WRITE_ENABLED_ACCESS = "write_enabled"
SOURCE_GITHUB = "github"
SOURCE_LOCAL = "local"

GIT_IDENTITY = ["-c", "user.name=RepoMind", "-c", "user.email=repomind@localhost"]


class SyncConflictError(Exception):
    """Syncing would throw away local work (uncommitted edits or unpushed commits)."""


class GitCommandFailed(Exception):
    pass


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def project_source(project: dict) -> str:
    return project.get("source") or SOURCE_GITHUB


# ---------------------------------------------------------------------------
# Git helpers
# ---------------------------------------------------------------------------

def _git(args: list[str], cwd: Path | None = None, timeout: int = 300, secret: str | None = None) -> str:
    """Run git without prompts and with a hard timeout. Tokens are scrubbed from errors."""
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "never"}
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        result = subprocess.run(
            ["git", "-c", "core.longpaths=true", *args],
            cwd=str(cwd) if cwd else None,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            env=env,
            creationflags=creationflags,
        )
    except subprocess.TimeoutExpired as exc:
        raise GitCommandFailed(f"git {args[0]} timed out after {timeout} seconds.") from exc
    except FileNotFoundError as exc:
        raise GitCommandFailed("Git is not installed or not on PATH.") from exc

    if result.returncode != 0:
        message = (result.stderr or result.stdout or "unknown git error").strip()
        if secret:
            message = message.replace(secret, "***")
        message = re.sub(r"x-access-token:[^@\s]+@", "x-access-token:***@", message)
        raise GitCommandFailed(_friendly_git_error(message))
    return result.stdout


def _friendly_git_error(message: str) -> str:
    lowered = message.lower()
    if "repository not found" in lowered or "could not read username" in lowered or "authentication failed" in lowered:
        return (
            "GitHub could not find this repository or refused access. Check the URL; for a "
            "private repository, connect your GitHub account first."
        )
    if "could not resolve host" in lowered or "unable to access" in lowered:
        return "Could not reach GitHub. Check your internet connection and try again."
    if "filename too long" in lowered:
        return "Some file paths in this repository are too long for Windows."
    last_line = message.splitlines()[-1] if message else message
    return last_line[:400]


async def _authenticated_url(project: dict) -> tuple[str, str | None]:
    """The URL to clone/fetch from, using the owner's GitHub token when they have one."""
    url = project["repo_url"]
    user = await db.users.find_one({"_id": project["user_id"]})
    token = user.get("github_access_token") if user else None
    owner, repo_name = project.get("github_owner"), project.get("github_repo")
    if token and owner and repo_name:
        return f"https://x-access-token:{token}@github.com/{owner}/{repo_name}.git", token
    return url, None


def _current_branch(project_dir: Path) -> str:
    branch = _git(["rev-parse", "--abbrev-ref", "HEAD"], cwd=project_dir).strip()
    if branch == "HEAD":
        raise GitCommandFailed("The repository is in a detached HEAD state, so it cannot be synced.")
    return branch


def _head_commit(project_dir: Path) -> str | None:
    try:
        return _git(["rev-parse", "HEAD"], cwd=project_dir).strip()
    except GitCommandFailed:
        return None


def _changed_paths(project_dir: Path, old: str, new: str) -> list[str]:
    """Every path touched between two commits (both sides of renames)."""
    output = _git(["diff", "--name-status", "-z", "--no-renames", old, new], cwd=project_dir)
    parts = [part for part in output.split("\0") if part]
    paths = []
    for index in range(0, len(parts) - 1, 2):
        paths.append(parts[index + 1].replace("\\", "/"))
    return sorted(set(paths))


def _on_rm_error(func, path, _exc_info):
    # Git marks object files read-only, which makes shutil.rmtree fail on Windows.
    try:
        os.chmod(path, stat.S_IWRITE)
        func(path)
    except OSError:
        pass


def remove_tree(path: Path) -> None:
    if path.exists():
        shutil.rmtree(path, onerror=_on_rm_error)


def is_managed_repo_path(path: Path) -> bool:
    """Only folders inside the app's repo storage may ever be deleted."""
    try:
        resolved = path.resolve()
    except OSError:
        return False
    for root in {settings.repos_dir.resolve(), LEGACY_REPOS_DIR.resolve()}:
        if resolved != root and root in resolved.parents:
            return True
    return False


# ---------------------------------------------------------------------------
# Creating projects
# ---------------------------------------------------------------------------

async def create_project(name: str, repo_url: str, user_id: str) -> dict:
    project_id = str(uuid4())
    project_dir = settings.repos_dir / project_id
    github_repo = github_repo_metadata(repo_url)

    user = await db.users.find_one({"_id": user_id})
    github_token = user.get("github_access_token") if user else None
    github_login = user.get("github_user_login") if user else None
    github_user_id = user.get("github_user_id") if user else None
    has_github = bool(github_token)

    project = {
        "_id": project_id,
        "user_id": user_id,
        "name": name,
        "repo_url": repo_url,
        "source": SOURCE_GITHUB,
        "local_path": str(project_dir),
        "status": "importing",
        "status_message": "Cloning repository…",
        "access_mode": WRITE_ENABLED_ACCESS if has_github else READ_ONLY_ACCESS,
        "auth_provider": "github" if has_github else None,
        "github_access_token": github_token if has_github else None,
        "github_user_login": github_login if has_github else None,
        "github_user_id": github_user_id if has_github else None,
        "github_owner": github_repo["owner"],
        "github_repo": github_repo["repo"],
        "github_permissions": {"pull": True, "push": True} if has_github else {"pull": True, "push": False},
        "file_count": 0,
        "chunk_count": 0,
        "created_at": utc_now(),
        "updated_at": utc_now(),
    }
    await db.projects.insert_one(project)
    return project


async def create_local_project(name: str, user_id: str) -> dict:
    project_id = str(uuid4())
    project_dir = settings.repos_dir / project_id
    project = {
        "_id": project_id,
        "user_id": user_id,
        "name": name,
        "repo_url": f"local://{name}",
        "source": SOURCE_LOCAL,
        "local_path": str(project_dir),
        "status": "importing",
        "status_message": "Saving uploaded files…",
        # Uploaded code is a private copy on this machine, so it can be edited
        # without GitHub; commits stay local because there is nothing to push to.
        "access_mode": WRITE_ENABLED_ACCESS,
        "auth_provider": None,
        "github_owner": None,
        "github_repo": None,
        "github_permissions": {"pull": False, "push": False},
        "file_count": 0,
        "chunk_count": 0,
        "created_at": utc_now(),
        "updated_at": utc_now(),
    }
    await db.projects.insert_one(project)
    return project


async def _set_status(project_id: str, status: str, message: str | None = None, **extra) -> None:
    updates = {"status": status, "updated_at": utc_now(), **extra}
    if message is not None:
        updates["status_message"] = message
    await db.projects.update_one({"_id": project_id}, {"$set": updates})


async def import_project(project_id: str) -> None:
    """Background task: shallow-clone a GitHub repo, then index it."""
    project = await db.projects.find_one({"_id": project_id})
    if not project:
        return

    project_dir = Path(project["local_path"])
    try:
        clone_url, token = await _authenticated_url(project)
        if project_dir.exists():
            await asyncio.to_thread(remove_tree, project_dir)
        # --depth 1 downloads only the latest snapshot instead of the full
        # history: much faster and smaller for big repos.
        await asyncio.to_thread(
            _git,
            ["clone", "--depth", "1", "--single-branch", "--no-tags", "--", clone_url, str(project_dir)],
            None,
            settings.clone_timeout_seconds,
            token,
        )
        # Never leave the token in .git/config.
        await asyncio.to_thread(_git, ["remote", "set-url", "origin", project["repo_url"]], project_dir)
    except Exception as exc:
        logger.exception("Import of project %s failed", project_id)
        await _set_status(project_id, "import_failed", f"Clone failed: {exc}")
        return

    await index_project(project_id)


async def save_uploaded_files(project_dir: Path, files: list[tuple[str, bytes]], replace: bool) -> int:
    """Write uploaded files into project_dir. Returns how many were written."""

    def _write() -> int:
        if replace and project_dir.exists():
            for child in project_dir.iterdir():
                if child.name == ".git":
                    continue
                if child.is_dir():
                    remove_tree(child)
                else:
                    child.unlink(missing_ok=True)
        project_dir.mkdir(parents=True, exist_ok=True)
        root = project_dir.resolve()
        written = 0
        for relative, content in files:
            target = (root / relative).resolve()
            if root not in target.parents:
                continue  # path traversal attempt
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)
            written += 1
        return written

    return await asyncio.to_thread(_write)


def _commit_all(project_dir: Path, message: str) -> str | None:
    if not (project_dir / ".git").exists():
        _git(["init", "-q", "-b", "main"], cwd=project_dir)
    _git(["add", "-A"], cwd=project_dir, timeout=600)
    status = _git(["status", "--porcelain"], cwd=project_dir)
    if status.strip():
        _git([*GIT_IDENTITY, "commit", "-q", "-m", message], cwd=project_dir, timeout=600)
    return _head_commit(project_dir)


async def finish_local_upload(project_id: str, is_update: bool) -> None:
    """Background task after an upload: snapshot it in git, then index."""
    project = await db.projects.find_one({"_id": project_id})
    if not project:
        return
    project_dir = Path(project["local_path"])
    old_commit = project.get("last_commit")
    try:
        new_commit = await asyncio.to_thread(
            _commit_all, project_dir, "Update from upload" if is_update else "Initial upload"
        )
    except Exception as exc:
        logger.exception("Saving upload for project %s failed", project_id)
        await _set_status(project_id, "import_failed", f"Could not save the uploaded files: {exc}")
        return

    if is_update and old_commit and new_commit:
        if old_commit == new_commit:
            await _set_status(project_id, "indexed", "No changes found in the new upload.")
            return
        try:
            changed = await asyncio.to_thread(_changed_paths, project_dir, old_commit, new_commit)
            await _incremental_index(project_id, project_dir, changed, new_commit)
            return
        except Exception:
            logger.exception("Incremental index after upload failed; falling back to full index")
    await index_project(project_id)


# ---------------------------------------------------------------------------
# Indexing
# ---------------------------------------------------------------------------

class _ProgressReporter:
    """Writes indexing progress to the project, at most every 1.5 s."""

    def __init__(self, project_id: str, phase: str):
        self.project_id = project_id
        self.phase = phase
        self._last = 0.0

    async def __call__(self, done: int, total: int) -> None:
        now = time.monotonic()
        if done < total and now - self._last < 1.5:
            return
        self._last = now
        await db.projects.update_one(
            {"_id": self.project_id},
            {"$set": {"index_progress": {"phase": self.phase, "done": done, "total": total}, "updated_at": utc_now()}},
        )


def _scan(project_dir: Path) -> tuple[list[dict], int, bool]:
    files = iter_code_files(project_dir, limit=settings.max_index_files + 1)
    truncated = len(files) > settings.max_index_files
    files = files[: settings.max_index_files]
    chunks: list[dict] = []
    for path in files:
        chunks.extend(chunk_file(path, project_dir))
    return chunks, len(files), truncated


def _choose_embedding(chunk_count: int) -> tuple[str, str | None]:
    """Pick the embedding setup for a project; big projects get the fast one."""
    signature = embedding_signature()
    limit = settings.ollama_max_chunks
    if signature.startswith("ollama") and limit and chunk_count > limit:
        return "hash", (
            f"Large project ({chunk_count:,} chunks): used the fast built-in search index "
            f"instead of Ollama embeddings, which would take hours on this machine."
        )
    return signature, None


async def index_project(project_id: str) -> None:
    """Full (re)index. Runs as a background task; never raises."""
    project = await db.projects.find_one({"_id": project_id})
    if not project:
        return
    project_dir = Path(project["local_path"])
    if not project_dir.exists():
        await _set_status(project_id, "index_failed", "The project files are missing on disk. Import it again.")
        return

    await _set_status(
        project_id, "indexing", "Scanning files…", index_progress={"phase": "scanning", "done": 0, "total": 0}
    )
    try:
        chunks, file_count, truncated = await asyncio.to_thread(_scan, project_dir)
        signature, note = _choose_embedding(len(chunks))
        notes = [note] if note else []
        if truncated:
            notes.append(f"Only the first {settings.max_index_files:,} files were indexed.")

        await _set_status(project_id, "indexing", f"Indexing {len(chunks):,} chunks from {file_count:,} files…")
        await delete_collection(project_id)
        await upsert_chunks(project_id, chunks, signature, _ProgressReporter(project_id, "embedding"))

        await _set_status(
            project_id,
            "indexed",
            " ".join(notes),
            file_count=file_count,
            chunk_count=len(chunks),
            embedding=signature,
            index_progress=None,
            last_indexed_at=utc_now(),
            last_commit=await asyncio.to_thread(_head_commit, project_dir),
        )
        _schedule_security_scan(project_id, "index")
    except Exception as exc:
        logger.exception("Indexing project %s failed", project_id)
        await _set_status(project_id, "index_failed", f"Indexing failed: {exc}", index_progress=None)


async def reindex_project(project_id: str) -> None:
    await index_project(project_id)


def _indexable(project_dir: Path, relative: str) -> bool:
    parts = relative.split("/")
    if any(is_ignored_dir(part) for part in parts[:-1]):
        return False
    path = project_dir / relative
    try:
        return path.is_file() and is_text_file_path(path) and path.stat().st_size <= settings.max_file_bytes
    except OSError:
        return False


async def _incremental_index(project_id: str, project_dir: Path, changed: list[str], new_commit: str | None) -> None:
    """Re-index only the files that changed between two snapshots."""
    project = await db.projects.find_one({"_id": project_id})
    signature = (project or {}).get("embedding") or embedding_signature()

    await _set_status(
        project_id,
        "indexing",
        f"Updating {len(changed):,} changed file(s)…",
        index_progress={"phase": "syncing", "done": 0, "total": len(changed)},
    )
    try:
        await delete_file_chunks(project_id, changed, signature)

        def _chunk_changed() -> list[dict]:
            chunks = []
            for relative in changed:
                if _indexable(project_dir, relative):
                    chunks.extend(chunk_file(project_dir / relative, project_dir))
            return chunks

        chunks = await asyncio.to_thread(_chunk_changed)
        await upsert_chunks(project_id, chunks, signature, _ProgressReporter(project_id, "syncing"))

        def _counts() -> tuple[int, int]:
            file_count = len(iter_code_files(project_dir, limit=settings.max_index_files))
            return file_count, get_collection(project_id, signature).count()

        file_count, chunk_count = await asyncio.to_thread(_counts)
        await _set_status(
            project_id,
            "indexed",
            f"Updated {len(changed):,} changed file(s).",
            file_count=file_count,
            chunk_count=chunk_count,
            embedding=signature,
            index_progress=None,
            last_indexed_at=utc_now(),
            last_synced_at=utc_now(),
            last_commit=new_commit,
        )
        _schedule_security_scan(project_id, "sync")
    except Exception as exc:
        logger.exception("Incremental index of project %s failed", project_id)
        await _set_status(project_id, "index_failed", f"Updating the index failed: {exc}", index_progress=None)


def _schedule_security_scan(project_id: str, trigger: str) -> None:
    # Imported lazily: the security package is optional for indexing.
    try:
        from app.services.security.service import schedule_scan

        schedule_scan(project_id, trigger)
    except Exception:
        logger.exception("Could not schedule a security scan for %s", project_id)


# ---------------------------------------------------------------------------
# Syncing with GitHub
# ---------------------------------------------------------------------------

UPDATE_CHECK_TTL_SECONDS = 60
_update_cache: dict[str, tuple[float, dict]] = {}
_update_checks: dict[str, asyncio.Future] = {}


def forget_update_check(project_id: str) -> None:
    _update_cache.pop(project_id, None)


async def check_for_updates(project_id: str) -> dict:
    """Ask GitHub for the latest commit on the project's branch (no download).
    Concurrent callers share one request and the answer is cached briefly."""
    cached = _update_cache.get(project_id)
    if cached and time.monotonic() - cached[0] < UPDATE_CHECK_TTL_SECONDS:
        return cached[1]
    pending = _update_checks.get(project_id)
    if pending is None or pending.done():
        pending = asyncio.ensure_future(_check_for_updates(project_id))
        _update_checks[project_id] = pending
    result = await asyncio.shield(pending)
    _update_cache[project_id] = (time.monotonic(), result)
    return result


async def _check_for_updates(project_id: str) -> dict:
    project = await db.projects.find_one({"_id": project_id})
    if not project:
        raise ValueError("Project not found")
    if project_source(project) != SOURCE_GITHUB:
        return {"supported": False, "has_updates": False}
    project_dir = Path(project["local_path"])
    if not (project_dir / ".git").exists():
        return {"supported": False, "has_updates": False}

    url, token = await _authenticated_url(project)
    branch = await asyncio.to_thread(_current_branch, project_dir)
    local_commit = await asyncio.to_thread(_head_commit, project_dir)
    output = await asyncio.to_thread(_git, ["ls-remote", url, f"refs/heads/{branch}"], project_dir, 30, token)
    remote_commit = output.split()[0] if output.strip() else None
    return {
        "supported": True,
        "branch": branch,
        "local_commit": local_commit,
        "remote_commit": remote_commit,
        "has_updates": bool(remote_commit and local_commit and remote_commit != local_commit),
        "last_synced_at": project.get("last_synced_at"),
    }


def _fetch_and_compare(project_dir: Path, url: str, token: str | None, force: bool) -> dict:
    branch = _current_branch(project_dir)
    old_commit = _head_commit(project_dir)
    _git(["fetch", "--no-tags", url, branch], cwd=project_dir, timeout=settings.clone_timeout_seconds, secret=token)
    new_commit = _git(["rev-parse", "FETCH_HEAD"], cwd=project_dir).strip()

    dirty = bool(_git(["status", "--porcelain"], cwd=project_dir).strip())
    ahead = 0
    if old_commit and old_commit != new_commit:
        try:
            ahead = int(_git(["rev-list", "--count", f"{new_commit}..{old_commit}"], cwd=project_dir).strip() or 0)
        except GitCommandFailed:
            ahead = 0

    if (dirty or ahead) and not force:
        reasons = []
        if dirty:
            reasons.append("uncommitted edits")
        if ahead:
            reasons.append(f"{ahead} local commit(s) that are not on GitHub")
        raise SyncConflictError(
            "This project has " + " and ".join(reasons) + ". Syncing would replace them with the "
            "GitHub version. Push your changes first, or choose to discard them and sync."
        )

    if old_commit == new_commit and not dirty:
        return {"status": "up_to_date", "branch": branch, "commit": new_commit, "changed": []}

    changed: list[str] | None
    try:
        changed = _changed_paths(project_dir, old_commit, new_commit) if old_commit else None
    except GitCommandFailed:
        changed = None
    if dirty:
        # Local edits are being discarded, so those files must be re-indexed too.
        try:
            local = _git(["diff", "--name-only", "-z", "HEAD"], cwd=project_dir)
            untracked = _git(["ls-files", "--others", "--exclude-standard", "-z"], cwd=project_dir)
            extra = [p.replace("\\", "/") for p in (local + untracked).split("\0") if p]
            changed = sorted(set((changed or []) + extra)) if changed is not None else None
        except GitCommandFailed:
            changed = None

    _git(["reset", "--hard", new_commit], cwd=project_dir, timeout=600)
    if force:
        _git(["clean", "-fdq"], cwd=project_dir, timeout=600)
    return {"status": "updated", "branch": branch, "commit": new_commit, "changed": changed}


async def sync_project(project_id: str, force: bool = False) -> dict:
    """Pull the latest commit from GitHub. Re-indexing of changed files runs
    afterwards in the background (see run_sync_index)."""
    project = await db.projects.find_one({"_id": project_id})
    if not project:
        raise ValueError("Project not found")
    if project_source(project) != SOURCE_GITHUB:
        raise ValueError("Only GitHub projects can be synced. Upload the folder again to update a local project.")
    if project.get("status") in RUNNING_STATUSES:
        raise ValueError("This project is already importing or indexing. Wait for it to finish.")
    project_dir = Path(project["local_path"])
    if not (project_dir / ".git").exists():
        raise ValueError("The local copy of this repository is missing. Import it again.")

    url, token = await _authenticated_url(project)
    result = await asyncio.to_thread(_fetch_and_compare, project_dir, url, token, force)
    forget_update_check(project_id)
    if result["status"] == "up_to_date":
        await db.projects.update_one({"_id": project_id}, {"$set": {"last_synced_at": utc_now()}})
    else:
        await _set_status(project_id, "indexing", "Pulling the latest changes from GitHub…",
                          index_progress={"phase": "syncing", "done": 0, "total": 0})
    return result


async def run_sync_index(project_id: str, changed: list[str] | None, new_commit: str) -> None:
    project = await db.projects.find_one({"_id": project_id})
    if not project:
        return
    project_dir = Path(project["local_path"])
    if changed is None or len(changed) > 3000:
        await index_project(project_id)
        await db.projects.update_one({"_id": project_id}, {"$set": {"last_synced_at": utc_now()}})
        return
    if not changed:
        await _set_status(project_id, "indexed", "Already up to date.", index_progress=None,
                          last_synced_at=utc_now(), last_commit=new_commit)
        return
    await _incremental_index(project_id, project_dir, changed, new_commit)


# ---------------------------------------------------------------------------
# Access and status helpers
# ---------------------------------------------------------------------------

async def get_project_path(project_id: str) -> Path:
    project = await db.projects.find_one({"_id": project_id})
    if not project:
        raise ValueError("Project not found")
    return Path(project["local_path"])


def github_repo_metadata(repo_url: str) -> dict:
    match = re.search(r"github\.com[:/]+([^/\s]+)/([^/\s#?]+)", repo_url, flags=re.IGNORECASE)
    if not match:
        return {"owner": None, "repo": None}
    repo = re.sub(r"\.git$", "", match.group(2).strip())
    return {"owner": match.group(1).strip(), "repo": repo}


def project_access_mode(project: dict) -> str:
    return project.get("access_mode") or READ_ONLY_ACCESS


def project_has_write_access(project: dict, user: dict | None = None) -> bool:
    if project_source(project) == SOURCE_LOCAL:
        return True
    if user is not None:
        return bool(user.get("github_access_token"))
    permissions = project.get("github_permissions") or {}
    return project_access_mode(project) == WRITE_ENABLED_ACCESS and permissions.get("push") is True


def project_write_error(project: dict, user: dict | None = None) -> str | None:
    if project_has_write_access(project, user):
        return None
    return (
        "Editing this repository requires GitHub login with write access. "
        "You can still debug, ask questions, generate docs, and create plans in read-only mode."
    )


async def ensure_project_write_access(project_id: str, user: dict | None = None) -> dict:
    query = {"_id": project_id}
    if user is not None:
        query["user_id"] = user["_id"]
    project = await db.projects.find_one(query)
    if not project:
        raise ValueError("Project not found")
    error = project_write_error(project, user)
    if error:
        raise PermissionError(error)
    if user is not None:
        # Dynamically attach the user-level token so git push works seamlessly
        project["github_access_token"] = user.get("github_access_token")
    return project


async def recover_interrupted_imports() -> None:
    now = utc_now()
    await db.projects.update_many(
        {"status": "importing"},
        {
            "$set": {
                "status": "import_interrupted",
                "status_message": "The server restarted during the import. Import the repository again.",
                "index_progress": None,
                "updated_at": now,
            }
        },
    )
    await db.projects.update_many(
        {"status": "indexing"},
        {
            "$set": {
                "status": "index_interrupted",
                "status_message": "The server restarted during indexing. Use Re-index to finish it.",
                "index_progress": None,
                "updated_at": now,
            }
        },
    )


def project_status_error(project: dict) -> str | None:
    status = project.get("status")
    if status == "indexed":
        return None
    if status in RUNNING_STATUSES:
        return "This project is still importing/indexing. Wait until the status becomes indexed, then ask again."
    detail = project.get("status_message")
    if status == "import_interrupted":
        return "The import was interrupted by a server restart. Re-index or import the repo again."
    if status == "index_interrupted":
        return "Indexing was interrupted by a server restart. Use the Index button to re-index this project."
    if status == "import_failed":
        return detail or "Repo import failed. Check that the GitHub URL is valid, then import again."
    if status == "index_failed":
        return detail or "Repo indexing failed. Use the Re-index button to try again."
    return f"Project is not ready for chat yet. Current status: {status or 'unknown'}."
