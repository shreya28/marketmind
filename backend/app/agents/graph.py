"""LangGraph multi-agent workflow.

    START -> supervisor -(plan[cursor])-> <specialist agent> -> supervisor -> ... -> synthesise -> END

The supervisor understands the request, chooses a plan of specialists and routes between them.
Each specialist calls validated tools, records its steps, and writes structured findings. A failing
agent is recorded and the workflow continues; the final answer says what could not be done.
"""

import json
import logging
import time
from datetime import UTC, datetime
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from pydantic import ValidationError
from sqlalchemy import select

from app.agents import intent as intent_mod
from app.agents.tools import TOOLS
from app.core.db import session_factory
from app.models.ai import AgentRun, AgentStep, ApprovalRequest
from app.models.geo import Region
from app.models.intelligence import FeasibilityAssessment, SwotAnalysis
from app.models.ops import Report
from app.rag import llm
from app.reports.builder import build, inr
from app.services import dbhealth
from app.services.feasibility import FeasibilityInputs
from app.services.taxonomy import category_label

log = logging.getLogger("app.agents")

AGENTS = {
    "supervisor": "Supervisor",
    "research": "Research Agent",
    "data_collection": "Data Collection Agent",
    "data_validation": "Data Validation Agent",
    "market_analysis": "Market Analysis Agent",
    "geographic": "Geographic Intelligence Agent",
    "competitor": "Competitor Intelligence Agent",
    "financial": "Financial Feasibility Agent",
    "ml": "Machine Learning Agent",
    "swot": "SWOT Analysis Agent",
    "report": "Report Generation Agent",
    "database": "Database Management Agent",
}

PLANS = {
    "feasibility": [
        "research",
        "data_collection",
        "data_validation",
        "geographic",
        "competitor",
        "financial",
        "ml",
        "swot",
        "report",
    ],
    "competitor_analysis": ["data_collection", "data_validation", "competitor", "geographic"],
    "swot": ["data_collection", "data_validation", "market_analysis", "geographic", "competitor", "ml", "swot"],
    "location_comparison": ["data_validation", "geographic", "ml"],
    "market_research": ["research", "data_collection", "data_validation", "market_analysis"],
    "document_question": ["research"],
    "database_health": ["database"],
    "report": ["data_collection", "market_analysis", "report"],
}

# Illustrative starting assumptions, used ONLY for fields the user did not state. Always labelled as
# assumptions in the output, never as market data, and users are told to replace them.
DEFAULT_ASSUMPTIONS = {
    "supermarket": dict(
        initial_investment=4_000_000,
        initial_inventory=1_500_000,
        monthly_rent=60_000,
        monthly_salaries=180_000,
        monthly_utilities=35_000,
        monthly_marketing=20_000,
        other_monthly_expenses=15_000,
        cogs_pct=82,
        expected_daily_customers=250,
        average_transaction_value=450,
        operating_days_per_month=30,
        ramp_up_months=6,
    ),
    "pharmacy": dict(
        initial_investment=1_200_000,
        initial_inventory=800_000,
        monthly_rent=25_000,
        monthly_salaries=60_000,
        monthly_utilities=8_000,
        monthly_marketing=5_000,
        other_monthly_expenses=5_000,
        cogs_pct=78,
        expected_daily_customers=90,
        average_transaction_value=350,
        operating_days_per_month=30,
        ramp_up_months=4,
    ),
    "restaurant": dict(
        initial_investment=2_500_000,
        initial_inventory=150_000,
        monthly_rent=50_000,
        monthly_salaries=160_000,
        monthly_utilities=40_000,
        monthly_marketing=15_000,
        other_monthly_expenses=15_000,
        cogs_pct=38,
        expected_daily_customers=150,
        average_transaction_value=250,
        operating_days_per_month=30,
        ramp_up_months=4,
    ),
    "_default": dict(
        initial_investment=1_500_000,
        initial_inventory=500_000,
        monthly_rent=30_000,
        monthly_salaries=60_000,
        monthly_utilities=10_000,
        monthly_marketing=8_000,
        other_monthly_expenses=5_000,
        cogs_pct=65,
        expected_daily_customers=60,
        average_transaction_value=400,
        operating_days_per_month=26,
        ramp_up_months=3,
    ),
}


