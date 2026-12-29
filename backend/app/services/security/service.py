"""Runs a project security scan end to end and stores the result."""

import asyncio
import logging
import time
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from app.core.config import settings
from app.core.database import db
from app.services.llm_provider import LLMProviderError
from app.services.security.common import SEVERITIES, SEVERITY_RANK, lower_severity
from app.services.security.dependencies import scan_dependencies
from app.services.security.explain import explain_finding
from app.services.security.scanners import (
    merge_secret_findings,
    run_detect_secrets,
    run_semgrep,
    scan_sensitive_files,
    tracked_files,
)
from app.services.security.semgrep_rules import RulesUnavailable
from app.services.security.tools import ToolError, find_tool, run_tool, tool_version

logger = logging.getLogger("uvicorn.error")

ACTIVE_STATUSES = ("queued", "running")
CATEGORY_ORDER = {"secret": 0, "code": 1, "supply_chain": 2, "dependency": 3, "config": 4, "sensitive_file": 5}
KEEP_SCANS = 3

_scan_slot = asyncio.Semaphore(1)  # one scan at a time: Semgrep is CPU-heavy
_background: set[asyncio.Task] = set()


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class ScanInProgress(Exception):
    pass


async def latest_scan(project_id: str) -> dict | None:
    return await db.security_scans.find_one({"project_id": project_id}, sort=[("created_at", -1)])


async def start_scan(project_id: str, trigger: str = "manual") -> dict:
    project = await db.projects.find_one({"_id": project_id})
    if not project:
        raise ValueError("Project not found")
    if not Path(project["local_path"]).exists():
        raise ValueError("The project files are missing on disk. Import the project again.")
    running = await db.security_scans.find_one({"project_id": project_id, "status": {"$in": list(ACTIVE_STATUSES)}})
    if running:
        raise ScanInProgress("A security scan is already running for this project.")

    scan = {
        "_id": str(uuid4()),
        "project_id": project_id,
        "trigger": trigger,
        "status": "queued",
        "phase": "Waiting for another scan to finish…",
        "progress": {"done": 0, "total": 5},
        "created_at": utc_now(),
        "started_at": None,
        "finished_at": None,
        "commit": None,
        "tools": {},
        "findings": [],
        "error": None,
    }
    await db.security_scans.insert_one(scan)
    task = asyncio.create_task(_run_scan(scan["_id"], project_id))
    _background.add(task)
    task.add_done_callback(_background.discard)
    return scan


def schedule_scan(project_id: str, trigger: str) -> None:
    """Fire-and-forget scan after an import/sync/upload finished indexing."""
    if not settings.security_auto_scan:
        return

    async def _start():
        try:
            await start_scan(project_id, trigger)
        except ScanInProgress:
            pass
        except Exception:
            logger.exception("Could not start automatic security scan for %s", project_id)

    task = asyncio.create_task(_start())
    _background.add(task)
    task.add_done_callback(_background.discard)


async def _update(scan_id: str, **fields) -> None:
    await db.security_scans.update_one({"_id": scan_id}, {"$set": fields})


def _head_commit(root: Path) -> str | None:
    git = find_tool("git")
    if not git:
        return None
    try:
        result = run_tool([git, "rev-parse", "HEAD"], cwd=root, timeout=30)
        return (result.stdout.strip() or None) if result.returncode == 0 else None
    except ToolError:
        return None


async def _run_scan(scan_id: str, project_id: str) -> None:
    async with _scan_slot:
        project = await db.projects.find_one({"_id": project_id})
        if not project:
            await _update(scan_id, status="failed", error="Project was deleted.", finished_at=utc_now())
            return
        root = Path(project["local_path"])
        await _update(scan_id, status="running", started_at=utc_now(), phase="Listing project files…")
        try:
            await _scan(scan_id, project_id, root)
        except Exception as exc:
            logger.exception("Security scan %s failed", scan_id)
            await _update(scan_id, status="failed", error=str(exc)[:500], finished_at=utc_now())


