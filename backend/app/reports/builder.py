"""Builds structured report content from database records. Renderers (PDF/XLSX/CSV) only format it.

Content schema:
  {"subtitle": str, "summary": [str], "sections": [{"key","title","evidence","paragraphs":[str],
   "tables":[{"title","columns":[..],"rows":[[..]]}], "charts":[{"type","title","labels","series":[{name,values}]}]}],
   "references": [{organisation,title,url,publication_date,access_date,source_type,verification_status}],
   "limitations": [str], "generated_at": iso}
"""

from datetime import UTC, datetime

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.errors import AppError, NotFound
from app.models.geo import DataSource, Region
from app.models.intelligence import RESEARCH_SECTIONS, FeasibilityAssessment, ResearchProject, SwotAnalysis
from app.models.ops import REPORT_TYPES
from app.pipelines.quality import quality_issues
from app.services import geo, market
from app.services.taxonomy import category_label

TITLES = {
    "market_research": "Market Research Report",
    "swot": "SWOT Analysis",
    "pestle": "PESTLE Analysis",
    "competitor_analysis": "Competitor Analysis",
    "feasibility": "Business Feasibility Report",
    "financial_projection": "Financial Projection",
    "geographic_intelligence": "Geographic Intelligence Report",
    "industry_analysis": "Industry Analysis",
    "opportunity_assessment": "Business Opportunity Assessment",
    "executive_management": "Executive Management Report",
}
EVIDENCE_LABELS = {
    "official": "Official published data",
    "verified_primary": "Verified primary research",
    "secondary": "Secondary research",
    "open_data": "Open data (unverified)",
    "calculated": "Calculated",
    "ai_generated": "AI-generated analysis",
    "unverified": "Unverified",
    "assumption": "User assumption",
}
PESTLE = ["political", "economic", "social", "technological", "legal", "environmental"]


def inr(x: float | None) -> str:
    """Indian digit grouping: ₹12,34,567."""
    if x is None:
        return "n/a"
    neg, x = x < 0, abs(round(x))
    s = str(int(x))
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        s = ",".join(parts) + "," + tail
    return ("−₹" if neg else "₹") + s


def section(key, title, evidence, paragraphs=None, tables=None, charts=None) -> dict:
    return {
        "key": key,
        "title": title,
        "evidence": evidence,
        "evidence_label": EVIDENCE_LABELS.get(evidence, evidence),
        "paragraphs": paragraphs or [],
        "tables": tables or [],
        "charts": charts or [],
    }


def ref(s: DataSource) -> dict:
    return {
        "organisation": s.organisation,
        "title": s.title,
        "url": s.url,
        "source_type": s.source_type,
        "publication_date": s.publication_date.isoformat() if s.publication_date else None,
        "access_date": s.access_date.isoformat() if s.access_date else None,
        "verification_status": s.verification_status,
        "license": s.license,
    }


def _directory_refs(db: Session) -> list[dict]:
    ids = db.scalars(text("SELECT DISTINCT source_id FROM businesses WHERE source_id IS NOT NULL")).all()
    return [ref(s) for s in db.scalars(select(DataSource).where(DataSource.id.in_(ids)))]


def _region(db: Session, region_id: int | None) -> Region:
    r = db.get(Region, region_id) if region_id else db.scalar(select(Region).order_by(Region.kind.desc(), Region.id))
    if not r:
        raise NotFound("Region not found.")
    return r


BASE_LIMITATIONS = [
    "Business counts come from the MarketMind directory, mainly OpenStreetMap. Mapping coverage in "
    "smaller Indian towns is incomplete, so counts understate the real number of businesses.",
    "No population, income or consumer-spending figures are included unless an official source was added.",
]


