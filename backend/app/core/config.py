from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parents[2]
PROJECT_ROOT = Path(__file__).resolve().parents[3]

# Where repos lived before relative paths were resolved against the project
# root. Projects imported back then still point here, so deletes must allow it.
LEGACY_REPOS_DIR = BACKEND_DIR / "data" / "repos"


class Settings(BaseSettings):
    app_name: str = "RepoMind AI"
    app_env: str = "development"
    mongodb_uri: str = "mongodb://localhost:27017"
    mongodb_db: str = "repomind"
    # A relative REPOS_DIR is resolved against the project root (the folder that
    # holds backend/ and frontend/), never against backend/. Keeping cloned repos out of
    # backend/ matters: `uvicorn --reload` watches backend/ and restarts whenever a
    # cloned repo writes .py files, which used to kill big imports half way.
    repos_dir: Path = PROJECT_ROOT / "data" / "repos"
    chroma_dir: Path = BACKEND_DIR / "data" / "chroma"
    embedding_provider: str = "hash"
    ollama_embedding_model: str = "nomic-embed-text"
    # Local Ollama embeddings run at roughly 1-2 s per chunk on a CPU. Projects
    # with more chunks than this use the fast built-in "hash" embeddings instead,
    # so big repos finish indexing in minutes instead of hours. 0 = no limit.
    ollama_max_chunks: int = 800
    embedding_batch_size: int = 16
    llm_provider: str = "ollama"
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "llama3.1:8b"
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-20b"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-1.5-flash"
    github_client_id: str = ""
    github_client_secret: str = ""
    public_backend_url: str = "http://localhost:8001"
    frontend_url: str = "http://localhost:3000"
    jwt_secret_key: str = "repomind_secure_jwt_secret_key_2026_pilot"
    jwt_algorithm: str = "HS256"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""

    # Limits that keep huge repositories and uploads from failing.
    max_index_files: int = 20_000
    max_file_bytes: int = 300_000
    max_upload_bytes: int = 300 * 1024 * 1024
    max_upload_files: int = 30_000
    clone_timeout_seconds: int = 900

    # Security analysis (see app/services/security). Scanners are found on PATH,
    # in ~/.local/bin (where `uv tool install semgrep detect-secrets` puts them),
    # or in SECURITY_TOOLS_DIR.
    security_auto_scan: bool = True
    security_tools_dir: Path | None = None
    security_rules_dir: Path = PROJECT_ROOT / "data" / "security-rules"
    security_semgrep_packs: str = "p/default,p/secrets,p/dockerfile,p/github-actions,p/terraform,p/kubernetes"
    security_rules_max_age_days: int = 7
    security_semgrep_timeout_seconds: int = 1800
    security_semgrep_jobs: int = 0  # 0 = let Semgrep decide
    security_check_registries: bool = True
    security_ai_explain_limit: int = 10
    security_max_findings: int = 1500

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    @field_validator("repos_dir", mode="after")
    @classmethod
    def resolve_repos_dir(cls, value: Path) -> Path:
        path = value if value.is_absolute() else (PROJECT_ROOT / value).resolve()
        # Never store repos inside backend/, where `uvicorn --reload` would
        # restart the server while a repo is being cloned.
        if path == BACKEND_DIR or BACKEND_DIR in path.parents:
            return PROJECT_ROOT / "data" / "repos"
        return path

    @field_validator("chroma_dir", mode="after")
    @classmethod
    def resolve_chroma_dir(cls, value: Path) -> Path:
        # The vector index has always lived relative to backend/ (uvicorn runs
        # from there). It holds no .py files, so it does not trigger reloads.
        return value if value.is_absolute() else (BACKEND_DIR / value).resolve()


settings = Settings()
settings.repos_dir.mkdir(parents=True, exist_ok=True)
settings.chroma_dir.mkdir(parents=True, exist_ok=True)
