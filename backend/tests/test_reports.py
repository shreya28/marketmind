import io

import pytest
from openpyxl import load_workbook
from pypdf import PdfReader

from app.models.intelligence import FeasibilityAssessment, SwotAnalysis
from app.reports.builder import inr
from app.services.feasibility import FeasibilityInputs, run
from tests.test_feasibility import BASE


@pytest.fixture
def assessment(db, region):
    a = FeasibilityAssessment(
        title="Supermarket",
        business_type="Supermarket",
        location_label="Tenkasi",
        region_id=region.id,
        latitude=8.9594,
        longitude=77.3152,
        inputs=FeasibilityInputs(**BASE).model_dump(),
        results=run(FeasibilityInputs(**BASE)),
    )
    db.add(a)
    db.commit()
    return a


def test_indian_number_format():
    assert inr(3_000_000) == "₹30,00,000"
    assert inr(-1_234_567.4) == "−₹12,34,567"
    assert inr(999) == "₹999"


def test_feasibility_report_figures_match_engine(analyst, assessment, town):
    r = analyst.post("/api/v1/reports", json={"report_type": "feasibility", "params": {"assessment_id": assessment.id}})
    assert r.status_code == 201, r.text
    content = r.json()["content"]
    scen = next(s for s in content["sections"] if s["key"] == "scenarios")
    row = next(row for row in scen["tables"][0]["rows"] if row[0] == "Monthly revenue")
    assert row[2] == inr(assessment.results["scenarios"]["base"]["monthly_revenue"]) == "₹30,00,000"
    chart = scen["charts"][0]["series"][0]["values"]
    assert chart[1] == assessment.results["scenarios"]["base"]["monthly_operating_profit"]
    assert any(ref["organisation"] for ref in content["references"]) or content["references"] == []
    assert content["limitations"]


def test_exports_pdf_xlsx_csv(analyst, assessment):
    rid = analyst.post(
        "/api/v1/reports", json={"report_type": "feasibility", "params": {"assessment_id": assessment.id}}
    ).json()["id"]
    pdf = analyst.get(f"/api/v1/reports/{rid}/export/pdf")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    reader = PdfReader(io.BytesIO(pdf.content))
    assert len(reader.pages) >= 3
    text = "".join(p.extract_text() for p in reader.pages)
    assert "₹30,00,000" in text and "Page 2 of" in text and "References" in text
    xlsx = analyst.get(f"/api/v1/reports/{rid}/export/xlsx")
    wb = load_workbook(io.BytesIO(xlsx.content))
    assert "References" in wb.sheetnames and len(wb.sheetnames) >= 4
    csv = analyst.get(f"/api/v1/reports/{rid}/export/csv")
    assert "Monthly revenue" in csv.content.decode("utf-8-sig")
    assert analyst.get(f"/api/v1/reports/{rid}/export/docx").status_code == 400


def test_edit_keeps_figures_and_regenerate_bumps_version(analyst, assessment):
    rep = analyst.post(
        "/api/v1/reports", json={"report_type": "feasibility", "params": {"assessment_id": assessment.id}}
    ).json()
    edited = analyst.patch(
        f"/api/v1/reports/{rep['id']}",
        json={
            "summary": ["Board summary."],
            "sections": [{"key": "scenarios", "paragraphs": ["Edited text"], "tables": [{"rows": [["hacked"]]}]}],
        },
    ).json()
    scen = next(s for s in edited["content"]["sections"] if s["key"] == "scenarios")
    assert scen["paragraphs"] == ["Edited text"] and scen["tables"][0]["rows"][0][0] != "hacked"
    assert edited["version"] == 2
    regen = analyst.post(f"/api/v1/reports/{rep['id']}/regenerate").json()
    assert regen["version"] == 3


@pytest.mark.parametrize(
    "rtype,params",
    [
        ("competitor_analysis", {"category": "supermarket"}),
        ("geographic_intelligence", {"category": "supermarket"}),
        ("industry_analysis", {"industry": "Retail"}),
        ("opportunity_assessment", {"category": "supermarket"}),
        ("executive_management", {}),
        ("pestle", {"factors": {"economic": [{"text": "Rising rents", "impact": "negative", "source": "Analyst"}]}}),
    ],
)
def test_every_data_report_type_builds_and_renders(analyst, region, town, rtype, params):
    r = analyst.post("/api/v1/reports", json={"report_type": rtype, "params": {"region_id": region.id, **params}})
    assert r.status_code == 201, r.text
    assert analyst.get(f"/api/v1/reports/{r.json()['id']}/export/pdf").content.startswith(b"%PDF")


def test_swot_and_research_reports(analyst, db, region):
    s = SwotAnalysis(
        title="S",
        subject="Test",
        strengths=[{"text": "Good", "evidence_type": "calculated"}],
        weaknesses=[],
        opportunities=[],
        threats=[],
    )
    db.add(s)
    db.commit()
    assert analyst.post("/api/v1/reports", json={"report_type": "swot", "params": {"swot_id": s.id}}).status_code == 201
    p = analyst.post(
        "/api/v1/research/projects",
        json={
            "title": "Tenkasi grocery market",
            "objective": "Understand grocery demand in Tenkasi",
            "sections": {"executive_summary": {"content": "Summary text", "evidence_type": "secondary"}},
        },
    ).json()
    r = analyst.post("/api/v1/reports", json={"report_type": "market_research", "params": {"project_id": p["id"]}})
    assert r.status_code == 201
    secs = {s["key"]: s for s in r.json()["content"]["sections"]}
    assert len(secs) == 14 and secs["executive_summary"]["paragraphs"] == ["Summary text"]
    assert secs["methodology"]["paragraphs"] == ["Not yet written."]
    missing = analyst.post("/api/v1/reports", json={"report_type": "feasibility", "params": {}})
    assert missing.status_code == 400 and missing.json()["error"]["code"] == "missing_param"
