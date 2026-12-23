"""Read-only facts Scout can quote, each with where it came from.

Every fact is computed here by SQL or read from a stored result; the language model only words the answer around
facts it is given. `cloud_safe` marks what may be sent to a cloud provider: aggregate counts and fields of
OpenStreetMap-imported businesses. User-entered records (saved feasibility assessments, research projects,
businesses someone typed in) are local-only. Contact fields are never read at all.
"""

import re
from datetime import UTC, datetime

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.models.geo import Business, Place
from app.models.intelligence import FeasibilityAssessment, ResearchProject
from app.services.regions import in_region
from app.services.taxonomy import CATEGORIES, category_label

DB_SOURCE = "MarketMind database (OpenStreetMap import, ODbL), queried just now"
_ID = r"(?:#|no\.?\s*|number\s*|id\s*)?(\d{1,9})"


def _fact(label: str, value: str, *, source: str, evidence: str, cloud_safe: bool, link: str | None = None) -> dict:
    return {
        "label": label,
        "value": value,
        "source": source,
        "evidence": evidence,
        "cloud_safe": cloud_safe,
        "link": link,
        "as_of": datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC"),
    }


def _inr(v) -> str:
    if v is None:
        return "not available"
    v = float(v)
    sign = "−" if v < 0 else ""
    v = abs(v)
    if v >= 1e7:
        return f"{sign}₹{v / 1e7:.2f} crore"
    if v >= 1e5:
        return f"{sign}₹{v / 1e5:.2f} lakh"
    return f"{sign}₹{v:,.0f}"


def _category_in(q: str) -> str | None:
    for key, (_, label) in sorted(CATEGORIES.items(), key=lambda kv: -len(kv[1][1])):
        for word in {label.lower(), key.replace("_", " ")}:
            if re.search(rf"\b{re.escape(word)}(e?s)?\b", q):
                return key
    return None


def _business(db: Session, bid: int, *, competitor: bool = False) -> list[dict]:
    b = db.get(Business, bid)
    if b is None:
        return [
            _fact(
                f"Business {bid}", "No business with this id.", source=DB_SOURCE, evidence="calculated", cloud_safe=True
            )
        ]
    osm = bool(b.external_ref and b.external_ref.startswith("osm:"))
    where = ", ".join(x for x in (b.locality, b.city) if x) or "location not recorded"
    value = (
        f"{b.name}: {category_label(b.category)} ({b.industry}) in {where}; verification {b.verification_status}; "
        f"status {b.status}"
    )
    return [
        _fact(
            f"{'Competitor' if competitor else 'Business'} {bid}",
            value,
            source=DB_SOURCE if osm else "MarketMind database, entered by a user",
            evidence="open_data" if osm else "unverified",
            cloud_safe=osm,
            link=f"/directory/{bid}",
        )
    ]


def _feasibility(db: Session, aid: int) -> list[dict]:
    a = db.get(FeasibilityAssessment, aid)
    if a is None:
        return [
            _fact(
                f"Feasibility {aid}",
                "No saved assessment with this id.",
                source="MarketMind database",
                evidence="calculated",
                cloud_safe=True,
            )
        ]
    base = (a.results or {}).get("scenarios", {}).get("base", {})
    payback = base.get("payback_months")
    payback_text = "not within five years" if payback is None else f"about {payback:.0f} months"
    value = (
        f"{a.title} ({a.business_type}, {a.location_label}). Base case: monthly operating profit "
        f"{_inr(base.get('monthly_operating_profit'))}, break-even revenue "
        f"{_inr(base.get('break_even_monthly_revenue'))} a month, payback {payback_text}. "
        f"{(a.results or {}).get('headline', '')}"
    )
    return [
        _fact(
            f"Feasibility assessment {aid}",
            value,
            source=f"Saved assessment, calculated by the feasibility engine from assumptions entered by a user "
            f"(saved {a.created_at:%Y-%m-%d})",
            evidence="calculated",
            cloud_safe=False,
            link=f"/feasibility?saved={aid}",
        )
    ]


