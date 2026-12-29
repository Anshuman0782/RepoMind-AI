"""Dependency analysis: known vulnerabilities (OSV.dev) and supply-chain checks.

Versions come from lockfiles where possible (exact versions of everything that
gets installed, including transitive packages), falling back to exact pins in
manifests. Unpinned ranges are reported as such instead of guessed.
"""

import asyncio
import json
import re
import tomllib
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

import httpx
import yaml

from app.core.config import settings
from app.services.file_scanner import is_ignored_dir
from app.services.security.common import (
    fingerprint,
    is_non_production_path,
    lower_severity,
    max_severity,
    read_lines,
    snippet,
)
from app.services.security.guidance import guidance_for

OSV_BATCH_URL = "https://api.osv.dev/v1/querybatch"
OSV_VULN_URL = "https://api.osv.dev/v1/vulns/{id}"
DEPS_DEV_URL = "https://api.deps.dev/v3/systems/{system}/packages/{name}"
NEW_PACKAGE_DAYS = 30

_vuln_cache: dict[str, dict] = {}


@dataclass
class Dependency:
    ecosystem: str  # OSV ecosystem name
    name: str
    version: str | None
    file: str
    direct: bool
    spec: str = ""
    lines: list[int] = field(default_factory=list)
    dev: bool = False  # only needed for development (tests, build tools)
    top_level: bool = True  # installed at the root, i.e. what the manifest resolves to


