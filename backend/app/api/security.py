from fastapi import APIRouter, Body, Depends, HTTPException

from app.core.security import get_current_user
from app.core.database import db
from app.services.llm_provider import LLMProviderError
from app.services.security.service import (
    ScanInProgress,
    dismissals,
    explain_for,
    latest_scan,
    set_dismissed,
    start_scan,
    summarize,
    tools_status,
)

router = APIRouter()


async def _owned_project(project_id: str, user: dict) -> dict:
    project = await db.projects.find_one({"_id": project_id, "user_id": user["_id"]})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


def _iso(value):
    return value.isoformat() if hasattr(value, "isoformat") else value


async def _scan_response(project_id: str, scan: dict | None) -> dict:
    if not scan:
        return {"status": "none", "tools_installed": tools_status()}
    dismissed = await dismissals(project_id)
    findings = []
    for finding in scan.get("findings", []):
        item = dict(finding)
        info = dismissed.get(item["fingerprint"])
        item["dismissed"] = bool(info)
        item["dismiss_reason"] = info.get("reason") if info else None
        findings.append(item)
    return {
        "id": scan["_id"],
        "status": scan["status"],
        "trigger": scan.get("trigger"),
        "phase": scan.get("phase"),
        "progress": scan.get("progress"),
        "error": scan.get("error"),
        "commit": scan.get("commit"),
        "file_count": scan.get("file_count"),
        "created_at": _iso(scan.get("created_at")),
        "started_at": _iso(scan.get("started_at")),
        "finished_at": _iso(scan.get("finished_at")),
        "tools": scan.get("tools", {}),
        "ai_status": scan.get("ai_status"),
        "summary": summarize(findings),
        "findings": findings,
        "tools_installed": tools_status(),
    }


@router.get("/{project_id}/security")
async def get_security_report(project_id: str, current_user: dict = Depends(get_current_user)) -> dict:
    await _owned_project(project_id, current_user)
    return await _scan_response(project_id, await latest_scan(project_id))


@router.post("/{project_id}/security/scan")
async def run_security_scan(project_id: str, current_user: dict = Depends(get_current_user)) -> dict:
    project = await _owned_project(project_id, current_user)
    if project.get("status") == "importing":
        raise HTTPException(status_code=409, detail="Wait until the project has finished importing.")
    try:
        scan = await start_scan(project_id, trigger="manual")
    except ScanInProgress as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return await _scan_response(project_id, scan)


@router.post("/{project_id}/security/findings/{fingerprint}/explain")
async def explain_security_finding(
    project_id: str, fingerprint: str, current_user: dict = Depends(get_current_user)
) -> dict:
    await _owned_project(project_id, current_user)
    try:
        return await explain_for(project_id, fingerprint)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except LLMProviderError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/{project_id}/security/findings/{fingerprint}/dismiss")
async def dismiss_security_finding(
    project_id: str,
    fingerprint: str,
    payload: dict = Body(default_factory=dict),
    current_user: dict = Depends(get_current_user),
) -> dict:
    await _owned_project(project_id, current_user)
    dismissed = bool(payload.get("dismissed", True))
    await set_dismissed(project_id, fingerprint, dismissed, str(payload.get("reason") or ""), current_user["_id"])
    return {"fingerprint": fingerprint, "dismissed": dismissed}
