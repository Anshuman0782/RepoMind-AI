import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

from app.core.config import settings


class ToolError(Exception):
    pass


@dataclass
class ToolResult:
    returncode: int
    stdout: str
    stderr: str


def find_tool(name: str) -> str | None:
    """Locate a scanner executable: settings dir, PATH, then ~/.local/bin (uv tools)."""
    candidates: list[Path] = []
    if settings.security_tools_dir:
        candidates += [settings.security_tools_dir / name, settings.security_tools_dir / f"{name}.exe"]
    found = shutil.which(name)
    if found:
        return found
    local_bin = Path.home() / ".local" / "bin"
    candidates += [local_bin / f"{name}.exe", local_bin / name]
    for candidate in candidates:
        if candidate.is_file():
            return str(candidate)
    return None


def run_tool(args: list[str], cwd: Path | None = None, timeout: int = 600) -> ToolResult:
    env = {
        **os.environ,
        "PYTHONUTF8": "1",
        "PYTHONIOENCODING": "utf-8",
        "SEMGREP_SEND_METRICS": "off",
        "GIT_TERMINAL_PROMPT": "0",
    }
    try:
        completed = subprocess.run(
            args,
            cwd=str(cwd) if cwd else None,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            env=env,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except subprocess.TimeoutExpired as exc:
        raise ToolError(f"{Path(args[0]).stem} timed out after {timeout} seconds.") from exc
    except OSError as exc:
        raise ToolError(f"Could not run {Path(args[0]).stem}: {exc}") from exc
    return ToolResult(completed.returncode, completed.stdout, completed.stderr)


def tool_version(name: str) -> str | None:
    path = find_tool(name)
    if not path:
        return None
    try:
        result = run_tool([path, "--version"], timeout=60)
    except ToolError:
        return None
    return (result.stdout or result.stderr).strip().splitlines()[0] if (result.stdout or result.stderr) else None
