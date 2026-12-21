from sqlalchemy import select

from app.agents import intent
from app.agents.graph import AGENTS, PLANS, call_tool, run_agents
from app.models.ai import AgentRun, ApprovalRequest
from app.models.geo import Place
from app.models.intelligence import FeasibilityAssessment, SwotAnalysis
from app.models.ops import Report
from tests.conftest import CENTER


def _run(db, text_):
    run = AgentRun(request=text_, status="queued")
    db.add(run)
    db.commit()
    run_agents(run.id, text_, None)  # synchronous in tests
    db.expire_all()
    return db.get(AgentRun, run.id)


def _gazetteer(db, region):
    db.add(
        Place(
            name="Tenkasi",
            place_type="town",
            latitude=CENTER[0],
            longitude=CENTER[1],
            region_id=region.id,
            external_ref="osm:node/test1",
        )
    )
    db.add(
        Place(
            name="Kadayanallur",
            place_type="town",
            latitude=9.0747,
            longitude=77.3426,
            region_id=region.id,
            external_ref="osm:node/test2",
        )
    )
    db.commit()


def test_intent_rules_and_entity_extraction(db, region):
    _gazetteer(db, region)
    u = intent.understand(
        db,
        "Assess whether opening a supermarket in Tenkasi with an investment of 50 lakh "
        "and 300 customers a day would be commercially viable",
    )
    assert u["intent"] == "feasibility" and u["category"] == "supermarket"
    assert [loc["name"] for loc in u["locations"]] == ["Tenkasi"]
    assert u["stated_assumptions"]["initial_investment"] == 5_000_000
    assert u["stated_assumptions"]["expected_daily_customers"] == 300
    assert intent.understand(db, "Prepare a SWOT for pharmacies")["intent"] == "swot"
    assert intent.understand(db, "Compare Tenkasi vs Kadayanallur for a cafe")["intent"] == "location_comparison"
    assert intent.parse_amount("₹1.2 crore") == 12_000_000


def test_full_feasibility_workflow(db, region, town):
    _gazetteer(db, region)
    run = _run(db, "Assess whether opening a supermarket in Tenkasi would be commercially viable.")
    assert run.status == "succeeded", run.error
    agents_seen = [s.agent for s in run.steps]
    for agent in PLANS["feasibility"]:
        assert agent in agents_seen, agent
    assert agents_seen[0] == "supervisor" and agents_seen[-1] == "supervisor"
    assert [s.seq for s in run.steps] == list(range(1, len(run.steps) + 1))
    res = run.result
    assert res["verified_facts"] and res["estimates"] and res["assumptions"] and res["recommendations"]
    assert "illustrative starting assumptions" in res["assumptions"][0]
    assert res["llm_backend"] == "deterministic" and res["ai_summary"] is None
    arts = res["artifacts"]
    assert db.get(FeasibilityAssessment, arts["feasibility_id"]) is not None
    assert db.get(SwotAnalysis, arts["swot_id"]).generated_by == "agent"
    assert db.get(Report, arts["report_id"]).report_type == "feasibility"
    ml_step = next(s for s in run.steps if s.agent == "ml")
    assert ml_step.status == "succeeded"  # tool ran; it reports insufficient data instead of inventing
    assert any("No ML estimate" in e for e in res["estimates"])


def test_tool_calls_are_validated(db):
    run = AgentRun(request="x", status="running")
    db.add(run)
    db.commit()
    state = {"run_id": run.id, "seq": 0}
    assert call_tool(state, "geographic", "analyse_location", {"lat": 999, "lon": 0, "category": "cafe"}) is None
    assert state["failures"][0]["error"] == "invalid tool arguments"
    db.expire_all()
    step = db.get(AgentRun, run.id).steps[0]
    assert step.status == "failed" and step.tool == "analyse_location"


def test_database_agent_requests_approval_not_action(db, region, town):
    from tests.conftest import add_business

    add_business(
        db, region, "Alpha Supermarket", "supermarket", town["s_100m"].latitude + 0.0001, town["s_100m"].longitude
    )
    db.commit()
    run = _run(db, "Check database health and duplicate records")
    assert run.status == "needs_approval"
    req = db.scalar(select(ApprovalRequest))
    assert req.status == "pending" and req.requested_by == "Database Management Agent"
    from app.models.geo import Business

    assert db.scalar(select(Business).where(Business.status == "archived")) is None  # nothing changed


def test_document_question_routes_to_research(db):
    run = _run(db, "According to the uploaded documents, what are the threats?")
    assert run.intent == "document_question"
    assert [s.agent for s in run.steps] == ["supervisor", "research", "supervisor"]
    assert "do not contain" in run.result["headline"]


def test_agents_api(analyst, viewer):
    assert viewer.post("/api/v1/agents/runs", json={"request": "Analyse the pharmacy market"}).status_code == 403
    cat = viewer.get("/api/v1/agents/catalog").json()
    assert len(cat["agents"]) == len(AGENTS) == 12
    assert {t["name"] for t in cat["tools"]} >= {"run_feasibility", "analyse_location", "answer_from_documents"}


def test_ml_that_does_not_beat_baseline_is_not_used():
    from app.agents.graph import _swot_points

    ml = {
        "available": True,
        "beats_baseline": False,
        "model": {"algorithm": "gradient_boosting", "version": 1},
        "metrics": {"test_rmse": 1.06, "baseline_rmse": 1.04},
        "cell": {"signal": "below_expected", "target": 1, "expected": 4.0},
        "dataset_size": 227,
    }
    points = _swot_points({"ml": ml})
    texts = [p["text"] for quadrant in points.values() for p in quadrant]
    assert not any("anchors predict" in t for t in texts)
    points = _swot_points({"ml": ml | {"beats_baseline": True}})
    texts = [p["text"] for quadrant in points.values() for p in quadrant]
    assert any("anchors predict" in t for t in texts)