def build(db: Session, report_type: str, params: dict) -> tuple[str, dict]:
    if report_type not in REPORT_TYPES:
        raise AppError("Unknown report type.")
    fn = BUILDERS[report_type]
    title, content = fn(db, params)
    content.setdefault("references", [])
    content.setdefault("limitations", [])
    content["generated_at"] = datetime.now(UTC).isoformat()
    content["report_type_label"] = TITLES[report_type]
    return title, content


# ---------------- individual builders ----------------


def _feasibility_sections(a: FeasibilityAssessment, *, projection: bool) -> list[dict]:
    res, inp = a.results, a.inputs
    sc = res["scenarios"]
    b = sc["base"]
    secs = []
    secs.append(
        section(
            "assumptions",
            "Assumptions",
            "assumption",
            ["All figures below are derived from these assumptions, entered by the analyst. They are not market data."],
            tables=[
                {
                    "title": "Input assumptions",
                    "columns": ["Assumption", "Value"],
                    "rows": [
                        ["Initial investment", inr(inp["initial_investment"])],
                        ["Opening inventory", inr(inp.get("initial_inventory", 0))],
                        ["Monthly rent", inr(inp["monthly_rent"])],
                        ["Monthly salaries", inr(inp["monthly_salaries"])],
                        ["Monthly utilities", inr(inp["monthly_utilities"])],
                        ["Monthly marketing", inr(inp["monthly_marketing"])],
                        ["Other monthly expenses", inr(inp.get("other_monthly_expenses", 0))],
                        ["Cost of goods", f"{inp['cogs_pct']}% of sales"],
                        ["Expected daily customers", f"{inp['expected_daily_customers']:g}"],
                        ["Average bill value", inr(inp["average_transaction_value"])],
                        ["Operating days per month", str(inp["operating_days_per_month"])],
                        ["Ramp-up period", f"{inp.get('ramp_up_months', 0)} months"],
                    ],
                }
            ],
        )
    )
    rows = []
    for key, label in (
        ("monthly_revenue", "Monthly revenue"),
        ("annual_revenue", "Annual revenue"),
        ("monthly_cogs", "Monthly cost of goods"),
        ("monthly_gross_profit", "Monthly gross profit"),
        ("monthly_operating_expenses", "Monthly operating expenses"),
        ("monthly_operating_profit", "Monthly operating profit"),
        ("annual_operating_profit", "Annual operating profit"),
        ("break_even_monthly_revenue", "Break-even monthly revenue"),
    ):
        rows.append([label] + [inr(sc[s][key]) for s in ("pessimistic", "base", "optimistic")])
    rows.append(
        ["Break-even daily customers"]
        + [f"{sc[s]['break_even_daily_customers']:g}" for s in ("pessimistic", "base", "optimistic")]
    )
    rows.append(
        ["Payback period"]
        + [
            f"{sc[s]['payback_months']:g} months" if sc[s]["payback_months"] else "Not within 5 years"
            for s in ("pessimistic", "base", "optimistic")
        ]
    )
    secs.append(
        section(
            "scenarios",
            "Scenario results",
            "calculated",
            [res["headline"]],
            tables=[
                {
                    "title": "Scenario comparison",
                    "columns": ["Measure", "Pessimistic", "Base", "Optimistic"],
                    "rows": rows,
                }
            ],
            charts=[
                {
                    "type": "bar",
                    "title": "Monthly operating profit by scenario (₹)",
                    "labels": ["Pessimistic", "Base", "Optimistic"],
                    "series": [
                        {
                            "name": "Operating profit",
                            "values": [
                                sc[s]["monthly_operating_profit"] for s in ("pessimistic", "base", "optimistic")
                            ],
                        }
                    ],
                }
            ],
        )
    )
    secs.append(
        section(
            "expenses",
            "Expense breakdown (base case)",
            "calculated",
            charts=[
                {
                    "type": "pie",
                    "title": "Monthly costs (₹)",
                    "labels": [e["name"] for e in b["expense_breakdown"] if e["monthly"]],
                    "series": [
                        {"name": "Monthly", "values": [e["monthly"] for e in b["expense_breakdown"] if e["monthly"]]}
                    ],
                }
            ],
        )
    )
    sens = res["sensitivity"]
    secs.append(
        section(
            "sensitivity",
            "Sensitivity analysis",
            "calculated",
            [
                f"Each driver was moved ±{sens[0]['step_pct']:g}% on its own. The largest swing in monthly "
                f"operating profit comes from {sens[0]['label'].lower()}."
            ],
            tables=[
                {
                    "title": "Effect on monthly operating profit",
                    "columns": ["Driver", "−10%", "+10%", "Swing"],
                    "rows": [
                        [s["label"], inr(s["profit_at_minus"]), inr(s["profit_at_plus"]), inr(s["swing"])] for s in sens
                    ],
                }
            ],
        )
    )
    cf = b["cash_flow"]
    yearly = []
    for y in range(1, 6):
        months = cf[(y - 1) * 12 + 1 : y * 12 + 1]
        yearly.append(
            [
                f"Year {y}",
                inr(sum(m["revenue"] for m in months)),
                inr(sum(m["costs"] for m in months)),
                inr(sum(m["net"] for m in months)),
                inr(months[-1]["cumulative"]),
            ]
        )
    secs.append(
        section(
            "cash_flow",
            "Cash flow projection (base case)",
            "calculated",
            ["Month 0 is the initial investment. Cumulative cash flow turning positive marks payback."],
            tables=[
                {
                    "title": "Five-year cash flow",
                    "columns": ["Period", "Revenue", "Costs", "Net", "Cumulative"],
                    "rows": yearly,
                }
            ],
            charts=[
                {
                    "type": "line",
                    "title": "Cumulative cash flow (₹)",
                    "labels": [str(m["month"]) for m in cf[::3]],
                    "series": [{"name": "Cumulative", "values": [m["cumulative"] for m in cf[::3]]}],
                }
            ],
        )
    )
    if not projection:
        secs.append(
            section(
                "formulas",
                "Method",
                "calculated",
                [f"{k.replace('_', ' ').capitalize()}: {v}." for k, v in res["formulas"].items()],
            )
        )
    return secs


