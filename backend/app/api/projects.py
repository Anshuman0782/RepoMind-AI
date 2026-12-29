import io
import zipfile
from pathlib import Path, PurePosixPath
from urllib.parse import urlencode
from uuid import uuid4

from fastapi import APIRouter, BackgroundTasks, Body, HTTPException, Depends, File, Form, UploadFile
from fastapi.responses import RedirectResponse
import httpx

from app.core.config import settings
from app.core.database import db
from app.core.security import get_current_user
from app.models.schemas import (
    CodeSearchResultResponse,
    CommitAssistantRequest,
    CommitAssistantResponse,
    CreateCommitRequest,
    CreateCommitResponse,
    CreateEditChangeSetRequest,
    CreateLocalProjectRequest,
    CreateProjectRequest,
    EditChangeSetResponse,
    FileContentResponse,
    FileEntryResponse,
    GitHubAuthStartResponse,
    GitDiffResponse,
    ProjectResponse,
    ProjectUpdatesResponse,
    SyncProjectResponse,
    UploadBatchResponse,
)
from app.services.codebase_tools import get_git_diff, list_files, read_file, search_code
from app.services.commit_assistant_service import create_commit, prepare_commit
from app.services.editing_tools import (
    apply_edit_change_set,
    create_edit_change_set,
    reject_edit_change_set,
    rollback_edit_change_set,
)
from app.services.file_scanner import is_ignored_dir
from app.services.security.service import delete_project_scans
from app.services.repo_service import (
    GitCommandFailed,
    RUNNING_STATUSES,
    SOURCE_LOCAL,
    SyncConflictError,
    check_for_updates,
    create_local_project,
    create_project,
    finish_local_upload,
    import_project,
    is_managed_repo_path,
    reindex_project,
    remove_tree,
    run_sync_index,
    save_uploaded_files,
    sync_project,
    utc_now,
)
from app.services.vector_store import delete_collection


router = APIRouter()

GITHUB_WRITE_PERMISSIONS = {"admin", "maintain", "write"}


def to_project_response(project: dict, user: dict | None = None) -> ProjectResponse:
    has_github = bool(user.get("github_access_token")) if user else False
    is_local = project.get("source") == SOURCE_LOCAL

    access_mode = project.get("access_mode", "read_only")
    if has_github or is_local:
        access_mode = "write_enabled"

    permissions = project.get("github_permissions") or {"pull": True, "push": False}
    if has_github and not is_local:
        permissions = {"pull": True, "push": True}

    return ProjectResponse(
        id=project["_id"],
        name=project["name"],
        repo_url=project["repo_url"],
        status=project["status"],
        access_mode=access_mode,
        auth_provider=project.get("auth_provider"),
        github_owner=project.get("github_owner"),
        github_repo=project.get("github_repo"),
        github_user_login=project.get("github_user_login"),
        github_permissions=permissions,
        source=project.get("source") or "github",
        status_message=project.get("status_message"),
        index_progress=project.get("index_progress"),
        file_count=project.get("file_count") or 0,
        chunk_count=project.get("chunk_count") or 0,
        embedding=project.get("embedding"),
        last_commit=project.get("last_commit"),
        last_synced_at=project.get("last_synced_at"),
    )



def _github_callback_url() -> str:
    return f"{str(settings.public_backend_url).rstrip('/')}/api/projects/github-auth/callback"


def _github_auth_redirect(project_id: str, status: str, message: str = "") -> RedirectResponse:
    params = {"github_auth": status, "project_id": project_id}
    if message:
        params["message"] = message
    return RedirectResponse(f"{str(settings.frontend_url).rstrip('/')}?{urlencode(params)}")


@router.post("", response_model=ProjectResponse)
async def create_project_endpoint(
    payload: CreateProjectRequest,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(get_current_user),
) -> ProjectResponse:
    try:
        project = await create_project(payload.name, str(payload.repo_url), current_user["_id"])
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    background_tasks.add_task(import_project, project["_id"])

    return to_project_response(project, current_user)


@router.get("", response_model=list[ProjectResponse])
async def list_projects(current_user: dict = Depends(get_current_user)) -> list[ProjectResponse]:
    projects = []
    async for project in db.projects.find({"user_id": current_user["_id"]}).sort("_id", -1):
        projects.append(to_project_response(project, current_user))
    return projects