def _project(db: Session, pid: int) -> list[dict]:
    p = db.get(ResearchProject, pid)
    if p is None:
        return [
            _fact(
                f"Project {pid}",
                "No research project with this id.",
                source="MarketMind database",
                evidence="calculated",
                cloud_safe=True,
            )
        ]
    filled = sum(1 for v in (p.sections or {}).values() if (v or {}).get("content"))
    return [
        _fact(
            f"Research project {pid}",
            f"{p.title}: status {p.status}, {filled} of 15 sections written",
            source="MarketMind database, entered by a user",
            evidence="unverified",
            cloud_safe=False,
            link=f"/research/{pid}",
        )
    ]


def _counts(db: Session, q: str, region_id: int | None) -> list[dict]:
    facts = []
    active = [Business.status == "active"] + ([in_region(Business.region_id, region_id)] if region_id else [])
    cat = _category_in(q)
    town = None
    m = re.search(r"\b(?:in|near|around|at)\s+([a-z][a-z .]{2,40}?)(?:\?|$|,|\s+(?:town|area|district))", q)
    if m:
        town = (
            db.execute(
                select(Place).where(
                    func.lower(Place.name) == m.group(1).strip(), Place.place_type.in_(["town", "city"])
                )
            )
            .scalars()
            .first()
        )
    if town is not None:
        cats = [cat] if cat else None
        n = db.execute(
            text("""
            SELECT count(*) FROM businesses WHERE status='active'
              AND (CAST(:cats AS text[]) IS NULL OR category = ANY(:cats))
              AND ST_DWithin(geog, ST_SetSRID(ST_MakePoint(:lon, :lat),4326)::geography, 2500)"""),
            {"cats": cats, "lon": town.longitude, "lat": town.latitude},
        ).scalar_one()
        what = f"{category_label(cat).lower()} records" if cat else "active businesses"
        facts.append(
            _fact(
                f"{what.capitalize()} within 2.5 km of {town.name}",
                f"{n}",
                source=DB_SOURCE,
                evidence="open_data",
                cloud_safe=True,
            )
        )
    elif cat:
        n = db.scalar(select(func.count()).select_from(Business).where(*active, Business.category == cat))
        facts.append(
            _fact(
                f"Active {category_label(cat).lower()} records",
                f"{n}",
                source=DB_SOURCE,
                evidence="open_data",
                cloud_safe=True,
                link=f"/directory?category={cat}",
            )
        )
    else:
        n = db.scalar(select(func.count()).select_from(Business).where(*active))
        facts.append(_fact("Active businesses mapped", f"{n}", source=DB_SOURCE, evidence="open_data", cloud_safe=True))
    if re.search(r"\b(industr|mix|breakdown|sector)", q):
        rows = db.execute(
            select(Business.industry, func.count())
            .where(*active)
            .group_by(Business.industry)
            .order_by(func.count().desc())
            .limit(6)
        ).all()
        facts.append(
            _fact(
                "Largest industries",
                ", ".join(f"{i} {c}" for i, c in rows),
                source=DB_SOURCE,
                evidence="open_data",
                cloud_safe=True,
            )
        )
    return facts


def gather(db: Session, question: str, region_id: int | None) -> list[dict]:
    """Facts relevant to the question. Read-only; returns [] when the question needs no live data."""
    q = question.lower()
    facts: list[dict] = []
    for kind, fn in (
        ("competitor", lambda i: _business(db, i, competitor=True)),
        ("business", lambda i: _business(db, i)),
        ("feasibility", lambda i: _feasibility(db, i)),
        ("assessment", lambda i: _feasibility(db, i)),
        ("project", lambda i: _project(db, i)),
    ):
        for m in re.finditer(rf"\b{kind}\s+{_ID}\b", q):
            facts += fn(int(m.group(1)))
    if not facts and re.search(r"\b(how many|count|number of|total)\b", q):
        facts += _counts(db, q, region_id)
    return facts[:6]
