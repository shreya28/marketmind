import re
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from pydantic import AfterValidator, BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.deps import current_user, require_admin
from app.core.errors import AppError, Conflict, NotFound, Unauthorized
from app.core.security import create_access_token, demo_limiter, hash_password, login_limiter, verify_password
from app.models.user import DEMO_EMAIL, AuditLog, User
from app.schemas.common import ORM, Page
from app.services import audit

router = APIRouter(tags=["auth & admin"])
_EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$")


def _email(v: str) -> str:
    """Format check only: internal accounts may use private domains such as .local."""
    v = v.strip().lower()
    if not _EMAIL.match(v) or len(v) > 254:
        raise ValueError("Enter a valid email address")
    return v


Email = Annotated[str, AfterValidator(_email)]
_DUMMY_HASH = hash_password("timing-equaliser-not-a-real-password")


class LoginIn(BaseModel):
    email: Email
    password: str = Field(min_length=1, max_length=200)


class UserOut(ORM):
    id: int
    email: str
    full_name: str
    role: str
    is_active: bool
    is_demo: bool = False
    last_login_at: datetime | None
    created_at: datetime


class UserCreate(BaseModel):
    email: Email
    full_name: str = Field(min_length=2, max_length=120)
    role: str = Field(pattern="^(admin|analyst|viewer)$")
    password: str = Field(min_length=12, max_length=200)


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    role: str | None = Field(default=None, pattern="^(admin|analyst|viewer)$")
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=12, max_length=200)


def _ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _start_session(user: User, request: Request, response: Response, db: Session, summary: str) -> User:
    s = get_settings()
    user.last_login_at = datetime.now(UTC)
    response.set_cookie(
        s.cookie_name,
        create_access_token(user.id, user.role, user.token_version),
        httponly=True,
        secure=s.cookie_secure,
        samesite="lax",
        max_age=s.access_token_minutes * 60,
        path="/",
    )
    audit.record(
        db,
        user_id=user.id,
        action="auth.login",
        entity_type="user",
        entity_id=user.id,
        summary=summary,
        ip=_ip(request),
    )
    return user


def _demo_user(db: Session) -> User | None:
    """The demo account if it can be used now. The role check means it can never open a session that can write."""
    if not get_settings().demo_login_enabled:
        return None
    return db.scalar(select(User).where(User.email == DEMO_EMAIL, User.is_active, User.role == "viewer"))


class SignInOptions(BaseModel):
    demo: bool


@router.get("/auth/options", response_model=SignInOptions)
def sign_in_options(db: Session = Depends(get_db)):
    """What the sign-in page should offer. Public, so it says nothing else."""
    return SignInOptions(demo=_demo_user(db) is not None)


@router.post("/auth/demo", response_model=UserOut)
def demo_login(request: Request, response: Response, db: Session = Depends(get_db)):
    if not demo_limiter.hit(_ip(request)):
        raise AppError("The demo is busy. Wait a few minutes and try again.", code="rate_limited", status_code=429)
    user = _demo_user(db)
    if not user:
        raise NotFound("The demo is not available on this server.")
    return _start_session(user, request, response, db, "Opened the demo")


@router.post("/auth/login", response_model=UserOut)
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    if not login_limiter.hit(f"{_ip(request)}:{body.email.lower()}"):
        raise AppError(
            "Too many sign-in attempts. Wait a few minutes and try again.", code="rate_limited", status_code=429
        )
    user = db.scalar(select(User).where(func.lower(User.email) == body.email.lower()))
    # Verify against a dummy hash when the user is unknown so timing does not reveal valid emails.
    ok = verify_password(body.password, user.password_hash if user else _DUMMY_HASH)
    if not user or not ok or not user.is_active:
        audit.record(
            db,
            user_id=user.id if user else None,
            action="auth.login_failed",
            entity_type="user",
            summary=f"Failed sign-in for {body.email}",
            ip=_ip(request),
        )
        db.commit()
        raise Unauthorized("Email or password is incorrect.")
    return _start_session(user, request, response, db, "Signed in")


@router.post("/auth/logout", status_code=204)
def logout(response: Response, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not user.is_demo:  # one demo visitor leaving must not sign out the others
        user.token_version += 1  # revokes every outstanding token for this user
        db.add(user)
    audit.record(db, user_id=user.id, action="auth.logout", entity_type="user", entity_id=user.id, summary="Signed out")
    response.delete_cookie(get_settings().cookie_name, path="/")


@router.get("/auth/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user


@router.get("/admin/users", response_model=list[UserOut])
def list_users(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    return db.scalars(select(User).order_by(User.created_at)).all()


@router.post("/admin/users", response_model=UserOut, status_code=201)
def create_user(body: UserCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if db.scalar(select(User).where(func.lower(User.email) == body.email.lower())):
        raise Conflict("A user with this email already exists.")
    u = User(
        email=body.email.lower(), full_name=body.full_name, role=body.role, password_hash=hash_password(body.password)
    )
    db.add(u)
    db.flush()
    audit.record(
        db,
        user_id=admin.id,
        action="user.create",
        entity_type="user",
        entity_id=u.id,
        summary=f"Created {u.email} as {u.role}",
    )
    return u


@router.patch("/admin/users/{user_id}", response_model=UserOut)
def update_user(user_id: int, body: UserUpdate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = db.get(User, user_id)
    if not u:
        raise NotFound("User not found.")
    if u.id == admin.id and (body.role not in (None, "admin") or body.is_active is False):
        raise Conflict("You cannot remove your own admin access.")
    changes = body.model_dump(exclude_unset=True)
    if u.is_demo and changes.keys() - {"is_active"}:
        raise Conflict("The shared demo account can only be switched on or off.")
    if pw := changes.pop("password", None):
        u.password_hash = hash_password(pw)
        u.token_version += 1
    for k, v in changes.items():
        setattr(u, k, v)
    if "role" in changes or changes.get("is_active") is False:
        u.token_version += 1
    audit.record(
        db,
        user_id=admin.id,
        action="user.update",
        entity_type="user",
        entity_id=u.id,
        summary=f"Updated {u.email}",
        details={k: v for k, v in changes.items()} | {"password_reset": bool(pw)},
    )
    db.flush()
    return u


class AuditOut(ORM):
    id: int
    user_id: int | None
    action: str
    entity_type: str
    entity_id: str | None
    summary: str
    details: dict
    ip_address: str | None
    created_at: datetime
    user_email: str | None = None


@router.get("/admin/audit-logs", response_model=Page[AuditOut])
def audit_logs(
    page: int = 1,
    page_size: int = 50,
    action: str | None = None,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    page_size = min(max(page_size, 1), 200)
    stmt = select(AuditLog, User.email).outerjoin(User, User.id == AuditLog.user_id)
    if action:
        stmt = stmt.where(AuditLog.action.startswith(action))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(AuditLog.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    items = [AuditOut.model_validate(a).model_copy(update={"user_email": e}) for a, e in rows]
    return Page(items=items, total=total, page=page, page_size=page_size)
