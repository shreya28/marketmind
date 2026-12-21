"""Language-model and embedding adapters.

Order of preference: local Ollama -> optional OpenAI-compatible provider (only if configured) ->
deterministic fallback. The platform never *needs* a model: callers get `None` and use templates.
"""

import hashlib
import logging
import math
import re
import time

import httpx

from app.core.config import get_settings
from app.models.ai import EMBED_DIM

log = logging.getLogger("app.llm")
_status_cache: dict[str, tuple[float, bool]] = {}
LEXICAL_MODEL = "lexical-hash-v1"


def _cached_up(key: str, probe) -> bool:
    now = time.monotonic()
    hit = _status_cache.get(key)
    if hit and now - hit[0] < 30:
        return hit[1]
    try:
        ok = bool(probe())
    except Exception:
        ok = False
    _status_cache[key] = (now, ok)
    return ok


def ollama_models() -> list[str]:
    s = get_settings()
    try:
        r = httpx.get(f"{s.ollama_base_url}/api/tags", timeout=2.0)
        r.raise_for_status()
        return [m["name"] for m in r.json().get("models", [])]
    except Exception:
        return []


def ollama_available(model: str) -> bool:
    return _cached_up(f"ollama:{model}", lambda: model in ollama_models())


def external_configured() -> bool:
    s = get_settings()
    return bool(s.external_llm_base_url and s.external_llm_api_key and s.external_llm_model)


def chat_backend() -> str:
    s = get_settings()
    if ollama_available(s.ollama_chat_model):
        return f"ollama:{s.ollama_chat_model}"
    if external_configured():
        return f"external:{s.external_llm_model}"
    return "deterministic"


def generate(prompt: str, *, system: str, json_mode: bool = False, max_tokens: int = 700) -> str | None:
    """Return model text, or None when no model is reachable (caller must fall back)."""
    s = get_settings()
    backend = chat_backend()
    try:
        if backend.startswith("ollama:"):
            body = {
                "model": s.ollama_chat_model,
                "stream": False,
                "options": {"temperature": 0.2, "num_predict": max_tokens},
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
            }
            if json_mode:
                body["format"] = "json"
            r = httpx.post(f"{s.ollama_base_url}/api/chat", json=body, timeout=s.ollama_timeout_s)
            r.raise_for_status()
            return r.json()["message"]["content"].strip()
        if backend.startswith("external:"):
            body = {
                "model": s.external_llm_model,
                "temperature": 0.2,
                "max_tokens": max_tokens,
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
            }
            if json_mode:
                body["response_format"] = {"type": "json_object"}
            r = httpx.post(
                f"{s.external_llm_base_url.rstrip('/')}/chat/completions",
                json=body,
                timeout=60,
                headers={"Authorization": f"Bearer {s.external_llm_api_key}"},
            )
            r.raise_for_status()
            return r.json()["choices"][0]["message"]["content"].strip()
    except Exception as exc:  # network/model errors degrade to deterministic output
        log.warning("llm generation failed on %s: %s", backend, exc)
        _status_cache.clear()
    return None


# ---------- embeddings ----------
_token = re.compile(r"[a-z0-9]+")


def lexical_embedding(text: str) -> list[float]:
    """Feature-hashed unigram+bigram vector (L2-normalised). Deterministic, offline, model-free.

    Captures lexical overlap only; used when no embedding model is available. Chunks record which
    embedding produced them so vectors from different models are never compared.
    """
    vec = [0.0] * EMBED_DIM
    toks = _token.findall(text.lower())
    grams = toks + [f"{a}_{b}" for a, b in zip(toks, toks[1:], strict=False)]
    for g in grams:
        h = int.from_bytes(hashlib.blake2b(g.encode(), digest_size=8).digest(), "little")
        vec[h % EMBED_DIM] += 1.0 if (h >> 63) & 1 else -1.0
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / norm for v in vec]


def embedding_model_name() -> str:
    s = get_settings()
    return f"ollama:{s.ollama_embed_model}" if ollama_available(s.ollama_embed_model) else LEXICAL_MODEL


def embed(texts: list[str], model_name: str | None = None) -> tuple[list[list[float]], str]:
    s = get_settings()
    model_name = model_name or embedding_model_name()
    if model_name.startswith("ollama:"):
        try:
            r = httpx.post(
                f"{s.ollama_base_url}/api/embed",
                timeout=s.ollama_timeout_s,
                json={"model": s.ollama_embed_model, "input": texts},
            )
            r.raise_for_status()
            vecs = r.json()["embeddings"]
            if vecs and len(vecs[0]) == EMBED_DIM:
                return vecs, model_name
            log.warning("embedding dimension mismatch; using lexical fallback")
        except Exception as exc:
            log.warning("ollama embedding failed: %s", exc)
        if model_name != LEXICAL_MODEL:
            raise RuntimeError("Embedding model unavailable")
    return [lexical_embedding(t) for t in texts], LEXICAL_MODEL