def build_feasibility(db: Session, params: dict, projection: bool = False):
    aid = params.get("assessment_id")
    a = db.get(FeasibilityAssessment, aid) if aid else None
    if not a:
        raise AppError("Choose a saved feasibility assessment for this report.", code="missing_param")
    secs = _feasibility_sections(a, projection=projection)
    summary = [a.results["headline"], a.results["disclaimer"]]
    if not projection and a.latitude is not None:
        loc = geo.location_analysis(
            db, lat=a.latitude, lon=a.longitude, category=_cat(a.business_type), radii_m=[500, 1000, 2000]
        )
        secs.insert(
            1,
            section(
                "location",
                "Location context",
                "open_data",
                [
                    f"{i['label']}: {i['value'] if i['value'] is not None else 'none found'} {i['unit']}."
                    for i in loc["indicators"]
                ]
                + loc["caveats"],
                tables=[
                    {
                        "title": "Nearest similar outlets",
                        "columns": ["Name", "Type", "Distance (m)"],
                        "rows": [
                            [c["name"], c["category_label"], f"{c['distance_m']:.0f}"] for c in loc["competitors"][:10]
                        ],
                    }
                ],
            ),
        )
    kind = "Financial Projection" if projection else "Feasibility"
    return f"{kind}: {a.title}", {
        "subtitle": f"{a.business_type} — {a.location_label}",
        "summary": summary,
        "sections": secs,
        "references": _directory_refs(db) if not projection else [],
        "limitations": [a.results["disclaimer"], *BASE_LIMITATIONS],
    }


def _cat(business_type: str) -> str:
    bt = business_type.lower()
    for key in (
        "supermarket",
        "pharmacy",
        "restaurant",
        "cafe",
        "bakery",
        "clothing",
        "electronics",
        "hardware",
        "hotel",
        "clinic",
        "salon",
        "grocery",
        "jewellery",
    ):
        if key in bt:
            return key
    return "general_retail"


