"""Database health monitoring and safe maintenance. Anything destructive goes through human approval."""

from datetime import UTC, datetime

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.errors import AppError, Conflict, NotFound
from app.models.ai import ApprovalRequest
from app.pipelines.quality import quality_issues
from app.services import audit

SAFE_ACTIONS = {"analyze"}
APPROVAL_ACTIONS = {"archive_duplicates", "vacuum_analyze"}


def health(db: Session) -> dict:
    size = (
        db.execute(
            text(
                "SELECT pg_size_pretty(pg_database_size(current_database())) AS pretty, "
                "pg_database_size(current_database()) AS bytes"
            )
        )
        .mappings()
        .one()
    )
    conns = (
        db.execute(
            text("""
        SELECT count(*) AS total, count(*) FILTER (WHERE state='active') AS active,
               count(*) FILTER (WHERE state='idle in transaction') AS idle_in_tx,
               (SELECT setting::int FROM pg_settings WHERE name='max_connections') AS max
        FROM pg_stat_activity WHERE datname = current_database()
    """)
        )
        .mappings()
        .one()
    )
    tables = (
        db.execute(
            text("""
        SELECT relname AS table, n_live_tup AS rows, n_dead_tup AS dead_rows, seq_scan, idx_scan,
               pg_size_pretty(pg_total_relation_size(relid)) AS size, last_autoanalyze, last_analyze
        FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC
    """)
        )
        .mappings()
        .all()
    )
    missing_idx = [dict(t) for t in tables if t["rows"] > 1000 and t["seq_scan"] > 10 * max(t["idx_scan"] or 0, 1)]
    unused_idx = (
        db.execute(
            text("""
        SELECT s.relname AS table, s.indexrelname AS index, pg_size_pretty(pg_relation_size(s.indexrelid)) AS size
        FROM pg_stat_user_indexes s JOIN pg_index i ON i.indexrelid = s.indexrelid
        WHERE s.idx_scan = 0 AND NOT i.indisunique AND NOT i.indisprimary
        ORDER BY pg_relation_size(s.indexrelid) DESC LIMIT 15
    """)
        )
        .mappings()
        .all()
    )
    slow = []
    has_pgss = db.scalar(text("SELECT count(*) FROM pg_extension WHERE extname='pg_stat_statements'"))
    if has_pgss:
        try:
            with db.begin_nested():
                slow = [
                    dict(r)
                    for r in db.execute(
                        text("""
                    SELECT left(query, 160) AS query, calls, round(mean_exec_time::numeric, 2) AS mean_ms,
                           round(total_exec_time::numeric, 1) AS total_ms
                    FROM pg_stat_statements WHERE dbid = (SELECT oid FROM pg_database WHERE datname=current_database())
                    ORDER BY mean_exec_time DESC LIMIT 10
                """)
                    ).mappings()
                ]
        except Exception:
            slow = []
    migration = db.scalar(text("SELECT version_num FROM alembic_version"))
    quality = quality_issues(db)
    checks = [
        {
            "key": "connections",
            "label": "Connections",
            "status": "ok" if conns["total"] < conns["max"] * 0.8 else "warning",
            "detail": f"{conns['total']} of {conns['max']} in use, {conns['idle_in_tx']} idle in transaction",
        },
        {
            "key": "migrations",
            "label": "Schema migrations",
            "status": "ok" if migration else "error",
            "detail": f"At revision {migration}" if migration else "No migration recorded",
        },
        {
            "key": "dead_rows",
            "label": "Table bloat",
            "status": "warning" if any(t["dead_rows"] > max(1000, t["rows"] * 0.2) for t in tables) else "ok",
            "detail": "Dead rows are under 20% of live rows"
            if not any(t["dead_rows"] > max(1000, t["rows"] * 0.2) for t in tables)
            else "Some tables need VACUUM",
        },
        {
            "key": "indexes",
            "label": "Missing indexes",
            "status": "warning" if missing_idx else "ok",
            "detail": f"{len(missing_idx)} large tables are mostly read by sequential scans"
            if missing_idx
            else "No large table relies on sequential scans",
        },
        {
            "key": "duplicates",
            "label": "Duplicate records",
            "status": "warning" if quality["possible_duplicates"] else "ok",
            "detail": f"{len(quality['possible_duplicates'])} likely duplicate pairs",
        },
        {
            "key": "consistency",
            "label": "Data consistency",
            "status": "warning" if quality["outside_region"] else "ok",
            "detail": f"{quality['outside_region']} businesses lie outside their district's boundary",
        },
    ]
    return {
        "checked_at": datetime.now(UTC).isoformat(),
        "database_size": size["pretty"],
        "database_bytes": size["bytes"],
        "connections": dict(conns),
        "migration_revision": migration,
        "tables": [dict(t) for t in tables],
        "missing_index_candidates": missing_idx,
        "unused_indexes": [dict(u) for u in unused_idx],
        "slow_queries": slow,
        "slow_query_tracking": bool(has_pgss),
        "quality": quality,
        "checks": checks,
        "recommendations": recommendations(quality, missing_idx, tables),
    }


