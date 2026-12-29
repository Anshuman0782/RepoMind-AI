import hashlib
import re
from pathlib import Path

SEVERITIES = ["critical", "high", "medium", "low", "info"]
SEVERITY_RANK = {name: index for index, name in enumerate(SEVERITIES)}

CATEGORY_LABELS = {
    "code": "Code vulnerability",
    "secret": "Exposed secret",
    "dependency": "Vulnerable dependency",
    "supply_chain": "Supply-chain risk",
    "config": "Misconfiguration",
    "sensitive_file": "Sensitive file",
}

_TEST_PATH = re.compile(
    r"(^|/)(tests?|__tests__|spec|specs|testing|fixtures?|mocks?|__mocks__|examples?|samples?|demo|docs?|"
    r"docs_src|benchmarks?)(/|$)|(^|/)(test_[^/]*|[^/]*_test\.[a-z]+|[^/]*\.(test|spec)\.[a-z]+|conftest\.py)$",
    re.IGNORECASE,
)


def is_non_production_path(path: str) -> bool:
    """Tests, examples and docs: findings there matter less (but are still shown)."""
    return bool(_TEST_PATH.search(path.replace("\\", "/")))


def lower_severity(severity: str, steps: int = 1) -> str:
    index = min(SEVERITY_RANK.get(severity, 2) + steps, SEVERITY_RANK["info"])
    return SEVERITIES[index]


def max_severity(values: list[str]) -> str:
    return min(values, key=lambda value: SEVERITY_RANK.get(value, 9)) if values else "info"


# --- secret masking -------------------------------------------------------

_QUOTED = re.compile(r"""(["'`])([^"'`\s]{6,})\1""")
_SECRET_NAME = re.compile(r"key|secret|token|passw(?:or)?d|pwd|auth|credential|bearer|private", re.IGNORECASE)
_TOKEN_PREFIX = re.compile(r"^(sk_|pk_live|rk_|ghp_|gho_|ghs_|github_pat_|glpat-|xox[abpr]-|AKIA|ASIA|AIza|eyJ|SG\.|npm_|pypi-)")
_ASSIGNED = re.compile(r"""((?:[A-Za-z0-9_.-]*(?:key|secret|token|passw(?:or)?d|pwd|auth|credential|api)[A-Za-z0-9_.-]*)\s*[:=]\s*)([^\s"'`,;]{6,})""", re.IGNORECASE)
_URL_CREDENTIALS = re.compile(r"(://[^:/\s@]+:)([^@\s]{3,})(@)")
_LONG_TOKEN = re.compile(r"\b([A-Za-z0-9_\-+/=]{24,})\b")
_PRIVATE_KEY_BODY = re.compile(r"^[A-Za-z0-9+/=]{40,}$")


def mask_value(value: str) -> str:
    if len(value) <= 8:
        return "•" * len(value)
    return f"{value[:4]}{'•' * min(12, len(value) - 6)}{value[-2:]}"


_LABEL_WORDS = {"key", "secret", "token", "password", "passwd", "pwd", "auth", "credential", "credentials",
                "bearer", "private", "api", "apikey", "access", "client", "id", "authorization", "jwt", "session"}
_AUTH_HEADER = re.compile(r"\b(Bearer|Basic|Token)\s+([A-Za-z0-9._~+/=-]{8,})")


def _is_label(value: str) -> bool:
    """'SECRET_KEY', 'api-token', 'authToken' name a credential; they are not one."""
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.-]*", value):
        return False
    parts = [part.lower() for part in re.split(r"[_.\-]+|(?<=[a-z])(?=[A-Z])", value) if part]
    return any(part in _LABEL_WORDS for part in parts)


def _looks_like_code(value: str) -> bool:
    """settings.secret_key, os.environ["X"], process.env.TOKEN, ${VAR}: references, not values."""
    return bool(re.match(r"[A-Za-z_$][\w$]*(\.[\w$]+)+", value) or re.search(r"[(\[{]", value) or value.startswith("$"))


def _looks_secret(value: str, secret_line: bool) -> bool:
    """Quoted strings are masked only when they plausibly hold a credential,
    so ordinary strings (file names, routes, SQL) stay readable."""
    if "•" in value or value.startswith(("http://", "https://", "/", "./")) and "@" not in value:
        return False
    if _TOKEN_PREFIX.match(value):
        return True
    has_letters = any(ch.isalpha() for ch in value)
    has_digits = any(ch.isdigit() for ch in value)
    if secret_line and len(value) >= 6:
        # On a line about a credential, mask the value but not labels such as "SECRET_KEY" or "api_token".
        return not _is_label(value)
    return len(value) >= 20 and has_letters and has_digits and not re.search(r"[.]\w{2,4}$", value)


def mask_secrets(text: str) -> str:
    """Hide credential values but keep enough shape to recognise them."""
    lines = []
    for line in text.splitlines():
        if _PRIVATE_KEY_BODY.match(line.strip()):
            lines.append("•" * 16)
            continue
        line = _AUTH_HEADER.sub(lambda m: f"{m.group(1)} {mask_value(m.group(2))}", line)
        line = _URL_CREDENTIALS.sub(lambda m: m.group(1) + mask_value(m.group(2)) + m.group(3), line)
        line = _ASSIGNED.sub(lambda m: m.group(0) if _looks_like_code(m.group(2)) else m.group(1) + mask_value(m.group(2)), line)
        secret_line = bool(_SECRET_NAME.search(line))
        line = _QUOTED.sub(
            lambda m: m.group(1) + mask_value(m.group(2)) + m.group(1)
            if _looks_secret(m.group(2), secret_line) else m.group(0),
            line,
        )
        line = _LONG_TOKEN.sub(
            lambda m: mask_value(m.group(1)) if _looks_secret(m.group(1), False) else m.group(1), line
        )
        lines.append(line)
    return "\n".join(lines)


# --- code context -----------------------------------------------------------

def read_lines(root: Path, relative: str) -> list[str]:
    try:
        return (root / relative).read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return []


def snippet(lines: list[str], start: int, end: int | None = None, context: int = 2, max_chars: int = 900) -> dict:
    """Code around a finding (1-based line numbers)."""
    end = end or start
    first = max(1, start - context)
    last = min(len(lines), max(end, start) + context)
    if end - start > 12:  # very long matches: show the head only
        last = min(len(lines), start + 12)
    text = "\n".join(line[:240] for line in lines[first - 1 : last])
    return {"start_line": first, "text": text[:max_chars]}


def line_text(lines: list[str], line: int) -> str:
    return lines[line - 1].strip() if 0 < line <= len(lines) else ""


def fingerprint(*parts: str) -> str:
    """Stable id for a finding: ignores line numbers so moving code keeps it."""
    normalized = "|".join(re.sub(r"\s+", " ", part or "").strip().lower() for part in parts)
    return hashlib.sha1(normalized.encode("utf-8")).hexdigest()[:16]


def clean_cwe(values) -> list[str]:
    if isinstance(values, str):
        values = [values]
    result = []
    for value in values or []:
        match = re.match(r"(CWE-\d+)\s*:?\s*(.*)", str(value))
        if match:
            result.append(f"{match.group(1)}: {match.group(2)}".strip(": ") if match.group(2) else match.group(1))
    return result


def cwe_ids(values: list[str]) -> list[str]:
    return [value.split(":")[0] for value in values]