def build_competitor(db: Session, params: dict):
    region = _region(db, params.get("region_id"))
    cat = params.get("category", "supermarket")
    comps = market.competitors_for(db, cat, region.id, limit=100)
    by_town = {}
    for c in comps:
        by_town[c["locality"] or "Unknown"] = by_town.get(c["locality"] or "Unknown", 0) + 1
    profiled = [c for c in comps if c["has_profile"]]
    secs = [
        section(
            "landscape",
            "Competitor landscape",
            "open_data",
            [
                f"{len(comps)} businesses in the directory compete in {category_label(cat).lower()} and related "
                f"categories across {region.name}. {len(profiled)} have analyst profiles."
            ],
            tables=[
                {
                    "title": "Competitors",
                    "columns": ["Name", "Type", "Locality", "Website", "Verification"],
                    "rows": [
                        [
                            c["name"],
                            c["category_label"],
                            c["locality"] or "—",
                            "Yes" if c["website"] else "Not listed",
                            c["verification_status"],
                        ]
                        for c in comps[:60]
                    ],
                }
            ],
            charts=[
                {
                    "type": "bar",
                    "title": "Competitors by locality",
                    "labels": list(by_town)[:12],
                    "series": [{"name": "Outlets", "values": list(by_town.values())[:12]}],
                }
            ],
        ),
    ]
    if profiled:
        secs.append(
            section(
                "profiles",
                "Analyst profiles",
                "secondary",
                [],
                tables=[
                    {
                        "title": "Strengths and weaknesses",
                        "columns": ["Name", "Strengths", "Weaknesses", "Price level"],
                        "rows": [
                            [
                                c["name"],
                                "; ".join(c["strengths"]) or "—",
                                "; ".join(c["weaknesses"]) or "—",
                                ("₹" * c["price_level"] + (" (verified)" if c["price_verified"] else " (unverified)"))
                                if c["price_level"]
                                else "Not available",
                            ]
                            for c in profiled
                        ],
                    }
                ],
            )
        )
    return f"Competitor Analysis: {category_label(cat)} in {region.name}", {
        "subtitle": region.name,
        "summary": [
            secs[0]["paragraphs"][0],
            "Market share, revenue and ratings are not shown because no verified source for them has been recorded.",
        ],
        "sections": secs,
        "references": _directory_refs(db),
        "limitations": BASE_LIMITATIONS + ["Online presence reflects only whether a website is listed."],
    }


