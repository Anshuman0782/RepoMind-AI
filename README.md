# RepoMind AI

RepoMind AI is a learning project for building a repo-aware AI coding assistant using free or local-friendly tools.

It lets a user import a GitHub repo or upload project files, index the codebase, ask questions about it, generate documentation, and later apply safe file edits with approval.

## Tech Stack

- Frontend: Next.js, TypeScript, Tailwind CSS
- Backend: FastAPI, Python
- App database: MongoDB
- Vector index: ChromaDB persistent local vector database
- Embeddings: provider-based embeddings, with local hash by default and Ollama optional
- LLM providers: Groq, Gemini, or Ollama
- Agent workflow: LangGraph in phase 2

## Project Structure

```text
.
|-- backend/
|   |-- app/
|   |   |-- api/
|   |   |-- core/
|   |   |-- models/
|   |   `-- services/
|   |-- data/
|   |-- requirements.txt
|   |-- requirements-agent.txt
|   `-- .env.example
|-- frontend/
|   |-- app/
|   |-- lib/
|   `-- package.json
`-- docker-compose.yml
```

## Local Setup

Start MongoDB:

```bash
docker compose up -d
```

Backend:

```bash
cd backend
uv sync
copy .env.example .env
uv run uvicorn app.main:app --reload --port 8000
```

RepoMind stores imported repositories in the project-level `data/` folder so Uvicorn reload does not restart the backend while a repo is being cloned or indexed.

If `uv` reports a cache error on Windows, use a custom cache path:

```powershell
$env:UV_CACHE_DIR="C:\Users\USER\uv-cache-repomind"
uv sync
uv run uvicorn app.main:app --reload --port 8000
```

Optional phase-2 agent dependencies:

```bash
cd backend
uv sync --extra agent
```

Frontend:

```bash
cd frontend
npm install
npm run dev
```

Open:

```text
http://localhost:3000
```

## Security Analysis

Every imported, synced or uploaded project is scanned automatically once indexing finishes (Security tab). Findings come only from established, deterministic sources; the LLM explains findings but never invents them.

| Check | Tool / source |
| --- | --- |
| Code vulnerabilities and insecure config (Dockerfile, GitHub Actions, Terraform, Kubernetes) | [Semgrep CE](https://semgrep.dev) with the registry rule packs in `SECURITY_SEMGREP_PACKS` |
| Hard-coded secrets | [detect-secrets](https://github.com/Yelp/detect-secrets) + Semgrep secret rules |
| Known-vulnerable dependencies (npm, PyPI, Go, crates.io, RubyGems, Packagist, Maven, NuGet) | [OSV.dev](https://osv.dev) API, using lockfiles where present |
| Non-existent ("hallucinated") or brand-new packages, common in AI-generated code | PyPI / npm registries and [deps.dev](https://deps.dev) |
| Committed key, credential and environment files | built-in file check |

Install the two scanners once, as isolated tools (they are not app dependencies):

```bash
uv tool install semgrep
uv tool install detect-secrets
```

If a scanner is missing, the scan still runs the other checks and the Security tab says which part was skipped. Semgrep rules are downloaded on the first scan and cached in `data/security-rules` for 7 days. Settings (`SECURITY_AUTO_SCAN`, `SECURITY_AI_EXPLAIN_LIMIT`, `SECURITY_SEMGREP_TIMEOUT_SECONDS`, …) are in `backend/app/core/config.py`.

Limits worth knowing: static analysis cannot prove code is safe. Business-logic and authorization flaws, and data flows that cross files, still need a human review. Findings marked "Needs review" come from audit rules with lower confidence.

## MVP Flow

1. Create a project from a GitHub URL.
2. Backend clones the repo into `backend/data/repos`.
3. Files are scanned and chunked.
4. Chunks are embedded locally and stored in ChromaDB.
5. User asks a question.
6. Backend retrieves relevant chunks.
7. LLM answers using Groq, Gemini, or Ollama.

## Safety Rules

- Ignore `.env`, `.git`, `node_modules`, `dist`, `build`, and binary files.
- Never expose secrets to the LLM.
- Do not edit files without user approval.
- Show diffs before applying modifications.
- Run code only in a sandboxed worker in later phases.