class State(TypedDict, total=False):
    run_id: int
    user_id: int | None
    request: str
    intent: str
    category: str
    chosen_region_id: int | None  # the study area picked in the app
    region_id: int
    region_name: str
    locations: list[dict]
    stated_assumptions: dict
    plan: list[str]
    cursor: int
    findings: dict
    warnings: list[str]
    failures: list[dict]
    artifacts: dict
    seq: int


# ---------------- step recording ----------------


def _jsonable(x):
    return json.loads(json.dumps(x, default=str))


def _trim(out) -> dict:
    """Keep step logs readable: long lists are summarised."""
    if not isinstance(out, dict):
        return {"value": out}
    t = {}
    for k, v in out.items():
        if k == "cash_flow" and isinstance(v, list):
            t[k] = f"{len(v)} months"
        elif isinstance(v, list) and len(v) > 8:
            t[k] = v[:8] + [f"... {len(v) - 8} more"]
        else:
            t[k] = v
    return t


def _record(
    state: State,
    agent: str,
    action: str,
    status: str,
    *,
    tool: str | None = None,
    inp=None,
    out=None,
    error: str | None = None,
    ms: int = 0,
) -> None:
    state["seq"] = state.get("seq", 0) + 1
    with session_factory()() as db:
        db.add(
            AgentStep(
                run_id=state["run_id"],
                seq=state["seq"],
                agent=agent,
                action=action,
                status=status,
                tool=tool,
                input=_jsonable(inp or {}),
                output=_jsonable(_trim(out or {})),
                error=error,
                duration_ms=ms,
            )
        )
        db.commit()


def _fail(state: State, agent: str, error: str, tool: str | None = None) -> None:
    state.setdefault("failures", []).append({"agent": agent, "tool": tool, "error": error[:200]})


def call_tool(state: State, agent: str, tool_name: str, args: dict):
    """Validate arguments against the tool's schema, run it, and log the step either way."""
    tool = TOOLS[tool_name]
    started = time.perf_counter()
    try:
        parsed = tool.schema(**args)
    except ValidationError as exc:
        _record(
            state,
            agent,
            f"Rejected invalid call to {tool_name}",
            "failed",
            tool=tool_name,
            inp=args,
            error=json.dumps(exc.errors()[:3], default=str),
        )
        _fail(state, agent, "invalid tool arguments", tool_name)
        return None
    try:
        with session_factory()() as db:
            out = tool.fn(db, parsed)
            db.commit()
    except Exception as exc:
        log.exception("tool %s failed", tool_name)
        _record(
            state,
            agent,
            f"{tool.description} (failed)",
            "failed",
            tool=tool_name,
            inp=args,
            error=str(exc)[:500],
            ms=int((time.perf_counter() - started) * 1000),
        )
        _fail(state, agent, str(exc), tool_name)
        return None
    _record(
        state,
        agent,
        tool.description,
        "succeeded",
        tool=tool_name,
        inp=args,
        out=out,
        ms=int((time.perf_counter() - started) * 1000),
    )
    return out


def _primary_point(state: State) -> tuple[float, float, str]:
    locs = state.get("locations") or []
    if locs:
        return locs[0]["lat"], locs[0]["lon"], locs[0]["name"]
    with session_factory()() as db:
        r = db.get(Region, state["region_id"])
        return r.center_lat, r.center_lon, f"{r.name} (centre)"


def _put(state: State, key: str, value) -> State:
    f = dict(state.get("findings") or {})
    f[key] = value
    return {
        "findings": f,
        "seq": state.get("seq", 0),
        "failures": state.get("failures", []),
        "warnings": state.get("warnings", []),
        "artifacts": dict(state.get("artifacts", {})),
    }


# ---------------- supervisor ----------------


