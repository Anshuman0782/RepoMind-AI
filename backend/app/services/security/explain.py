"""AI explanations for security findings.

The model only explains a finding that a scanner already reported, using the
real code around it. Secret values are masked before anything is sent. The
model is asked for strict JSON, which is validated before it is stored.
"""

import json
import re
from pathlib import Path

from app.services.llm_provider import LLMProviderError, complete
from app.services.security.common import mask_secrets, read_lines

SYSTEM_PROMPT = """You are an application security engineer reviewing findings from automated scanners (Semgrep, detect-secrets, OSV.dev).
For each finding you get the scanner's result and the real code around it. Your job:
1. Decide, from the code shown, whether the finding is a real problem in this context. Be honest: scanners produce false positives
   (e.g. test fixtures, constants that are not secrets, input that is not user-controlled). Never invent issues the scanner did not report.
2. Explain the risk in plain language for a developer, specific to this code.
3. Describe a realistic attack or failure scenario and its impact.
4. Give concrete fix steps and, when it applies, corrected code that keeps the original behaviour.
Secret values in the code are masked with • characters; never ask for or reconstruct them.
Reply with JSON only, no markdown fences, using exactly this shape:
{"verdict": "true_positive" | "likely_false_positive" | "needs_context",
 "verdict_reason": "one or two sentences",
 "explanation": "what is wrong here and why it matters",
 "attack_scenario": "how an attacker could exploit it, or what could go wrong",
 "impact": "concrete consequences",
 "fix_steps": ["step 1", "step 2"],
 "fixed_code": "corrected code for the affected lines, or empty string",
 "severity_assessment": "agree" | "higher" | "lower",
 "severity_reason": "short reason"}"""

VERDICTS = {"true_positive", "likely_false_positive", "needs_context"}


def _code_context(root: Path, finding: dict, radius: int = 12) -> str:
    lines = read_lines(root, finding["file_path"])
    if not lines:
        return "(file not readable)"
    start = max(1, finding["start_line"] - radius)
    end = min(len(lines), finding.get("end_line", finding["start_line"]) + radius)
    numbered = "\n".join(f"{number:>5} | {lines[number - 1][:300]}" for number in range(start, end + 1))
    return mask_secrets(numbered)  # never send credential values to the model


def _finding_prompt(root: Path, finding: dict) -> str:
    package = finding.get("package") or {}
    parts = [
        f"Scanner: {finding['tool']} | Rule: {finding['rule_id']}",
        f"Category: {finding['category']} | Scanner severity: {finding['severity']}",
        f"Title: {finding['title']}",
        f"Scanner message: {finding['message']}",
        f"CWE: {', '.join(finding.get('cwe') or []) or 'n/a'}",
        f"Location: {finding['file_path']} line {finding['start_line']}",
    ]
    if finding.get("non_production"):
        parts.append("Note: this file looks like test, example or documentation code.")
    if package.get("advisories"):
        parts.append(
            f"Package: {package['name']} {package.get('version')} ({package['ecosystem']}), "
            f"{'direct' if package.get('direct') else 'transitive'} dependency, upgrade candidate: {package.get('upgrade_to') or 'none'}"
        )
        for advisory in package["advisories"][:5]:
            parts.append(f"- {advisory['id']} {' '.join(advisory['cves'])} [{advisory['severity']}] {advisory['summary']}")
    parts.append(f"Code (from {finding['file_path']}):\n{_code_context(root, finding)}")
    return "\n".join(parts)


def _parse(text: str) -> dict:
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)
    match = re.search(r"\{.*\}", text, re.S)
    if not match:
        raise ValueError("The model did not return JSON.")
    data = json.loads(match.group(0))
    result = {
        "verdict": data.get("verdict") if data.get("verdict") in VERDICTS else "needs_context",
        "verdict_reason": str(data.get("verdict_reason", ""))[:600],
        "explanation": str(data.get("explanation", ""))[:2000],
        "attack_scenario": str(data.get("attack_scenario", ""))[:1500],
        "impact": str(data.get("impact", ""))[:1200],
        "fix_steps": [str(step)[:600] for step in (data.get("fix_steps") or []) if str(step).strip()][:8],
        "fixed_code": str(data.get("fixed_code", ""))[:4000],
        "severity_assessment": data.get("severity_assessment") if data.get("severity_assessment") in ("agree", "higher", "lower") else "agree",
        "severity_reason": str(data.get("severity_reason", ""))[:400],
    }
    if not result["explanation"]:
        raise ValueError("The model returned an empty explanation.")
    return result


async def explain_finding(root: Path, finding: dict) -> dict:
    prompt = _finding_prompt(root, finding)
    last_error: Exception | None = None
    for _ in range(2):
        try:
            return _parse(await complete(SYSTEM_PROMPT, prompt, max_tokens=1800))
        except (ValueError, json.JSONDecodeError) as exc:
            last_error = exc
        except LLMProviderError:
            raise
    raise LLMProviderError(f"Could not get a valid explanation from the AI model ({last_error}).")
