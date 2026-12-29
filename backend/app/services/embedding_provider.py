import asyncio
import hashlib
import math
import re

import httpx

from app.core.config import settings


HASH_EMBEDDING_DIMENSIONS = 384
# nomic-embed-text reads ~2k tokens; longer input only costs time. The full
# chunk is still stored and shown, only the text used for the vector is capped.
MAX_EMBED_CHARS = 2_000
OLLAMA_TIMEOUT_SECONDS = 300
OLLAMA_RETRIES = 2


class EmbeddingProviderError(Exception):
    pass


def embedding_provider_name() -> str:
    return settings.embedding_provider.lower().strip()


def embedding_signature(provider: str | None = None) -> str:
    """Identify an embedding setup. Projects store this so search always embeds
    queries the same way their chunks were embedded."""
    provider = (provider or embedding_provider_name()).lower().strip()
    if provider.startswith("ollama"):
        return f"ollama_{settings.ollama_embedding_model}"
    return provider


def provider_from_signature(signature: str | None) -> str:
    if not signature:
        return embedding_provider_name()
    return "ollama" if signature.startswith("ollama") else signature


async def embed_text(text: str, provider: str | None = None) -> list[float]:
    embeddings = await embed_texts([text], provider)
    return embeddings[0]


async def embed_texts(texts: list[str], provider: str | None = None) -> list[list[float]]:
    provider = provider_from_signature(provider)
    if provider == "hash":
        return [_hash_embedding(text) for text in texts]
    if provider == "ollama":
        return await _ollama_embeddings([text[:MAX_EMBED_CHARS] for text in texts])
    raise EmbeddingProviderError(
        f"Unsupported EMBEDDING_PROVIDER={settings.embedding_provider!r}. "
        "Use 'hash' or 'ollama'."
    )


def _hash_embedding(text: str) -> list[float]:
    vector = [0.0] * HASH_EMBEDDING_DIMENSIONS
    tokens = re.findall(r"[a-zA-Z_][a-zA-Z0-9_]*", text.lower())

    for token in tokens:
        digest = hashlib.sha256(token.encode("utf-8")).digest()
        index = int.from_bytes(digest[:4], "big") % HASH_EMBEDDING_DIMENSIONS
        sign = 1.0 if digest[4] % 2 == 0 else -1.0
        vector[index] += sign

    return _normalize(vector)


def _normalize(vector: list[float]) -> list[float]:
    norm = math.sqrt(sum(value * value for value in vector))
    if norm == 0:
        return vector
    return [value / norm for value in vector]


async def _ollama_embeddings(texts: list[str]) -> list[list[float]]:
    last_error: Exception | None = None
    for attempt in range(OLLAMA_RETRIES + 1):
        try:
            async with httpx.AsyncClient(timeout=OLLAMA_TIMEOUT_SECONDS) as client:
                response = await client.post(
                    f"{settings.ollama_base_url}/api/embed",
                    json={"model": settings.ollama_embedding_model, "input": texts, "truncate": True},
                )
                if response.status_code == 404:
                    return await _legacy_ollama_embeddings(texts)
                response.raise_for_status()
                embeddings = response.json().get("embeddings")
                if embeddings and len(embeddings) == len(texts):
                    return embeddings
                last_error = EmbeddingProviderError("Ollama did not return embeddings.")
        except httpx.HTTPStatusError as exc:
            last_error = exc
        except httpx.HTTPError as exc:
            last_error = exc
        await asyncio.sleep(1.5 * (attempt + 1))

    raise EmbeddingProviderError(
        "Ollama embedding request failed after retries "
        f"({type(last_error).__name__}: {last_error}). Check that Ollama is running and "
        f"`ollama pull {settings.ollama_embedding_model}` has been done, or set "
        "EMBEDDING_PROVIDER=hash in backend/.env."
    ) from last_error


async def _legacy_ollama_embeddings(texts: list[str]) -> list[list[float]]:
    embeddings = []
    try:
        async with httpx.AsyncClient(timeout=OLLAMA_TIMEOUT_SECONDS) as client:
            for text in texts:
                response = await client.post(
                    f"{settings.ollama_base_url}/api/embeddings",
                    json={"model": settings.ollama_embedding_model, "prompt": text},
                )
                response.raise_for_status()
                embedding = response.json().get("embedding")
                if not embedding:
                    raise EmbeddingProviderError("Ollama did not return an embedding.")
                embeddings.append(embedding)
    except httpx.HTTPError as exc:
        raise EmbeddingProviderError(
            "Could not create Ollama embeddings. Start Ollama and run "
            f"`ollama pull {settings.ollama_embedding_model}`, or set "
            "EMBEDDING_PROVIDER=hash in backend/.env."
        ) from exc
    return embeddings