@router.post("/{project_id}/github-auth/start", response_model=GitHubAuthStartResponse)
async def start_github_project_auth(
    project_id: str,
    current_user: dict = Depends(get_current_user),
) -> GitHubAuthStartResponse:
    project = await db.projects.find_one({"_id": project_id, "user_id": current_user["_id"]})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    if not settings.github_client_id or not settings.github_client_secret:
        raise HTTPException(
            status_code=400,
            detail=(
                "GitHub login is not configured yet. Add GITHUB_CLIENT_ID and "
                "GITHUB_CLIENT_SECRET to backend/.env, then restart the backend."
            ),
        )

    state = str(uuid4())
    await db.github_auth_states.insert_one(
        {
            "_id": state,
            "project_id": project_id,
            "created_at": utc_now(),
        }
    )
    params = urlencode(
        {
            "client_id": settings.github_client_id,
            "redirect_uri": _github_callback_url(),
            "scope": "repo",
            "state": state,
        }
    )
    return GitHubAuthStartResponse(
        auth_url=f"https://github.com/login/oauth/authorize?{params}",
        state=state,
    )


@router.get("/github-auth/callback")
async def github_project_auth_callback(code: str, state: str | None = None) -> RedirectResponse:
    if not state:
        return RedirectResponse(f"{str(settings.frontend_url).rstrip('/')}?code={code}")
        
    state_doc = await db.github_auth_states.find_one({"_id": state})
    if not state_doc:
        return _github_auth_redirect("", "error", "GitHub permission session expired.")

    project_id = state_doc["project_id"]
    await db.github_auth_states.delete_one({"_id": state})
    project = await db.projects.find_one({"_id": project_id})
    if not project:
        return _github_auth_redirect(project_id, "error", "Project not found.")
    if not project.get("github_owner") or not project.get("github_repo"):
        return _github_auth_redirect(project_id, "error", "This project is not a GitHub repo.")

    try:
        async with httpx.AsyncClient(timeout=20) as client:
            token_response = await client.post(
                "https://github.com/login/oauth/access_token",
                headers={"Accept": "application/json"},
                data={
                    "client_id": settings.github_client_id,
                    "client_secret": settings.github_client_secret,
                    "code": code,
                    "redirect_uri": _github_callback_url(),
                },
            )
            token_response.raise_for_status()
            token_payload = token_response.json()
            access_token = token_payload.get("access_token")
            if not access_token:
                return _github_auth_redirect(project_id, "error", "GitHub did not return an access token.")

            headers = {
                "Accept": "application/vnd.github+json",
                "Authorization": f"Bearer {access_token}",
                "X-GitHub-Api-Version": "2022-11-28",
            }
            user_response = await client.get("https://api.github.com/user", headers=headers)
            user_response.raise_for_status()
            user = user_response.json()
            permission_response = await client.get(
                "https://api.github.com/repos/"
                f"{project['github_owner']}/{project['github_repo']}/collaborators/"
                f"{user['login']}/permission",
                headers=headers,
            )
            permission_response.raise_for_status()
            permission = permission_response.json().get("permission")
    except httpx.HTTPError:
        return _github_auth_redirect(project_id, "error", "GitHub permission check failed.")

    can_push = permission in GITHUB_WRITE_PERMISSIONS
    await db.projects.update_one(
        {"_id": project_id},
        {
            "$set": {
                "auth_provider": "github",
                "github_access_token": access_token,
                "github_user_login": user.get("login"),
                "github_user_id": user.get("id"),
                "github_permissions": {"pull": True, "push": can_push, "permission": permission},
                "access_mode": "write_enabled" if can_push else "read_only",
                "updated_at": utc_now(),
            }
        },
    )
    if not can_push:
        return _github_auth_redirect(project_id, "denied", "Your GitHub account does not have write access.")
    return _github_auth_redirect(project_id, "success")


@router.get("/github/repos")
async def list_github_repos(
    current_user: dict = Depends(get_current_user),
) -> list[dict]:
    token = current_user.get("github_access_token")
    if not token:
        raise HTTPException(
            status_code=400,
            detail="GitHub account is not connected. Connect GitHub first."
        )

    try:
        repos = []
        async with httpx.AsyncClient(timeout=20) as client:
            headers = {
                "Accept": "application/vnd.github+json",
                "Authorization": f"Bearer {token}",
                "X-GitHub-Api-Version": "2022-11-28",
            }
            response = await client.get(
                "https://api.github.com/user/repos?per_page=100&sort=updated",
                headers=headers,
            )
            response.raise_for_status()
            raw_repos = response.json()
            for repo in raw_repos:
                repos.append({
                    "name": repo.get("name"),
                    "full_name": repo.get("full_name"),
                    "html_url": repo.get("html_url"),
                    "clone_url": repo.get("clone_url"),
                    "private": repo.get("private"),
                    "permissions": repo.get("permissions", {}),
                })
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Failed to fetch repositories from GitHub: {str(exc)}"
        )

    return repos



