"""Market research, SWOT, feasibility and ML model registry."""

from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, TimestampMixin
from app.models.geo import DataSource, Region
from app.models.user import JSONType

RESEARCH_SECTIONS = (
    "executive_summary",
    "research_objective",
    "methodology",
    "geographic_scope",
    "industry_overview",
    "market_characteristics",
    "demographic_analysis",
    "competitor_landscape",
    "consumer_demand",
    "opportunities",
    "threats",
    "findings",
    "strategic_recommendations",
    "references",
    "limitations",
)
EVIDENCE_TYPES = ("official", "verified_primary", "secondary", "calculated", "ai_generated", "unverified", "assumption")


class ResearchProject(TimestampMixin, Base):
    __tablename__ = "research_projects"
    __table_args__ = (CheckConstraint("status in ('draft','in_review','final')", name="status_valid"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    objective: Mapped[str] = mapped_column(Text)
    industry: Mapped[str | None] = mapped_column(String(80))
    region_id: Mapped[int | None] = mapped_column(ForeignKey("regions.id", ondelete="SET NULL"))
    dimensions: Mapped[list] = mapped_column(JSONType, default=list)
    status: Mapped[str] = mapped_column(String(16), default="draft")
    # {section_key: {"content": str, "evidence_type": str}}
    sections: Mapped[dict] = mapped_column(JSONType, default=dict)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    region: Mapped[Region | None] = relationship(lazy="joined")
    source_links: Mapped[list["ResearchSourceLink"]] = relationship(
        cascade="all, delete-orphan", lazy="selectin", back_populates="project"
    )


class ResearchSourceLink(Base):
    __tablename__ = "research_source_links"
    __table_args__ = (UniqueConstraint("project_id", "source_id", name="uq_research_source"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("research_projects.id", ondelete="CASCADE"), index=True)
    source_id: Mapped[int] = mapped_column(ForeignKey("data_sources.id", ondelete="CASCADE"), index=True)
    note: Mapped[str | None] = mapped_column(Text)

    project: Mapped[ResearchProject] = relationship(back_populates="source_links")
    source: Mapped[DataSource] = relationship(lazy="joined")


class SwotAnalysis(TimestampMixin, Base):
    __tablename__ = "swot_analyses"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    subject: Mapped[str] = mapped_column(String(300))
    region_id: Mapped[int | None] = mapped_column(ForeignKey("regions.id", ondelete="SET NULL"))
    # Each list item: {"text": str, "evidence_type": EVIDENCE_TYPES, "basis": str}
    strengths: Mapped[list] = mapped_column(JSONType, default=list)
    weaknesses: Mapped[list] = mapped_column(JSONType, default=list)
    opportunities: Mapped[list] = mapped_column(JSONType, default=list)
    threats: Mapped[list] = mapped_column(JSONType, default=list)
    generated_by: Mapped[str] = mapped_column(String(32), default="analyst")
    agent_run_id: Mapped[int | None] = mapped_column(ForeignKey("agent_runs.id", ondelete="SET NULL"))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class FeasibilityAssessment(TimestampMixin, Base):
    __tablename__ = "feasibility_assessments"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    business_type: Mapped[str] = mapped_column(String(80))
    location_label: Mapped[str] = mapped_column(String(200))
    region_id: Mapped[int | None] = mapped_column(ForeignKey("regions.id", ondelete="SET NULL"))
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    inputs: Mapped[dict] = mapped_column(JSONType)
    results: Mapped[dict] = mapped_column(JSONType)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class MLModel(Base):
    __tablename__ = "ml_models"
    __table_args__ = (UniqueConstraint("name", "version", name="uq_ml_model_version"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120), index=True)
    version: Mapped[int] = mapped_column(Integer)
    task: Mapped[str] = mapped_column(String(40))
    algorithm: Mapped[str] = mapped_column(String(80))
    dataset_name: Mapped[str] = mapped_column(String(200))
    dataset_size: Mapped[int] = mapped_column(Integer)
    training_period: Mapped[str | None] = mapped_column(String(120))
    features: Mapped[list] = mapped_column(JSONType, default=list)
    params: Mapped[dict] = mapped_column(JSONType, default=dict)
    metrics: Mapped[dict] = mapped_column(JSONType, default=dict)
    candidates: Mapped[list] = mapped_column(JSONType, default=list)
    limitations: Mapped[list] = mapped_column(JSONType, default=list)
    artifact_path: Mapped[str | None] = mapped_column(String(500))
    data_provenance: Mapped[str] = mapped_column(String(32), default="open_data")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
