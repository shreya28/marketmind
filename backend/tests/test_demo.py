"""The shared, view-only demo account."""

import pytest

from app.core.config import get_settings
from app.models.user import DEMO_EMAIL, User
from app.services import bootstrap
from tests.conftest import make_client


@pytest.fixture
def demo_on(monkeypatch, db):
    monkeypatch.setattr(get_settings(), "demo_login_enabled", True)
    bootstrap.ensure_demo(db)
    db.commit()


def open_demo():
    c = make_client(None)
    r = c.post("/api/v1/auth/demo")
    assert r.status_code == 200, r.text
    c.headers["x-mm-csrf"] = "1"
    return c


def test_demo_is_off_by_default(anon, db):
    bootstrap.ensure_demo(db)
    assert db.query(User).filter_by(email=DEMO_EMAIL).count() == 0
    assert anon.get("/api/v1/auth/options").json() == {"demo": False}
    assert anon.post("/api/v1/auth/demo").status_code == 404


def test_demo_opens_without_a_password_and_can_look_around(demo_on, anon, admin):
    assert anon.get("/api/v1/auth/options").json() == {"demo": True}
    c = open_demo()
    me = c.get("/api/v1/auth/me").json()
    assert me["role"] == "viewer" and me["is_demo"] is True
    assert c.get("/api/v1/businesses").status_code == 200
    assert c.get("/api/v1/dashboard/overview").status_code == 200
    logs = admin.get("/api/v1/admin/audit-logs?action=auth.login").json()["items"]
    assert any(x["summary"] == "Opened the demo" for x in logs)


def test_demo_cannot_change_anything(demo_on):
    """Every write route in the app, so a new one cannot be left open to the demo by accident."""
    from app.main import app

    # Reads that use POST, plus signing in and out. None of them changes saved work.
    allowed = {
        "/api/v1/auth/login",
        "/api/v1/auth/demo",
        "/api/v1/auth/logout",
        "/api/v1/geo/location-analysis",
        "/api/v1/geo/compare",
        "/api/v1/feasibility/calculate",
        "/api/v1/documents/ask",
        "/api/v1/ml/forecast",
        "/api/v1/scout/chat",
        "/api/v1/scout/actions",
    }
    posts = {p for p, m in app.openapi()["paths"].items() if "post" in m}
    assert allowed <= posts, f"no such route: {allowed - posts}"
    c = open_demo()
    checked, open_routes = 0, []
    for path, methods in app.openapi()["paths"].items():
        for method, spec in methods.items():
            if method not in ("post", "put", "patch", "delete") or path in allowed:
                continue
            url = path
            for p in spec.get("parameters", []):
                if p["in"] == "path":
                    url = url.replace("{" + p["name"] + "}", "1")
            checked += 1
            r = c.request(method.upper(), url, json={})
            # Body checks and role checks run together, so a 422 alone would not prove the route is closed.
            if r.status_code != 403:
                open_routes.append((method, path, r.status_code))
    assert checked > 20
    assert open_routes == []


def test_one_visitor_leaving_does_not_sign_out_the_others(demo_on):
    a, b = open_demo(), open_demo()
    assert a.post("/api/v1/auth/logout").status_code == 204
    assert a.get("/api/v1/auth/me").status_code == 401
    assert b.get("/api/v1/auth/me").status_code == 200


def test_switching_the_demo_off_ends_open_sessions(demo_on, monkeypatch):
    c = open_demo()
    monkeypatch.setattr(get_settings(), "demo_login_enabled", False)
    assert c.get("/api/v1/auth/me").status_code == 401


def test_admin_can_only_switch_the_demo_account_on_or_off(demo_on, admin, anon, db):
    uid = db.query(User).filter_by(email=DEMO_EMAIL).one().id
    url = f"/api/v1/admin/users/{uid}"
    assert admin.patch(url, json={"role": "admin"}).status_code == 409
    assert admin.patch(url, json={"password": "a-long-enough-password"}).status_code == 409
    assert admin.patch(url, json={"is_active": False}).status_code == 200
    assert anon.get("/api/v1/auth/options").json() == {"demo": False}
    assert anon.post("/api/v1/auth/demo").status_code == 404
    bootstrap.ensure_demo(db)  # a restart must not bring it back
    assert anon.post("/api/v1/auth/demo").status_code == 404


def test_a_demo_account_with_more_rights_is_refused(demo_on, anon, db):
    db.query(User).filter_by(email=DEMO_EMAIL).update({"role": "admin"})
    db.commit()
    assert anon.post("/api/v1/auth/demo").status_code == 404


def test_the_demo_account_does_not_block_the_first_admin(demo_on, monkeypatch, db):
    db.query(User).filter(User.email != DEMO_EMAIL).delete()
    monkeypatch.setattr(get_settings(), "bootstrap_admin_email", "first@test.local")
    monkeypatch.setattr(get_settings(), "bootstrap_admin_password", "a-long-enough-password")
    bootstrap.ensure_admin(db)
    db.flush()
    assert db.query(User).filter_by(email="first@test.local", role="admin").count() == 1
