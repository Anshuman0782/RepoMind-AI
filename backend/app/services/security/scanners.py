"""Code, secret and sensitive-file scanners (Semgrep, detect-secrets, file checks)."""

import json
import re
import tempfile
from collections import defaultdict
from pathlib import Path

from app.core.config import settings
from app.services.file_scanner import is_ignored_dir
from app.services.security.common import (
    SEVERITY_RANK,
    clean_cwe,
    fingerprint,
    is_non_production_path,
    line_text,
    lower_severity,
    mask_secrets,
    max_severity,
    read_lines,
    snippet,
)
from app.services.security.guidance import guidance_for
from app.services.security.semgrep_rules import detect_languages, write_rules_for
from app.services.security.tools import ToolError, find_tool, run_tool

SEMGREP_EXCLUDES = [
    "node_modules", "vendor", "dist", "build", "out", ".next", ".nuxt", "coverage", ".venv", "venv",
    "site-packages", "__pycache__", "*.min.js", "*.bundle.js", "*.map", "*.lock", "package-lock.json",
]
LOCKFILE_PATTERN = r"(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|uv\.lock|Pipfile\.lock|Cargo\.lock|go\.sum|composer\.lock|Gemfile\.lock|\.min\.js|\.map|\.svg)$"


def tracked_files(root: Path) -> list[str]:
    """Files that are part of the project (git-tracked; falls back to a walk)."""
    git = find_tool("git")
    if git and (root / ".git").exists():
        try:
            result = run_tool([git, "-c", "core.quotepath=off", "ls-files", "-z"], cwd=root, timeout=120)
            if result.returncode == 0:
                return [path.replace("\\", "/") for path in result.stdout.split("\0") if path]
        except ToolError:
            pass
    files = []
    for path in root.rglob("*"):
        relative = path.relative_to(root).as_posix()
        if path.is_file() and not any(is_ignored_dir(part) for part in relative.split("/")[:-1]):
            files.append(relative)
    return files


def _humanize(rule_id: str) -> str:
    name = rule_id.rsplit(".", 1)[-1].replace("-", " ").replace("_", " ").strip()
    replacements = {"sql": "SQL", "xss": "XSS", "jwt": "JWT", "csrf": "CSRF", "ssrf": "SSRF", "xxe": "XXE",
                    "tls": "TLS", "ssl": "SSL", "md5": "MD5", "sha1": "SHA1", "api": "API", "aws": "AWS",
                    "html": "HTML", "url": "URL", "os": "OS", "gha": "GitHub Actions", "cors": "CORS"}
    words = [replacements.get(word.lower(), word) for word in name.split()]
    return (" ".join(words)[:1].upper() + " ".join(words)[1:]) if words else rule_id


def _title_from_cwe(cwes: list[str]) -> str | None:
    for cwe in cwes:
        match = re.search(r"\('([^']+)'\)", cwe)
        if match:
            return match.group(1)
    return None


# --- Semgrep -----------------------------------------------------------------