def recommendations(quality: dict, missing_idx: list, tables: list) -> list[dict]:
    recs = []
    if quality["possible_duplicates"]:
        recs.append(
            {
                "action": "archive_duplicates",
                "requires_approval": True,
                "title": f"Archive {len(quality['possible_duplicates'])} likely duplicate businesses",
                "why": "Duplicates inflate counts and density maps. Archiving is reversible.",
            }
        )
    if any(t["dead_rows"] > max(1000, t["rows"] * 0.2) for t in tables):
        recs.append(
            {
                "action": "vacuum_analyze",
                "requires_approval": True,
                "title": "VACUUM ANALYZE bloated tables",
                "why": "Reclaims space from deleted rows; briefly increases I/O.",
            }
        )
    recs.append(
        {
            "action": "analyze",
            "requires_approval": False,
            "title": "Refresh planner statistics (ANALYZE)",
            "why": "Safe, read-only for data; helps the query planner choose good plans.",
        }
    )
    for t in missing_idx:
        recs.append(
            {
                "action": "review_index",
                "requires_approval": True,
                "title": f"Review indexing on {t['table']}",
                "why": "Mostly sequential scans on a large table. Needs a developer to choose columns.",
            }
        )
    return recs


def run_safe(db: Session, action: str, user_id: int | None) -> dict:
    if action not in SAFE_ACTIONS:
        raise AppError("This action needs approval first.", code="approval_required")
    db.execute(text("ANALYZE"))
    audit.record(db, user_id=user_id, action="db.analyze", entity_type="database", summary="Ran ANALYZE")
    return {"action": action, "status": "done"}


def request_approval(db: Session, action: str, requested_by: str) -> ApprovalRequest:
    if action not in APPROVAL_ACTIONS:
        raise AppError(f"Unknown maintenance action '{action}'.")
    q = quality_issues(db)
    if action == "archive_duplicates":
        ids = sorted({d["b_id"] for d in q["possible_duplicates"]})
        payload = {"business_ids": ids, "pairs": q["possible_duplicates"][:50]}
        title, desc = (
            f"Archive {len(ids)} likely duplicate businesses",
            "Archives the newer record of each likely duplicate pair. Archived records can be restored.",
        )
    else:
        payload, title, desc = {}, "VACUUM ANALYZE", "Reclaims storage from dead rows and refreshes statistics."
    req = ApprovalRequest(
        kind=action,
        title=title,
        description=desc,
        payload=payload,
        requested_by=requested_by,
        risk="medium" if action == "vacuum_analyze" else "high",
    )
    db.add(req)
    db.flush()
    return req


def decide(db: Session, req_id: int, approve: bool, user_id: int) -> ApprovalRequest:
    req = db.get(ApprovalRequest, req_id)
    if not req:
        raise NotFound("Approval request not found.")
    if req.status != "pending":
        raise Conflict(f"This request is already {req.status}.")
    req.decided_by, req.decided_at = user_id, datetime.now(UTC)
    if not approve:
        req.status = "rejected"
        audit.record(
            db,
            user_id=user_id,
            action="approval.reject",
            entity_type="approval",
            entity_id=req.id,
            summary=f"Rejected: {req.title}",
        )
        return req
    try:
        if req.kind == "archive_duplicates":
            ids = req.payload.get("business_ids", [])
            n = db.execute(
                text("UPDATE businesses SET status='archived' WHERE id = ANY(:ids) AND status='active'"), {"ids": ids}
            ).rowcount
            req.outcome = f"Archived {n} businesses."
        elif req.kind == "vacuum_analyze":
            # VACUUM cannot run inside a transaction block: use a separate autocommit connection.
            with db.get_bind().connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
                conn.execute(text("VACUUM ANALYZE"))
            req.outcome = "VACUUM ANALYZE completed."
        req.status = "executed"
    except Exception as exc:
        req.status, req.outcome = "failed", str(exc)[:500]
    audit.record(
        db,
        user_id=user_id,
        action="approval.approve",
        entity_type="approval",
        entity_id=req.id,
        summary=f"Approved: {req.title}",
        details={"outcome": req.outcome},
    )
    db.flush()
    return req
