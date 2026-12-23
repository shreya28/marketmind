"""Scout, the in-app guide: status, a streamed chat turn, and the action gate that validates and audits every
UI action Scout takes. Every route needs a signed-in user; chat and actions are rate limited per user."""

import json
from typing import Literal

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.core.config import get_settings
from app.core.db import get_db
from app.core.deps import ROLE_RANK, require_viewer
from app.core.errors import AppError, NotFound
from app.core.security import RateLimiter
from app.models.geo import Place
from app.models.user import User
from app.rag import llm
from app.scout import chat, commands, live_data
from app.scout.actions import ActionRejected, validate_action
from app.scout.knowledge import MODULE_KEYS, knowledge
from app.scout.providers import configured_providers, provider_order
from app.services import audit

router = APIRouter(prefix="/scout", tags=["scout"])
chat_limiter = RateLimiter(max_events=20, window_s=300)
action_limiter = RateLimiter(max_events=120, window_s=300)
MAX_QUESTION = 600
MAX_HISTORY = 6


def _enabled() -> None:
    if not get_settings().scout_enabled:
        raise NotFound("Scout is switched off on this server.")


def _allowed_modules(user: User) -> set[str]:
    rank = ROLE_RANK.get(user.role, 0)
    return {m["key"] for m in knowledge()["modules"] if rank >= ROLE_RANK[m["role"]]}


@router.get("/places/{place_id}")
def place(place_id: int, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    """Name and centre of a town or village, so a validated set_map_view can fly the map there (read-only)."""
    p = db.get(Place, place_id)
    if not p:
        raise NotFound("Place not found.")
    return {"id": p.id, "name": p.name, "latitude": p.latitude, "longitude": p.longitude, "region_id": p.region_id}


@router.get("/status")
def status(user: User = Depends(require_viewer)):
    s = get_settings()
    providers = configured_providers(s)
    label = "offline"
    for p in providers:
        if p.kind == "cloud" or llm.ollama_available(p.model):
            label = p.label
            break
    return {
        "enabled": s.scout_enabled,
        "label": label,
        "order": provider_order(s),
        "providers": [{"name": p.name, "kind": p.kind} for p in providers],
        "modules": sorted(_allowed_modules(user)),
    }


class HistoryItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["user", "assistant"]
    text: str = Field(max_length=1200)
    label: Literal["cloud", "local", "offline"] | None = None


class ChatIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(min_length=1, max_length=MAX_QUESTION)
    page: Literal[tuple(MODULE_KEYS)] | None = None  # type: ignore[valid-type]
    region_id: int | None = Field(default=None, ge=1)
    history: list[HistoryItem] = Field(default_factory=list, max_length=MAX_HISTORY)


def _rate_limited(limiter: RateLimiter, user: User, what: str) -> None:
    if not limiter.hit(f"user:{user.id}"):
        raise AppError(f"Too many {what}. Give it a few minutes.", code="rate_limited", status_code=429)


@router.post("/chat")
async def chat_turn(body: ChatIn, user: User = Depends(require_viewer), db: Session = Depends(get_db)):
    _enabled()
    _rate_limited(chat_limiter, user, "messages to Scout")
    allowed = _allowed_modules(user)
    page = body.page if body.page in allowed else None

    def prepare() -> chat.Turn:
        plan = commands.plan_for(body.question, page, db, user)
        facts = live_data.gather(db, body.question, body.region_id)
        return chat.Turn(
            question=body.question.strip(),
            page=page,
            allowed=allowed,
            history=[h.model_dump() for h in body.history],
            plan=plan,
            facts=facts,
        )

    turn = await run_in_threadpool(prepare)

    async def ndjson():
        async for event in chat.run_turn(turn):
            yield json.dumps(event, ensure_ascii=False) + "\n"

    return StreamingResponse(
        ndjson(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )


class ActionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: dict
    source: Literal["chat", "tour", "ui"]


@router.post("/actions")
def run_action(body: ActionIn, request: Request, user: User = Depends(require_viewer), db: Session = Depends(get_db)):
    """The browser asks here before every Scout action. Valid actions are audited (name and arguments only)."""
    _enabled()
    _rate_limited(action_limiter, user, "Scout actions")
    try:
        action = validate_action(body.action, db, user)
    except ActionRejected as exc:
        raise AppError(str(exc), code="action_rejected") from exc
    args = {k: v for k, v in action.items() if k != "name"}
    audit.record(
        db,
        user_id=user.id,
        action="scout.action",
        entity_type="scout",
        entity_id=action["name"],
        summary=action["name"],
        details={"args": args, "source": body.source},
        ip=request.client.host if request.client else None,
    )
    db.commit()
    return {"action": action}
