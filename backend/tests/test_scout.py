"""Scout: provider fallback, offline mode, the action allow-list, the cloud privacy guard and the rate limit.
Cloud providers are never called for real: a mock transport stands in for their HTTP APIs."""

import asyncio
import json
from pathlib import Path

import httpx
import pytest

from app.core.config import Settings
from app.models.geo import Place
from app.scout import chat, privacy, providers
from app.scout.commands import Plan
from app.scout.providers import Provider, configured_providers, stream_reply
from tests.conftest import add_business

GROQ = Provider("groq", "cloud", "https://groq.test/v1", "m-groq", "k1")
GEMINI = Provider("gemini", "cloud", "https://gemini.test/v1", "m-gemini", "k2")
OLLAMA = Provider("ollama", "local", "http://ollama.test/v1", "m-local")


def _sse(*chunks: str) -> bytes:
    lines = [f"data: {json.dumps({'choices': [{'delta': {'content': c}}]})}\n\n" for c in chunks]
    return ("".join(lines) + "data: [DONE]\n\n").encode()


def _mock(monkeypatch, handler):
    calls: list[str] = []

    async def wrapped(request: httpx.Request):
        calls.append(request.url.host)
        return await handler(request)

    monkeypatch.setattr(providers, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(wrapped)))
    return calls


def _collect(gen) -> list:
    async def run():
        return [e async for e in gen]

    return asyncio.run(run())


def _plain(_p):
    return [{"role": "user", "content": "hi"}]


# ---------- providers ----------
def test_provider_order_skips_cloud_without_keys():
    s = Settings(scout_provider_order="groq, gemini, ollama, bogus", groq_api_key="x", gemini_api_key=None)
    assert [p.name for p in configured_providers(s)] == ["groq", "ollama"]
    groq = configured_providers(s)[0]
    assert groq.kind == "cloud" and groq.extra == {"reasoning_effort": "low"}  # gpt-oss default model
    assert [p.name for p in configured_providers(Settings(scout_provider_order=""))] == ["ollama"]


def test_blank_env_values_keep_defaults():
    s = Settings(scout_first_token_timeout_s="", groq_model="", scout_enabled="")
    assert s.scout_first_token_timeout_s == 10.0 and s.groq_model == "openai/gpt-oss-120b" and s.scout_enabled


def test_429_falls_through_to_next_provider(monkeypatch):
    async def handler(req):
        if req.url.host == "groq.test":
            return httpx.Response(429, json={"error": "rate"})
        return httpx.Response(200, content=_sse("Hello ", "there."))

    calls = _mock(monkeypatch, handler)
    events = _collect(stream_reply([GROQ, GEMINI], _plain, first_token_timeout=2))
    assert calls == ["groq.test", "gemini.test"]
    assert events[0] == ("provider", GEMINI)
    assert "".join(v for k, v in events if k == "text") == "Hello there."


def test_error_and_slow_first_token_fall_through_in_order(monkeypatch):
    async def slow():
        await asyncio.sleep(1.0)
        yield _sse("too late")

    async def handler(req):
        if req.url.host == "groq.test":
            return httpx.Response(500)
        if req.url.host == "gemini.test":
            return httpx.Response(200, content=slow())
        return httpx.Response(200, content=_sse("local answer"))

    calls = _mock(monkeypatch, handler)
    events = _collect(stream_reply([GROQ, GEMINI, OLLAMA], _plain, first_token_timeout=0.2))
    assert calls == ["groq.test", "gemini.test", "ollama.test"]
    assert events[0] == ("provider", OLLAMA)


def test_all_providers_failing_reports_failure(monkeypatch):
    async def handler(req):
        raise httpx.ConnectError("refused", request=req)

    _mock(monkeypatch, handler)
    events = _collect(stream_reply([GROQ, OLLAMA], _plain, first_token_timeout=1))
    assert events[-1][0] == "failed" and len(events[-1][1]) == 2


def test_chat_is_offline_and_extractive_when_no_model(viewer):
    r = viewer.post("/api/v1/scout/chat", json={"question": "How does feasibility work?", "page": "feasibility"})
    assert r.status_code == 200
    events = [json.loads(line) for line in r.text.splitlines()]
    assert {"type": "meta", "label": "offline", "provider": None} in events
    text = "".join(e["text"] for e in events if e["type"] == "delta")
    assert "Feasibility analysis" in text and "deterministic" in text.lower()
    assert events[-1] == {"type": "done"}


