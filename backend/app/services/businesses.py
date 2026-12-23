"""Business directory: queries, duplicate detection, CRUD and verification workflow."""

from datetime import UTC, datetime

from sqlalchemy import Select, func, or_, select, text
from sqlalchemy.orm import Session

from app.core.errors import Conflict, NotFound
from app.models.geo import Business
from app.schemas.business import BusinessCreate, BusinessOut, BusinessUpdate, DuplicateCandidate
from app.services import audit
from app.services.regions import district_at, in_region
from app.services.taxonomy import category_label, dedupe_key, industry_of

OPTIONAL_FIELDS = ("address", "locality", "postal_code", "phone", "website", "opening_hours", "description")
SORTABLE = {
    "name": Business.name,
    "updated_at": Business.updated_at,
    "created_at": Business.created_at,
    "category": Business.category,
    "industry": Business.industry,
}


def point_wkt(lat: float, lon: float) -> str:
    return f"SRID=4326;POINT({lon} {lat})"


def to_out(b: Business) -> BusinessOut:
    out = BusinessOut.model_validate(b)
    out.category_label = category_label(b.category)
    out.missing_fields = [f for f in OPTIONAL_FIELDS if not getattr(b, f)]
    return out


def build_query(
    *,
    q: str | None = None,
    industry: str | None = None,
    category: str | None = None,
    region_id: int | None = None,
    verification: str | None = None,
    status: str | None = "active",
    city: str | None = None,
    include_demo: bool = True,
) -> Select:
    stmt = select(Business)
    if status:
        stmt = stmt.where(Business.status == status)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Business.name.ilike(like), Business.locality.ilike(like), Business.address.ilike(like)))
    if industry:
        stmt = stmt.where(Business.industry == industry)
    if category:
        stmt = stmt.where(Business.category == category)
    if region_id:
        stmt = stmt.where(in_region(Business.region_id, region_id))
    if verification:
        stmt = stmt.where(Business.verification_status == verification)
    if city:
        stmt = stmt.where(Business.city.ilike(city))
    if not include_demo:
        stmt = stmt.where(Business.is_demo.is_(False))
    return stmt


def list_businesses(db: Session, *, page: int, page_size: int, sort: str = "name", order: str = "asc", **filters):
    stmt = build_query(**filters)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    col = SORTABLE.get(sort, Business.name)
    stmt = stmt.order_by(col.desc() if order == "desc" else col.asc(), Business.id)
    rows = db.scalars(stmt.offset((page - 1) * page_size).limit(page_size)).unique().all()
    return [to_out(b) for b in rows], total


def get(db: Session, business_id: int) -> Business:
    b = db.get(Business, business_id)
    if not b:
        raise NotFound(f"Business {business_id} was not found.")
    return b


def find_duplicates(
    db: Session,
    *,
    name: str,
    category: str,
    lat: float,
    lon: float,
    radius_m: float = 150,
    exclude_id: int | None = None,
) -> list[DuplicateCandidate]:
    """Candidates within radius_m whose names are trigram-similar (>= 0.45) or share the dedupe key."""
    sql = text("""
        SELECT id, name, category,
               ST_Distance(geog, ST_GeogFromText(:pt)) AS distance_m,
               similarity(lower(name), lower(:name)) AS sim
        FROM businesses
        WHERE status = 'active'
          AND (CAST(:exclude AS int) IS NULL OR id <> CAST(:exclude AS int))
          AND ST_DWithin(geog, ST_GeogFromText(:pt), :radius)
          AND (similarity(lower(name), lower(:name)) >= 0.45 OR dedupe_key = :dkey)
        ORDER BY sim DESC, distance_m ASC
        LIMIT 5
    """)
    rows = db.execute(
        sql,
        {
            "pt": point_wkt(lat, lon),
            "name": name,
            "radius": radius_m,
            "dkey": dedupe_key(name, category),
            "exclude": exclude_id,
        },
    ).all()
    return [
        DuplicateCandidate(
            id=r.id,
            name=r.name,
            category=r.category,
            distance_m=round(r.distance_m, 1),
            similarity=round(float(r.sim), 3),
        )
        for r in rows
    ]