async def _scan(scan_id: str, project_id: str, root: Path) -> None:
    files = await asyncio.to_thread(tracked_files, root)
    commit = await asyncio.to_thread(_head_commit, root)
    await _update(scan_id, commit=commit, file_count=len(files))
    findings: list[dict] = []
    tools: dict[str, dict] = {}

    async def step(index: int, key: str, label: str, phase: str, work):
        await _update(scan_id, phase=phase, progress={"done": index, "total": 5})
        started = time.monotonic()
        try:
            new_findings, stats = await work()
            findings.extend(new_findings)
            tools[key] = {"label": label, "status": "ok", "findings": len(new_findings), "stats": stats}
        except (ToolError, RulesUnavailable) as exc:
            tools[key] = {"label": label, "status": "unavailable", "detail": str(exc)[:400], "findings": 0}
        except Exception as exc:
            logger.exception("Security step %s failed", key)
            tools[key] = {"label": label, "status": "failed", "detail": str(exc)[:400], "findings": 0}
        tools[key]["seconds"] = round(time.monotonic() - started, 1)
        # Save partial results so the UI fills in while the slower steps run.
        await _update(scan_id, tools=tools, findings=_finalize(list(findings)))

    async def sensitive():
        return scan_sensitive_files(root, files), {"files_checked": len(files)}

    async def secrets():
        found, stats = await asyncio.to_thread(run_detect_secrets, root)
        stats["version"] = await asyncio.to_thread(tool_version, "detect-secrets")
        return found, stats

    async def dependencies():
        return await scan_dependencies(root, files)

    async def code():
        found, stats = await asyncio.to_thread(run_semgrep, root, files)
        stats["version"] = await asyncio.to_thread(tool_version, "semgrep")
        return found, stats

    await step(0, "files", "Sensitive files", "Checking for committed key and credential files…", sensitive)
    await step(1, "secrets", "Secrets (detect-secrets)", "Scanning for hard-coded secrets…", secrets)
    await step(2, "dependencies", "Dependencies (OSV.dev + registries)", "Checking dependencies against OSV.dev…", dependencies)
    await step(3, "code", "Code & config (Semgrep)", "Analysing source code and configuration with Semgrep…", code)

    final = _finalize(findings)
    previous = await db.security_scans.find_one(
        {"project_id": project_id, "status": "completed", "_id": {"$ne": scan_id}}, sort=[("created_at", -1)]
    )
    if previous:
        known = {item["fingerprint"] for item in previous.get("findings", [])}
        for finding in final:
            finding["is_new"] = finding["fingerprint"] not in known
        # Keep AI explanations of findings that are still present.
        old_ai = {item["fingerprint"]: item["ai"] for item in previous.get("findings", []) if item.get("ai")}
        for finding in final:
            if finding["fingerprint"] in old_ai:
                finding["ai"] = old_ai[finding["fingerprint"]]

    await _update(scan_id, findings=final, tools=tools, phase="Writing AI explanations for the most serious issues…",
                  progress={"done": 4, "total": 5})
    ai_status = await _auto_explain(root, final)
    usable = [tool for tool in tools.values() if tool["status"] == "ok"]
    await _update(
        scan_id,
        status="completed" if usable else "failed",
        error=None if usable else "No scanner could run. See the tool details.",
        findings=final,
        tools=tools,
        ai_status=ai_status,
        phase="Done",
        progress={"done": 5, "total": 5},
        finished_at=utc_now(),
    )
    await _prune_old_scans(project_id)


def _group_repeated_config(findings: list[dict]) -> list[dict]:
    """The same config rule firing many times in one file becomes one finding."""
    grouped: dict[tuple, list[dict]] = defaultdict(list)
    result = []
    for finding in findings:
        if finding["category"] == "config":
            grouped[(finding["file_path"], finding["rule_id"])].append(finding)
        else:
            result.append(finding)
    for items in grouped.values():
        items.sort(key=lambda item: item["start_line"])
        first = dict(items[0])
        if len(items) > 1:
            first["occurrences"] = [item["start_line"] for item in items]
            first["title"] = f"{first['title']} ({len(items)} places)"
        result.append(first)
    return result


def _finalize(findings: list[dict]) -> list[dict]:
    merged = _group_repeated_config(merge_secret_findings(findings))
    seen = set()
    unique = []
    for finding in merged:
        if finding["fingerprint"] in seen:
            continue
        seen.add(finding["fingerprint"])
        unique.append(finding)
    unique.sort(key=lambda item: (
        SEVERITY_RANK[item["severity"]], item["needs_review"], item["non_production"],
        CATEGORY_ORDER.get(item["category"], 9), item["file_path"], item["start_line"],
    ))
    return unique[: settings.security_max_findings]


