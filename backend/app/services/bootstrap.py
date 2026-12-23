"""Idempotent start-up data: regions, pipeline definitions and the first admin account."""

import json
import logging
import secrets
from functools import lru_cache
from pathlib import Path

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_password
from app.models.geo import Region
from app.models.user import DEMO_EMAIL, User
from app.pipelines.base import sync_definitions

log = logging.getLogger("app.bootstrap")

# Tamil Nadu and its 38 districts, built from OpenStreetMap by scripts/build_regions.py. Outlines are simplified.
REGIONS_FILE = Path(__file__).resolve().parents[2] / "data" / "regions" / "tamil_nadu.json"
STATE_SLUG = "tamil-nadu"


@lru_cache
def _region_data() -> dict:
    return json.loads(REGIONS_FILE.read_text(encoding="utf-8"))


def ensure_regions(db: Session) -> None:
    data = _region_data()
    existing = {r.slug: r for r in db.scalars(select(Region))}

    def upsert(row: dict, parent_id: int | None) -> Region:
        region = existing.get(row["slug"])
        fields = {k: v for k, v in row.items() if k != "boundary"} | {"parent_id": parent_id}
        if region is None:
            region = Region(**fields)
            db.add(region)
        else:
            for k, v in fields.items():
                if getattr(region, k) != v:
                    setattr(region, k, v)
        return region

    state = upsert(data["state"], None)
    db.flush()
    districts = [(upsert(d, state.id), d["boundary"]) for d in data["districts"]]
    db.flush()
    db.execute(
        text("""
        UPDATE regions SET boundary = ST_Multi(ST_GeomFromGeoJSON(:g))
        WHERE id = :id AND (boundary IS NULL OR boundary <> ST_Multi(ST_GeomFromGeoJSON(:g)))
    """),
        [{"id": r.id, "g": json.dumps(g)} for r, g in districts],
    )


def ensure_admin(db: Session) -> None:
    s = get_settings()
    if (db.scalar(select(func.count()).select_from(User).where(User.email != DEMO_EMAIL)) or 0) > 0:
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


def ensure_demo(db: Session) -> None:
    """The shared view-only account, created only when the demo is switched on. Its password is random and thrown
    away, so the one way in is POST /auth/demo. An account an administrator has deactivated stays deactivated."""
    if not get_settings().demo_login_enabled or db.scalar(select(User.id).where(User.email == DEMO_EMAIL)):
        return
    db.add(
        User(
            email=DEMO_EMAIL,
            full_name="Demo visitor",
            password_hash=hash_password(secrets.token_urlsafe(32)),
            role="viewer",
        )
    )
    log.info("demo account created")


def run(db: Session) -> None:
    import app.pipelines  # noqa: F401 (register pipelines)

    ensure_regions(db)
    sync_definitions(db)
    ensure_admin(db)
    ensure_demo(db)
    db.commit()
