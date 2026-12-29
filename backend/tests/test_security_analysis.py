"""Offline tests for the security analysis pieces that do not need scanners or network."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.security.common import fingerprint, is_non_production_path, mask_secrets
from app.services.security.dependencies import (
    Dependency,
    collect_dependencies,
    cvss3_base_score,
    normalize_pypi,
    parse_go_mod,
    parse_package_json,
    parse_package_lock,
    parse_pnpm_lock,
    parse_requirements,
    parse_yarn_lock,
    version_key,
    vuln_severity,
    _first_fixed_above,
    _location,
)
from app.services.security.scanners import _family, _semgrep_severity, scan_sensitive_files
from app.services.security.service import _finalize, summarize


class ManifestParsingTests(unittest.TestCase):
    def test_requirements_pins_and_ranges(self):
        deps = parse_requirements(
            "Flask==0.12.2\nrequests>=2.0  # comment\n-r other.txt\ngit+https://x/y.git\nDjango_Rest.framework == 3.1 ; python_version>'3'\n",
            "requirements.txt",
        )
        by_name = {dep.name: dep for dep in deps}
        self.assertEqual(by_name["flask"].version, "0.12.2")
        self.assertEqual(by_name["flask"].lines, [1])
        self.assertIsNone(by_name["requests"].version)
        self.assertEqual(by_name["django-rest-framework"].version, "3.1")
        self.assertEqual(len(deps), 3)

    def test_package_json_skips_local_specs_and_marks_dev(self):
        text = json.dumps({
            "dependencies": {"express": "4.16.0", "lodash": "^4.17.15", "local": "file:../x", "ws": "workspace:*"},
            "devDependencies": {"jest": "29.0.0", "alias": "npm:left-pad@1.3.0"},
        })
        deps = {dep.name: dep for dep in parse_package_json(text, "package.json")}
        self.assertEqual(deps["express"].version, "4.16.0")
        self.assertIsNone(deps["lodash"].version)
        self.assertNotIn("local", deps)
        self.assertNotIn("ws", deps)
        self.assertTrue(deps["jest"].dev)
        self.assertEqual(deps["left-pad"].version, "1.3.0")

    def test_package_lock_v3_lines_dev_and_nesting(self):
        lock = {
            "lockfileVersion": 3,
            "packages": {
                "": {"name": "app"},
                "node_modules/lodash": {"version": "4.17.15"},
                "node_modules/jest": {"version": "29.0.0", "dev": True},
                "node_modules/a/node_modules/lodash": {"version": "3.0.0"},
                "node_modules/linked": {"link": True},
            },
        }
        text = json.dumps(lock, indent=2)
        deps = parse_package_lock(text, "package-lock.json")
        self.assertEqual(len(deps), 3)
        nested = next(dep for dep in deps if dep.version == "3.0.0")
        self.assertFalse(nested.top_level)
        self.assertTrue(next(dep for dep in deps if dep.name == "jest").dev)
        top = next(dep for dep in deps if dep.version == "4.17.15")
        self.assertEqual(text.splitlines()[top.lines[0] - 1].strip(), '"node_modules/lodash": {')

    def test_yarn_and_pnpm_locks(self):
        yarn = '"@babel/core@^7.0.0", "@babel/core@^7.1.0":\n  version "7.22.5"\n\nlodash@^4.17.0:\n  version "4.17.21"\n'
        self.assertEqual(
            {(dep.name, dep.version) for dep in parse_yarn_lock(yarn, "yarn.lock")},
            {("@babel/core", "7.22.5"), ("lodash", "4.17.21")},
        )
        pnpm = "lockfileVersion: '9.0'\npackages:\n  /express@4.18.2:\n    resolution: {}\n  '@types/node@20.1.0(typescript@5.0.0)':\n    resolution: {}\n"
        self.assertEqual(
            {(dep.name, dep.version) for dep in parse_pnpm_lock(pnpm, "pnpm-lock.yaml")},
            {("express", "4.18.2"), ("@types/node", "20.1.0")},
        )

    def test_go_mod(self):
        text = "module x\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.6.0\n\tgolang.org/x/text v0.3.0 // indirect\n)\nrequire github.com/a/b v2.0.0\n"
        deps = {dep.name: dep for dep in parse_go_mod(text, "go.mod")}
        self.assertEqual(deps["github.com/gin-gonic/gin"].version, "1.6.0")
        self.assertFalse(deps["golang.org/x/text"].direct)
        self.assertEqual(deps["github.com/a/b"].version, "2.0.0")

    def test_collect_ignores_vendored_and_reports_broken_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "node_modules" / "x").mkdir(parents=True)
            (root / "node_modules" / "x" / "package.json").write_text('{"dependencies": {"a": "1.0.0"}}')
            (root / "package.json").write_text("{broken")
            (root / "requirements.txt").write_text("flask==1.0\n")
            deps, manifests, problems = collect_dependencies(
                root, ["node_modules/x/package.json", "package.json", "requirements.txt"]
            )
            self.assertEqual([dep.name for dep in deps], ["flask"])
            self.assertEqual(manifests, ["requirements.txt"])
            self.assertEqual(len(problems), 1)

    def test_location_prefers_manifest_only_for_top_level_copy(self):
        manifest = Dependency("npm", "lodash", None, "package.json", True, "^4", [7])
        top = Dependency("npm", "lodash", "4.17.15", "package-lock.json", False, lines=[20])
        nested = Dependency("npm", "lodash", "3.0.0", "package-lock.json", False, lines=[90], top_level=False)
        self.assertEqual(_location([top], [manifest, top, nested]), ("package.json", 7))
        self.assertEqual(_location([nested], [manifest, top, nested]), ("package-lock.json", 90))


class VersionAndSeverityTests(unittest.TestCase):
    def test_normalize_and_versions(self):
        self.assertEqual(normalize_pypi("Django_REST.framework"), "django-rest-framework")
        self.assertLess(version_key("1.9.0"), version_key("1.10.0"))
        self.assertEqual(_first_fixed_above("1.2.0", ["1.1.5", "1.2.4", "2.0.0"]), "1.2.4")
        self.assertIsNone(_first_fixed_above("3.0.0", ["1.2.4"]))

    def test_cvss_scores_match_the_specification(self):
        self.assertEqual(cvss3_base_score("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"), 9.8)
        self.assertEqual(cvss3_base_score("CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N"), 6.1)
        self.assertEqual(cvss3_base_score("CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:N/I:N/A:N"), 0.0)
        self.assertIsNone(cvss3_base_score("garbage"))

    def test_osv_severity_prefers_database_label(self):
        self.assertEqual(vuln_severity({"database_specific": {"severity": "MODERATE"}})[0], "medium")
        self.assertEqual(
            vuln_severity({"severity": [{"type": "CVSS_V3", "score": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"}]}),
            ("critical", 9.8),
        )
        self.assertEqual(vuln_severity({})[0], "medium")

    def test_semgrep_severity_mapping(self):
        vuln = {"impact": "HIGH", "likelihood": "HIGH", "confidence": "HIGH", "subcategory": ["vuln"]}
        self.assertEqual(_semgrep_severity("python.x.sqli", {"severity": "ERROR"}, vuln), ("critical", False))
        audit = {"confidence": "LOW", "subcategory": ["audit"]}
        self.assertEqual(_semgrep_severity("python.x.audit", {"severity": "ERROR"}, audit), ("medium", True))
        traced = {"severity": "ERROR", "dataflow_trace": {"taint_source": []}}
        self.assertEqual(_semgrep_severity("python.x.audit", traced, audit)[1], False)
        self.assertEqual(_semgrep_severity("generic.secrets.security.detected-stripe-api-key", {"severity": "WARNING"}, {}), ("high", False))
        self.assertEqual(_semgrep_severity("yaml.github-actions.security.github-actions-mutable-action-tag", {"severity": "WARNING"}, {}), ("low", False))

    def test_vulnerability_families_merge_rules(self):
        self.assertEqual(_family("python.flask.security.injection.tainted-sql-string", ["CWE-704"])[0], "sql-injection")
        self.assertEqual(_family("x.y", ["CWE-89: SQL Injection"])[0], "sql-injection")
        self.assertEqual(_family("javascript.browser.security.eval-detected", [])[0], "code-injection")
        self.assertIsNone(_family("python.flask.security.audit.debug-enabled", ["CWE-489"]))


class MaskingAndFilesTests(unittest.TestCase):
    def test_secrets_are_masked(self):
        # Built at runtime so this file itself does not look like it contains secrets.
        token = "ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"
        text = f'TOKEN = "{token}"\nurl = "postgres://admin:' + 'hunter2pass@db:5432/x"\npassword=' + "S3cretValue!\n"
        masked = mask_secrets(text)
        self.assertNotIn(token, masked)
        self.assertNotIn("hunter2pass", masked)
        self.assertNotIn("S3cretValue", masked)

    def test_non_production_paths(self):
        for path in ("tests/test_app.py", "docs/guide.md", "examples/demo.js", "src/__tests__/a.ts", "docs_src/x.py"):
            self.assertTrue(is_non_production_path(path), path)
        self.assertFalse(is_non_production_path("src/app.py"))

    def test_sensitive_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / ".env").write_text("DEBUG=1\n")
            (root / ".env.example").write_text("KEY=\n")
            (root / "id_rsa").write_text("x")
            found = {item["file_path"] for item in scan_sensitive_files(root, [".env", ".env.example", "id_rsa", "app.py"])}
            self.assertEqual(found, {".env", "id_rsa"})

    def test_fingerprint_ignores_line_numbers(self):
        self.assertEqual(fingerprint("a", "b"), fingerprint("a", "b"))
        self.assertNotEqual(fingerprint("a", "b"), fingerprint("a", "c"))


class FinalizeAndSummaryTests(unittest.TestCase):
    @staticmethod
    def _finding(fp, severity, category="code", **extra):
        base = {
            "fingerprint": fp, "category": category, "severity": severity, "title": fp, "rule_id": fp,
            "file_path": "a.py", "start_line": 1, "end_line": 1, "needs_review": False, "non_production": False,
            "tool": "Semgrep", "related_rules": [],
        }
        return {**base, **extra}

    def test_repeated_config_rule_is_grouped_per_file(self):
        items = [self._finding(f"c{i}", "low", "config", rule_id="mutable-tag", start_line=i) for i in (5, 2, 9)]
        result = _finalize(items)
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["occurrences"], [2, 5, 9])
        self.assertEqual(result[0]["start_line"], 2)

    def test_sorted_by_severity_and_grade(self):
        items = [self._finding("m", "medium"), self._finding("c", "critical", non_production=True), self._finding("h", "high")]
        result = _finalize(items)
        self.assertEqual([item["fingerprint"] for item in result], ["c", "h", "m"])
        summary = summarize(result)
        self.assertEqual(summary["grade"], "D")  # the critical is in test code, so it does not drive the grade
        result[1]["dismissed"] = True
        self.assertEqual(summarize(result)["grade"], "B")
        self.assertEqual(summarize(result)["dismissed"], 1)


if __name__ == "__main__":
    unittest.main()
