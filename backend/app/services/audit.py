from sqlalchemy.orm import Session

from app.models.user import AuditLog


def record(
    db: Session,
    *,
    user_id: int | None,
    action: str,
    entity_type: str,
    entity_id: object = None,
    summary: str = "",
    details: dict | None = None,
    ip: str | None = None,
) -> None:
    """Append-only audit trail. Written in the same transaction as the change it describes."""
    db.add(
        AuditLog(
            user_id=user_id,
            action=action,
            entity_type=entity_type,
            entity_id=None if entity_id is None else str(entity_id),
            summary=summary,
            details=details or {},
            ip_address=ip,
        )
    )
