import io
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import HTTPException

from app.api.projects import _clean_upload_path, _extract_zip
from app.core.config import BACKEND_DIR, PROJECT_ROOT, Settings
from app.services import repo_service
from app.services.file_scanner import chunk_file, iter_code_files
from app.services.repo_service import SyncConflictError, _choose_embedding, _fetch_and_compare, _git


GIT_ID = ["-c", "user.name=Test", "-c", "user.email=test@example.test"]


def _commit(repo: Path, message: str) -> None:
    _git(["add", "-A"], cwd=repo)
    _git([*GIT_ID, "commit", "-q", "-m", message], cwd=repo)


class SyncTests(unittest.TestCase):
    """Sync against a local "GitHub" repo, so no network is needed."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self.remote = base / "remote"
        self.remote.mkdir()
        _git(["init", "-q", "-b", "main"], cwd=self.remote)
        (self.remote / "app.py").write_text("print('v1')\n")
        (self.remote / "old.py").write_text("x = 1\n")
        _commit(self.remote, "v1")
        self.url = self.remote.resolve().as_uri()
        self.clone = base / "clone"
        _git(["clone", "-q", "--depth", "1", "--single-branch", self.url, str(self.clone)])

    def tearDown(self):
        repo_service.remove_tree(Path(self.tmp.name))
        self.tmp.cleanup()

    def test_up_to_date(self):
        result = _fetch_and_compare(self.clone, self.url, None, force=False)
        self.assertEqual(result["status"], "up_to_date")

    def test_pulls_new_commits_and_lists_changed_files(self):
        (self.remote / "app.py").write_text("print('v2')\n")
        (self.remote / "old.py").unlink()
        (self.remote / "new.py").write_text("y = 2\n")
        _commit(self.remote, "v2")

        result = _fetch_and_compare(self.clone, self.url, None, force=False)

        self.assertEqual(result["status"], "updated")
        self.assertEqual(sorted(result["changed"]), ["app.py", "new.py", "old.py"])
        self.assertEqual((self.clone / "app.py").read_text(), "print('v2')\n")
        self.assertFalse((self.clone / "old.py").exists())
        self.assertTrue((self.clone / "new.py").exists())

    def test_uncommitted_edits_block_sync_unless_forced(self):
        (self.remote / "app.py").write_text("print('v2')\n")
        _commit(self.remote, "v2")
        (self.clone / "app.py").write_text("print('my local edit')\n")

        with self.assertRaises(SyncConflictError):
            _fetch_and_compare(self.clone, self.url, None, force=False)
        self.assertEqual((self.clone / "app.py").read_text(), "print('my local edit')\n")

        result = _fetch_and_compare(self.clone, self.url, None, force=True)
        self.assertEqual(result["status"], "updated")
        self.assertEqual((self.clone / "app.py").read_text(), "print('v2')\n")

    def test_unpushed_local_commit_blocks_sync(self):
        (self.clone / "app.py").write_text("print('local commit')\n")
        _commit(self.clone, "local")
        (self.remote / "other.py").write_text("z = 3\n")
        _commit(self.remote, "remote change")

        with self.assertRaises(SyncConflictError):
            _fetch_and_compare(self.clone, self.url, None, force=False)


class UploadPathTests(unittest.TestCase):
    def test_normal_paths_are_kept(self):
        self.assertEqual(_clean_upload_path("my-app/src/main.py"), "my-app/src/main.py")
        self.assertEqual(_clean_upload_path("my-app\\src\\main.py"), "my-app/src/main.py")

    def test_traversal_and_absolute_paths_are_rejected(self):
        self.assertIsNone(_clean_upload_path("../../etc/passwd"))
        self.assertIsNone(_clean_upload_path("C:/Windows/win.ini"))

    def test_dependency_folders_are_skipped(self):
        self.assertIsNone(_clean_upload_path("my-app/node_modules/react/index.js"))
        self.assertIsNone(_clean_upload_path("my-app/.git/config"))


class ZipTests(unittest.TestCase):
    def _zip(self, files: dict[str, str]) -> bytes:
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            for name, content in files.items():
                archive.writestr(name, content)
        return buffer.getvalue()

    def test_single_top_folder_is_removed(self):
        data = self._zip({"proj-main/a.py": "a", "proj-main/src/b.py": "b", "proj-main/node_modules/x.js": "x"})
        files, skipped = _extract_zip(data)
        self.assertEqual(sorted(name for name, _ in files), ["a.py", "src/b.py"])
        self.assertEqual(skipped, 1)

    def test_invalid_zip_is_a_clear_error(self):
        with self.assertRaises(HTTPException):
            _extract_zip(b"not a zip")


class ScannerTests(unittest.TestCase):
    def test_ignored_folders_and_minified_files_are_skipped(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "src").mkdir()
            (root / "src" / "main.py").write_text("print(1)\n")
            (root / "node_modules" / "pkg").mkdir(parents=True)
            (root / "node_modules" / "pkg" / "index.js").write_text("x")
            (root / "dist.min.js").write_text("x")
            names = [p.relative_to(root).as_posix() for p in iter_code_files(root)]
            self.assertEqual(names, ["src/main.py"])

    def test_scan_limit(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for index in range(10):
                (root / f"f{index}.py").write_text("x = 1\n")
            self.assertEqual(len(iter_code_files(root, limit=3)), 3)

    def test_minified_lines_are_trimmed(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "big.js").write_text("x" * 50_000 + "\n")
            chunks = chunk_file(root / "big.js", root)
            self.assertLessEqual(len(chunks[0]["content"]), 400)


class EmbeddingChoiceTests(unittest.TestCase):
    def test_big_projects_use_fast_index_when_ollama_is_configured(self):
        with mock.patch.object(repo_service, "embedding_signature", return_value="ollama_nomic-embed-text"), \
             mock.patch.object(repo_service.settings, "ollama_max_chunks", 800):
            self.assertEqual(_choose_embedding(100)[0], "ollama_nomic-embed-text")
            signature, note = _choose_embedding(5000)
            self.assertEqual(signature, "hash")
            self.assertIn("Large project", note)

    def test_hash_setting_is_kept(self):
        with mock.patch.object(repo_service, "embedding_signature", return_value="hash"):
            self.assertEqual(_choose_embedding(50_000), ("hash", None))


class ConfigTests(unittest.TestCase):
    def test_relative_repos_dir_lives_outside_backend(self):
        settings = Settings(repos_dir=Path("./data/repos"), _env_file=None)
        self.assertEqual(settings.repos_dir, (PROJECT_ROOT / "data" / "repos").resolve())
        self.assertNotIn(BACKEND_DIR, settings.repos_dir.parents)

    def test_repos_dir_inside_backend_is_moved_out(self):
        settings = Settings(repos_dir=BACKEND_DIR / "data" / "repos", _env_file=None)
        self.assertNotIn(BACKEND_DIR, settings.repos_dir.parents)


if __name__ == "__main__":
    unittest.main()
