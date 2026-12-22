"""Scout's knowledge: generated from README/docs by scripts/build_scout_knowledge.py (do not edit the JSON)."""

import json
import re
from functools import lru_cache
from pathlib import Path

_FILE = Path(__file__).with_name("knowledge.json")


@lru_cache
def knowledge() -> dict:
    return json.loads(_FILE.read_text(encoding="utf-8"))


MODULE_KEYS: tuple[str, ...] = tuple(m["key"] for m in knowledge()["modules"])
PANEL_KEYS: tuple[str, ...] = tuple(p["key"] for m in knowledge()["modules"] for p in m["panels"])

# Words that name a module in a question. Order matters only for display.
ALIASES: dict[str, tuple[str, ...]] = {
    "overview": ("overview", "dashboard", "home page"),
    "directory": ("directory", "business directory", "business list", "businesses table"),
    "geo": ("map", "geographic", "geo ", "contour", "heatmap", "hexagon", "site analysis"),
    "research": ("market research", "research project", "swot"),
    "competitors": ("competitor", "competition", "positioning"),
    "feasibility": ("feasibility", "break-even", "break even", "payback", "roi", "scenario"),
    "predictive": ("predictive", "prediction", "forecast", "model registry", "machine learning", " ml "),
    "assistant": ("research assistant", "ai assistant", "rag", "ask my documents"),
    "agents": ("agent", "langgraph", "supervisor"),
    "pipelines": ("pipeline", "import", "data quality", "database health", "approval"),
    "reports": ("report", "export", "pdf", "excel"),
    "admin": ("admin", "administration", "users and roles", "audit log"),
    "settings": ("settings", "ai status", "which model"),
}


def module_by_key(key: str) -> dict:
    return next(m for m in knowledge()["modules"] if m["key"] == key)


def modules_named_in(text: str) -> list[str]:
    t = f" {text.lower()} "
    return [k for k, words in ALIASES.items() if any(w in t for w in words)]


def index_lines(allowed: set[str]) -> str:
    return "\n".join(
        f"- {m['title']} ({m['route']}): {m['summary']}" for m in knowledge()["modules"] if m["key"] in allowed
    )


_word = re.compile(r"[a-z0-9]{3,}")


def extractive_answer(question: str, module_keys: list[str], allowed: set[str]) -> str:
    """Offline answer: the named (or current) module's summary plus the doc sentences sharing most words with
    the question. Never invents anything; it only quotes the docs."""
    keys = [k for k in module_keys if k in allowed] or ["overview"]
    q = set(_word.findall(question.lower()))
    parts = []
    for k in keys[:2]:
        m = module_by_key(k)
        sentences = re.split(r"(?<=[.!?])\s+", m["detail"].replace("\n", " "))
        scored = sorted(
            ((len(q & set(_word.findall(s.lower()))), s) for s in sentences if 30 < len(s) < 400), reverse=True
        )
        best = [s for score, s in scored[:2] if score >= 2]
        parts.append(f"**{m['title']}**: {m['summary']}" + ("\n\n" + " ".join(best) if best else ""))
    return "\n\n".join(parts)
