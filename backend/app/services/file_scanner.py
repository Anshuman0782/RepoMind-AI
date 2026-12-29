import os
from pathlib import Path

from app.core.config import settings


IGNORED_DIRS = {
    ".git",
    ".venv",
    "venv",
    "node_modules",
    "dist",
    "build",
    ".next",
    "__pycache__",
    ".sass-cache",
    ".turbo",
    "out",
    "target",
    "vendor",
    "coverage",
    ".nyc_output",
    ".idea",
    ".vscode",
    ".gradle",
    ".mvn",
    "Pods",
    "bower_components",
    "jspm_packages",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    ".tox",
    ".nox",
    "site-packages",
    ".cache",
    ".parcel-cache",
    ".svelte-kit",
    ".nuxt",
    ".output",
    ".expo",
    ".terraform",
    ".serverless",
    "__snapshots__",
    "htmlcov",
}

IGNORED_FILES = {
    ".env",
    ".env.local",
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "bun.lockb",
    "composer.lock",
    "poetry.lock",
    "gemfile.lock",
    "cargo.lock",
    ".eslintcache",
    "tsconfig.tsbuildinfo",
}

TEXT_EXTENSIONS = {
    ".astro",
    ".bash",
    ".c",
    ".cc",
    ".cfg",
    ".clj",
    ".cljs",
    ".cmake",
    ".conf",
    ".cpp",
    ".crt",
    ".cxx",
    ".c++",
    ".h",
    ".hh",
    ".hpp",
    ".hxx",
    ".h++",
    ".cs",
    ".csv",
    ".dart",
    ".env.example",
    ".erl",
    ".ex",
    ".exs",
    ".fs",
    ".fsx",
    ".go",
    ".graphql",
    ".gql",
    ".gradle",
    ".groovy",
    ".java",
    ".jl",
    ".kt",
    ".kts",
    ".less",
    ".lua",
    ".mjs",
    ".php",
    ".pl",
    ".proto",
    ".py",
    ".r",
    ".rb",
    ".rs",
    ".scala",
    ".sh",
    ".sql",
    ".svelte",
    ".swift",
    ".js",
    ".jsx",
    ".ts",
    ".tsx",
    ".vue",
    ".json",
    ".jsonc",
    ".lock",
    ".log",
    ".md",
    ".mdx",
    ".pem",
    ".properties",
    ".ps1",
    ".rst",
    ".txt",
    ".css",
    ".scss",
    ".sass",
    ".html",
    ".xml",
    ".yml",
    ".yaml",
    ".toml",
}

TEXT_FILE_NAMES = {
    ".dockerignore",
    ".editorconfig",
    ".gitattributes",
    ".gitignore",
    ".prettierrc",
    "CMakeLists.txt",
    "Dockerfile",
    "LICENSE",
    "Makefile",
    "Procfile",
}


TEXT_FILE_NAMES_LOWER = {name.lower() for name in TEXT_FILE_NAMES}
IGNORED_FILES_LOWER = {name.lower() for name in IGNORED_FILES}
MULTI_DOT_EXTENSIONS = tuple(extension for extension in TEXT_EXTENSIONS if extension.count(".") > 1)
# Generated or minified files: large, unreadable, and they drown out real code.
IGNORED_SUFFIXES = (".min.js", ".min.css", ".map", ".bundle.js", ".chunk.js", ".pb.go", "_pb2.py")


def is_text_file_path(path: Path) -> bool:
    lowered_name = path.name.lower()
    if lowered_name in TEXT_FILE_NAMES_LOWER:
        return True
    if lowered_name.endswith(IGNORED_SUFFIXES):
        return False
    if path.suffix.lower() in TEXT_EXTENSIONS:
        return True
    return lowered_name.endswith(MULTI_DOT_EXTENSIONS)


def is_ignored_dir(name: str) -> bool:
    return name in IGNORED_DIRS or name.lower() in IGNORED_DIRS


def iter_code_files(root: Path, limit: int | None = None) -> list[Path]:
    """Return indexable text files under root.

    Uses os.walk and prunes ignored folders before descending, so .git,
    node_modules and similar trees are never walked (rglob walked them in full,
    which made big repos very slow to scan).
    """
    files: list[Path] = []
    max_bytes = settings.max_file_bytes
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(name for name in dirnames if not is_ignored_dir(name))
        for filename in sorted(filenames):
            if filename.lower() in IGNORED_FILES_LOWER:
                continue
            path = Path(dirpath) / filename
            if not is_text_file_path(path):
                continue
            try:
                if not path.is_file() or path.stat().st_size > max_bytes:
                    continue
            except OSError:
                continue
            files.append(path)
            if limit is not None and len(files) >= limit:
                return files
    return files


MAX_CHUNK_CHARS = 6_000


def chunk_file(path: Path, root: Path, max_lines: int = 80) -> list[dict]:
    try:
        text = path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return []
    if "\x00" in text[:4096]:
        return []  # binary file with a text-like extension
    lines = text.splitlines()
    chunks = []

    for index in range(0, len(lines), max_lines):
        chunk_lines = lines[index : index + max_lines]
        if not "".join(chunk_lines).strip():
            continue
        # Very long lines (minified or generated code) are trimmed so one chunk
        # cannot become huge.
        if sum(len(line) for line in chunk_lines) > MAX_CHUNK_CHARS:
            chunk_lines = [line[:400] for line in chunk_lines]
        chunks.append(
            {
                "file_path": str(path.relative_to(root)).replace("\\", "/"),
                "start_line": index + 1,
                "end_line": index + len(chunk_lines),
                "content": "\n".join(chunk_lines),
            }
        )

    return chunks
