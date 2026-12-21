"""Reports and data pipelines."""

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, TimestampMixin
from app.models.user import JSONType

REPORT_TYPES = (
    "market_research",
    "swot",
    "pestle",
    "competitor_analysis",
    "feasibility",
    "financial_projection",
    "geographic_intelligence",
    "industry_analysis",
    "opportunity_assessment",
    "executive_management",
)


class Report(TimestampMixin, Base):
    __tablename__ = "reports"
    __table_args__ = (CheckConstraint(f"report_type in {REPORT_TYPES}", name="type_valid"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    report_type: Mapped[str] = mapped_column(String(40), index=True)
    params: Mapped[dict] = mapped_column(JSONType, default=dict)
    # {"sections": [{"key","title","paragraphs":[..],"tables":[..],"charts":[..],"evidence_type"}],
    #  "references": [...], "limitations": [...]}
    content: Mapped[dict] = mapped_column(JSONType, default=dict)
    version: Mapped[int] = mapped_column(Integer, default=1)
    status: Mapped[str] = mapped_column(String(16), default="ready")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class Pipeline(TimestampMixin, Base):
    __tablename__ = "pipelines"

    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text)
    data_source: Mapped[str] = mapped_column(String(200))
    schedule: Mapped[str | None] = mapped_column(String(64))
    max_retries: Mapped[int] = mapped_column(Integer, default=2)

    runs: Mapped[list["PipelineRun"]] = relationship(
        order_by="PipelineRun.started_at.desc()", lazy="noload", cascade="all, delete-orphan"
    )


class PipelineRun(Base):
    __tablename__ = "pipeline_runs"
    __table_args__ = (CheckConstraint("status in ('running','succeeded','failed','partial')", name="status_valid"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    pipeline_id: Mapped[int] = mapped_column(ForeignKey("pipelines.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(16), default="running")
    triggered_by: Mapped[str] = mapped_column(String(64))
    attempt: Mapped[int] = mapped_column(Integer, default=1)
    records_processed: Mapped[int] = mapped_column(Integer, default=0)
    records_inserted: Mapped[int] = mapped_column(Integer, default=0)
    records_updated: Mapped[int] = mapped_column(Integer, default=0)
    records_rejected: Mapped[int] = mapped_column(Integer, default=0)
    errors: Mapped[list] = mapped_column(JSONType, default=list)
    log: Mapped[list] = mapped_column(JSONType, default=list)
    params: Mapped[dict] = mapped_column(JSONType, default=dict)
    error_message: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_ms: Mapped[int | None] = mapped_column(Integer)