def supervisor(state: State) -> State:
    if "plan" in state:
        return {"cursor": state["cursor"] + 1}
    t0 = time.perf_counter()
    with session_factory()() as db:
        chosen = db.get(Region, state["chosen_region_id"]) if state.get("chosen_region_id") else None
        chosen = chosen or db.scalar(select(Region).where(Region.kind == "state").order_by(Region.id))
        u = intent_mod.understand(db, state["request"], chosen)
        # A place or district named in the request wins over the area picked in the app.
        named = next((loc["region_id"] for loc in u["locations"] if loc.get("region_id")), None)
        region = (db.get(Region, named) if named else None) or chosen
        region_id, region_name = region.id, region.name
    category = u["category"] or ("supermarket" if u["intent"] == "feasibility" else "general_retail")
    plan = PLANS[u["intent"]]
    warnings = []
    if not u["category"] and u["intent"] not in ("document_question", "database_health"):
        warnings.append(f"No business type was named, so '{category_label(category)}' was assumed.")
    if not u["locations"] and u["intent"] not in ("document_question", "database_health"):
        warnings.append(f"No known place was named, so the centre of {region_name} was used.")
    _record(
        state,
        "supervisor",
        f"Understood the request as '{u['intent'].replace('_', ' ')}' "
        f"({u['intent_method']}) and planned {len(plan)} steps",
        "succeeded",
        out={
            "intent": u["intent"],
            "category": category,
            "locations": [loc["name"] for loc in u["locations"]],
            "stated_assumptions": u["stated_assumptions"],
            "plan": [AGENTS[p] for p in plan],
        },
        ms=int((time.perf_counter() - t0) * 1000),
    )
    with session_factory()() as db:
        run = db.get(AgentRun, state["run_id"])
        run.intent, run.plan, run.status = u["intent"], [AGENTS[p] for p in plan], "running"
        db.commit()
    return {
        "intent": u["intent"],
        "category": category,
        "locations": u["locations"],
        "stated_assumptions": u["stated_assumptions"],
        "region_id": region_id,
        "region_name": region_name,
        "plan": plan,
        "cursor": 0,
        "findings": {},
        "warnings": warnings,
        "failures": [],
        "artifacts": {},
        "seq": state["seq"],
    }


def route(state: State) -> str:
    return state["plan"][state["cursor"]] if state["cursor"] < len(state["plan"]) else "synthesise"


# ---------------- specialists ----------------


def research(state: State) -> State:
    if state["intent"] == "document_question":
        return _put(
            state, "research", call_tool(state, "research", "answer_from_documents", {"query": state["request"]})
        )
    q = f"{category_label(state['category'])} {state['region_name']} {state['request']}"[:480]
    return _put(state, "research", call_tool(state, "research", "search_sources", {"query": q}))


def data_collection(state: State) -> State:
    return _put(
        state,
        "data_collection",
        call_tool(
            state,
            "data_collection",
            "count_businesses",
            {"region_id": state["region_id"], "category": state["category"]},
        ),
    )


def data_validation(state: State) -> State:
    out = call_tool(state, "data_validation", "check_provenance", {"region_id": state["region_id"]})
    s = _put(state, "data_validation", out)
    if out and out["n"]:
        if out["verified"] / out["n"] < 0.5:
            s["warnings"] = s["warnings"] + [
                f"Only {out['verified']} of {out['n']} regional records are analyst-verified; most come from "
                "OpenStreetMap and are unverified."
            ]
        if out["demo"]:
            s["warnings"] = s["warnings"] + [f"{out['demo']} records are demonstration data and are labelled as such."]
    return s


def market_analysis(state: State) -> State:
    return _put(
        state,
        "market_analysis",
        call_tool(state, "market_analysis", "market_structure", {"region_id": state["region_id"]}),
    )


def geographic(state: State) -> State:
    results = []
    targets = state.get("locations") or []
    if not targets:
        lat, lon, name = _primary_point(state)
        targets = [{"name": name, "lat": lat, "lon": lon}]
    for loc in targets[:4]:
        out = call_tool(
            state,
            "geographic",
            "analyse_location",
            {"lat": loc["lat"], "lon": loc["lon"], "category": state["category"]},
        )
        if out:
            results.append({"location": loc["name"], **out})
    return _put(state, "geographic", results)


def competitor(state: State) -> State:
    return _put(
        state,
        "competitor",
        call_tool(
            state, "competitor", "list_competitors", {"region_id": state["region_id"], "category": state["category"]}
        ),
    )