# Vulnerability families, matched against rule ids and CWE text. Several rules
# often flag the same bug on one line (and registry CWE tags are not always
# accurate), so findings are grouped per (file, line, family).
FAMILIES = [
    (re.compile(r"sql|CWE-89\b", re.I), "sql-injection", "SQL injection", "CWE-89: Improper Neutralization of Special Elements used in an SQL Command ('SQL Injection')"),
    (re.compile(r"xss|raw-html|direct-response|html-format|innerhtml|dangerouslysetinnerhtml|CWE-79\b", re.I), "xss", "Cross-site scripting (XSS)", "CWE-79: Improper Neutralization of Input During Web Page Generation ('Cross-site Scripting')"),
    (re.compile(r"subprocess|command-injection|os-system|shell-injection|child-process|spawn|exec-detected|dangerous-system|CWE-78\b", re.I), "command-injection", "OS command injection", "CWE-78: Improper Neutralization of Special Elements used in an OS Command ('OS Command Injection')"),
    (re.compile(r"\beval\b|eval-|code-string|function-constructor|exec-use|code-injection|CWE-9[45]\b", re.I), "code-injection", "Code injection (eval)", "CWE-95: Improper Neutralization of Directives in Dynamically Evaluated Code ('Eval Injection')"),
    (re.compile(r"pickle|deserializ|yaml-load|marshal|CWE-502\b", re.I), "deserialization", "Insecure deserialization", "CWE-502: Deserialization of Untrusted Data"),
    (re.compile(r"ssrf|CWE-918\b", re.I), "ssrf", "Server-side request forgery (SSRF)", "CWE-918: Server-Side Request Forgery (SSRF)"),
    (re.compile(r"path-traversal|directory-traversal|CWE-22\b", re.I), "path-traversal", "Path traversal", "CWE-22: Improper Limitation of a Pathname to a Restricted Directory ('Path Traversal')"),
    (re.compile(r"cert-validation|verify-false|disabled-cert|reject-?unauthorized|insecure-tls|ssl-verify|CWE-295\b", re.I), "tls", "TLS certificate validation disabled", "CWE-295: Improper Certificate Validation"),
    (re.compile(r"open-redirect|CWE-601\b", re.I), "open-redirect", "Open redirect", "CWE-601: URL Redirection to Untrusted Site ('Open Redirect')"),
    (re.compile(r"xxe|CWE-611\b", re.I), "xxe", "XML external entity (XXE)", "CWE-611: Improper Restriction of XML External Entity Reference"),
]


def _family(rule_id: str, cwes: list[str]):
    text = " ".join([rule_id, *cwes])
    for pattern, key, title, cwe in FAMILIES:
        if pattern.search(text):
            return key, title, cwe
    return None

def _original_rule_id(check_id: str, rule_ids: set[str]) -> str:
    parts = check_id.split(".")
    for start in range(len(parts)):
        candidate = ".".join(parts[start:])
        if candidate in rule_ids:
            return candidate
    return check_id


def _semgrep_category(rule_id: str, metadata: dict) -> str:
    technology = [str(item).lower() for item in metadata.get("technology") or []]
    if "secrets" in rule_id or "secrets" in technology:
        return "secret"
    if rule_id.split(".")[0] in {"dockerfile", "yaml", "terraform", "hcl", "generic"} or any(
        item in technology for item in ("dockerfile", "docker", "kubernetes", "terraform", "github-actions", "nginx")
    ):
        return "config"
    return "code"


def _semgrep_severity(rule_id: str, extra: dict, metadata: dict) -> tuple[str, bool]:
    """Semgrep severity, adjusted with the rule's own impact/likelihood/confidence
    metadata. A dataflow trace (user input proven to reach the sink) counts as
    strong evidence, so the finding is not downgraded."""
    base = {"ERROR": "high", "WARNING": "medium", "INFO": "low"}.get(str(extra.get("severity", "")).upper(), "medium")
    impact = str(metadata.get("impact", "")).upper()
    likelihood = str(metadata.get("likelihood", "")).upper()
    confidence = str(metadata.get("confidence", "")).upper()
    subcategory = [str(item).lower() for item in metadata.get("subcategory") or []]
    has_trace = bool(extra.get("dataflow_trace"))
    if ".secrets." in rule_id and ".detected-" in rule_id and "bcrypt" not in rule_id:
        # Provider-specific credential patterns (Stripe, AWS, Slack, ...): reliable.
        return "high", False
    needs_review = ("audit" in subcategory and "vuln" not in subcategory) or confidence == "LOW"
    if rule_id.endswith("mutable-action-tag"):
        # Hardening advice (pin actions to a commit SHA), not an exploitable flaw by itself.
        return "low", False
    if has_trace:
        needs_review = False
    if base == "high" and impact == "HIGH" and (likelihood == "HIGH" or has_trace) and confidence != "LOW":
        base = "critical"
    if needs_review:
        base = lower_severity(base)
    return base, needs_review


