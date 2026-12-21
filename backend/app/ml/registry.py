"""Model persistence and versioning (joblib artefact + metadata row)."""

import hashlib
from pathlib import Path

import joblib
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import NotFound
from app.models.intelligence import MLModel


def model_dir() -> Path:
    p = Path(get_settings().storage_dir) / "models"
    p.mkdir(parents=True, exist_ok=True)
    return p


def save(db: Session, *, name: str, estimator, meta: dict, user_id: int | None) -> MLModel:
    version = (db.scalar(select(func.max(MLModel.version)).where(MLModel.name == name)) or 0) + 1
    path = model_dir() / f"{name}_v{version}.joblib"
    joblib.dump(estimator, path)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    db.execute(update(MLModel).where(MLModel.name == name).values(is_active=False))
    m = MLModel(
        name=name,
        version=version,
        artifact_path=str(path),
        created_by=user_id,
        params={**meta.pop("params", {}), "artifact_sha256": digest},
        **meta,
    )
    db.add(m)
    db.flush()
    return m


def load_active(db: Session, name: str):
    m = db.scalar(select(MLModel).where(MLModel.name == name, MLModel.is_active.is_(True)))
    if not m or not m.artifact_path or not Path(m.artifact_path).exists():
        raise NotFound(f"No trained '{name}' model is available yet. Train one first.")
    est = joblib.load(m.artifact_path)  # noqa: S301 - artefacts are written only by this service
    return m, est