def build_geographic(db: Session, params: dict):
    region = _region(db, params.get("region_id"))
    cat = params.get("category")
    ms = market.market_structure(db, region.id)
    grid = geo.grid_density(db, region_id=region.id, cell_m=1000, category=cat)
    cl = geo.clusters(db, region_id=region.id, eps_m=400, min_points=6, category=cat)
    secs = [
        section(
            "towns",
            "Business concentration by town",
            "open_data",
            [ms["basis"]],
            tables=[
                {
                    "title": "Businesses within 2.5 km of each town centre",
                    "columns": ["Town", "Businesses"],
                    "rows": [[t["town"], t["n"]] for t in ms["by_town"]],
                }
            ],
            charts=[
                {
                    "type": "bar",
                    "title": "Businesses by town",
                    "labels": [t["town"] for t in ms["by_town"][:10]],
                    "series": [{"name": "Businesses", "values": [t["n"] for t in ms["by_town"][:10]]}],
                }
            ],
        ),
        section(
            "density",
            "Densest 1 km cells",
            "calculated",
            ["Businesses were snapped to a 1 km grid; these cells hold the most mapped activity."],
            tables=[
                {
                    "title": "Top cells",
                    "columns": ["Latitude", "Longitude", "Businesses", "Most common type"],
                    "rows": [
                        [f"{g['lat']:.4f}", f"{g['lon']:.4f}", g["count"], category_label(g["top_category"])]
                        for g in grid[:15]
                    ],
                }
            ],
        ),
        section(
            "clusters",
            "Business clusters",
            "calculated",
            ["Clusters found with DBSCAN (400 m neighbourhood, at least 6 businesses)."],
            tables=[
                {
                    "title": "Clusters",
                    "columns": ["Size", "Centre", "Dominant type"],
                    "rows": [[c["size"], f"{c['lat']:.4f}, {c['lon']:.4f}", c["dominant_label"]] for c in cl[:15]],
                }
            ],
        ),
    ]
    if cat:
        gaps = geo.coverage_gaps(db, region_id=region.id, category=cat)
        secs.append(
            section(
                "gaps",
                f"Coverage gaps for {category_label(cat).lower()}",
                "calculated",
                [
                    "Cells with at least five businesses of any kind but no similar outlet. A gap is a lead "
                    "to investigate, not proof of unmet demand."
                ],
                tables=[
                    {
                        "title": "Gap cells",
                        "columns": ["Latitude", "Longitude", "Other businesses"],
                        "rows": [[f"{g['lat']:.4f}", f"{g['lon']:.4f}", g["activity"]] for g in gaps],
                    }
                ],
            )
        )
    return f"Geographic Intelligence: {region.name}", {
        "subtitle": region.name,
        "summary": [
            f"{ms['total']} mapped businesses across {region.name}.",
            f"{len(cl)} distinct business clusters were detected.",
        ],
        "sections": secs,
        "references": _directory_refs(db),
        "limitations": BASE_LIMITATIONS,
    }


def build_industry(db: Session, params: dict):
    region = _region(db, params.get("region_id"))
    industry = params.get("industry") or "Retail"
    ms = market.market_structure(db, region.id, industry)
    share = next((r for r in market.market_structure(db, region.id)["by_industry"] if r["industry"] == industry), None)
    cats = ms["by_category"]
    secs = [
        section(
            "overview",
            "Industry overview",
            "open_data",
            [
                f"{industry} accounts for {share['n'] if share else 0} of {ms['total'] if share else 0} recorded "
                f"businesses in {region.name} ({share['share_pct'] if share else 0}%)."
                if share
                else f"No {industry} businesses are recorded in {region.name}."
            ],
            tables=[
                {
                    "title": "Categories",
                    "columns": ["Category", "Businesses"],
                    "rows": [[c["label"], c["n"]] for c in cats],
                }
            ],
            charts=[
                {
                    "type": "pie",
                    "title": f"{industry} by category",
                    "labels": [c["label"] for c in cats],
                    "series": [{"name": "Businesses", "values": [c["n"] for c in cats]}],
                }
            ],
        ),
        section(
            "towns",
            "Where the industry is located",
            "open_data",
            [ms["basis"]],
            tables=[
                {
                    "title": "By town",
                    "columns": ["Town", "Businesses"],
                    "rows": [[t["town"], t["n"]] for t in ms["by_town"]],
                }
            ],
        ),
    ]
    return f"Industry Analysis: {industry} in {region.name}", {
        "subtitle": region.name,
        "summary": secs[0]["paragraphs"],
        "sections": secs,
        "references": _directory_refs(db),
        "limitations": BASE_LIMITATIONS,
    }