def normalize_pypi(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


# --- manifest / lockfile parsers --------------------------------------------------

_REQ_LINE = re.compile(r"^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(\[[^\]]*\])?\s*(.*)$")


def _pep508(requirement: str) -> tuple[str, str | None, str] | None:
    requirement = requirement.split(";")[0].split("#")[0].strip()
    if not requirement or requirement.startswith(("-", "git+", "http:", "https:", "file:", ".", "/")) or " @ " in requirement:
        return None
    match = _REQ_LINE.match(requirement)
    if not match:
        return None
    name, _, spec = match.groups()
    spec = spec.strip()
    pinned = re.fullmatch(r"==\s*([A-Za-z0-9.+!_-]+)", spec)
    return normalize_pypi(name), pinned.group(1) if pinned else None, spec


def parse_requirements(text: str, path: str) -> list[Dependency]:
    deps = []
    for number, line in enumerate(text.splitlines(), 1):
        parsed = _pep508(line)
        if parsed:
            deps.append(Dependency("PyPI", parsed[0], parsed[1], path, True, parsed[2], [number]))
    return deps


def parse_pyproject(text: str, path: str) -> list[Dependency]:
    data = tomllib.loads(text)
    deps = []
    project = data.get("project") or {}
    requirements = list(project.get("dependencies") or [])
    for group in (project.get("optional-dependencies") or {}).values():
        requirements += list(group)
    dev_requirements = [
        item for group in (data.get("dependency-groups") or {}).values() for item in group if isinstance(item, str)
    ]
    for requirement in requirements + dev_requirements:
        parsed = _pep508(requirement)
        if parsed:
            dev = requirement in dev_requirements and requirement not in requirements
            deps.append(Dependency("PyPI", parsed[0], parsed[1], path, True, parsed[2], dev=dev))
    poetry = (data.get("tool") or {}).get("poetry") or {}
    poetry_deps = {name: (spec, False) for name, spec in (poetry.get("dependencies") or {}).items()}
    for group_name, group in (poetry.get("group") or {}).items():
        for name, spec in (group.get("dependencies") or {}).items():
            poetry_deps.setdefault(name, (spec, group_name != "main"))
    for name, (spec, dev) in poetry_deps.items():
        if name.lower() == "python" or isinstance(spec, dict) and ("path" in spec or "git" in spec or "url" in spec):
            continue
        version = spec if isinstance(spec, str) else spec.get("version", "") if isinstance(spec, dict) else ""
        exact = version if re.fullmatch(r"\d[\w.+!-]*", version or "") else None
        deps.append(Dependency("PyPI", normalize_pypi(name), exact, path, True, version, dev=dev))
    return deps


def parse_toml_lock(text: str, path: str) -> list[Dependency]:
    """poetry.lock and uv.lock: [[package]] tables."""
    data = tomllib.loads(text)
    deps = []
    for package in data.get("package") or []:
        source = package.get("source") or {}
        if isinstance(source, dict) and (source.get("editable") or source.get("virtual") or source.get("directory") or source.get("type") in ("directory", "file")):
            continue
        if package.get("name") and package.get("version"):
            deps.append(Dependency(
                "PyPI", normalize_pypi(package["name"]), str(package["version"]), path, False,
                dev=package.get("category") == "dev",
            ))
    return deps


def parse_pipfile_lock(text: str, path: str) -> list[Dependency]:
    data = json.loads(text)
    deps = []
    for section in ("default", "develop"):
        for name, info in (data.get(section) or {}).items():
            version = str(info.get("version", "")).lstrip("=")
            if version:
                deps.append(Dependency("PyPI", normalize_pypi(name), version, path, False, dev=section == "develop"))
    return deps


def _npm_exact(spec: str) -> str | None:
    match = re.fullmatch(r"=?v?(\d+\.\d+\.\d+(?:-[\w.]+)?)", spec.strip())
    return match.group(1) if match else None


def parse_package_json(text: str, path: str) -> list[Dependency]:
    data = json.loads(text)
    deps = []
    for section in ("dependencies", "devDependencies", "optionalDependencies"):
        for name, spec in (data.get(section) or {}).items():
            spec = str(spec)
            if spec.startswith(("workspace:", "file:", "link:", "git", "http", "github:", "portal:")) or "/" in spec and not spec.startswith("npm:"):
                continue
            if spec.startswith("npm:"):
                alias = spec[4:]
                name, _, spec = alias.rpartition("@") if alias.count("@") > (1 if alias.startswith("@") else 0) else (alias, "", "")
            deps.append(Dependency("npm", name, _npm_exact(spec), path, True, spec, dev=section == "devDependencies"))
    return deps


def parse_package_lock(text: str, path: str) -> list[Dependency]:
    data = json.loads(text)
    deps = []
    key_lines: dict[str, int] = {}
    for number, line in enumerate(text.splitlines(), 1):
        match = re.match(r'\s*"([^"]*node_modules/[^"]+)":\s*\{', line)
        if match:
            key_lines.setdefault(match.group(1), number)
    packages = data.get("packages")
    if isinstance(packages, dict):
        for key, info in packages.items():
            if not key or info.get("link") or "node_modules/" not in key or not info.get("version"):
                continue
            name = key.rsplit("node_modules/", 1)[-1]
            deps.append(Dependency(
                "npm", name, str(info["version"]), path, False,
                lines=[key_lines[key]] if key in key_lines else [],
                dev=bool(info.get("dev")),
                top_level=key == f"node_modules/{name}",
            ))
        return deps

    def walk(tree: dict, depth: int):
        for name, info in (tree or {}).items():
            if info.get("version") and not str(info["version"]).startswith(("file:", "git", "http")):
                deps.append(Dependency("npm", name, str(info["version"]), path, False, dev=bool(info.get("dev")), top_level=depth == 0))
            walk(info.get("dependencies") or {}, depth + 1)

    walk(data.get("dependencies") or {}, 0)
    return deps


_YARN_HEADER = re.compile(r'^"?((?:@[^@/\s"]+/)?[^@\s"]+)@')


def parse_yarn_lock(text: str, path: str) -> list[Dependency]:
    deps = []
    current = None
    for line in text.splitlines():
        if line and not line.startswith((" ", "#")) and line.rstrip().endswith(":"):
            header = line.split(",")[0].strip()
            current = None
            if any(marker in header for marker in ("@workspace:", "@patch:", "@link:", "@file:", "@portal:", "@exec:")):
                continue
            match = _YARN_HEADER.match(header)
            current = match.group(1) if match else None
        elif current and line.strip().startswith("version"):
            version = line.strip().split(None, 1)[1].strip().strip('"') if len(line.strip().split(None, 1)) > 1 else ""
            if version and version != "0.0.0-use.local":
                deps.append(Dependency("npm", current, version, path, False))
            current = None
    return deps


def parse_pnpm_lock(text: str, path: str) -> list[Dependency]:
    data = yaml.load(text, Loader=getattr(yaml, "CSafeLoader", yaml.SafeLoader)) or {}
    deps = []
    for key in (data.get("packages") or {}).keys():
        key = re.sub(r"\(.*\)$", "", str(key)).lstrip("/")
        if "@" in key[1:]:
            name, _, version = key.rpartition("@")
        else:  # pnpm v5: /name/1.2.3
            name, _, version = key.rpartition("/")
        version = version.split("_")[0]
        if name and re.match(r"\d", version):
            deps.append(Dependency("npm", name, version, path, False))
    return deps


def parse_go_mod(text: str, path: str) -> list[Dependency]:
    deps = []
    in_block = False
    for number, raw in enumerate(text.splitlines(), 1):
        line = raw.strip()
        if line.startswith("require ("):
            in_block = True
            continue
        if in_block and line == ")":
            in_block = False
            continue
        if line.startswith("require "):
            line = line[len("require "):]
        elif not in_block:
            continue
        parts = line.split()
        if len(parts) >= 2 and parts[1].startswith("v"):
            deps.append(Dependency("Go", parts[0], parts[1].lstrip("v"), path, "// indirect" not in raw, parts[1], [number]))
    return deps


def parse_cargo_lock(text: str, path: str) -> list[Dependency]:
    data = tomllib.loads(text)
    return [
        Dependency("crates.io", package["name"], str(package["version"]), path, False)
        for package in data.get("package") or []
        if package.get("source", "").startswith("registry+") and package.get("name") and package.get("version")
    ]


def parse_gemfile_lock(text: str, path: str) -> list[Dependency]:
    deps = []
    in_specs = False
    for line in text.splitlines():
        if line.strip() == "specs:":
            in_specs = True
            continue
        if in_specs and line and not line.startswith(" "):
            in_specs = False
        match = re.match(r"^    ([A-Za-z0-9_.-]+) \(([^)]+)\)$", line) if in_specs else None
        if match:
            version = re.sub(r"-(x86|x64|arm|aarch|universal|java|mingw|darwin|linux).*$", "", match.group(2))
            deps.append(Dependency("RubyGems", match.group(1), version, path, False))
    return deps


def parse_composer_lock(text: str, path: str) -> list[Dependency]:
    data = json.loads(text)
    return [
        Dependency("Packagist", package["name"], str(package["version"]).lstrip("v"), path, False)
        for section in ("packages", "packages-dev")
        for package in data.get(section) or []
        if package.get("name") and package.get("version") and not str(package["version"]).startswith("dev-")
    ]


_POM_DEP = re.compile(r"<dependency>\s*(.*?)\s*</dependency>", re.S)


def parse_pom(text: str, path: str) -> list[Dependency]:
    deps = []
    for block in _POM_DEP.findall(text):
        group = re.search(r"<groupId>\s*([^<\s]+)\s*</groupId>", block)
        artifact = re.search(r"<artifactId>\s*([^<\s]+)\s*</artifactId>", block)
        version = re.search(r"<version>\s*([^<\s]+)\s*</version>", block)
        if group and artifact and version and "${" not in version.group(1):
            deps.append(Dependency("Maven", f"{group.group(1)}:{artifact.group(1)}", version.group(1), path, True))
    return deps


_CSPROJ_DEP = re.compile(r'<PackageReference\s+Include="([^"]+)"\s+Version="([^"]+)"', re.I)


def parse_csproj(text: str, path: str) -> list[Dependency]:
    return [Dependency("NuGet", name, version, path, True) for name, version in _CSPROJ_DEP.findall(text) if "$(" not in version]


PARSERS = [
    (re.compile(r"(^|/)requirements[\w.-]*\.(txt|in)$|(^|/)requirements/[\w.-]+\.txt$", re.I), parse_requirements),
    (re.compile(r"(^|/)pyproject\.toml$"), parse_pyproject),
    (re.compile(r"(^|/)(poetry|uv)\.lock$"), parse_toml_lock),
    (re.compile(r"(^|/)Pipfile\.lock$"), parse_pipfile_lock),
    (re.compile(r"(^|/)package\.json$"), parse_package_json),
    (re.compile(r"(^|/)(package-lock|npm-shrinkwrap)\.json$"), parse_package_lock),
    (re.compile(r"(^|/)yarn\.lock$"), parse_yarn_lock),
    (re.compile(r"(^|/)pnpm-lock\.yaml$"), parse_pnpm_lock),
    (re.compile(r"(^|/)go\.mod$"), parse_go_mod),
    (re.compile(r"(^|/)Cargo\.lock$"), parse_cargo_lock),
    (re.compile(r"(^|/)Gemfile\.lock$"), parse_gemfile_lock),
    (re.compile(r"(^|/)composer\.lock$"), parse_composer_lock),
    (re.compile(r"(^|/)pom\.xml$"), parse_pom),
    (re.compile(r"\.csproj$", re.I), parse_csproj),
]


def collect_dependencies(root: Path, files: list[str]) -> tuple[list[Dependency], list[str], list[str]]:
    """Returns dependencies, the manifest files read, and parse problems."""
    deps: list[Dependency] = []
    manifests: list[str] = []
    problems: list[str] = []
    for path in files:
        if any(is_ignored_dir(part) for part in path.split("/")[:-1]):
            continue
        for pattern, parser in PARSERS:
            if pattern.search(path):
                try:
                    text = (root / path).read_text(encoding="utf-8", errors="replace")
                    found = parser(text, path)
                except Exception as exc:  # malformed file: report, keep going
                    problems.append(f"{path}: {str(exc)[:120]}")
                    break
                manifests.append(path)
                if parser in (parse_package_json, parse_pyproject) or found and found[0].direct and not found[0].lines:
                    _attach_lines(text, found)
                deps.extend(found)
                break
    return deps, manifests, problems


def _attach_lines(text: str, deps: list[Dependency]) -> None:
    lines = text.splitlines()
    for dep in deps:
        if dep.lines:
            continue
        short = dep.name.split(":")[-1]
        needle = re.compile(rf"""["'\s]{re.escape(short)}["'\s=<>~^!:@\[]""", re.I)
        for number, line in enumerate(lines, 1):
            if needle.search(f" {line} "):
                dep.lines = [number]
                break


# --- version helpers ------------------------------------------------------------------

def version_key(version: str) -> tuple:
    try:
        from packaging.version import Version

        parsed = Version(version)
        return (0, parsed.release, parsed.pre or (), parsed.post or 0)
    except Exception:
        numbers = [int(part) for part in re.findall(r"\d+", version)]
        return (1, tuple(numbers))


def _first_fixed_above(installed: str, fixed_versions: list[str]) -> str | None:
    candidates = [fixed for fixed in fixed_versions if version_key(fixed) > version_key(installed)]
    return min(candidates, key=version_key) if candidates else None


# --- OSV ------------------------------------------------------------------------------

CVSS3_WEIGHTS = {
    "AV": {"N": 0.85, "A": 0.62, "L": 0.55, "P": 0.2}, "AC": {"L": 0.77, "H": 0.44},
    "UI": {"N": 0.85, "R": 0.62}, "C": {"H": 0.56, "L": 0.22, "N": 0}, "I": {"H": 0.56, "L": 0.22, "N": 0},
    "A": {"H": 0.56, "L": 0.22, "N": 0},
}


def cvss3_base_score(vector: str) -> float | None:
    """CVSS v3.x base score (FIRST specification)."""
    try:
        metrics = dict(part.split(":") for part in vector.split("/")[1:])
        scope_changed = metrics["S"] == "C"
        pr = {"N": 0.85, "L": 0.68 if scope_changed else 0.62, "H": 0.5 if scope_changed else 0.27}[metrics["PR"]]
        iss = 1 - (1 - CVSS3_WEIGHTS["C"][metrics["C"]]) * (1 - CVSS3_WEIGHTS["I"][metrics["I"]]) * (1 - CVSS3_WEIGHTS["A"][metrics["A"]])
        impact = 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15 if scope_changed else 6.42 * iss
        exploitability = 8.22 * CVSS3_WEIGHTS["AV"][metrics["AV"]] * CVSS3_WEIGHTS["AC"][metrics["AC"]] * pr * CVSS3_WEIGHTS["UI"][metrics["UI"]]
        if impact <= 0:
            return 0.0
        raw = min(1.08 * (impact + exploitability), 10) if scope_changed else min(impact + exploitability, 10)
        return _roundup(raw)
    except (KeyError, ValueError, IndexError):
        return None


def _roundup(value: float) -> float:
    integer = round(value * 100000)
    return integer / 100000.0 if integer % 10000 == 0 else (integer // 10000 + 1) / 10.0


def _score_severity(score: float) -> str:
    if score >= 9.0:
        return "critical"
    if score >= 7.0:
        return "high"
    if score >= 4.0:
        return "medium"
    return "low" if score > 0 else "info"


def vuln_severity(vuln: dict) -> tuple[str, float | None]:
    score = None
    for item in vuln.get("severity") or []:
        if str(item.get("type", "")).startswith("CVSS_V3"):
            score = cvss3_base_score(item.get("score", ""))
            if score is not None:
                break
    label = str((vuln.get("database_specific") or {}).get("severity", "")).upper()
    mapped = {"CRITICAL": "critical", "HIGH": "high", "MODERATE": "medium", "MEDIUM": "medium", "LOW": "low"}.get(label)
    if mapped:
        return mapped, score
    if score is not None:
        return _score_severity(score), score
    return "medium", None


async def _osv_query(client: httpx.AsyncClient, deps: list[Dependency]) -> dict[tuple, list[str]]:
    results: dict[tuple, list[str]] = {}
    for start in range(0, len(deps), 500):
        batch = deps[start : start + 500]
        queries = [{"package": {"name": dep.name, "ecosystem": dep.ecosystem}, "version": dep.version} for dep in batch]
        response = await client.post(OSV_BATCH_URL, json={"queries": queries})
        response.raise_for_status()
        for dep, result in zip(batch, response.json().get("results", [])):
            ids = [vuln["id"] for vuln in result.get("vulns") or []]
            if ids:
                results[(dep.ecosystem, dep.name, dep.version)] = ids
    return results


async def _osv_details(client: httpx.AsyncClient, ids: set[str]) -> None:
    semaphore = asyncio.Semaphore(8)

    async def fetch(vuln_id: str):
        if vuln_id in _vuln_cache:
            return
        async with semaphore:
            try:
                response = await client.get(OSV_VULN_URL.format(id=vuln_id))
                if response.status_code == 200:
                    _vuln_cache[vuln_id] = response.json()
            except httpx.HTTPError:
                pass

    await asyncio.gather(*(fetch(vuln_id) for vuln_id in ids))


def _group_advisories(ids: list[str]) -> list[dict]:
    """Merge advisories that describe the same issue (GHSA / PYSEC / CVE aliases)."""
    groups: list[set[str]] = []
    for vuln_id in ids:
        vuln = _vuln_cache.get(vuln_id, {"id": vuln_id})
        names = {vuln_id, *(vuln.get("aliases") or [])}
        for group in groups:
            if group & names:
                group |= names
                break
        else:
            groups.append(set(names))
    advisories = []
    for group in groups:
        members = [_vuln_cache[name] for name in sorted(group) if name in _vuln_cache]
        if not members:
            continue
        primary = next((member for member in members if member["id"].startswith("GHSA-")), members[0])
        severities = [vuln_severity(member) for member in members]
        severity = max_severity([item[0] for item in severities])
        score = max((item[1] for item in severities if item[1] is not None), default=None)
        cves = sorted(name for name in group if name.startswith("CVE-"))
        advisories.append({"primary": primary, "members": members, "severity": severity, "score": score, "cves": cves})
    return advisories


def _fixed_versions(vulns: list[dict], dep: Dependency) -> list[str]:
    fixed = []
    for vuln in vulns:
        for affected in vuln.get("affected") or []:
            package = affected.get("package") or {}
            name = package.get("name", "")
            same = normalize_pypi(name) == dep.name if dep.ecosystem == "PyPI" else name == dep.name
            if not same or package.get("ecosystem") != dep.ecosystem:
                continue
            for version_range in affected.get("ranges") or []:
                if version_range.get("type") == "GIT":
                    continue
                for event in version_range.get("events") or []:
                    if "fixed" in event:
                        fixed.append(str(event["fixed"]))
    return fixed


def _location(installed: list[Dependency], all_deps: list[Dependency]) -> tuple[str, int]:
    """Point at the manifest line the developer edits when the vulnerable copy is
    the one the manifest resolves to; otherwise at the lockfile entry."""
    first = installed[0]
    if any(dep.direct or dep.top_level for dep in installed):
        for other in all_deps:
            if other.direct and other.ecosystem == first.ecosystem and other.name == first.name and other.lines:
                return other.file, other.lines[0]
    located = next((dep for dep in installed if dep.lines), first)
    return located.file, located.lines[0] if located.lines else 1


async def scan_dependencies(root: Path, files: list[str]) -> tuple[list[dict], dict]:
    deps, manifests, problems = collect_dependencies(root, files)
    versioned: dict[tuple, Dependency] = {}
    for dep in sorted(deps, key=lambda item: item.direct):  # lockfile entries first, then manifests override location only
        if dep.version:
            versioned.setdefault((dep.ecosystem, dep.name, dep.version), dep)
    stats = {
        "manifests": manifests,
        "packages": len({(dep.ecosystem, dep.name) for dep in deps}),
        "versions_checked": len(versioned),
        "parse_problems": problems,
    }
    findings: list[dict] = []
    async with httpx.AsyncClient(timeout=60) as client:
        vulnerable = await _osv_query(client, list(versioned.values())) if versioned else {}
        await _osv_details(client, {vuln_id for ids in vulnerable.values() for vuln_id in ids})
        # One finding per package: several installed versions are listed together.
        by_package: dict[tuple, list[tuple[Dependency, list[dict]]]] = {}
        for key, ids in vulnerable.items():
            advisories = _group_advisories(ids)
            if advisories:
                by_package.setdefault(key[:2], []).append((versioned[key], advisories))
        for entries in by_package.values():
            entries.sort(key=lambda entry: version_key(entry[0].version))
            findings.append(_dependency_finding(root, entries, deps))
        if settings.security_check_registries:
            findings += await _registry_findings(client, root, deps, files)

    unpinned = sorted({
        f"{dep.name} ({dep.spec or 'any version'})" for dep in deps
        if dep.direct and not dep.version and not any(other.name == dep.name and other.version for other in deps)
    })
    stats["unpinned"] = unpinned[:50]
    stats["vulnerable_packages"] = len([finding for finding in findings if finding["category"] == "dependency"])
    return findings, stats


def _dependency_finding(root: Path, entries: list[tuple[Dependency, list[dict]]], all_deps: list[Dependency]) -> dict:
    installed = [dep for dep, _ in entries]
    first = installed[0]
    versions = [dep.version for dep in installed]
    rank = ["critical", "high", "medium", "low", "info"]

    # Merge advisories across versions; fixed_in is the release that fixes it for every installed copy.
    merged: dict[str, dict] = {}
    for dep, advisories in entries:
        for advisory in advisories:
            primary = advisory["primary"]
            fixed = _first_fixed_above(dep.version, _fixed_versions(advisory["members"], dep))
            item = merged.get(primary["id"])
            if item is None:
                merged[primary["id"]] = {
                    "id": primary["id"],
                    "cves": advisory["cves"],
                    "severity": advisory["severity"],
                    "cvss": advisory["score"],
                    "summary": (primary.get("summary") or primary.get("details") or "")[:300],
                    "fixed_in": fixed,
                    "unfixed": fixed is None,
                    "affects": [dep.version],
                    "url": f"https://osv.dev/vulnerability/{primary['id']}",
                }
            else:
                item["affects"].append(dep.version)
                item["unfixed"] = item["unfixed"] or fixed is None
                if fixed and (not item["fixed_in"] or version_key(fixed) > version_key(item["fixed_in"])):
                    item["fixed_in"] = fixed
    advisory_items = sorted(merged.values(), key=lambda item: (rank.index(item["severity"]), -(item["cvss"] or 0)))
    for item in advisory_items:
        if item.pop("unfixed"):
            item["fixed_in"] = None
    severity = max_severity([item["severity"] for item in advisory_items])
    fixes = [item["fixed_in"] for item in advisory_items if item["fixed_in"]]
    upgrade_to = max(fixes, key=version_key) if fixes else None
    unfixed = len(advisory_items) - len(fixes)

    file_path, line = _location(installed, all_deps)
    direct = any(other.direct and other.name == first.name and other.ecosystem == first.ecosystem for other in all_deps)
    dev_only = all(dep.dev for dep in installed) and not any(
        other.direct and not other.dev and other.name == first.name for other in all_deps
    )
    lines = read_lines(root, file_path)
    non_production = dev_only or is_non_production_path(file_path)
    version_text = ", ".join(versions)

    fix_steps = []
    if upgrade_to:
        fix_steps.append(
            f"Upgrade {first.name} to {upgrade_to} or later"
            + (" — this fixes every advisory listed." if not unfixed else f" — this fixes {len(fixes)} of {len(advisory_items)} advisories.")
        )
    if not direct:
        fix_steps.append(
            f"{first.name} is a transitive dependency (pulled in by another package). Upgrade the package that depends on it, "
            "or force a fixed version (npm \"overrides\", yarn \"resolutions\", pnpm \"overrides\", or a constraint in your Python "
            "lock tool), then regenerate the lockfile."
        )
    elif first.ecosystem == "npm":
        fix_steps.append(f"Run `npm install {first.name}@{upgrade_to or 'latest'}` (or the yarn/pnpm equivalent) and commit the updated lockfile.")
    elif first.ecosystem == "PyPI":
        fix_steps.append(f"Change the requirement to `{first.name}>={upgrade_to}` and reinstall." if upgrade_to else "Pin a non-affected version and reinstall.")
    if unfixed:
        fix_steps.append(
            f"{unfixed} advisor{'y has' if unfixed == 1 else 'ies have'} no fixed release for an installed version: "
            "check whether your code uses the affected feature, and consider an alternative package."
        )
    if dev_only:
        fix_steps.append("This package is only installed for development (tests/build tools), so production exposure is lower — still upgrade it.")
    fix_steps.append("Re-run your tests after upgrading and check the changelog for breaking changes between major versions.")

    count = len(advisory_items)
    severity_out = lower_severity(severity) if non_production else severity
    return {
        "fingerprint": fingerprint("dependency", first.ecosystem, first.name),
        "category": "dependency",
        "severity": severity_out,
        "title": (
            f"{first.name} {versions[0]}" if len(versions) == 1 else f"{first.name} ({len(versions)} installed versions)"
        ) + f" has {count} known vulnerabilit{'y' if count == 1 else 'ies'}",
        "message": "; ".join(f"{item['id']} ({item['severity']}): {item['summary'][:120]}" for item in advisory_items[:3]),
        "tool": "OSV.dev",
        "rule_id": f"{first.ecosystem}/{first.name}",
        "related_rules": [],
        "file_path": file_path,
        "start_line": line,
        "end_line": line,
        "snippet": snippet(lines, line, context=0) if lines else None,
        "cwe": ["CWE-1395: Dependency on Vulnerable Third-Party Component"],
        "owasp": ["A06:2021 - Vulnerable and Outdated Components"],
        "references": [item["url"] for item in advisory_items[:5]],
        "confidence": "high",
        "needs_review": False,
        "non_production": non_production,
        "autofix": None,
        "package": {
            "ecosystem": first.ecosystem,
            "name": first.name,
            "version": version_text,
            "direct": direct,
            "dev_only": dev_only,
            "upgrade_to": upgrade_to,
            "advisories": advisory_items,
        },
        "guidance": {**guidance_for("dependency", []), "fix": fix_steps},
    }


async def _registry_findings(client: httpx.AsyncClient, root: Path, deps: list[Dependency], files: list[str]) -> list[dict]:
    """Direct dependencies that do not exist on the public registry, or are brand new."""
    local_names = _local_package_names(root, files)
    candidates: dict[tuple, Dependency] = {}
    for dep in deps:
        if dep.direct and dep.ecosystem in ("PyPI", "npm") and dep.name.lower() not in local_names:
            candidates.setdefault((dep.ecosystem, dep.name), dep)
    candidates_list = list(candidates.values())[:400]
    semaphore = asyncio.Semaphore(10)
    findings: list[dict] = []
    now = datetime.now(timezone.utc)

    async def check(dep: Dependency):
        system = "pypi" if dep.ecosystem == "PyPI" else "npm"
        async with semaphore:
            try:
                response = await client.get(DEPS_DEV_URL.format(system=system, name=quote(dep.name, safe="")))
            except httpx.HTTPError:
                return
        if response.status_code == 404:
            if await _exists_on_registry(client, dep):
                return  # deps.dev lags behind brand-new packages
            findings.append(_supply_chain_finding(root, dep, missing=True))
        elif response.status_code == 200:
            published = [
                version.get("publishedAt") for version in response.json().get("versions") or [] if version.get("publishedAt")
            ]
            if published:
                first = datetime.fromisoformat(min(published).replace("Z", "+00:00"))
                age_days = (now - first).days
                if age_days < NEW_PACKAGE_DAYS:
                    findings.append(_supply_chain_finding(root, dep, missing=False, age_days=age_days))

    await asyncio.gather(*(check(dep) for dep in candidates_list))
    return findings


async def _exists_on_registry(client: httpx.AsyncClient, dep: Dependency) -> bool:
    url = f"https://pypi.org/simple/{dep.name}/" if dep.ecosystem == "PyPI" else f"https://registry.npmjs.org/{quote(dep.name, safe='@')}"
    try:
        response = await client.head(url, follow_redirects=True)
        return response.status_code == 200
    except httpx.HTTPError:
        return True  # unknown: do not report


def _local_package_names(root: Path, files: list[str]) -> set[str]:
    names = set()
    for path in files:
        try:
            if path.endswith("package.json") and "node_modules/" not in path:
                name = json.loads((root / path).read_text(encoding="utf-8", errors="replace")).get("name")
                if name:
                    names.add(str(name).lower())
            elif path.endswith("pyproject.toml"):
                data = tomllib.loads((root / path).read_text(encoding="utf-8", errors="replace"))
                name = (data.get("project") or {}).get("name") or ((data.get("tool") or {}).get("poetry") or {}).get("name")
                if name:
                    names.add(normalize_pypi(str(name)))
        except Exception:
            continue
    return names


def _supply_chain_finding(root: Path, dep: Dependency, missing: bool, age_days: int | None = None) -> dict:
    registry = "PyPI" if dep.ecosystem == "PyPI" else "npm"
    scoped = dep.ecosystem == "npm" and dep.name.startswith("@")
    file_path, line = dep.file, dep.lines[0] if dep.lines else 1
    lines = read_lines(root, file_path)
    if missing:
        severity = "medium" if scoped else "high"
        title = f"Dependency '{dep.name}' does not exist on {registry}"
        message = (
            f"'{dep.name}' is declared in {file_path} but no such package exists on the public {registry} registry. "
            "This is typical of AI-generated code that names a plausible but non-existent ('hallucinated') package. "
            "Anyone can register that name and publish malicious code that your next install would run"
            + (" — unless it comes from a private registry, which scoped packages often do." if scoped else ".")
        )
        fix = [
            f"Check what '{dep.name}' was meant to be and replace it with the real, well-known package.",
            "If it is an internal package, install it from your private registry and configure the scope/index explicitly.",
            "Never run the install until the name is confirmed: a squatted name would execute attacker code.",
        ]
    else:
        severity = "medium"
        title = f"Dependency '{dep.name}' was first published {age_days} day{'s' if age_days != 1 else ''} ago"
        message = (
            f"'{dep.name}' first appeared on {registry} only {age_days} days ago. Very new packages are a common vehicle "
            "for typosquatting and for squatting names that AI assistants hallucinate."
        )
        fix = [
            "Confirm the package is the one you intended (check its repository, maintainers and download counts).",
            "Prefer established packages, and pin the exact version you reviewed.",
        ]
    non_production = is_non_production_path(file_path)
    return {
        "fingerprint": fingerprint("supply", dep.ecosystem, dep.name, "missing" if missing else "new"),
        "category": "supply_chain",
        "severity": lower_severity(severity) if non_production else severity,
        "title": title,
        "message": message,
        "tool": f"{registry} registry check",
        "rule_id": "nonexistent-package" if missing else "new-package",
        "related_rules": [],
        "file_path": file_path,
        "start_line": line,
        "end_line": line,
        "snippet": snippet(lines, line, context=0) if lines else None,
        "cwe": ["CWE-829: Inclusion of Functionality from Untrusted Control Sphere"],
        "owasp": ["A08:2021 - Software and Data Integrity Failures"],
        "references": [
            "https://owasp.org/www-project-top-10-ci-cd-security-risks/CICD-SEC-03-Dependency-Chain-Abuse",
            "https://arxiv.org/abs/2406.10279",
        ],
        "confidence": "high" if missing and not scoped else "medium",
        "needs_review": not missing or scoped,
        "non_production": non_production,
        "autofix": None,
        "package": {"ecosystem": dep.ecosystem, "name": dep.name, "version": dep.version, "direct": True},
        "guidance": {**guidance_for("supply_chain", []), "fix": fix},
    }