def financial(state: State) -> State:
    base = DEFAULT_ASSUMPTIONS.get(state["category"], DEFAULT_ASSUMPTIONS["_default"])
    stated = state.get("stated_assumptions") or {}
    lat, lon, loc_name = _primary_point(state)
    args = {**base, **stated, "business_type": category_label(state["category"]), "location_label": loc_name}
    out = call_tool(state, "financial", "run_feasibility", args)
    s = _put(
        state,
        "financial",
        out
        and {
            "result": out,
            "assumptions": args,
            "user_stated": sorted(stated),
            "defaulted": sorted(set(base) - set(stated)),
        },
    )
    if out:
        with session_factory()() as db:
            a = FeasibilityAssessment(
                title=f"{category_label(state['category'])} in {loc_name}",
                business_type=category_label(state["category"]),
                location_label=loc_name,
                region_id=state["region_id"],
                latitude=lat,
                longitude=lon,
                inputs=FeasibilityInputs(**args).model_dump(),
                results=out,
                created_by=state.get("user_id"),
            )
            db.add(a)
            db.commit()
            s["artifacts"]["feasibility_id"] = a.id
    return s


def ml(state: State) -> State:
    lat, lon, _ = _primary_point(state)
    return _put(
        state,
        "ml",
        call_tool(state, "ml", "predict_activity", {"region_id": state["region_id"], "lat": lat, "lon": lon}),
    )


def _swot_points(f: dict) -> dict:
    S, W, O, T = [], [], [], []  # noqa: E741  (SWOT quadrant initials)
    geo_list = f.get("geographic") or []
    if geo_list:
        g = geo_list[0]
        ind = {i["key"]: i for i in g["indicators"]}
        comp, act, anc, near = ind["competition"], ind["commercial_activity"], ind["anchors"], ind["nearest_competitor"]
        basis = f"Directory data within 2 km of {g['location']}"
        if comp["level"] == "low":
            S.append(
                {
                    "text": f"Few similar outlets nearby ({comp['value']} {comp['unit']})",
                    "evidence_type": "calculated",
                    "basis": basis,
                }
            )
        elif comp["level"] == "high":
            T.append(
                {
                    "text": f"Crowded local market ({comp['value']} {comp['unit']})",
                    "evidence_type": "calculated",
                    "basis": basis,
                }
            )
        if near["value"] is not None and near["value"] < 300:
            T.append(
                {
                    "text": f"A similar outlet is only {near['value']:.0f} m away",
                    "evidence_type": "calculated",
                    "basis": basis,
                }
            )
        if anc["level"] in ("high", "moderate"):
            S.append(
                {
                    "text": f"{anc['value']} footfall anchors (schools, hospitals, banks, transport) nearby",
                    "evidence_type": "calculated",
                    "basis": basis,
                }
            )
        else:
            W.append({"text": "Few footfall anchors nearby", "evidence_type": "calculated", "basis": basis})
        if act["level"] == "low":
            W.append(
                {
                    "text": f"Limited mapped commercial activity ({act['value']} {act['unit']})",
                    "evidence_type": "calculated",
                    "basis": basis,
                }
            )
    fin = (f.get("financial") or {}).get("result")
    if fin:
        b, p = fin["scenarios"]["base"], fin["scenarios"]["pessimistic"]
        basis = "Financial model on stated or illustrative assumptions"
        if b["monthly_operating_profit"] > 0:
            S.append(
                {
                    "text": f"Base case covers monthly costs with {b['break_even_headroom_pct']:.0f}% footfall "
                    "headroom",
                    "evidence_type": "assumption",
                    "basis": basis,
                }
            )
        else:
            W.append({"text": "Base case does not cover monthly costs", "evidence_type": "assumption", "basis": basis})
        if b["payback_months"] and b["payback_months"] > 36:
            W.append(
                {
                    "text": f"Long payback (about {b['payback_months']:.0f} months)",
                    "evidence_type": "assumption",
                    "basis": basis,
                }
            )
        if p["monthly_operating_profit"] < 0:
            T.append(
                {"text": "Pessimistic scenario loses money every month", "evidence_type": "assumption", "basis": basis}
            )
        top = fin["sensitivity"][0]
        T.append(
            {
                "text": f"Profit is most sensitive to {top['label'].lower()}",
                "evidence_type": "calculated",
                "basis": "Sensitivity analysis (±10%)",
            }
        )
    m = f.get("ml") or {}
    if m.get("available") and m.get("beats_baseline"):
        cell = m["cell"]
        basis = f"{m['model']['algorithm']} model, held-out RMSE {m['metrics']['test_rmse']:.2f}"
        if cell["signal"] == "below_expected":
            O.append(
                {
                    "text": f"Retail activity here is below what local anchors predict ({int(cell['target'])} "
                    f"recorded vs {cell['expected']:.1f} expected)",
                    "evidence_type": "calculated",
                    "basis": basis,
                }
            )
        elif cell["signal"] == "above_expected":
            T.append(
                {
                    "text": "Retail activity here is already above what local anchors predict",
                    "evidence_type": "calculated",
                    "basis": basis,
                }
            )
    dv = f.get("data_validation") or {}
    if dv.get("n") and dv["verified"] / dv["n"] < 0.5:
        W.append(
            {
                "text": "Most underlying business records are unverified community data",
                "evidence_type": "unverified",
                "basis": "Data Validation Agent",
            }
        )
    O.append(
        {
            "text": "Verify competitors and rents on the ground to firm up this assessment",
            "evidence_type": "ai_generated",
            "basis": "Recommended next step",
        }
    )
    return {"strengths": S, "weaknesses": W, "opportunities": O, "threats": T}


