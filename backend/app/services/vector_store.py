import asyncio
import hashlib
import logging
import re
from collections.abc import Awaitable, Callable

import chromadb
from chromadb.config import Settings as ChromaSettings

from app.core.config import settings
from app.core.database import db
from app.services.embedding_provider import embed_text, embed_texts, embedding_signature


logging.getLogger("chromadb.telemetry.product.posthog").setLevel(logging.CRITICAL)

client = chromadb.PersistentClient(
    path=str(settings.chroma_dir),
    settings=ChromaSettings(anonymized_telemetry=False),
)

ProgressCallback = Callable[[int, int], Awaitable[None]]


def collection_name(project_id: str, signature: str | None = None) -> str:
    safe_project_id = project_id.replace("-", "_")
    safe_embedding = re.sub(r"[^a-zA-Z0-9_]+", "_", signature or embedding_signature())
    if safe_embedding == "hash":
        return f"project_{safe_project_id}"

    embedding_hash = hashlib.sha256(safe_embedding.encode("utf-8")).hexdigest()[:12]
    return f"project_{safe_project_id[:8]}_{embedding_hash}"


def get_collection(project_id: str, signature: str | None = None):
    signature = signature or embedding_signature()
    return client.get_or_create_collection(
        name=collection_name(project_id, signature),
        metadata={
            "project_id": project_id,
            "embedding_provider": signature,
        },
    )


async def project_embedding_signature(project_id: str) -> str:
    """The embedding setup a project was indexed with (older projects predate
    the per-project field and use the global setting)."""
    project = await db.projects.find_one({"_id": project_id}, {"embedding": 1})
    return (project or {}).get("embedding") or embedding_signature()


def _delete_collection_sync(project_id: str) -> None:
    base_collection_name = f"project_{project_id.replace('-', '_')}"
    for collection in client.list_collections():
        collection_name_value = collection if isinstance(collection, str) else collection.name
        metadata = {}
        if isinstance(collection, str):
            try:
                metadata = client.get_collection(name=collection).metadata or {}
            except ValueError:
                metadata = {}
        else:
            metadata = collection.metadata or {}

        if (
            metadata.get("project_id") == project_id
            or collection_name_value == base_collection_name
            or collection_name_value.startswith(f"{base_collection_name}_")
        ):
            try:
                client.delete_collection(name=collection_name_value)
            except ValueError:
                pass


async def delete_collection(project_id: str) -> None:
    await asyncio.to_thread(_delete_collection_sync, project_id)


async def delete_file_chunks(project_id: str, file_paths: list[str], signature: str | None = None) -> None:
    """Remove every chunk of the given files (used when files change or vanish)."""
    if not file_paths:
        return
    signature = signature or await project_embedding_signature(project_id)

    def _delete() -> None:
        collection = get_collection(project_id, signature)
        for start in range(0, len(file_paths), 200):
            batch = file_paths[start : start + 200]
            where = {"file_path": batch[0]} if len(batch) == 1 else {"file_path": {"$in": batch}}
            collection.delete(where=where)

    await asyncio.to_thread(_delete)


async def upsert_chunks(
    project_id: str,
    chunks: list[dict],
    signature: str | None = None,
    on_progress: ProgressCallback | None = None,
) -> None:
    if not chunks:
        return

    signature = signature or await project_embedding_signature(project_id)
    collection = await asyncio.to_thread(get_collection, project_id, signature)
    batch_size = max(1, settings.embedding_batch_size) if signature.startswith("ollama") else 256
    done = 0
    for i in range(0, len(chunks), batch_size):
        batch = chunks[i : i + batch_size]
        embeddings = await embed_texts([chunk["content"] for chunk in batch], signature)
        await asyncio.to_thread(
            collection.upsert,
            ids=[f"{chunk['file_path']}:{chunk['start_line']}" for chunk in batch],
            embeddings=embeddings,
            documents=[chunk["content"] for chunk in batch],
            metadatas=[
                {
                    "file_path": chunk["file_path"],
                    "start_line": chunk["start_line"],
                    "end_line": chunk["end_line"],
                }
                for chunk in batch
            ],
        )
        done += len(batch)
        if on_progress:
            await on_progress(done, len(chunks))


async def search_chunks(project_id: str, query: str, limit: int = 5) -> list[dict]:
    signature = await project_embedding_signature(project_id)
    collection = await asyncio.to_thread(get_collection, project_id, signature)
    if await asyncio.to_thread(collection.count) == 0:
        return []

    query_embedding = await embed_text(query, signature)
    results = await asyncio.to_thread(
        collection.query,
        query_embeddings=[query_embedding],
        n_results=limit,
    )

    documents = results.get("documents", [[]])[0]
    metadatas = results.get("metadatas", [[]])[0]

    return [
        {
            "file_path": metadata["file_path"],
            "start_line": metadata["start_line"],
            "end_line": metadata["end_line"],
            "content": document,
        }
        for document, metadata in zip(documents, metadatas)
    ]