def build_opportunity(db: Session, params: dict):
    from app.ml import activity

    region = _region(db, params.get("region_id"))
    cat = params.get("category", "supermarket")
    gaps = geo.coverage_gaps(db, region_id=region.id, category=cat)
    comps = market.competitors_for(db, cat, region.id, limit=500)
    secs = [
        section(
            "competition",
            "Existing supply",
            "open_data",
            [f"{len(comps)} similar outlets are recorded in {region.name}."],
        ),
        section(
            "gaps",
            "Areas with activity but no similar outlet",
            "calculated",
            ["A lead to investigate on the ground, not proof of demand."],
            tables=[
                {
                    "title": "Gap cells (1 km)",
                    "columns": ["Latitude", "Longitude", "Other businesses"],
                    "rows": [[f"{g['lat']:.4f}", f"{g['lon']:.4f}", g["activity"]] for g in gaps],
                }
            ],
        ),
    ]
    try:
        pred = activity.predict_cells(db, region)
        below = [c for c in pred["cells"] if c["signal"] == "below_expected"][:12]
        secs.append(
            section(
                "model",
                "Model estimate: retail activity below expectation",
                "calculated",
                [
                    f"Model {pred['model']['algorithm']} v{pred['model']['version']} compares recorded retail "
                    "and food businesses with what the civic anchors in each 500 m cell would suggest. "
                    "Cells well below expectation may be under-served, or simply under-mapped."
                ],
                tables=[
                    {
                        "title": "Cells below expectation",
                        "columns": ["Latitude", "Longitude", "Recorded", "Expected"],
                        "rows": [
                            [f"{c['lat']:.4f}", f"{c['lon']:.4f}", int(c["target"]), f"{c['expected']:.1f}"]
                            for c in below
                        ],
                    }
                ],
            )
        )
    except Exception as exc:  # model missing or data insufficient: say so, do not invent
        secs.append(section("model", "Model estimate", "calculated", [f"Not available: {exc}"]))
    return f"Opportunity Assessment: {category_label(cat)} in {region.name}", {
        "subtitle": region.name,
        "summary": [f"{len(gaps)} candidate gap areas found for {category_label(cat).lower()}."],
        "sections": secs,
        "references": _directory_refs(db),
        "limitations": BASE_LIMITATIONS,
    }


def build_swot(db: Session, params: dict):
    s = db.get(SwotAnalysis, params.get("swot_id"))
    if not s:
        raise AppError("Choose a saved SWOT analysis for this report.", code="missing_param")
    secs = []
    for key in ("strengths", "weaknesses", "opportunities", "threats"):
        items = getattr(s, key) or []
        secs.append(
            section(
                key,
                key.capitalize(),
                "ai_generated" if s.generated_by == "agent" else "secondary",
                [],
                tables=[
                    {
                        "title": key.capitalize(),
                        "columns": ["Point", "Evidence", "Basis"],
                        "rows": [
                            [i["text"], EVIDENCE_LABELS.get(i.get("evidence_type"), "—"), i.get("basis") or "—"]
                            for i in items
                        ],
                    }
                ]
                if items
                else [],
            )
            | ({} if items else {"paragraphs": ["None recorded."]})
        )
    return f"SWOT: {s.title}", {
        "subtitle": s.subject,
        "summary": [
            f"{sum(len(getattr(s, k) or []) for k in ('strengths', 'weaknesses', 'opportunities', 'threats'))} points, "
            f"each labelled with the kind of evidence behind it."
        ],
        "sections": secs,
        "references": _directory_refs(db),
        "limitations": [
            "Points labelled 'Calculated' derive from directory data and user assumptions; verify on the ground."
        ],
    }


def build_pestle(db: Session, params: dict):
    factors = params.get("factors") or {}
    region = _region(db, params.get("region_id"))
    secs = []
    for dim in PESTLE:
        items = [f for f in factors.get(dim, []) if str(f.get("text", "")).strip()]
        secs.append(
            section(
                dim,
                dim.capitalize(),
                "secondary",
                [] if items else ["No factor recorded. Add factors with a source before relying on this dimension."],
                tables=[
                    {
                        "title": dim.capitalize(),
                        "columns": ["Factor", "Impact", "Source"],
                        "rows": [[f["text"], f.get("impact", "—"), f.get("source") or "Unsourced"] for f in items],
                    }
                ]
                if items
                else [],
            )
        )
    return f"PESTLE: {params.get('subject') or region.name}", {
        "subtitle": region.name,
        "summary": ["PESTLE factors as entered by the analyst, with their stated sources."],
        "sections": secs,
        "references": [],
        "limitations": ["Factors without a source are opinions until verified."],
    }