def swot(state: State) -> State:
    t0 = time.perf_counter()
    out = _swot_points(state.get("findings", {}))
    _, _, loc_name = _primary_point(state)
    with session_factory()() as db:
        sw = SwotAnalysis(
            title=f"{category_label(state['category'])}: {loc_name}",
            subject=state["request"][:300],
            region_id=state["region_id"],
            generated_by="agent",
            agent_run_id=state["run_id"],
            created_by=state.get("user_id"),
            **out,
        )
        db.add(sw)
        db.commit()
        swot_id = sw.id
    _record(
        state,
        "swot",
        f"Built a structured SWOT ({sum(len(v) for v in out.values())} points) from the other agents' findings",
        "succeeded",
        out={k: len(v) for k, v in out.items()},
        ms=int((time.perf_counter() - t0) * 1000),
    )
    s = _put(state, "swot", out)
    s["artifacts"]["swot_id"] = swot_id
    return s


def report(state: State) -> State:
    t0 = time.perf_counter()
    arts = state.get("artifacts") or {}
    if arts.get("feasibility_id"):
        rtype, params = "feasibility", {"assessment_id": arts["feasibility_id"]}
    else:
        rtype, params = "geographic_intelligence", {"region_id": state["region_id"], "category": state["category"]}
    try:
        with session_factory()() as db:
            title, content = build(db, rtype, params)
            r = Report(title=title, report_type=rtype, params=params, content=content, created_by=state.get("user_id"))
            db.add(r)
            db.commit()
            rid = r.id
    except Exception as exc:
        _record(state, "report", "Report generation failed", "failed", error=str(exc)[:500])
        _fail(state, "report", str(exc))
        return _put(state, "report", None)
    _record(
        state,
        "report",
        f"Generated the report '{title}'",
        "succeeded",
        tool="report_builder",
        inp={"type": rtype, **params},
        out={"report_id": rid, "sections": len(content["sections"])},
        ms=int((time.perf_counter() - t0) * 1000),
    )
    s = _put(state, "report", {"report_id": rid, "title": title})
    s["artifacts"]["report_id"] = rid
    return s


def database(state: State) -> State:
    out = call_tool(state, "database", "database_health", {})
    s = _put(state, "database", out)
    if out and out["duplicate_pairs"]:
        with session_factory()() as db:
            req = dbhealth.request_approval(db, "archive_duplicates", requested_by="Database Management Agent")
            db.commit()
            rid = req.id
        _record(
            state,
            "database",
            f"Asked for human approval to archive duplicates (request #{rid}); nothing was changed",
            "needs_approval",
            out={"approval_id": rid},
        )
        s["artifacts"]["approval_id"] = rid
    return s


# ---------------- synthesis ----------------


