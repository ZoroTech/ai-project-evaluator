"""Embedding generation for pgvector semantic similarity.

Gemini vectors (768 dims) are zero-padded to the 1536-d column; zero-padding
preserves cosine similarity exactly, so mixed-provider comparison stays
meaningful. Failures raise EmbeddingUnavailable — callers fall back to
TF-IDF, never store partial vectors.
"""
import httpx

from ..core.config import AI_PROVIDER, GEMINI_API_KEY, OPENAI_API_KEY, EMBEDDING_DIM


class EmbeddingUnavailable(Exception):
    pass


def provider_configured() -> bool:
    if AI_PROVIDER == "gemini":
        return bool(GEMINI_API_KEY)
    if AI_PROVIDER == "openai":
        return bool(OPENAI_API_KEY)
    return False


def _pad(vector):
    if len(vector) >= EMBEDDING_DIM:
        return vector[:EMBEDDING_DIM]
    return vector + [0.0] * (EMBEDDING_DIM - len(vector))


def embed_text(text: str):
    if AI_PROVIDER == "gemini":
        if not GEMINI_API_KEY:
            raise EmbeddingUnavailable("GEMINI_API_KEY is not set")
        try:
            resp = httpx.post(
                "https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent",
                params={"key": GEMINI_API_KEY},
                json={"content": {"parts": [{"text": text}]}},
                timeout=30,
            )
            resp.raise_for_status()
            return _pad([float(v) for v in resp.json()["embedding"]["values"]])
        except EmbeddingUnavailable:
            raise
        except Exception as e:
            raise EmbeddingUnavailable(f"Gemini embedding failed: {e}")
    if AI_PROVIDER == "openai":
        if not OPENAI_API_KEY:
            raise EmbeddingUnavailable("OPENAI_API_KEY is not set")
        try:
            resp = httpx.post(
                "https://api.openai.com/v1/embeddings",
                headers={"Authorization": f"Bearer {OPENAI_API_KEY}"},
                json={"model": "text-embedding-3-small", "input": text},
                timeout=30,
            )
            resp.raise_for_status()
            return _pad([float(v) for v in resp.json()["data"][0]["embedding"]])
        except EmbeddingUnavailable:
            raise
        except Exception as e:
            raise EmbeddingUnavailable(f"OpenAI embedding failed: {e}")
    raise EmbeddingUnavailable(f"AI_PROVIDER={AI_PROVIDER!r} does not provide embeddings")


def embed_project(project):
    return embed_text(f"{project.domain} {project.title} {project.description}")
