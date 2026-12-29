# RepoMind AI

**A repository-aware AI coding assistant.** Import a GitHub repository or a local project, and RepoMind indexes the code so you can ask questions about it, investigate bugs, plan and apply changes with a reviewable diff, run a security analysis, and push commits, all from one workspace.

![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?logo=fastapi&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-7-47A248?logo=mongodb&logoColor=white)
![ChromaDB](https://img.shields.io/badge/Vector%20store-ChromaDB-FF6F61)

> Built as a final-year project. RepoMind runs on free and local-friendly tools: Ollama for local embeddings and models, and the free tiers of Groq or Gemini for hosted LLMs.

---

## Table of contents

- [Features](#features)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Security analysis](#security-analysis)
- [Running the tests](#running-the-tests)
- [Design principles](#design-principles)
- [Limitations](#limitations)
- [Troubleshooting](#troubleshooting)

---

## Features

### Bring in any codebase
- **GitHub import** with optional GitHub OAuth, so private repositories and push access work.
- **Local import** of a folder, individual files or a `.zip` archive, uploaded in batches so large projects do not hit request limits.
- **Sync without re-importing:** pull the latest changes from GitHub, or upload a new version of a local project, and only the changed files are re-indexed.
- **Built for large repositories:** noise directories (`node_modules`, `dist`, `.venv`, …), binaries and oversized files are skipped, and indexing reports its progress.

### Workspace

| Tab | What it does |
| --- | --- |
| **Chat** | Ask questions in plain language. Answers cite the files and line ranges they are based on, and each cited excerpt can be opened in place. Requests are routed to a specialised agent (Q&A, navigator, planner, editor, documentation). |
| **Files** | Browse and search the indexed project. |
| **Map** | A visual map of folders, modules and how they depend on each other. |
| **Navigator** | Investigate bugs and trace flows through the code, including syntax and cross-reference checks. |
| **Planner** | Plan multi-file changes, then apply them only after approval. |
| **Editor** | Edit files with a diff preview before anything is written. |
| **Review** | AI code review of changes. |
| **Security** | Automated vulnerability, secret, dependency and configuration analysis (see [Security analysis](#security-analysis)). |
| **Commit** | Draft a commit message from the diff and push to GitHub. |

### Also included
- **Multilingual answers:** reply in English, Hindi, Bengali, Tamil, Telugu, Marathi, Gujarati, Spanish, French, German, Portuguese, Arabic, Chinese, Japanese or Korean, or detect the language automatically.
- **Accounts:** email and password sign-in with JWT sessions, plus password reset by email.
- **Pluggable AI providers:** Groq, Gemini or Ollama for the LLM; Ollama or a built-in hash embedding for vectors.
- **Light and dark themes.**

---

## How it works

```mermaid
flowchart LR
    A[GitHub repo or local upload] --> B[Clone / save to data/repos]
    B --> C[Scan and chunk files]
    C --> D[Embed chunks]
    D --> E[(ChromaDB)]
    B --> S[Security scan]
    S --> M[(MongoDB)]
    Q[User question] --> R[Retrieve relevant chunks]
    E --> R
    R --> L[LLM: Groq / Gemini / Ollama]
    L --> ANS[Answer with file and line citations]
```

1. A project is created from a GitHub URL or a local upload and stored under `data/repos/`.
2. Files are filtered, split into chunks and embedded. The vectors are stored in ChromaDB.
3. When a question is asked, the most relevant chunks are retrieved and passed to the LLM with the question.
4. The answer cites its sources, so every claim can be checked against the code.
5. After indexing, a security scan runs in the background and its report appears in the Security tab.

---

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 15, React 19, TypeScript, Tailwind CSS, lucide-react |
| Backend | FastAPI, Python 3.11, Pydantic Settings, Motor (async MongoDB) |
| Data | MongoDB 7 (users, projects, chats, scans), ChromaDB (code embeddings) |
| AI | Groq, Google Gemini or Ollama (LLM); Ollama `nomic-embed-text` or hash embeddings |
| Git | GitPython, GitHub OAuth |
| Security | Semgrep CE, detect-secrets, OSV.dev, PyPI / npm registries, deps.dev |
| Tooling | uv (Python), npm, Docker Compose |

---

## Project structure

```text
.
├── backend/
│   ├── app/
│   │   ├── api/            # FastAPI routers: auth, projects, chat, security
│   │   ├── core/           # Settings and authentication helpers
│   │   ├── models/         # Pydantic schemas
│   │   └── services/       # Indexing, retrieval, agents, LLM providers
│   │       └── security/   # Security analysis pipeline
│   ├── tests/              # pytest suite
│   ├── pyproject.toml
│   └── .env.example
├── frontend/
│   ├── app/                # Next.js App Router pages and components
│   ├── lib/                # API client and upload helpers
│   └── package.json
├── data/                   # Imported repositories (created at runtime, git-ignored)
└── docker-compose.yml      # MongoDB
```

---

## Getting started

### Prerequisites

- [Python 3.11](https://www.python.org/) and [uv](https://docs.astral.sh/uv/)
- [Node.js 20+](https://nodejs.org/) and npm
- [Docker Desktop](https://www.docker.com/products/docker-desktop/), for MongoDB
- Optional: [Ollama](https://ollama.com/) for local embeddings or a local LLM
- Optional: an API key for [Groq](https://console.groq.com/) or [Gemini](https://aistudio.google.com/)

### 1. Clone the repository

```bash
git clone https://github.com/Anshuman0782/RepoMind-AI.git
cd RepoMind-AI
```

### 2. Start MongoDB

```bash
docker compose up -d
```

### 3. Run the backend

```bash
cd backend
uv sync
cp .env.example .env        # Windows: copy .env.example .env
```

Edit `backend/.env` and choose your providers (see [Configuration](#configuration)), then start the API:

```bash
uv run uvicorn app.main:app --reload --port 8001
```

The API runs at `http://localhost:8001`, with interactive docs at `http://localhost:8001/docs`.

### 4. Run the frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:3000**, create an account and import your first project.

### 5. Optional extras

```bash
# Local embeddings with Ollama
ollama pull nomic-embed-text

# Security scanners, installed as isolated tools
uv tool install semgrep
uv tool install detect-secrets
```

---

## Configuration

All backend settings are read from `backend/.env`; the defaults are in `backend/app/core/config.py`.

| Variable | Purpose | Default |
| --- | --- | --- |
| `MONGODB_URI`, `MONGODB_DB` | MongoDB connection | `mongodb://localhost:27017`, `repomind` |
| `LLM_PROVIDER` | `groq`, `gemini`, `ollama` or `mock` | `ollama` |
| `GROQ_API_KEY`, `GROQ_MODEL` | Groq credentials and model | |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Gemini credentials and model | |
| `OLLAMA_BASE_URL`, `OLLAMA_MODEL` | Local Ollama server and model | `http://localhost:11434` |
| `EMBEDDING_PROVIDER` | `ollama` (better retrieval) or `hash` (fast, no extra service) | `hash` |
| `OLLAMA_EMBEDDING_MODEL` | Embedding model for Ollama | `nomic-embed-text` |
| `JWT_SECRET_KEY` | Signs login sessions. **Set your own long random value.** | development value |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub OAuth app, for private repositories and pushing commits | |
| `PUBLIC_BACKEND_URL`, `FRONTEND_URL` | Public URLs used for OAuth redirects | `http://localhost:8001`, `http://localhost:3000` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | Outgoing mail for password resets | port `587` |
| `REPOS_DIR` | Where imported projects are stored | `data/repos` |
| `SECURITY_AUTO_SCAN` | Scan automatically after each import or sync | `true` |

**GitHub OAuth:** create an OAuth app at *GitHub → Settings → Developer settings → OAuth Apps* and set its callback URL to:

```text
http://localhost:8001/api/projects/github-auth/callback
```

**Frontend:** the API address defaults to `http://localhost:8001`. To change it, set `NEXT_PUBLIC_API_BASE_URL` in `frontend/.env.local`.

> Never commit `backend/.env`. It is listed in `.gitignore`.

---

## Security analysis

Every imported, synced or uploaded project is scanned automatically once indexing finishes, and you can run the scan again from the Security tab at any time. **Findings come only from established, deterministic tools. The LLM explains findings but never invents them.**

| Check | Source |
| --- | --- |
| Code vulnerabilities and insecure configuration (Dockerfile, GitHub Actions, Terraform, Kubernetes) | [Semgrep CE](https://semgrep.dev) registry rule packs |
| Hard-coded secrets | [detect-secrets](https://github.com/Yelp/detect-secrets) and Semgrep secret rules |
| Known-vulnerable dependencies (npm, PyPI, Go, crates.io, RubyGems, Packagist, Maven, NuGet) | [OSV.dev](https://osv.dev), using lockfiles where present |
| Non-existent ("hallucinated") or brand-new packages | PyPI and npm registries, [deps.dev](https://deps.dev) |
| Committed keys, credentials and environment files | Built-in file check |

**How results are presented**

- Each finding shows the exact file and line, why it matters, and how to fix it, with CWE and OWASP references.
- **Severity** comes from the rule metadata, CVSS score or advisory rating. Lower-confidence findings and findings in test or example code are shown one level lower.
- The **A–F grade** counts only open, confident findings in production code.
- **Explain with AI** gives a code-specific verdict, an attack scenario and corrected code.
- Secret values are masked everywhere: in storage, in the UI and in anything sent to the LLM.
- Findings can be dismissed with a reason and restored later. Repeat scans mark what is new.

If a scanner is not installed, the remaining checks still run and the report says which part was skipped. Semgrep rules are downloaded on the first scan and cached in `data/security-rules` for 7 days. Tuning options (`SECURITY_AI_EXPLAIN_LIMIT`, `SECURITY_SEMGREP_TIMEOUT_SECONDS`, `SECURITY_SEMGREP_PACKS`, …) are in `backend/app/core/config.py`.

---

## Running the tests

```bash
cd backend
uv run --with pytest python -m pytest
```

Type-check the frontend:

```bash
cd frontend
npx tsc --noEmit
```

---

## Design principles

- **Nothing changes without approval.** Edits are shown as a diff and applied only after you confirm.
- **Secrets never reach the LLM.** `.env` files are excluded from indexing, and secret values are masked before any AI call.
- **Answers are verifiable.** Every answer links back to the code it came from.
- **Tools find, AI explains.** Security findings come from deterministic scanners; the model adds explanation, not new findings.
- **Per-user isolation.** Projects, chats and scans are only visible to the account that owns them.

---

## Limitations

- Static analysis cannot prove code is secure. Business-logic flaws, authorization bugs and data flows that cross files still need a human review.
- Answer quality depends on the configured LLM and embedding provider. Hash embeddings are fast but retrieve less precisely than Ollama embeddings.
- The Semgrep rule license does not permit offering RepoMind as a competing commercial SaaS product.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| The backend logs *Could not reach MongoDB* | Start Docker Desktop, then run `docker compose up -d`. |
| Indexing fails with an Ollama connection error | Start Ollama and run `ollama pull nomic-embed-text`, or set `EMBEDDING_PROVIDER=hash`. |
| `WinError 10013` when starting the backend | The port is reserved or in use. Run on another port, e.g. `--port 8002`, and set `NEXT_PUBLIC_API_BASE_URL` to match. |
| `uv` reports a cache error on Windows | Set a custom cache folder: `$env:UV_CACHE_DIR="$HOME\uv-cache-repomind"`. |
| The Security tab says a scanner was skipped | Install it with `uv tool install semgrep` or `uv tool install detect-secrets`. |

---

## Author

**Anshuman Sarkar** · [GitHub @Anshuman0782](https://github.com/Anshuman0782)

If you find this project useful, consider giving it a ⭐ on GitHub.
