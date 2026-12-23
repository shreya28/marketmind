from datetime import date, datetime

from geoalchemy2 import Geography, Geometry
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, TimestampMixin
from app.models.user import JSONType

SOURCE_TYPES = ("official", "primary", "secondary", "open_data", "user_entered", "calculated", "ai_generated", "demo")
VERIFICATION = ("verified", "unverified", "needs_review", "rejected")


class Region(TimestampMixin, Base):
    """A study area: a district, or a state that groups districts. New regions are rows, not code changes.

    Businesses and places belong to a district. Filters expand a state with the SQL function region_scope()."""

    __tablename__ = "regions"
    __table_args__ = (
        CheckConstraint("kind in ('state','district')", name="kind_valid"),
        Index("ix_regions_boundary", "boundary", postgresql_using="gist"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    district: Mapped[str | None] = mapped_column(String(120))
    state: Mapped[str] = mapped_column(String(120))
    country: Mapped[str] = mapped_column(String(80), default="India")
    center_lat: Mapped[float] = mapped_column(Float)
    center_lon: Mapped[float] = mapped_column(Float)
    bbox_south: Mapped[float] = mapped_column(Float)
    bbox_west: Mapped[float] = mapped_column(Float)
    bbox_north: Mapped[float] = mapped_column(Float)
    bbox_east: Mapped[float] = mapped_column(Float)
    kind: Mapped[str] = mapped_column(String(16), default="district", server_default="district")
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("regions.id", ondelete="SET NULL"), index=True)
    osm_relation_id: Mapped[int | None] = mapped_column(Integer)
    # Simplified outline from OpenStreetMap: for drawing and for "which district is this point in", not legal use.
    boundary: Mapped[object | None] = mapped_column(
        Geometry(geometry_type="MULTIPOLYGON", srid=4326, spatial_index=False), deferred=True
    )
    notes: Mapped[str | None] = mapped_column(Text)


class DataSource(TimestampMixin, Base):
    """Provenance for every fact: who published it, when we accessed it, how far it is verified."""

    __tablename__ = "data_sources"
    __table_args__ = (
        CheckConstraint(f"source_type in {SOURCE_TYPES}", name="source_type_valid"),
        CheckConstraint(f"verification_status in {VERIFICATION}", name="verification_valid"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    organisation: Mapped[str] = mapped_column(String(200))
    title: Mapped[str] = mapped_column(String(300))
    url: Mapped[str | None] = mapped_column(String(1000))
    source_type: Mapped[str] = mapped_column(String(24))
    license: Mapped[str | None] = mapped_column(String(200))
    publication_date: Mapped[date | None] = mapped_column(Date)
    access_date: Mapped[date | None] = mapped_column(Date)
    geographic_coverage: Mapped[str | None] = mapped_column(String(200))
    relevant_figures: Mapped[str | None] = mapped_column(Text)
    verification_status: Mapped[str] = mapped_column(String(16), default="unverified")
    notes: Mapped[str | None] = mapped_column(Text)


class Business(TimestampMixin, Base):
    __tablename__ = "businesses"
    __table_args__ = (
        CheckConstraint(f"verification_status in {VERIFICATION}", name="verification_valid"),
        CheckConstraint("status in ('active','archived')", name="status_valid"),
        CheckConstraint("latitude between -90 and 90 and longitude between -180 and 180", name="coords_valid"),
        Index("ix_businesses_geog", "geog", postgresql_using="gist"),
        Index("ix_businesses_name_trgm", "name", postgresql_using="gin", postgresql_ops={"name": "gin_trgm_ops"}),
        Index("ix_businesses_industry_category", "industry", "category"),
        Index("ix_businesses_region_status", "region_id", "status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    industry: Mapped[str] = mapped_column(String(80))
    category: Mapped[str] = mapped_column(String(80))
    description: Mapped[str | None] = mapped_column(Text)
    address: Mapped[str | None] = mapped_column(String(300))
    locality: Mapped[str | None] = mapped_column(String(120))
    city: Mapped[str | None] = mapped_column(String(120))
    state: Mapped[str | None] = mapped_column(String(120))
    postal_code: Mapped[str | None] = mapped_column(String(12))
    phone: Mapped[str | None] = mapped_column(String(40))
    website: Mapped[str | None] = mapped_column(String(500))
    opening_hours: Mapped[str | None] = mapped_column(String(300))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    geog: Mapped[object] = mapped_column(Geography(geometry_type="POINT", srid=4326, spatial_index=False))
    region_id: Mapped[int | None] = mapped_column(ForeignKey("regions.id", ondelete="SET NULL"))
    source_id: Mapped[int | None] = mapped_column(ForeignKey("data_sources.id", ondelete="SET NULL"), index=True)
    external_ref: Mapped[str | None] = mapped_column(String(80), unique=True)
    verification_status: Mapped[str] = mapped_column(String(16), default="unverified")
    last_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    verified_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(String(16), default="active")
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    dedupe_key: Mapped[str] = mapped_column(String(200), index=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    raw_tags: Mapped[dict] = mapped_column(JSONType, default=dict)

    source: Mapped[DataSource | None] = relationship(lazy="joined")
    region: Mapped[Region | None] = relationship(lazy="joined")


class CompetitorProfile(TimestampMixin, Base):
    """Analyst-curated competitive intelligence attached to a directory business."""

    __tablename__ = "competitor_profiles"
    __table_args__ = (CheckConstraint("price_level is null or price_level between 1 and 4", name="price_level_range"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("businesses.id", ondelete="CASCADE"), unique=True)
    strengths: Mapped[list] = mapped_column(JSONType, default=list)
    weaknesses: Mapped[list] = mapped_column(JSONType, default=list)
    products_services: Mapped[list] = mapped_column(JSONType, default=list)
    price_level: Mapped[int | None] = mapped_column(Integer)
    price_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    online_presence: Mapped[dict] = mapped_column(JSONType, default=dict)
    positioning_value: Mapped[float | None] = mapped_column(Float)
    positioning_range: Mapped[float | None] = mapped_column(Float)
    notes: Mapped[str | None] = mapped_column(Text)
    source_id: Mapped[int | None] = mapped_column(ForeignKey("data_sources.id", ondelete="SET NULL"))
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    business: Mapped[Business] = relationship(lazy="joined")


class Place(Base):
    """Gazetteer of named settlements (from OpenStreetMap place nodes) for location search."""

    __tablename__ = "places"
    __table_args__ = (
        Index("ix_places_name_trgm", "name", postgresql_using="gin", postgresql_ops={"name": "gin_trgm_ops"}),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    name_local: Mapped[str | None] = mapped_column(String(160))
    place_type: Mapped[str] = mapped_column(String(32))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    region_id: Mapped[int | None] = mapped_column(ForeignKey("regions.id", ondelete="CASCADE"), index=True)
    external_ref: Mapped[str] = mapped_column(String(80), unique=True)
    source_id: Mapped[int | None] = mapped_column(ForeignKey("data_sources.id", ondelete="SET NULL"))