def _compose(state: State) -> dict:
    f = state.get("findings", {})
    facts, estimates, assumptions, recs = [], [], [], []
    headline = ""
    if (r := f.get("research")) and state["intent"] == "document_question":
        headline = r["answer"]
        if not r["grounded"]:
            recs.append("Upload a document that covers this question, then ask again.")
    if dc := f.get("data_collection"):
        facts.append(
            f"{dc['competitor_total']} {category_label(state['category']).lower()}-type outlets and "
            f"{dc['region_total']} businesses in total are recorded in {state['region_name']}."
        )
    if dv := f.get("data_validation"):
        src = ", ".join(f"{s['organisation']} ({s['records']})" for s in dv["sources"][:3]) or "none"
        facts.append(f"Data sources: {src}. Analyst-verified records: {dv['verified']} of {dv['n']}.")
    for g in f.get("geographic") or []:
        ind = {i["key"]: i for i in g["indicators"]}
        near = ind["nearest_competitor"]["value"]
        near_txt = f"{near:.0f} m away" if near is not None else "not found in the directory"
        facts.append(
            f"Around {g['location']}: {ind['competition']['value']} similar outlets and "
            f"{ind['commercial_activity']['value']} businesses within 2 km; nearest similar outlet "
            f"{near_txt}; {ind['anchors']['value']} footfall anchors."
        )
    if len(f.get("geographic") or []) > 1:
        best = min(
            f["geographic"], key=lambda g: next(i["value"] for i in g["indicators"] if i["key"] == "competition")
        )
        estimates.append(f"Of the locations compared, {best['location']} has the fewest similar outlets nearby.")
    if c := f.get("competitor"):
        facts.append(
            f"{c['count']} competitors found in the directory; {c['profiled']} have analyst profiles. "
            "Market share, revenue and ratings are not available from verified sources."
        )
    if ma := f.get("market_analysis"):
        top = ", ".join(f"{r['industry']} ({r['n']})" for r in ma["by_industry"][:4])
        facts.append(f"Largest recorded industries in {state['region_name']}: {top}.")
    if fin := (f.get("financial") or {}).get("result"):
        b = fin["scenarios"]["base"]
        headline = headline or fin["headline"]
        estimates.append(
            f"Base case: monthly revenue {inr(b['monthly_revenue'])}, operating profit "
            f"{inr(b['monthly_operating_profit'])}, break-even at "
            f"{b['break_even_daily_customers']:.0f} customers a day."
        )
        for name in ("optimistic", "pessimistic"):
            sc = fin["scenarios"][name]
            pb = f"{sc['payback_months']:.0f} months" if sc["payback_months"] else "not within 5 years"
            estimates.append(
                f"{name.capitalize()} case: operating profit {inr(sc['monthly_operating_profit'])} "
                f"a month; payback {pb}."
            )
        fi = f["financial"]
        if fi["defaulted"]:
            names = ", ".join(k.replace("_", " ") for k in fi["defaulted"][:6])
            more = " and others" if len(fi["defaulted"]) > 6 else ""
            assumptions.append(
                f"These figures use illustrative starting assumptions for {names}{more}. "
                "Replace them with real quotes in Feasibility Analysis."
            )
        if fi["user_stated"]:
            assumptions.append("Taken from your request: " + ", ".join(k.replace("_", " ") for k in fi["user_stated"]))
    if (m := f.get("ml")) is not None:
        if m.get("available") and not m.get("beats_baseline"):
            estimates.append(
                f"ML model ({m['model']['algorithm']}, v{m['model']['version']}) was not used: on held-out data "
                f"it does no better than a simple average (RMSE {m['metrics']['test_rmse']:.2f} vs "
                f"{m['metrics']['baseline_rmse']:.2f}), so its estimate for this area is not reliable."
            )
        elif m.get("available"):
            cell = m["cell"]
            estimates.append(
                f"ML model ({m['model']['algorithm']}, v{m['model']['version']}, trained on "
                f"{m['dataset_size']} grid cells, held-out RMSE {m['metrics']['test_rmse']:.2f}): this "
                f"area has {int(cell['target'])} recorded retail/food businesses against "
                f"{cell['expected']:.1f} expected ({cell['signal'].replace('_', ' ')})."
            )
        else:
            estimates.append(f"No ML estimate: {m.get('reason')}")
    if sw := f.get("swot"):
        facts.append(
            f"SWOT prepared: {len(sw['strengths'])} strengths, {len(sw['weaknesses'])} weaknesses, "
            f"{len(sw['opportunities'])} opportunities, {len(sw['threats'])} threats."
        )
    if db_ := f.get("database"):
        facts.append(
            f"Database {db_['database_size']} at migration {db_['migration_revision']}; data completeness "
            f"{db_['completeness_pct']}%; {db_['duplicate_pairs']} likely duplicate pairs."
        )
        recs += [f"{chk['label']}: {chk['detail']}." for chk in db_["checks"] if chk["status"] != "ok"]
        if state.get("artifacts", {}).get("approval_id"):
            recs.append(
                "Approve or reject the duplicate clean-up under Data Pipelines, Approvals. Nothing has "
                "been archived yet."
            )
    if state["intent"] in ("feasibility", "swot", "competitor_analysis", "location_comparison"):
        recs += [
            "Visit the shortlisted area and confirm the competitor list; mapped data is incomplete.",
            "Get real rent and staffing quotes and rerun the feasibility model.",
        ]
    if state.get("artifacts", {}).get("report_id"):
        recs.append("Open the generated report in Report Studio to review and export it as PDF or Excel.")
    for fail in state.get("failures", []):
        recs.append(f"{AGENTS.get(fail['agent'], fail['agent'])} could not complete: {fail['error']}")
    return {
        "headline": headline or (facts[0] if facts else "Analysis complete."),
        "verified_facts": facts,
        "estimates": estimates,
        "assumptions": assumptions,
        "recommendations": recs,
    }