# ---------- privacy ----------
def _turn(question: str, facts: list[dict], history: list[dict] | None = None) -> chat.Turn:
    return chat.Turn(
        question=question,
        page="overview",
        allowed={"overview", "feasibility"},
        history=history or [],
        plan=Plan(),
        facts=facts,
    )


SAFE = {"label": "Active businesses mapped", "value": "568", "source": "db", "cloud_safe": True}
PRIVATE = {
    "label": "Feasibility 3",
    "value": "Ravi's Bakery plan, payback about 31 months",
    "source": "db",
    "cloud_safe": False,
}


def test_cloud_gets_only_cloud_safe_facts_local_gets_all():
    t = _turn("how many businesses and what about feasibility 3?", [SAFE, PRIVATE])
    cloud = json.dumps(chat.build_messages(t, GROQ))
    local = json.dumps(chat.build_messages(t, OLLAMA))
    assert "568" in cloud and "Ravi's Bakery" not in cloud
    assert "Ravi's Bakery" in local


def test_personal_data_never_goes_to_cloud():
    for q in ("call me on 98765 43210", "mail ravi@example.com the list", "my PAN is ABCDE1234F"):
        t = _turn(q, [SAFE])
        assert chat.build_messages(t, GROQ) is None, q
        assert chat.build_messages(t, OLLAMA) is not None
    history = [
        {"role": "user", "text": "I'm on +91 9876543210"},
        {"role": "assistant", "text": "local", "label": "local"},
        {"role": "assistant", "text": "cloud reply", "label": "cloud"},
    ]
    assert privacy.cloud_safe_history(history) == [history[2]]


def test_document_questions_are_handed_off_without_calling_a_model(monkeypatch):
    async def handler(req):
        raise AssertionError("no provider may be called for document questions")

    _mock(monkeypatch, handler)
    events = _collect(chat.run_turn(_turn("what does my uploaded document say about rent?", []), [GROQ]))
    assert any(e["type"] == "delta" and "research assistant" in e["text"] for e in events)


def test_business_facts_are_cloud_safe_only_for_osm_records_and_never_carry_contacts(db, region, viewer):
    osm = add_business(
        db,
        region,
        "Sri Murugan Stores",
        "supermarket",
        8.95,
        77.3,
        external_ref="osm:node/1",
        phone="+91 98765 43210",
        locality="Tenkasi",
    )
    typed = add_business(db, region, "Home Tuition Centre", "school", 8.96, 77.31, phone="+91 91234 56789")
    db.commit()
    from app.scout import live_data

    a = live_data.gather(db, f"tell me about business {osm.id}", region.id)[0]
    b = live_data.gather(db, f"tell me about business {typed.id}", region.id)[0]
    assert a["cloud_safe"] is True and b["cloud_safe"] is False
    assert "98765" not in json.dumps(a) and "91234" not in json.dumps(b)


# ---------- actions ----------
def _act(client, action: dict):
    return client.post("/api/v1/scout/actions", json={"action": action, "source": "chat"})


def test_valid_action_is_audited_with_name_and_args_only(viewer, admin):
    r = _act(viewer, {"name": "navigate_to_module", "module": "feasibility"})
    assert r.status_code == 200 and r.json()["action"] == {"name": "navigate_to_module", "module": "feasibility"}
    logs = admin.get("/api/v1/admin/audit-logs?action=scout.action").json()["items"]
    assert logs[0]["details"] == {"args": {"module": "feasibility"}, "source": "chat"}


@pytest.mark.parametrize(
    "action",
    [
        {"name": "delete_business", "id": 1},
        {"name": "navigate_to_module", "module": "billing"},
        {"name": "navigate_to_module", "module": "geo", "extra": 1},
        {"name": "set_map_view", "zoom": 30},
        {"name": "set_map_view", "layer": "satellite"},
        {"name": "apply_filters", "module": "directory", "filters": {"category": "casino"}},
        {"name": "apply_filters", "module": "reports", "filters": {}},
        {"name": "open_record", "kind": "business", "id": 999999},
        {"name": "open_record", "kind": "user", "id": 1},
        {"name": "set_map_view", "place_id": 999999},
        {"name": "toggle_quiet_mode", "on": "loud"},
    ],
)
def test_invalid_actions_are_rejected(viewer, action):
    r = _act(viewer, action)
    assert r.status_code == 400 and r.json()["error"]["code"] == "action_rejected", r.text