def create(db: Session, data: BusinessCreate, user_id: int | None) -> Business:
    dupes = find_duplicates(db, name=data.name, category=data.category, lat=data.latitude, lon=data.longitude)
    if dupes and not data.allow_duplicate:
        raise Conflict(
            "A very similar business already exists nearby.",
            details=[d.model_dump() for d in dupes],
            code="possible_duplicate",
        )
    payload = data.model_dump(exclude={"allow_duplicate"})
    if payload.get("website"):
        payload["website"] = str(payload["website"])
    # The point decides the district, so a record added while browsing the whole state still lands in one.
    if district := district_at(db, data.latitude, data.longitude):
        payload["region_id"] = district.id
    b = Business(
        **payload,
        industry=industry_of(data.category),
        geog=point_wkt(data.latitude, data.longitude),
        dedupe_key=dedupe_key(data.name, data.category),
        verification_status="unverified",
        created_by=user_id,
    )
    db.add(b)
    db.flush()
    audit.record(
        db, user_id=user_id, action="business.create", entity_type="business", entity_id=b.id, summary=f"Added {b.name}"
    )
    return b


def update(db: Session, business_id: int, data: BusinessUpdate, user_id: int | None) -> Business:
    b = get(db, business_id)
    changes = data.model_dump(exclude_unset=True)
    if "website" in changes and changes["website"] is not None:
        changes["website"] = str(changes["website"])
    before = {k: getattr(b, k) for k in changes}
    for k, v in changes.items():
        setattr(b, k, v)
    if "category" in changes:
        b.industry = industry_of(b.category)
    if {"latitude", "longitude"} & changes.keys():
        b.geog = point_wkt(b.latitude, b.longitude)
    if {"name", "category"} & changes.keys():
        b.dedupe_key = dedupe_key(b.name, b.category)
    # Material edits drop a record back to review: verification described the old facts.
    if changes and b.verification_status == "verified":
        b.verification_status = "needs_review"
    audit.record(
        db,
        user_id=user_id,
        action="business.update",
        entity_type="business",
        entity_id=b.id,
        summary=f"Edited {b.name}",
        details={"before": {k: str(v) for k, v in before.items()}, "after": {k: str(v) for k, v in changes.items()}},
    )
    db.flush()
    return b


def set_status(db: Session, business_id: int, status: str, user_id: int | None) -> Business:
    b = get(db, business_id)
    b.status = status
    audit.record(
        db,
        user_id=user_id,
        action=f"business.{'archive' if status == 'archived' else 'restore'}",
        entity_type="business",
        entity_id=b.id,
        summary=f"{status.title()} {b.name}",
    )
    db.flush()
    return b


def delete(db: Session, business_id: int, user_id: int | None) -> None:
    b = get(db, business_id)
    if b.status != "archived":
        raise Conflict("Archive a business before deleting it permanently.", code="archive_first")
    audit.record(
        db,
        user_id=user_id,
        action="business.delete",
        entity_type="business",
        entity_id=b.id,
        summary=f"Permanently deleted {b.name}",
        details={"name": b.name, "external_ref": b.external_ref},
    )
    db.delete(b)
    db.flush()


def verify(db: Session, business_id: int, status: str, note: str | None, user_id: int | None) -> Business:
    b = get(db, business_id)
    b.verification_status = status
    b.verified_by = user_id
    b.last_verified_at = datetime.now(UTC) if status == "verified" else b.last_verified_at
    audit.record(
        db,
        user_id=user_id,
        action="business.verify",
        entity_type="business",
        entity_id=b.id,
        summary=f"Marked {b.name} as {status}",
        details={"note": note},
    )
    db.flush()
    return b
