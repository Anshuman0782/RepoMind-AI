"""Download, cache and select Semgrep registry rules.

Rule packs come from the public Semgrep registry (https://semgrep.dev/r).
Semgrep-maintained rules use the Semgrep Rules License v1.0, which allows
use for scanning your own / your organisation's code (not reselling the
rules in a competing product).
"""

import json
import logging
import os
import time
from pathlib import Path

import httpx
import yaml

from app.core.config import settings

logger = logging.getLogger("uvicorn.error")

REGISTRY_URL = "https://semgrep.dev/c/{pack}"
INDEX_FILE = "rules-index.json"

# File extension / name -> Semgrep language names used in rule "languages".
EXTENSION_LANGUAGES = {
    ".py": {"python"}, ".pyi": {"python"},
    ".js": {"javascript", "js"}, ".jsx": {"javascript", "js"}, ".mjs": {"javascript", "js"}, ".cjs": {"javascript", "js"},
    ".ts": {"typescript", "ts", "javascript", "js"}, ".tsx": {"typescript", "ts", "javascript", "js"},
    ".vue": {"javascript", "js", "html"}, ".svelte": {"javascript", "js", "html"},
    ".java": {"java"}, ".kt": {"kotlin"}, ".kts": {"kotlin"}, ".scala": {"scala"},
    ".go": {"go", "golang"}, ".rb": {"ruby"}, ".erb": {"ruby", "html"}, ".php": {"php"},
    ".cs": {"csharp", "c#"}, ".rs": {"rust"}, ".swift": {"swift"},
    ".c": {"c"}, ".h": {"c", "cpp"}, ".cpp": {"cpp", "c++"}, ".cc": {"cpp", "c++"}, ".hpp": {"cpp", "c++"},
    ".sh": {"bash", "sh"}, ".bash": {"bash", "sh"},
    ".yml": {"yaml"}, ".yaml": {"yaml"}, ".json": {"json"},
    ".tf": {"hcl", "terraform"}, ".hcl": {"hcl", "terraform"},
    ".html": {"html"}, ".htm": {"html"}, ".sol": {"solidity"}, ".ex": {"elixir"}, ".exs": {"elixir"},
    ".lua": {"lua"}, ".clj": {"clojure"}, ".dart": {"dart"}, ".xml": {"xml"},
}
ALWAYS_LANGUAGES = {"generic", "regex", "none"}


class RulesUnavailable(Exception):
    pass


def _rules_dir() -> Path:
    path = settings.security_rules_dir
    path.mkdir(parents=True, exist_ok=True)
    return path


def _packs() -> list[str]:
    return [pack.strip() for pack in settings.security_semgrep_packs.split(",") if pack.strip()]


def _download_pack(pack: str) -> list[dict]:
    response = httpx.get(REGISTRY_URL.format(pack=pack), timeout=120, follow_redirects=True)
    response.raise_for_status()
    loader = getattr(yaml, "CSafeLoader", yaml.SafeLoader)
    data = yaml.load(response.text, Loader=loader) or {}
    rules = data.get("rules") or []
    if not rules:
        raise RulesUnavailable(f"Semgrep pack {pack} returned no rules.")
    return rules


def _is_security_rule(rule: dict) -> bool:
    category = (rule.get("metadata") or {}).get("category")
    return category in (None, "security")


def refresh_rules(force: bool = False) -> dict:
    """Make sure a fresh rules index exists; returns it. Uses the cached copy
    when the registry cannot be reached."""
    index_path = _rules_dir() / INDEX_FILE
    max_age = settings.security_rules_max_age_days * 86400
    if index_path.exists() and not force:
        age = time.time() - index_path.stat().st_mtime
        cached = json.loads(index_path.read_text(encoding="utf-8"))
        if age < max_age and cached.get("packs") == _packs():
            return cached
    else:
        cached = None

    try:
        rules_by_id: dict[str, dict] = {}
        for pack in _packs():
            for rule in _download_pack(pack):
                if rule.get("id") and _is_security_rule(rule):
                    rules_by_id.setdefault(rule["id"], rule)
        index = {"packs": _packs(), "downloaded_at": time.time(), "rules": list(rules_by_id.values())}
        tmp_path = index_path.with_suffix(".tmp")
        tmp_path.write_text(json.dumps(index), encoding="utf-8")
        os.replace(tmp_path, index_path)
        logger.info("Security: cached %d Semgrep rules from %s", len(rules_by_id), ", ".join(_packs()))
        return index
    except Exception as exc:
        if cached:
            logger.warning("Security: could not refresh Semgrep rules (%s); using cached rules", exc)
            return cached
        raise RulesUnavailable(
            f"Could not download Semgrep rules from semgrep.dev ({exc}). Check the internet connection."
        ) from exc


def detect_languages(files: list[str]) -> set[str]:
    languages: set[str] = set()
    for path in files:
        name = path.rsplit("/", 1)[-1]
        lowered = name.lower()
        if lowered.startswith("dockerfile") or lowered.endswith(".dockerfile") or lowered.startswith("containerfile"):
            languages.add("dockerfile")
        suffix = "." + lowered.rsplit(".", 1)[-1] if "." in lowered else ""
        languages |= EXTENSION_LANGUAGES.get(suffix, set())
    return languages


def write_rules_for(languages: set[str], destination: Path) -> tuple[Path, set[str]]:
    """Write the subset of cached rules relevant to these languages.
    Returns the config path and the set of rule ids it contains."""
    index = refresh_rules()
    wanted = languages | ALWAYS_LANGUAGES
    selected = [
        rule for rule in index["rules"]
        if {str(lang).lower() for lang in rule.get("languages", [])} & wanted
    ]
    destination.write_text(json.dumps({"rules": selected}), encoding="utf-8")  # JSON is valid YAML
    return destination, {rule["id"] for rule in selected}
