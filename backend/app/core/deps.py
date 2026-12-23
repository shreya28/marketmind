"""Request dependencies: current user, role checks and CSRF protection for cookie-authenticated writes."""

from collections.abc import Callable

import jwt
from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.errors import Forbidden, Unauthorized
from app.core.security import decode_access_token
from app.models.user import User

ROLE_RANK = {"viewer": 1, "analyst": 2, "admin": 3}
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
CSRF_HEADER = "x-mm-csrf"


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    s = get_settings()
    token = request.cookies.get(s.cookie_name)
    auth = request.headers.get("authorization", "")
    if not token and auth.lower().startswith("bearer "):
        token = auth[7:]
    elif token and request.method not in SAFE_METHODS and request.headers.get(CSRF_HEADER) != "1":
        # Cookie auth on a write needs the custom header, which a cross-site form cannot set.
        raise Forbidden("Missing CSRF header.", code="csrf")
    if not token:
        raise Unauthorized("Please sign in to continue.")
    try:
        claims = decode_access_token(token)
    except jwt.PyJWTError as exc:
        raise Unauthorized("Your session has expired. Please sign in again.") from exc
    user = db.get(User, int(claims["sub"]))
    if not user or not user.is_active or user.token_version != claims.get("tv"):
        raise Unauthorized("Your session is no longer valid. Please sign in again.")
    if user.is_demo and not s.demo_login_enabled:
        raise Unauthorized("The demo is switched off. Please sign in.")
    request.state.user = user
    return user


def require_role(minimum: str) -> Callable[[User], User]:
    def checker(user: User = Depends(current_user)) -> User:
        if ROLE_RANK.get(user.role, 0) < ROLE_RANK[minimum]:
            raise Forbidden(f"This action needs the {minimum} role.")
        return user

    return checker


require_viewer = require_role("viewer")
require_analyst = require_role("analyst")
require_admin = require_role("admin")
