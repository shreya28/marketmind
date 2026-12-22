"""One OpenAI-compatible streaming client for every Scout provider.

Providers are tried in SCOUT_PROVIDER_ORDER. A provider is skipped when it is not configured, and abandoned (moving
on to the next) on HTTP 429, any HTTP error, a connection error, or no first token within
SCOUT_FIRST_TOKEN_TIMEOUT_S. Once a provider has produced text we stay with it: a failure mid-reply ends the reply
rather than mixing two models' words. When every provider fails the caller answers offline from the docs.
"""

import asyncio
import json
import logging
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field

import httpx

from app.core.config import Settings, get_settings

log = logging.getLogger("app.scout")
KNOWN = ("ollama", "groq", "gemini")


@dataclass(frozen=True)
class Provider:
    name: str
    kind: str  # "local" or "cloud": decides what the privacy guard lets through
    base_url: str
    model: str
    api_key: str | None = None
    extra: dict = field(default_factory=dict)

    @property
    def label(self) -> str:
        return "cloud" if self.kind == "cloud" else "local"


class ProviderError(Exception):
    def __init__(self, provider: str, reason: str):
        super().__init__(f"{provider}: {reason}")
        self.provider = provider
        self.reason = reason


def provider_order(s: Settings | None = None) -> list[str]:
    s = s or get_settings()
    names = [n.strip().lower() for n in (s.scout_provider_order or "ollama").split(",") if n.strip()]
    unknown = [n for n in names if n not in KNOWN]
    if unknown:
        log.warning("ignoring unknown Scout providers: %s", ", ".join(unknown))
    return [n for n in dict.fromkeys(names) if n in KNOWN]


def configured_providers(s: Settings | None = None) -> list[Provider]:
    """Providers in order, leaving out any that lack what they need (a cloud provider without a key)."""
    s = s or get_settings()
    out: list[Provider] = []
    for name in provider_order(s):
        if name == "ollama":
            out.append(Provider("ollama", "local", f"{s.ollama_base_url.rstrip('/')}/v1", s.ollama_chat_model))
        elif name == "groq" and s.groq_api_key:
            extra = {"reasoning_effort": s.groq_reasoning_effort} if "gpt-oss" in s.groq_model else {}
            out.append(Provider("groq", "cloud", s.groq_base_url.rstrip("/"), s.groq_model, s.groq_api_key, extra))
        elif name == "gemini" and s.gemini_api_key:
            out.append(Provider("gemini", "cloud", s.gemini_base_url.rstrip("/"), s.gemini_model, s.gemini_api_key))
    return out


def make_client() -> httpx.AsyncClient:
    """Separate so tests can swap in a mock transport."""
    return httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=3.0))


async def _deltas(
    client: httpx.AsyncClient, p: Provider, messages: list[dict], max_tokens: int
) -> AsyncIterator[tuple[str, str]]:
    """Yield ("text", chunk) for answer text and ("tick", "") for reasoning tokens (liveness only)."""
    body = {"model": p.model, "messages": messages, "stream": True, "temperature": 0.3, "max_tokens": max_tokens}
    body.update(p.extra)
    headers = {"Authorization": f"Bearer {p.api_key}"} if p.api_key else {}
    async with client.stream("POST", f"{p.base_url}/chat/completions", json=body, headers=headers) as r:
        if r.status_code == 429:
            raise ProviderError(p.name, "rate limited (429)")
        if r.status_code >= 400:
            raise ProviderError(p.name, f"HTTP {r.status_code}")
        async for line in r.aiter_lines():
            if not line.startswith("data:"):
                continue
            data = line[5:].strip()
            if data == "[DONE]":
                return
            try:
                delta = json.loads(data)["choices"][0].get("delta") or {}
            except (ValueError, KeyError, IndexError):
                continue
            if delta.get("content"):
                yield "text", delta["content"]
            elif delta.get("reasoning") or delta.get("reasoning_content"):
                yield "tick", ""


async def stream_reply(
    providers: list[Provider],
    build_messages: Callable[[Provider], list[dict] | None],
    *,
    max_tokens: int = 450,
    first_token_timeout: float | None = None,
) -> AsyncIterator[tuple[str, object]]:
    """Events: ("provider", Provider) once a provider starts answering, then ("text", str) chunks,
    then ("failed", [reasons]) if no provider answered. `build_messages` may return None to skip a provider
    (the privacy guard does this when a question must not leave the machine)."""
    timeout = first_token_timeout if first_token_timeout is not None else get_settings().scout_first_token_timeout_s
    reasons: list[str] = []
    async with make_client() as client:
        for p in providers:
            messages = build_messages(p)
            if messages is None:
                reasons.append(f"{p.name}: skipped by privacy guard")
                continue
            gen = _deltas(client, p, messages, max_tokens).__aiter__()
            try:
                started = False
                loop = asyncio.get_running_loop()
                deadline = loop.time() + timeout
                while not started:
                    kind, chunk = await asyncio.wait_for(gen.__anext__(), max(0.01, deadline - loop.time()))
                    if kind == "text":
                        started = True
                        yield "provider", p
                        yield "text", chunk
            except StopAsyncIteration:
                reasons.append(f"{p.name}: empty reply")
                continue
            except TimeoutError:
                reasons.append(f"{p.name}: no first token within {timeout:g} s")
                await gen.aclose()
                continue
            except ProviderError as exc:
                reasons.append(str(exc))
                continue
            except (httpx.HTTPError, OSError) as exc:
                reasons.append(f"{p.name}: {type(exc).__name__}")
                continue
            try:
                async for kind, chunk in gen:
                    if kind == "text":
                        yield "text", chunk
            except (ProviderError, httpx.HTTPError, OSError) as exc:
                log.warning("Scout provider %s failed mid-reply: %s", p.name, exc)
                yield "text", " …(the reply was cut off)"
            return
    log.info("Scout providers all failed: %s", "; ".join(reasons))
    yield "failed", reasons
