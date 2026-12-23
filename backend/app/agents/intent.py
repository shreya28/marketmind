"""Understand a request: intent, business category, locations and any amounts the user stated.

Rules come first (fast, deterministic, testable). A local model, if present, is only asked to break a tie
when the rules cannot classify the intent.
"""

import json
import re

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models.geo import Region
from app.rag import llm

INTENTS = (
    "feasibility",
    "competitor_analysis",
    "swot",
    "location_comparison",
    "market_research",
    "document_question",
    "database_health",
    "report",
)

INTENT_RULES: list[tuple[str, re.Pattern]] = [
    ("database_health", re.compile(r"\b(database|db health|data quality|duplicate records?|slow quer)", re.I)),
    (
        "document_question",
        re.compile(r"\b(document|uploaded|this report|the report says|according to|pdf|file)s?\b", re.I),
    ),
    ("swot", re.compile(r"\bswot\b", re.I)),
    (
        "location_comparison",
        re.compile(
            r"\b(compare (?:the )?locations?|which (?:location|town|area)|"
            r"\bvs\.?\b|versus|better location)",
            re.I,
        ),
    ),
    (
        "feasibility",
        re.compile(
            r"\b(viab|feasib|profitab|break[- ]?even|worth opening|should (?:i|we) open|"
            r"open(?:ing)? an? .* in)",
            re.I,
        ),
    ),
    (
        "competitor_analysis",
        re.compile(
            r"\b(competitor|competition|rival|compare .*(?:shops|stores|outlets|"
            r"supermarkets|pharmacies))",
            re.I,
        ),
    ),
    ("report", re.compile(r"\b(generate|create|prepare) (?:a |an )?.*report\b", re.I)),
    ("market_research", re.compile(r"\b(market|industry|demand|how many|landscape|sector|opportunit)", re.I)),
]

CATEGORY_WORDS = {
    "supermarket": ["supermarket", "hypermarket", "department store", "mart"],
    "grocery": ["grocery", "kirana", "provision store", "vegetable"],
    "pharmacy": ["pharmacy", "medical shop", "chemist", "drug store"],
    "restaurant": ["restaurant", "hotel and restaurant", "mess", "eatery", "biryani"],
    "cafe": ["cafe", "café", "coffee", "tea shop", "tea stall"],
    "bakery": ["bakery", "sweet shop", "sweets"],
    "clothing": ["clothing", "textile", "garment", "apparel", "boutique"],
    "electronics": ["electronics", "mobile shop", "mobile phone"],
    "hardware": ["hardware"],
    "hotel": ["lodge", "lodging", "guest house", "hotel"],
    "clinic": ["clinic", "hospital", "diagnostic"],
    "salon": ["salon", "parlour", "beauty"],
    "fuel": ["petrol bunk", "fuel station", "petrol pump"],
    "jewellery": ["jewellery", "jewelry"],
    "school": ["school"],
    "coaching": ["coaching", "tuition"],
}

_amount = re.compile(r"(?:₹|rs\.?|inr)?\s*([\d,.]+)\s*(crore|cr|lakh|lakhs|lac|l|k|thousand)?", re.I)


def parse_amount(s: str) -> float | None:
    m = _amount.search(s)
    if not m:
        return None
    try:
        v = float(m.group(1).replace(",", ""))
    except ValueError:
        return None
    unit = (m.group(2) or "").lower()
    mult = {"crore": 1e7, "cr": 1e7, "lakh": 1e5, "lakhs": 1e5, "lac": 1e5, "l": 1e5, "k": 1e3, "thousand": 1e3}
    return v * mult.get(unit, 1)