def run_semgrep(root: Path, files: list[str]) -> tuple[list[dict], dict]:
    semgrep = find_tool("semgrep")
    if not semgrep:
        raise ToolError("Semgrep is not installed. Run: uv tool install semgrep")
    languages = detect_languages(files)
    with tempfile.TemporaryDirectory(prefix="repomind-semgrep-") as tmp:
        config_path, rule_ids = write_rules_for(languages, Path(tmp) / "rules.yml")
        output_path = Path(tmp) / "out.json"
        args = [
            semgrep, "scan", "--metrics=off", "--disable-version-check", "--json", "--quiet",
            "--timeout", "10", "--timeout-threshold", "3", "--max-target-bytes", "1000000",
            "--dataflow-traces", "--config", str(config_path), "-o", str(output_path),
        ]
        if settings.security_semgrep_jobs:
            args += ["--jobs", str(settings.security_semgrep_jobs)]
        for pattern in SEMGREP_EXCLUDES:
            args += ["--exclude", pattern]
        args.append(".")
        result = run_tool(args, cwd=root, timeout=settings.security_semgrep_timeout_seconds)
        if not output_path.exists():
            detail = (result.stderr or result.stdout or "no output").strip().splitlines()[-1:]
            raise ToolError(f"Semgrep failed: {' '.join(detail)[:300]}")
        data = json.loads(output_path.read_text(encoding="utf-8", errors="replace"))

    findings = _semgrep_findings(root, data.get("results", []), rule_ids)
    errors = [
        str(error.get("message", ""))[:200] for error in data.get("errors", [])
        if str(error.get("level", "")).lower() == "error"
    ]
    stats = {
        "rules": len(rule_ids),
        "languages": sorted(languages),
        "files_scanned": len((data.get("paths") or {}).get("scanned", [])),
        "errors": len(errors),
    }
    return findings, stats


def _semgrep_findings(root: Path, results: list[dict], rule_ids: set[str]) -> list[dict]:
    groups: dict[tuple, list[dict]] = defaultdict(list)
    lines_cache: dict[str, list[str]] = {}
    for result in results:
        extra = result.get("extra") or {}
        metadata = extra.get("metadata") or {}
        rule_id = _original_rule_id(result.get("check_id", ""), rule_ids)
        path = str(result.get("path", "")).replace("\\", "/").removeprefix("./")
        start = int((result.get("start") or {}).get("line") or 1)
        end = int((result.get("end") or {}).get("line") or start)
        cwes = clean_cwe(metadata.get("cwe"))
        severity, needs_review = _semgrep_severity(rule_id, extra, metadata)
        category = _semgrep_category(rule_id, metadata)
        family = _family(rule_id, cwes) if category == "code" else None
        key = (path, start, family[0] if family else (cwes[0].split(":")[0] if cwes else rule_id))
        groups[key].append({
            "family": family,
            "rule_id": rule_id, "path": path, "start": start, "end": end, "cwes": cwes,
            "severity": severity, "needs_review": needs_review, "category": category,
            "message": str(extra.get("message", "")).strip(), "metadata": metadata,
            "fix": extra.get("fix"),
        })

    findings = []
    for (path, start, _), items in groups.items():
        items.sort(key=lambda item: (SEVERITY_RANK[item["severity"]], item["needs_review"]))
        primary = items[0]
        lines = lines_cache.setdefault(path, read_lines(root, path))
        category = primary["category"]
        severity = primary["severity"]
        non_production = is_non_production_path(path)
        if non_production:
            severity = lower_severity(severity)
        code = snippet(lines, start, primary["end"])
        if category == "secret":
            code["text"] = mask_secrets(code["text"])
        references = []
        for item in items:
            for reference in item["metadata"].get("references") or []:
                if reference not in references:
                    references.append(reference)
            source = item["metadata"].get("source")
            if source and source not in references:
                references.append(source)
        owasp = sorted({str(value) for item in items for value in item["metadata"].get("owasp") or []})
        family = primary["family"]
        cwes = list(primary["cwes"])
        if family and family[2] not in cwes:
            cwes.insert(0, family[2])
        title = (family[1] if family else _title_from_cwe(primary["cwes"])) if category == "code" else None
        findings.append({
            "fingerprint": fingerprint("semgrep", family[0] if family else primary["rule_id"], path, line_text(lines, start)),
            "category": category,
            "severity": severity,
            "title": title or _humanize(primary["rule_id"]),
            "message": primary["message"],
            "tool": "Semgrep",
            "rule_id": primary["rule_id"],
            "related_rules": [item["rule_id"] for item in items[1:]],
            "file_path": path,
            "start_line": start,
            "end_line": primary["end"],
            "snippet": code,
            "cwe": cwes,
            "owasp": owasp,
            "references": references[:6],
            "confidence": str(primary["metadata"].get("confidence", "medium")).lower(),
            "needs_review": primary["needs_review"],
            "non_production": non_production,
            "autofix": primary["fix"] if isinstance(primary["fix"], str) and category != "secret" else None,
            "guidance": guidance_for(category, cwes),
        })
    return findings


