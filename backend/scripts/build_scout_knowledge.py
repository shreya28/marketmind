"""Build Scout's knowledge file from README.md, docs/ and the evidence labels in the frontend.

Run from backend/:  python -m scripts.build_scout_knowledge
Writes the same JSON to backend/app/scout/knowledge.json and frontend/src/components/scout/knowledge.json
(neither Docker image contains docs/, so both sides get a generated copy). A backend test fails when either
copy is out of date with the sources.

What is generated: module summaries (README module table), per-module detail (named doc sections, used only when a
question names that module), and evidence-label meanings (frontend/src/components/evidence.tsx).
What is hand-written here: the module list, routes, roles, and the panel list Scout can point at. Panels must
match the data-scout-panel attributes in the frontend; a frontend test checks that.
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT_BACKEND = ROOT / "backend" / "app" / "scout" / "knowledge.json"
OUT_FRONTEND = ROOT / "frontend" / "src" / "components" / "scout" / "knowledge.json"
DETAIL_CAP = 2400

# key, README table title, route, minimum role, doc sections [(file, heading)], panels [(key, title, what it is)]
MODULES = [
    (
        "overview",
        "Overview",
        "/",
        "viewer",
        [("API_DOCUMENTATION.md", "Executive dashboard")],
        [
            ("filters", "Filters", "Narrow every figure on the page by industry, verification status and date added."),
            (
                "kpis",
                "Headline figures",
                "Counts straight from the database: businesses, possible gaps, agent runs, reports.",
            ),
            ("business-mix", "Business mix", "Active records by industry, as a share of the total."),
            ("clusters", "Where businesses cluster", "Businesses within 2.5 km of each town centre."),
            (
                "recent",
                "Recent changes",
                "The latest audit-log events and the most recently added or updated businesses.",
            ),
        ],
    ),
    (
        "directory",
        "Business directory",
        "/directory",
        "viewer",
        [
            ("DATA_SOURCES.md", "The Tamil Nadu extract"),
            ("DATA_SOURCES.md", "Category mapping"),
            ("API_DOCUMENTATION.md", "Business directory"),
        ],
        [
            (
                "filters",
                "Search and filters",
                "Search by name and narrow by industry, category or verification status.",
            ),
            (
                "table",
                "Business table",
                "Every record, sortable and paged; open a row for its full details and history.",
            ),
        ],
    ),
    (
        "geo",
        "Geographic intelligence",
        "/geo",
        "viewer",
        [
            ("TECHNICAL_DECISIONS.md", "TD-14 MapLibre GL + deck.gl over OpenFreeMap tiles"),
            ("API_DOCUMENTATION.md", "Geographic intelligence"),
        ],
        [
            ("map", "The map", "Every mapped business on OpenFreeMap tiles, in 2D or 3D."),
            (
                "controls",
                "Map options",
                "Find a town, switch layers (contours, heat, hexagons, gaps, clusters) and start a site analysis.",
            ),
            ("legend", "Legend", "Explains the layer you are looking at."),
        ],
    ),
    (
        "research",
        "Market research",
        "/research",
        "viewer",
        [("API_DOCUMENTATION.md", "Market & competitor intelligence")],
        [
            (
                "projects",
                "Research projects",
                "Projects with 15 structured sections, each labelled by where its evidence came from.",
            ),
        ],
    ),
    (
        "competitors",
        "Competitor intelligence",
        "/competitors",
        "viewer",
        [("API_DOCUMENTATION.md", "Market & competitor intelligence")],
        [
            ("list", "Competitor list", "Businesses in the chosen category, with distance from a place you pick."),
            (
                "positioning",
                "Positioning chart",
                "Where profiled competitors sit on price and range, where an analyst has entered them.",
            ),
        ],
    ),
    (
        "feasibility",
        "Feasibility analysis",
        "/feasibility",
        "viewer",
        [("TECHNICAL_DECISIONS.md", "TD-07 Feasibility is a deterministic engine, not an LLM")],
        [
            (
                "inputs",
                "Inputs",
                "Your assumptions: customers, average bill, costs and investment. Labelled as assumptions.",
            ),
            (
                "results",
                "Results",
                "Three scenarios, cash flow, break-even, payback, ROI and sensitivity, all calculated on the server.",
            ),
            ("saved", "Saved assessments", "Earlier assessments you or colleagues saved."),
        ],
    ),
    (
        "predictive",
        "Predictive analytics",
        "/predictive",
        "viewer",
        [
            ("ML_PIPELINE_DOCUMENTATION.md", "1. Commercial activity model (`activity.py`)"),
            ("ML_PIPELINE_DOCUMENTATION.md", "2. Time-series forecast (`forecast.py`)"),
        ],
        [
            (
                "models",
                "Model registry",
                "Trained versions of the commercial-activity model and how each scored against a baseline.",
            ),
            ("forecast", "Forecast", "Holt-Winters forecasting from a CSV you provide."),
        ],
    ),
    (
        "assistant",
        "AI research assistant",
        "/assistant",
        "viewer",
        [("TECHNICAL_DECISIONS.md", "TD-10 Hybrid retrieval with reciprocal rank fusion")],
        [
            ("library", "Document library", "Documents you uploaded; they stay on this server."),
            (
                "ask",
                "Ask your documents",
                "Answers that quote passages from your documents, or say the documents don't cover it.",
            ),
        ],
    ),
    (
        "agents",
        "Agent workspace",
        "/agents",
        "viewer",
        [("AI_AGENT_ARCHITECTURE.md", "The 12 agents"), ("AI_AGENT_ARCHITECTURE.md", "Tool guardrails")],
        [
            ("composer", "New analysis", "Describe a question; a supervisor routes it to specialised agents."),
            ("runs", "Runs", "Every run with each agent step and tool call it made."),
        ],
    ),
    (
        "pipelines",
        "Data pipelines",
        "/pipelines",
        "viewer",
        [("DATA_SOURCES.md", "The Tamil Nadu extract"), ("API_DOCUMENTATION.md", "Reports, pipelines & database")],
        [
            ("pipelines", "Pipelines", "Imports and scans, their schedules and how each run went."),
        ],
    ),
    (
        "reports",
        "Report studio",
        "/reports",
        "viewer",
        [("TECHNICAL_DECISIONS.md", "TD-16 ReportLab for PDF, OpenPyXL for Excel")],
        [
            (
                "generate",
                "Generate a report",
                "Pick a report type and its inputs; the report is built from data in the platform.",
            ),
            ("history", "Report history", "Earlier reports and their versions, ready to preview or export."),
        ],
    ),
    (
        "admin",
        "Administration",
        "/admin",
        "admin",
        [("ARCHITECTURE.md", "Security model")],
        [
            ("users", "Users", "Accounts and roles: admin, analyst, viewer."),
            ("audit", "Audit log", "Who did what and when."),
        ],
    ),
    (
        "settings",
        None,
        "/settings",
        "viewer",
        [("AI_AGENT_ARCHITECTURE.md", "Language model backends")],
        [
            ("ai-status", "AI status", "Which language model and embedding model the platform is using right now."),
        ],
    ),
]
SETTINGS_SUMMARY = "Your account, theme, and which AI models the platform is using."


def _readme_table() -> dict[str, str]:
    rows = {}
    for line in (ROOT / "README.md").read_text(encoding="utf-8").splitlines():
        m = re.match(r"^\| ([A-Z][^|]+?) \| (.+) \|$", line)
        if m and m.group(1) not in ("Module",):
            rows[m.group(1).strip()] = m.group(2).strip()
    return rows


def _section(file: str, heading: str) -> str:
    text = (ROOT / "docs" / file).read_text(encoding="utf-8")
    lines = text.splitlines()
    for i, line in enumerate(lines):
        m = re.match(r"^(#+) (.*)$", line)
        if m and m.group(2).strip() == heading:
            level = len(m.group(1))
            body = []
            for nxt in lines[i + 1 :]:
                n = re.match(r"^(#+) ", nxt)
                if n and len(n.group(1)) <= level:
                    break
                body.append(nxt)
            out = "\n".join(body).strip()
            # Mermaid diagrams and code blocks cost tokens and say little in a chat reply.
            out = re.sub(r"```.*?```", "", out, flags=re.S).strip()
            return re.sub(r"\n{3,}", "\n\n", out)
    raise SystemExit(f"Heading not found: {file} → {heading}")


def _evidence() -> dict[str, dict[str, str]]:
    src = (ROOT / "frontend" / "src" / "components" / "evidence.tsx").read_text(encoding="utf-8")
    out = {}
    for key, label, hint in re.findall(r'(\w+): \{ label: "([^"]+)",[^}]*?hint: "([^"]+)" \}', src):
        out[key] = {"label": label, "meaning": hint}
    if len(out) < 6:
        raise SystemExit("Could not read evidence labels from evidence.tsx")
    return out


def build() -> dict:
    table = _readme_table()
    modules = []
    for key, title, route, role, sections, panels in MODULES:
        summary = SETTINGS_SUMMARY if title is None else table.get(title)
        if summary is None:
            raise SystemExit(f"README module table has no row for {title!r}")
        detail = "\n\n".join(_section(f, h) for f, h in sections)
        if len(detail) > DETAIL_CAP:
            detail = detail[:DETAIL_CAP].rsplit("\n", 1)[0] + "\n…"
        modules.append(
            {
                "key": key,
                "title": title or "Settings",
                "route": route,
                "role": role,
                "summary": summary,
                "detail": detail,
                "detail_sources": [f"docs/{f} — {h}" for f, h in sections],
                "panels": [{"key": f"{key}.{p}", "title": t, "what": w} for p, t, w in panels],
            }
        )
    return {
        "generated_from": ["README.md", "docs/", "frontend/src/components/evidence.tsx"],
        "product": "MarketMind Intelligence: location-aware market research, competitor intelligence and feasibility "
        "analysis on open data. Study area: all 38 districts of Tamil Nadu; pick one, "
        "or the whole state, at the top left.",
        "evidence": _evidence(),
        "modules": modules,
    }


def render() -> str:
    return json.dumps(build(), ensure_ascii=False, indent=1) + "\n"


def main() -> None:
    text = render()
    for out in (OUT_BACKEND, OUT_FRONTEND):
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(text, encoding="utf-8", newline="\n")
        print(f"wrote {out.relative_to(ROOT)} ({len(text)} bytes)")


if __name__ == "__main__":
    sys.exit(main())