def extract_assumptions(request: str) -> dict:
    """Pick up figures the user stated, e.g. 'investment of 50 lakh', 'rent ₹40,000', '300 customers a day'."""
    out = {}
    patterns = {
        "initial_investment": r"(?:invest(?:ment)?|capital|budget)[^\d₹]{0,20}((?:₹|rs\.?)?\s*[\d,.]+\s*(?:crore|cr|lakhs?|lac|k)?)",  # noqa: E501
        "monthly_rent": r"rent[^\d₹]{0,20}((?:₹|rs\.?)?\s*[\d,.]+\s*(?:lakhs?|lac|k)?)",  # noqa: E501
        "monthly_salaries": r"(?:salar(?:y|ies)|staff cost|wages)[^\d₹]{0,20}((?:₹|rs\.?)?\s*[\d,.]+\s*(?:lakhs?|lac|k)?)",  # noqa: E501
        "average_transaction_value": r"(?:average (?:bill|basket|ticket|transaction)|atv)[^\d₹]{0,20}((?:₹|rs\.?)?\s*[\d,.]+)",  # noqa: E501
    }
    for key, pat in patterns.items():
        if m := re.search(pat, request, re.I):
            v = parse_amount(m.group(1))
            if v:
                out[key] = v
    if m := re.search(r"([\d,]+)\s*(?:customers|footfall|visitors)\s*(?:a|per)\s*day", request, re.I):
        out["expected_daily_customers"] = float(m.group(1).replace(",", ""))
    return out


def detect_category(request: str) -> str | None:
    low = request.lower()
    for cat, words in CATEGORY_WORDS.items():
        if any(re.search(rf"\b{re.escape(w)}\b", low) for w in words):
            return cat
    return None


def detect_locations(db: Session, request: str, region: Region | None = None) -> list[dict]:
    """Find place names mentioned in the request: longest names first, the chosen area first, towns preferred.

    Tamil Nadu has thousands of mapped villages, many sharing ordinary words, so outside the chosen district a
    village only counts when the request says "in", "near", "at" or "around" it."""
    low = request.lower()
    rows = (
        db.execute(
            text("""
        SELECT DISTINCT ON (lower(name)) name, place_type, latitude, longitude, region_id,
               coalesce(region_id = :rid, false) AS local
        FROM places WHERE length(name) >= 4 AND position(lower(name) IN :low) > 0
        ORDER BY lower(name), coalesce(region_id = :rid, false) DESC,
                 CASE place_type WHEN 'city' THEN 0 WHEN 'town' THEN 1 ELSE 2 END, id
    """),
            {"low": low, "rid": region.id if region else None},
        )
        .mappings()
        .all()
    )
    found: list[dict] = []
    for r in sorted(rows, key=lambda r: -len(r["name"])):
        name = r["name"].lower()
        sure = r["local"] or r["place_type"] in ("city", "town")
        lead = "" if sure else r"(?:in|near|at|around)\s+"
        if re.search(rf"\b{lead}{re.escape(name)}\b", low) and not any(name in f["name"].lower() for f in found):
            found.append(
                {
                    "name": r["name"],
                    "type": r["place_type"],
                    "lat": r["latitude"],
                    "lon": r["longitude"],
                    "match": "gazetteer",
                    "region_id": r["region_id"],
                }
            )
    for d in db.scalars(select(Region).where(Region.kind == "district")):
        name = (d.district or d.name).lower()
        if re.search(rf"\b{re.escape(name)}\b", low) and not any(name in f["name"].lower() for f in found):
            found.append(
                {
                    "name": d.name,
                    "type": "district",
                    "lat": d.center_lat,
                    "lon": d.center_lon,
                    "match": "district",
                    "region_id": d.id,
                }
            )
    found.sort(key=lambda f: low.find(f["name"].lower().removesuffix(" district")))
    return found


def classify(request: str) -> tuple[str, str]:
    for intent, pat in INTENT_RULES:
        if pat.search(request):
            return intent, "rules"
    raw = llm.generate(
        f'Request: {request}\nReply as JSON: {{"intent": one of {list(INTENTS)}}}',
        system="You classify business-intelligence requests. Reply with JSON only.",
        json_mode=True,
        max_tokens=40,
    )
    if raw:
        try:
            intent = json.loads(raw).get("intent")
            if intent in INTENTS:
                return intent, "local model"
        except (json.JSONDecodeError, AttributeError):
            pass
    return "market_research", "default"


def understand(db: Session, request: str, region: Region | None = None) -> dict:
    intent, method = classify(request)
    return {
        "intent": intent,
        "intent_method": method,
        "category": detect_category(request),
        "locations": detect_locations(db, request, region),
        "stated_assumptions": extract_assumptions(request),
    }