def test_viewer_is_never_steered_to_admin(viewer, admin):
    assert _act(viewer, {"name": "navigate_to_module", "module": "admin"}).status_code == 400
    assert _act(viewer, {"name": "highlight_element", "panel": "admin.audit"}).status_code == 400
    assert _act(admin, {"name": "navigate_to_module", "module": "admin"}).status_code == 200
    r = viewer.post("/api/v1/scout/chat", json={"question": "take me to the admin page", "page": "overview"})
    events = [json.loads(x) for x in r.text.splitlines()]
    assert not any(e["type"] == "action" for e in events)
    assert any(e["type"] == "say" and "role" in e["text"] for e in events)


def test_commands_become_validated_actions(viewer, db, region):
    place = Place(
        name="Pavoorchatram",
        place_type="town",
        latitude=8.91,
        longitude=77.37,
        region_id=region.id,
        external_ref="test:1",
    )
    db.add(place)
    db.commit()
    r = viewer.post(
        "/api/v1/scout/chat", json={"question": "show me Pavoorchatram on the map in 3D", "page": "overview"}
    )
    actions = [json.loads(x)["action"] for x in r.text.splitlines() if json.loads(x)["type"] == "action"]
    assert actions == [
        {"name": "navigate_to_module", "module": "geo"},
        {"name": "set_map_view", "place_id": place.id, "zoom": 14, "view": "3d"},
    ]
    r = viewer.post("/api/v1/scout/chat", json={"question": "delete business 5 for me", "page": "directory"})
    assert not any(json.loads(x)["type"] == "action" for x in r.text.splitlines())


# ---------- limits and auth ----------
def test_chat_requires_sign_in_and_caps_input(anon, viewer):
    assert anon.post("/api/v1/scout/chat", json={"question": "hi"}).status_code == 401
    assert anon.get("/api/v1/scout/status").status_code == 401
    assert viewer.post("/api/v1/scout/chat", json={"question": "x" * 601}).status_code == 422
    too_long = [{"role": "user", "text": "hi"}] * 7
    assert viewer.post("/api/v1/scout/chat", json={"question": "hi", "history": too_long}).status_code == 422


def test_chat_rate_limit_per_user(viewer, analyst):
    for _ in range(20):
        assert viewer.post("/api/v1/scout/chat", json={"question": "quiet mode"}).status_code == 200
    r = viewer.post("/api/v1/scout/chat", json={"question": "quiet mode"})
    assert r.status_code == 429 and r.json()["error"]["code"] == "rate_limited"
    assert analyst.post("/api/v1/scout/chat", json={"question": "quiet mode"}).status_code == 200


def test_status_reports_offline_without_models(viewer):
    s = viewer.get("/api/v1/scout/status").json()
    assert s["label"] == "offline" and s["order"] == ["ollama"] and "admin" not in s["modules"]


# ---------- knowledge ----------
def test_knowledge_files_match_their_sources():
    root = Path(__file__).resolve().parents[2]
    if not (root / "docs").is_dir():
        pytest.skip("docs/ not present (container build)")
    from scripts.build_scout_knowledge import OUT_BACKEND, OUT_FRONTEND, render

    expected = render()
    assert OUT_BACKEND.read_text(encoding="utf-8") == expected, "run: python -m scripts.build_scout_knowledge"
    assert OUT_FRONTEND.read_text(encoding="utf-8") == expected, "run: python -m scripts.build_scout_knowledge"


def test_place_lookup_for_map_view(viewer, anon, db, region):
    place = Place(
        name="Alangulam", place_type="town", latitude=8.86, longitude=77.5, region_id=region.id, external_ref="test:2"
    )
    db.add(place)
    db.commit()
    assert viewer.get(f"/api/v1/scout/places/{place.id}").json() == {
        "id": place.id,
        "name": "Alangulam",
        "latitude": 8.86,
        "longitude": 77.5,
        "region_id": region.id,
    }
    assert viewer.get("/api/v1/scout/places/999999").status_code == 404
    assert anon.get(f"/api/v1/scout/places/{place.id}").status_code == 401