# --- detect-secrets ------------------------------------------------------------

GENERIC_SECRET_TYPES = {"Secret Keyword", "JSON Web Token", "Hex High Entropy String", "Base64 High Entropy String"}
HIGH_SECRET_TYPES = {"Basic Auth Credentials"}


def run_detect_secrets(root: Path) -> tuple[list[dict], dict]:
    tool = find_tool("detect-secrets")
    if not tool:
        raise ToolError("detect-secrets is not installed. Run: uv tool install detect-secrets")
    args = [
        tool, "scan",
        "--disable-plugin", "HexHighEntropyString",
        "--disable-plugin", "Base64HighEntropyString",
        "--exclude-files", LOCKFILE_PATTERN,
        ".",
    ]
    result = run_tool(args, cwd=root, timeout=900)
    if result.returncode != 0 or not result.stdout.strip().startswith("{"):
        raise ToolError(f"detect-secrets failed: {(result.stderr or result.stdout).strip()[:300]}")
    data = json.loads(result.stdout)
    findings = []
    for path, items in (data.get("results") or {}).items():
        path = path.replace("\\", "/")
        lines = read_lines(root, path)
        for item in items:
            line = int(item.get("line_number") or 1)
            kind = item.get("type", "Secret")
            if kind in GENERIC_SECRET_TYPES:
                severity = "medium"
            elif kind in HIGH_SECRET_TYPES:
                severity = "high"
            else:
                severity = "critical"
            non_production = is_non_production_path(path)
            if non_production:
                severity = lower_severity(severity)
            findings.append({
                "fingerprint": fingerprint("secret", path, line_text(lines, line)),
                "category": "secret",
                "severity": severity,
                "title": f"Hard-coded secret: {kind}",
                "message": f"detect-secrets found a {kind} in this file. Secrets committed to source code can be read by anyone with access to the repository or its history.",
                "tool": "detect-secrets",
                "rule_id": kind,
                "related_rules": [],
                "file_path": path,
                "start_line": line,
                "end_line": line,
                "snippet": {**snippet(lines, line, context=1), "text": mask_secrets(snippet(lines, line, context=1)["text"])},
                "cwe": ["CWE-798: Use of Hard-coded Credentials"],
                "owasp": ["A07:2021 - Identification and Authentication Failures"],
                "references": ["https://cwe.mitre.org/data/definitions/798.html"],
                "confidence": "medium" if kind in GENERIC_SECRET_TYPES else "high",
                "needs_review": kind in GENERIC_SECRET_TYPES,
                "non_production": non_production,
                "autofix": None,
                "guidance": guidance_for("secret", ["CWE-798"]),
            })
    return findings, {"files_with_secrets": len(data.get("results") or {})}


