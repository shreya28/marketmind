"""Import every model so Alembic autogenerate and Base.metadata see the full schema."""

from app.models.ai import AgentRun, AgentStep, ApprovalRequest, Document, DocumentChunk
from app.models.geo import Business, CompetitorProfile, DataSource, Place, Region
from app.models.intelligence import (
    FeasibilityAssessment,
    MLModel,
    ResearchProject,
    ResearchSourceLink,
    SwotAnalysis,
)
from app.models.ops import Pipeline, PipelineRun, Report
from app.models.user import AuditLog, User

__all__ = [
    "AgentRun",
    "AgentStep",
    "ApprovalRequest",
    "AuditLog",
    "Business",
    "CompetitorProfile",
    "DataSource",
    "Document",
    "DocumentChunk",
    "FeasibilityAssessment",
    "MLModel",
    "Pipeline",
    "PipelineRun",
    "Place",
    "Region",
    "Report",
    "ResearchProject",
    "ResearchSourceLink",
    "SwotAnalysis",
    "User",
]