def synthesise(state: State) -> State:
    t0 = time.perf_counter()
    answer = _compose(state)
    summary_ai = None
    if state["intent"] != "document_question" and (answer["verified_facts"] or answer["estimates"]):
        summary_ai = llm.generate(
            "Write a 3-sentence executive summary for a CEO using ONLY these points. Do not add numbers that are "
            "not present. Say that figures are estimates.\n\n"
            + "\n".join(answer["verified_facts"] + answer["estimates"] + answer["assumptions"]),
            system="You are a careful management consultant. Never invent facts.",
            max_tokens=220,
        )
    answer |= {
        "ai_summary": summary_ai,
        "warnings": state.get("warnings", []),
        "artifacts": state.get("artifacts", {}),
        "llm_backend": llm.chat_backend(),
        "citations": ((state.get("findings") or {}).get("research") or {}).get("citations", []),
    }
    _record(
        state,
        "supervisor",
        "Combined the specialists' findings into the final answer",
        "succeeded",
        out={k: len(v) for k, v in answer.items() if isinstance(v, list)},
        ms=int((time.perf_counter() - t0) * 1000),
    )
    with session_factory()() as db:
        run = db.get(AgentRun, state["run_id"])
        run.result, run.final_answer, run.llm_backend = answer, answer["headline"], answer["llm_backend"]
        pending = answer["artifacts"].get("approval_id")
        waiting = pending and db.get(ApprovalRequest, pending).status == "pending"
        run.status = "needs_approval" if waiting else "succeeded"
        run.finished_at = datetime.now(UTC)
        db.commit()
    return {}


SPECIALISTS = {
    "research": research,
    "data_collection": data_collection,
    "data_validation": data_validation,
    "market_analysis": market_analysis,
    "geographic": geographic,
    "competitor": competitor,
    "financial": financial,
    "ml": ml,
    "swot": swot,
    "report": report,
    "database": database,
}


def build_graph():
    g = StateGraph(State)
    g.add_node("supervisor", supervisor)
    for name, fn in SPECIALISTS.items():
        g.add_node(name, fn)
        g.add_edge(name, "supervisor")
    g.add_node("synthesise", synthesise)
    g.add_edge(START, "supervisor")
    g.add_conditional_edges("supervisor", route, {**{n: n for n in SPECIALISTS}, "synthesise": "synthesise"})
    g.add_edge("synthesise", END)
    return g.compile()


_graph = None


def run_agents(run_id: int, request: str, user_id: int | None, region_id: int | None = None) -> None:
    global _graph
    _graph = _graph or build_graph()
    try:
        _graph.invoke(
            {"run_id": run_id, "request": request, "user_id": user_id, "chosen_region_id": region_id, "seq": 0},
            config={"recursion_limit": 60},
        )
    except Exception as exc:
        log.exception("agent run %s failed", run_id)
        with session_factory()() as db:
            run = db.get(AgentRun, run_id)
            run.status, run.error, run.finished_at = "failed", str(exc)[:1000], datetime.now(UTC)
            db.commit()
