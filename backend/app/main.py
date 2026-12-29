import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pymongo.errors import PyMongoError

from app.api.projects import router as projects_router
from app.api.chat import router as chat_router
from app.api.auth import router as auth_router
from app.api.security import router as security_router
from app.core.config import settings
from app.core.database import db
from app.services.repo_service import recover_interrupted_imports
from app.services.security.service import recover_interrupted_scans


logger = logging.getLogger("uvicorn.error")

app = FastAPI(title=settings.app_name)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(projects_router, prefix="/api/projects", tags=["projects"])
app.include_router(chat_router, prefix="/api/chat", tags=["chat"])
app.include_router(auth_router, prefix="/api/auth", tags=["auth"])
app.include_router(security_router, prefix="/api/projects", tags=["security"])


@app.on_event("startup")
async def recover_project_statuses() -> None:
    # A missing MongoDB must not stop the whole server from starting.
    try:
        await recover_interrupted_imports()
        await recover_interrupted_scans()
    except PyMongoError as exc:
        logger.error(
            "Could not reach MongoDB at %s (%s). The API is running, but login, projects "
            "and chat will fail until MongoDB is started (e.g. `docker compose up -d`).",
            settings.mongodb_uri,
            exc.__class__.__name__,
        )


@app.get("/health")
async def health() -> dict[str, str]:
    try:
        await db.command("ping")
        database = "ok"
    except PyMongoError:
        database = "unreachable"
    return {"status": "ok", "app": settings.app_name, "database": database}