@router.get("/{project_id}/files", response_model=list[FileEntryResponse])
async def list_project_files(
    project_id: str,
    current_user: dict = Depends(get_current_user),
) -> list[FileEntryResponse]:
    project = await db.projects.find_one({"_id": project_id, "user_id": current_user["_id"]})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    try:
        return await list_files(project_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


async def _owned_project(project_id: str, user: dict) -> dict:
    project = await db.projects.find_one({"_id": project_id, "user_id": user["_id"]})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


@router.post("/{project_id}/reindex", response_model=ProjectResponse)
async def reindex_project_endpoint(
    project_id: str,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(get_current_user),
) -> ProjectResponse:
    """Starts a full re-index in the background; poll the project for progress."""
    project = await _owned_project(project_id, current_user)
    if project.get("status") in RUNNING_STATUSES:
        raise HTTPException(status_code=409, detail="This project is already importing or indexing.")
    if not Path(project["local_path"]).exists():
        raise HTTPException(status_code=404, detail="Project files are missing locally. Import it again.")

    updates = {
        "status": "indexing",
        "status_message": "Starting re-index…",
        "index_progress": {"phase": "scanning", "done": 0, "total": 0},
        "updated_at": utc_now(),
    }
    await db.projects.update_one({"_id": project_id}, {"$set": updates})
    background_tasks.add_task(reindex_project, project_id)
    return to_project_response({**project, **updates}, current_user)


@router.get("/{project_id}/updates", response_model=ProjectUpdatesResponse)
async def project_updates_endpoint(
    project_id: str,
    current_user: dict = Depends(get_current_user),
) -> ProjectUpdatesResponse:
    """Cheap check (no download) for new commits on GitHub."""
    await _owned_project(project_id, current_user)
    try:
        return ProjectUpdatesResponse(**await check_for_updates(project_id))
    except (GitCommandFailed, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{project_id}/sync", response_model=SyncProjectResponse)
async def sync_project_endpoint(
    project_id: str,
    background_tasks: BackgroundTasks,
    force: bool = False,
    current_user: dict = Depends(get_current_user),
) -> SyncProjectResponse:
    """Pull the latest GitHub commit and re-index only the files that changed."""
    await _owned_project(project_id, current_user)
    try:
        result = await sync_project(project_id, force=force)
    except SyncConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except (GitCommandFailed, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    changed = result.get("changed")
    if result["status"] == "up_to_date":
        message = "Already up to date with GitHub."
    else:
        background_tasks.add_task(run_sync_index, project_id, changed, result["commit"])
        message = (
            f"Pulled the latest changes ({len(changed)} file(s) changed). Updating the index…"
            if changed is not None
            else "Pulled the latest changes. Re-indexing the project…"
        )
    project = await db.projects.find_one({"_id": project_id})
    return SyncProjectResponse(
        status=result["status"],
        message=message,
        changed_files=len(changed or []),
        commit=result.get("commit"),
        project=to_project_response(project, current_user),
    )


# ---------------------------------------------------------------------------
# Local folder / file upload. Files go up in batches (start -> files -> finish)
# so big folders never hit request-size or form-field limits.
# ---------------------------------------------------------------------------

MAX_SINGLE_UPLOAD_FILE = 5 * 1024 * 1024


def _clean_upload_path(raw: str) -> str | None:
    """Normalise a browser-supplied relative path; None if it must be skipped."""
    path = raw.replace("\\", "/").strip().lstrip("/")
    parts = [part for part in PurePosixPath(path).parts if part not in ("", ".")]
    if not parts or any(part == ".." or ":" in part for part in parts):
        return None
    if any(is_ignored_dir(part) for part in parts[:-1]):
        return None
    if parts[-1].lower() in {".ds_store", "thumbs.db"}:
        return None
    return "/".join(parts)


def _extract_zip(data: bytes) -> tuple[list[tuple[str, bytes]], int]:
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise HTTPException(status_code=400, detail="That file is not a valid .zip archive.") from exc

    entries = [info for info in archive.infolist() if not info.is_dir()]
    names = [_clean_upload_path(info.filename) for info in entries]
    # Drop a single shared top folder (e.g. "my-project-main/") from every path.
    tops = {name.split("/")[0] for name in names if name and "/" in name}
    strip_top = len(tops) == 1 and all(name and "/" in name for name in names if name)

    files: list[tuple[str, bytes]] = []
    skipped = 0
    total = 0
    for info, name in zip(entries, names):
        if not name or info.file_size > MAX_SINGLE_UPLOAD_FILE:
            skipped += 1
            continue
        if strip_top:
            name = name.split("/", 1)[1]
        total += info.file_size
        if total > settings.max_upload_bytes or len(files) >= settings.max_upload_files:
            raise HTTPException(status_code=413, detail="The archive is too large to import.")
        files.append((name, archive.read(info)))
    return files, skipped


@router.post("/local", response_model=ProjectResponse)
async def create_local_project_endpoint(
    payload: CreateLocalProjectRequest,
    current_user: dict = Depends(get_current_user),
) -> ProjectResponse:
    project = await create_local_project(payload.name.strip(), current_user["_id"])
    Path(project["local_path"]).mkdir(parents=True, exist_ok=True)
    return to_project_response(project, current_user)


@router.post("/{project_id}/upload/start", response_model=ProjectResponse)
async def start_local_reupload(
    project_id: str,
    current_user: dict = Depends(get_current_user),
) -> ProjectResponse:
    """Replace the files of a local project with a fresh upload (git history is kept)."""
    project = await _owned_project(project_id, current_user)
    if project.get("source") != SOURCE_LOCAL:
        raise HTTPException(status_code=400, detail="Only uploaded projects can be replaced. Use Sync for GitHub projects.")
    if project.get("status") in RUNNING_STATUSES:
        raise HTTPException(status_code=409, detail="This project is already importing or indexing.")
    await save_uploaded_files(Path(project["local_path"]), [], replace=True)
    updates = {"status": "importing", "status_message": "Uploading files…", "updated_at": utc_now()}
    await db.projects.update_one({"_id": project_id}, {"$set": updates})
    return to_project_response({**project, **updates}, current_user)


@router.post("/{project_id}/upload/files", response_model=UploadBatchResponse)
async def upload_local_files(
    project_id: str,
    files: list[UploadFile] = File(...),
    paths: list[str] = Form(default=[]),
    current_user: dict = Depends(get_current_user),
) -> UploadBatchResponse:
    project = await _owned_project(project_id, current_user)
    if project.get("source") != SOURCE_LOCAL:
        raise HTTPException(status_code=400, detail="Files can only be uploaded to a local project.")

    to_save: list[tuple[str, bytes]] = []
    skipped = 0
    for index, upload in enumerate(files):
        raw_path = paths[index] if index < len(paths) and paths[index] else (upload.filename or "")
        data = await upload.read()
        if raw_path.lower().endswith(".zip") and len(files) == 1:
            extracted, extra_skipped = _extract_zip(data)
            to_save.extend(extracted)
            skipped += extra_skipped
            continue
        clean = _clean_upload_path(raw_path)
        if not clean or len(data) > MAX_SINGLE_UPLOAD_FILE:
            skipped += 1
            continue
        to_save.append((clean, data))

    saved = await save_uploaded_files(Path(project["local_path"]), to_save, replace=False)
    return UploadBatchResponse(saved=saved, skipped=skipped + (len(to_save) - saved))


@router.post("/{project_id}/upload/finish", response_model=ProjectResponse)
async def finish_local_upload_endpoint(
    project_id: str,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(get_current_user),
) -> ProjectResponse:
    project = await _owned_project(project_id, current_user)
    if project.get("source") != SOURCE_LOCAL:
        raise HTTPException(status_code=400, detail="Only uploaded projects can be finished.")
    project_dir = Path(project["local_path"])
    has_files = project_dir.exists() and any(child.name != ".git" for child in project_dir.iterdir())
    if not has_files:
        await db.projects.update_one(
            {"_id": project_id},
            {"$set": {"status": "import_failed", "status_message": "No files were uploaded.", "updated_at": utc_now()}},
        )
        raise HTTPException(status_code=400, detail="No usable files were uploaded.")

    is_update = bool(project.get("last_commit"))
    updates = {"status": "indexing", "status_message": "Preparing files…", "updated_at": utc_now()}
    await db.projects.update_one({"_id": project_id}, {"$set": updates})
    background_tasks.add_task(finish_local_upload, project_id, is_update)
    return to_project_response({**project, **updates}, current_user)


@router.get("/{project_id}/files/content", response_model=FileContentResponse)
async def read_project_file(
    project_id: str,
    path: str,
    current_user: dict = Depends(get_current_user),
) -> FileContentResponse:
    project = await db.projects.find_one({"_id": project_id, "user_id": current_user["_id"]})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    try:
        return await read_file(project_id, path)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/{project_id}/search", response_model=list[CodeSearchResultResponse])
async def search_project_code(
    project_id: str,
    query: str,
    limit: int = 100,
    current_user: dict = Depends(get_current_user),
) -> list[CodeSearchResultResponse]:
    project = await db.projects.find_one({"_id": project_id, "user_id": current_user["_id"]})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    try:
        return await search_code(project_id, query, limit)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/{project_id}/git-diff", response_model=GitDiffResponse)
async def read_project_git_diff(
    project_id: str,
    current_user: dict = Depends(get_current_user),
) -> GitDiffResponse:
    project = await db.projects.find_one({"_id": project_id, "user_id": current_user["_id"]})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    try:
        return await get_git_diff(project_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{project_id}/commit-assistant/preview", response_model=CommitAssistantResponse)
async def preview_project_commit(
    project_id: str,
    payload: CommitAssistantRequest = Body(default_factory=CommitAssistantRequest),
    current_user: dict = Depends(get_current_user),
) -> CommitAssistantResponse:
    project = await db.projects.find_one({"_id": project_id, "user_id": current_user["_id"]})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    try:
        return await prepare_commit(project_id, payload.context)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{project_id}/commit-assistant/commit", response_model=CreateCommitResponse)
async def create_project_commit(
    project_id: str,
    payload: CreateCommitRequest,
    current_user: dict = Depends(get_current_user),
) -> CreateCommitResponse:
    project = await db.projects.find_one({"_id": project_id, "user_id": current_user["_id"]})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    try:
        return await create_commit(project_id, payload.commit_message, user=current_user)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{project_id}/edit-change-sets", response_model=EditChangeSetResponse)
async def create_project_edit_change_set(
    project_id: str,
    payload: CreateEditChangeSetRequest,
    current_user: dict = Depends(get_current_user),
) -> EditChangeSetResponse:
    project = await db.projects.find_one({"_id": project_id, "user_id": current_user["_id"]})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    try:
        operations = [operation.model_dump() for operation in payload.operations]
        return await create_edit_change_set(project_id, operations, user=current_user)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post(
    "/{project_id}/edit-change-sets/{change_set_id}/apply",
    response_model=EditChangeSetResponse,
)
async def apply_project_edit_change_set(
    project_id: str,
    change_set_id: str,
    current_user: dict = Depends(get_current_user),
) -> EditChangeSetResponse:
    project = await db.projects.find_one({"_id": project_id, "user_id": current_user["_id"]})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    try:
        return await apply_edit_change_set(project_id, change_set_id, user=current_user)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post(
    "/{project_id}/edit-change-sets/{change_set_id}/reject",
    response_model=EditChangeSetResponse,
)
async def reject_project_edit_change_set(
    project_id: str,
    change_set_id: str,
    current_user: dict = Depends(get_current_user),
) -> EditChangeSetResponse:
    project = await db.projects.find_one({"_id": project_id, "user_id": current_user["_id"]})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    try:
        return await reject_edit_change_set(project_id, change_set_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post(
    "/{project_id}/edit-change-sets/{change_set_id}/rollback",
    response_model=EditChangeSetResponse,
)
async def rollback_project_edit_change_set(
    project_id: str,
    change_set_id: str,
    current_user: dict = Depends(get_current_user),
) -> EditChangeSetResponse:
    project = await db.projects.find_one({"_id": project_id, "user_id": current_user["_id"]})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    try:
        return await rollback_edit_change_set(project_id, change_set_id, user=current_user)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/{project_id}", status_code=204)
async def delete_project(
    project_id: str,
    current_user: dict = Depends(get_current_user),
) -> None:
    project = await db.projects.find_one({"_id": project_id, "user_id": current_user["_id"]})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    await db.chat_messages.delete_many({"project_id": project_id})
    await db.chats.delete_many({"project_id": project_id})
    await db.edit_change_sets.delete_many({"project_id": project_id})
    await db.projects.delete_one({"_id": project_id, "user_id": current_user["_id"]})

    await delete_collection(project_id)
    await delete_project_scans(project_id)

    local_path = project.get("local_path")
    if local_path and is_managed_repo_path(Path(local_path)):
        try:
            remove_tree(Path(local_path))
        except OSError:
            pass
