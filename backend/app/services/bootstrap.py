"""Idempotent start-up data: regions, pipeline definitions and the first admin account."""

import logging

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_password
from app.models.geo import Region
from app.models.user import User
from app.pipelines.base import sync_definitions

log = logging.getLogger("app.bootstrap")

# Rectangular approximation of Tenkasi district (Shenkottai, Courtallam, Tenkasi, Kadayanallur,
# Puliyangudi, Sankarankovil, Sivagiri, Alangulam). A bounding box, not the official boundary: edges
# include small slivers of neighbouring districts. Centre = Tenkasi town (OpenStreetMap place node).
REGIONS = [
    {
        "slug": "tenkasi",
        "name": "Tenkasi district",
        "district": "Tenkasi",
        "state": "Tamil Nadu",
        "country": "India",
        "center_lat": 8.9594,
        "center_lon": 77.3152,
        "bbox_south": 8.80,
        "bbox_west": 77.15,
        "bbox_north": 9.40,
        "bbox_east": 77.62,
        "notes": "Initial demonstration geography. Business data comes from OpenStreetMap.",
    },
]


def ensure_regions(db: Session) -> None:
    for r in REGIONS:
        region = db.scalar(select(Region).where(Region.slug == r["slug"]))
        if not region:
            db.add(Region(**r))
        else:
            for k, v in r.items():
                setattr(region, k, v)
    db.flush()


def ensure_admin(db: Session) -> None:
    s = get_settings()
    if (db.scalar(select(func.count()).select_from(User)) or 0) > 0:
        return
    if not (s.bootstrap_admin_email and s.bootstrap_admin_password):
        log.warning("No users exist and BOOTSTRAP_ADMIN_* is not set; nobody can sign in yet.")
        return
    if len(s.bootstrap_admin_password) < 12:
        raise RuntimeError("BOOTSTRAP_ADMIN_PASSWORD must be at least 12 characters")
    db.add(
        User(
            email=s.bootstrap_admin_email.lower(),
            full_name="Administrator",
            password_hash=hash_password(s.bootstrap_admin_password),
            role="admin",
        )
    )
    log.info("bootstrap admin created")


def run(db: Session) -> None:
    import app.pipelines  # noqa: F401 (register pipelines)

    ensure_regions(db)
    sync_definitions(db)
    ensure_admin(db)
    db.commit()