def build_market_research(db: Session, params: dict):
    p = db.get(ResearchProject, params.get("project_id"))
    if not p:
        raise AppError("Choose a research project for this report.", code="missing_param")
    secs = []
    for key in RESEARCH_SECTIONS:
        if key == "references":
            continue
        sec = p.sections.get(key) or {}
        content = (sec.get("content") or "").strip()
        secs.append(
            section(
                key,
                key.replace("_", " ").capitalize(),
                sec.get("evidence_type", "unverified"),
                [para for para in content.split("\n\n") if para.strip()] or ["Not yet written."],
            )
        )
    return p.title, {
        "subtitle": p.region.name if p.region else "",
        "summary": [p.objective],
        "sections": secs,
        "references": [ref(link.source) for link in p.source_links],
        "limitations": [s for s in ((p.sections.get("limitations") or {}).get("content", "")).split("\n") if s.strip()]
        or BASE_LIMITATIONS,
    }


def build_executive(db: Session, params: dict):
    region = _region(db, params.get("region_id"))
    ms = market.market_structure(db, region.id)
    q = quality_issues(db)
    counts = (
        db.execute(
            text("""
        SELECT (SELECT count(*) FROM reports) AS reports, (SELECT count(*) FROM feasibility_assessments) AS feas,
               (SELECT count(*) FROM research_projects) AS research, (SELECT count(*) FROM agent_runs) AS runs,
               (SELECT count(*) FROM documents WHERE status='ready') AS docs
    """)
        )
        .mappings()
        .one()
    )
    secs = [
        section(
            "portfolio",
            "Business intelligence coverage",
            "open_data",
            [
                f"{ms['total']} active businesses tracked in {region.name}; directory completeness "
                f"{q['completeness_pct']}%."
            ],
            tables=[
                {
                    "title": "By industry",
                    "columns": ["Industry", "Businesses", "Share"],
                    "rows": [[r["industry"], r["n"], f"{r['share_pct']}%"] for r in ms["by_industry"]],
                }
            ],
            charts=[
                {
                    "type": "bar",
                    "title": "Businesses by industry",
                    "labels": [r["industry"] for r in ms["by_industry"]],
                    "series": [{"name": "Businesses", "values": [r["n"] for r in ms["by_industry"]]}],
                }
            ],
        ),
        section(
            "activity",
            "Research activity",
            "calculated",
            [],
            tables=[
                {
                    "title": "Work completed",
                    "columns": ["Item", "Count"],
                    "rows": [
                        ["Research projects", counts["research"]],
                        ["Feasibility assessments", counts["feas"]],
                        ["Reports generated", counts["reports"]],
                        ["AI agent runs", counts["runs"]],
                        ["Documents indexed", counts["docs"]],
                    ],
                }
            ],
        ),
        section(
            "quality",
            "Data quality",
            "calculated",
            [
                f"{len(q['possible_duplicates'])} likely duplicate pairs; {q['outside_region']} records outside "
                f"their region; {q['verification'].get('verified', 0)} records verified by an analyst."
            ],
        ),
    ]
    return f"Executive Management Report: {region.name}", {
        "subtitle": region.name,
        "summary": secs[0]["paragraphs"],
        "sections": secs,
        "references": _directory_refs(db),
        "limitations": BASE_LIMITATIONS,
    }


BUILDERS = {
    "market_research": build_market_research,
    "swot": build_swot,
    "pestle": build_pestle,
    "competitor_analysis": build_competitor,
    "feasibility": build_feasibility,
    "financial_projection": lambda db, p: build_feasibility(db, p, projection=True),
    "geographic_intelligence": build_geographic,
    "industry_analysis": build_industry,
    "opportunity_assessment": build_opportunity,
    "executive_management": build_executive,
}
