"""Project security analysis.

The analysis is built on established open-source scanners and public data:

* Semgrep (CE engine + Semgrep registry rules): source code, Dockerfiles,
  GitHub Actions, Terraform and Kubernetes manifests.
* detect-secrets (Yelp) plus Semgrep's secret rules: hard-coded credentials.
* OSV.dev (Google's aggregated advisory database: GitHub Advisories, PyPA,
  RustSec, Go vulndb, ...): known vulnerabilities in pinned dependencies.
* Package registries (PyPI, npm): dependencies that do not exist or were
  published very recently - the "slopsquatting" risk typical of AI-written code.
* A committed-sensitive-files check (.env files, private keys, keystores, ...).

Every finding comes from one of these deterministic sources. The LLM is only
used afterwards to explain a finding and suggest a fix; it never invents
findings.
"""
