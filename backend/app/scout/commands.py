"""Deterministic command rules: plain requests ("take me to feasibility", "show pharmacies on the map") become
allow-listed actions. The language model never proposes actions; its output is only ever shown as text, so a
prompt-injected model or document cannot make Scout do anything.
"""

import re
from dataclasses import dataclass, field

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.models.geo import Place
from app.models.user import User
from app.scout.actions import ActionRejected, validate_action
from app.scout.knowledge import knowledge, module_by_key, modules_named_in
from app.scout.live_data import _category_in
from app.services.taxonomy import INDUSTRIES

_GO = re.compile(r"\b(take me to|go to|open|show me|navigate to|jump to|bring up|switch to)\b")
_RECORD = re.compile(
    r"\b(open|show( me)?|go to|take me to)\s+(the\s+)?"
    r"(business|competitor|project|feasibility(?: assessment)?|assessment)\s+(?:#|no\.?\s*|id\s*)?(\d{1,9})\b"
)
_TOUR = re.compile(r"\b(give me the tour|start (the )?tour|take the tour|tour|walk me through|show me around)\b")
_NEXT = re.compile(r"^(next|next step|continue( the tour)?)\W*$")
_HELP = re.compile(
    r"\b(what am i looking at|explain this page|what is this page|what does this page do|help with this page)\b"
)
_QUIET_ON = re.compile(r"\b(be quiet|quiet mode|focus mode|stop talking|shush|hush|mute)\b")
_QUIET_OFF = re.compile(r"\b(talk again|unmute|quiet mode off|turn off quiet|stop (the )?quiet)\b")
_WRITE = re.compile(
    r"\b(create|add|edit|update|delete|remove|approve|reject|import|export|download|run|train|upload|"
    r"generate|verify|archive|restore|save|trigger|start (a|the) (pipeline|agent|run))\b"
)
_LAYERS = {
    "contour": "contours",
    "heat": "heat",
    "hexagon": "hex",
    "gap": "gaps",
    "cluster": "clusters",
    "business points": "points",
    "dots": "points",
}
_PANEL_WORDS = re.compile(r"\b(where is|where are|point to|highlight|show me the|scroll to|find the)\b")


@dataclass
class Plan:
    actions: list[dict] = field(default_factory=list)  # validated, executed automatically, in order
    suggestions: list[dict] = field(default_factory=list)  # validated, shown as buttons the user clicks
    say: list[str] = field(default_factory=list)  # narration, shown before anything happens
    command_only: bool = False  # True when the request is fully handled without a language model


def _title(key: str) -> str:
    return module_by_key(key)["title"]


def _add(plan: Plan, raw: dict, db: Session, user: User, say: str, *, auto: bool = True) -> bool:
    try:
        action = validate_action(raw, db, user)
    except ActionRejected as exc:
        plan.say.append(f"I can't do that: {exc}")
        return False
    (plan.actions if auto else plan.suggestions).append(action)
    if say:
        plan.say.append(say)
    return True


def plan_for(question: str, page: str | None, db: Session, user: User) -> Plan:
    q = question.strip().lower()
    plan = Plan()

    if _QUIET_OFF.search(q):
        _add(plan, {"name": "toggle_quiet_mode", "on": False}, db, user, "Quiet mode off. I'll chip in now and then.")
        plan.command_only = True
        return plan
    if _QUIET_ON.search(q):
        _add(plan, {"name": "toggle_quiet_mode", "on": True}, db, user, "Going quiet. Poke me when you need me.")
        plan.command_only = True
        return plan
    if _NEXT.match(q):
        _add(plan, {"name": "next_step"}, db, user, "")
        plan.command_only = True
        return plan
    if _TOUR.search(q) and not _WRITE.search(q):
        _add(plan, {"name": "start_tour"}, db, user, "Right, let's take the tour.")
        plan.command_only = True
        return plan
    if _HELP.search(q):
        _add(plan, {"name": "open_help_for_current_page"}, db, user, "Here's what's on this page.")
        plan.command_only = True
        return plan

    writes = bool(_WRITE.search(q))

    m = _RECORD.search(q)
    if m and not writes:
        kind = {"assessment": "feasibility", "feasibility assessment": "feasibility"}.get(m.group(4), m.group(4))
        if _add(
            plan,
            {"name": "open_record", "kind": kind, "id": int(m.group(5))},
            db,
            user,
            f"Opening {kind} {m.group(5)}…",
        ):
            plan.command_only = True
        return plan

    named = modules_named_in(q)

    # Map view: "show me Pavoorchatram on the map", "hexagons in 3D".
    if "map" in q or page == "geo":
        view: dict = {"name": "set_map_view"}
        place = None
        for row in db.execute(
            select(Place.id, Place.name)
            .where(
                Place.place_type.in_(["town", "city", "village"]),
                func.length(Place.name) >= 3,
                func.strpos(q, func.lower(Place.name)) > 0,
            )
            .order_by(func.length(Place.name).desc(), case({"city": 0, "town": 1}, value=Place.place_type, else_=2))
        ).all():
            if re.search(rf"\b{re.escape(row.name.lower())}\b", q):
                place = row
                break
        if place:
            view.update(place_id=place.id, zoom=14)
        if re.search(r"\b3d\b", q):
            view["view"] = "3d"
        elif re.search(r"\b2d\b", q):
            view["view"] = "2d"
        for word, layer in _LAYERS.items():
            if word in q:
                view["layer"] = layer
                break
        if len(view) > 1 and not writes:
            if page != "geo":
                _add(plan, {"name": "navigate_to_module", "module": "geo"}, db, user, "Over to the map…")
            what = f"Centring on {place.name}" if place else "Adjusting the map"
            _add(plan, view, db, user, f"{what}…")

    # Filters on a visible table or map: "only pharmacies", "filter to healthcare".
    if re.search(r"\b(only|filter|just show|show only)\b", q) and not writes:
        filters: dict = {}
        cat = _category_in(q)
        if cat:
            filters["category"] = cat
        else:
            ind = next((i for i in INDUSTRIES if re.search(rf"\b{re.escape(i.lower())}\b", q)), None)
            if ind:
                filters["industry"] = ind
        for v in ("needs review", "unverified", "verified"):
            if v in q:
                filters["verification"] = v.replace(" ", "_")
                break
        if filters:
            target = "geo" if "map" in q else (page if page in ("overview", "directory", "geo") else "directory")
            if page != target:
                _add(
                    plan, {"name": "navigate_to_module", "module": target}, db, user, f"Taking you to {_title(target)}…"
                )
            _add(plan, {"name": "apply_filters", "module": target, "filters": filters}, db, user, "Filtering…")

    # Plain navigation: "take me to feasibility".
    if not plan.actions and named and _GO.search(q):
        target = named[0]
        if writes:
            # Scout never does the write itself; it offers the way there and explains the steps.
            _add(plan, {"name": "navigate_to_module", "module": target}, db, user, "", auto=False)
        else:
            _add(plan, {"name": "navigate_to_module", "module": target}, db, user, f"Taking you to {_title(target)}…")

    # Point at a panel on the current page: "where is the business mix?"
    if not plan.actions and page and _PANEL_WORDS.search(q):
        for p in next((m["panels"] for m in knowledge()["modules"] if m["key"] == page), []):
            if p["title"].lower() in q:
                _add(
                    plan,
                    {"name": "highlight_element", "panel": p["key"]},
                    db,
                    user,
                    f"That's the {p['title'].lower()}, here.",
                )
                break

    plan.command_only = bool(plan.actions) and not re.search(r"\b(why|how|what|explain|tell me)\b", q)
    return plan