async def _auto_explain(root: Path, findings: list[dict]) -> dict:
    limit = settings.security_ai_explain_limit
    candidates = [
        finding for finding in findings
        if finding["severity"] in ("critical", "high") and not finding.get("ai") and finding["category"] != "sensitive_file"
    ][:limit]
    explained = 0
    for finding in candidates:
        try:
            finding["ai"] = await explain_finding(root, finding)
            finding["ai"]["generated_at"] = utc_now().isoformat()
            explained += 1
        except LLMProviderError as exc:
            return {"explained": explained, "error": str(exc)[:300]}
        await asyncio.sleep(1.5)  # stay well inside free-tier rate limits
    return {"explained": explained, "error": None}


async def _prune_old_scans(project_id: str) -> None:
    old = db.security_scans.find({"project_id": project_id}, {"_id": 1}).sort("created_at", -1).skip(KEEP_SCANS)
    ids = [doc["_id"] async for doc in old]
    if ids:
        await db.security_scans.delete_many({"_id": {"$in": ids}})


async def explain_for(project_id: str, finding_fingerprint: str) -> dict:
    scan = await latest_scan(project_id)
    if not scan:
        raise ValueError("No security scan found for this project.")
    finding = next((item for item in scan.get("findings", []) if item["fingerprint"] == finding_fingerprint), None)
    if not finding:
        raise ValueError("Finding not found in the latest scan.")
    project = await db.projects.find_one({"_id": project_id})
    ai = await explain_finding(Path(project["local_path"]), finding)
    ai["generated_at"] = utc_now().isoformat()
    await db.security_scans.update_one(
        {"_id": scan["_id"]},
        {"$set": {"findings.$[item].ai": ai}},
        array_filters=[{"item.fingerprint": finding_fingerprint}],
    )
    return ai


async def set_dismissed(project_id: str, finding_fingerprint: str, dismissed: bool, reason: str, user_id: str) -> None:
    if dismissed:
        await db.security_dismissals.update_one(
            {"project_id": project_id, "fingerprint": finding_fingerprint},
            {"$set": {"reason": reason[:300], "user_id": user_id, "at": utc_now()}},
            upsert=True,
        )
    else:
        await db.security_dismissals.delete_one({"project_id": project_id, "fingerprint": finding_fingerprint})


async def dismissals(project_id: str) -> dict[str, dict]:
    return {
        item["fingerprint"]: item
        async for item in db.security_dismissals.find({"project_id": project_id})
    }


def summarize(findings: list[dict]) -> dict:
    """Counts and an overall grade, from open findings only."""
    counts = {severity: 0 for severity in SEVERITIES}
    by_category: dict[str, int] = defaultdict(int)
    open_items = [finding for finding in findings if not finding.get("dismissed")]
    for finding in open_items:
        counts[finding["severity"]] += 1
        by_category[finding["category"]] += 1
    # The grade only counts confident findings in production code.
    production = [
        finding for finding in open_items if not finding.get("non_production") and not finding.get("needs_review")
    ]
    prod_counts = {severity: sum(1 for finding in production if finding["severity"] == severity) for severity in SEVERITIES}
    if prod_counts["critical"]:
        grade = "F"
    elif prod_counts["high"] >= 3:
        grade = "E"
    elif prod_counts["high"]:
        grade = "D"
    elif prod_counts["medium"] >= 5:
        grade = "C"
    elif prod_counts["medium"]:
        grade = "B"
    else:
        grade = "A"
    return {
        "total": len(open_items),
        "counts": counts,
        "by_category": dict(by_category),
        "dismissed": len(findings) - len(open_items),
        "new": sum(1 for finding in open_items if finding.get("is_new")),
        "grade": grade,
    }


async def recover_interrupted_scans() -> None:
    await db.security_scans.update_many(
        {"status": {"$in": list(ACTIVE_STATUSES)}},
        {"$set": {"status": "failed", "error": "The server restarted during the scan. Run it again.", "finished_at": utc_now()}},
    )


async def delete_project_scans(project_id: str) -> None:
    await db.security_scans.delete_many({"project_id": project_id})
    await db.security_dismissals.delete_many({"project_id": project_id})


def tools_status() -> dict:
    return {
        "semgrep": bool(find_tool("semgrep")),
        "detect_secrets": bool(find_tool("detect-secrets")),
        "git": bool(find_tool("git")),
    }


__all__ = [
    "ScanInProgress", "start_scan", "schedule_scan", "latest_scan", "explain_for", "set_dismissed",
    "dismissals", "summarize", "recover_interrupted_scans", "delete_project_scans", "tools_status", "lower_severity",
]