def merge_secret_findings(findings: list[dict]) -> list[dict]:
    """Semgrep and detect-secrets often report the same secret: keep one per line,
    preferring a specific detector over a generic keyword match."""
    by_line: dict[tuple, list[dict]] = defaultdict(list)
    others = []
    for finding in findings:
        if finding["category"] == "secret":
            by_line[(finding["file_path"], finding["start_line"])].append(finding)
        else:
            others.append(finding)
    merged = []
    for items in by_line.values():
        items.sort(key=lambda item: (item["needs_review"], SEVERITY_RANK[item["severity"]]))
        best = dict(items[0])
        best["severity"] = max_severity([item["severity"] for item in items])
        tools = sorted({item["tool"] for item in items})
        best["tool"] = " + ".join(tools)
        best["related_rules"] = [item["rule_id"] for item in items[1:]]
        best["confidence"] = "high" if len(tools) > 1 else best["confidence"]
        merged.append(best)
    return others + merged


# --- sensitive files ------------------------------------------------------------

SAFE_ENV_SUFFIXES = (".example", ".sample", ".template", ".dist", ".defaults", ".test.example")
SENSITIVE_FILES = [
    (re.compile(r"(^|/)\.env(\.[\w.-]+)?$", re.I), "Environment file committed", "high",
     "Environment files usually hold database passwords and API keys."),
    (re.compile(r"(^|/)(id_rsa|id_dsa|id_ecdsa|id_ed25519)$", re.I), "SSH private key committed", "critical",
     "A private SSH key gives access to every server or service that trusts it."),
    (re.compile(r"\.(pem|key|ppk)$", re.I), "Private key or certificate file committed", "high",
     "Key files may contain private keys that allow impersonation or decryption."),
    (re.compile(r"\.(p12|pfx|jks|keystore)$", re.I), "Keystore committed", "high",
     "Keystores contain private keys and certificates."),
    (re.compile(r"(^|/)(credentials\.json|service[-_]?account[\w.-]*\.json|client_secret[\w.-]*\.json)$", re.I),
     "Cloud credentials file committed", "critical", "Cloud service-account files grant API access to your cloud project."),
    (re.compile(r"(^|/)\.(htpasswd|netrc|pgpass)$", re.I), "Credentials file committed", "high",
     "This file stores usernames and passwords."),
    (re.compile(r"(^|/)\.(npmrc|pypirc)$", re.I), "Package registry config committed", "medium",
     "Registry config files often contain publish tokens."),
    (re.compile(r"\.(sqlite3?|db)$", re.I), "Database file committed", "medium",
     "Database files can contain user records, password hashes or other private data."),
    (re.compile(r"(^|/)terraform\.tfstate(\.backup)?$", re.I), "Terraform state committed", "high",
     "Terraform state stores resource secrets in plain text."),
]
TOKEN_HINT = re.compile(r"(_authToken|_auth|password|token)\s*[=:]", re.I)


def scan_sensitive_files(root: Path, files: list[str]) -> list[dict]:
    findings = []
    for path in files:
        lowered = path.lower()
        if lowered.endswith(SAFE_ENV_SUFFIXES) or any(is_ignored_dir(part) for part in path.split("/")[:-1]):
            continue
        for pattern, title, severity, why in SENSITIVE_FILES:
            if not pattern.search(path):
                continue
            if lowered.endswith((".npmrc", ".pypirc")):
                text = "\n".join(read_lines(root, path))
                if not TOKEN_HINT.search(text):
                    break
            if pattern.pattern.startswith(r"\.(pem") and "public" in lowered:
                break
            non_production = is_non_production_path(path)
            findings.append({
                "fingerprint": fingerprint("file", path),
                "category": "sensitive_file",
                "severity": lower_severity(severity) if non_production else severity,
                "title": title,
                "message": f"{path} is tracked in the repository. {why}",
                "tool": "File check",
                "rule_id": title,
                "related_rules": [],
                "file_path": path,
                "start_line": 1,
                "end_line": 1,
                "snippet": None,
                "cwe": ["CWE-538: Insertion of Sensitive Information into Externally-Accessible File or Directory"],
                "owasp": ["A05:2021 - Security Misconfiguration"],
                "references": ["https://cwe.mitre.org/data/definitions/538.html"],
                "confidence": "high",
                "needs_review": severity == "medium",
                "non_production": non_production,
                "autofix": None,
                "guidance": guidance_for("sensitive_file", []),
            })
            break
    return findings
