from tests.conftest import PASSWORD, make_client


def test_login_sets_httponly_cookie_and_me_works(anon):
    r = anon.post("/api/v1/auth/login", json={"email": "analyst@test.local", "password": PASSWORD})
    assert r.status_code == 200
    assert "httponly" in r.headers["set-cookie"].lower()
    assert "password_hash" not in r.text
    assert anon.get("/api/v1/auth/me").json()["role"] == "analyst"


def test_wrong_password_is_rejected_and_audited(anon, admin):
    r = anon.post("/api/v1/auth/login", json={"email": "analyst@test.local", "password": "nope"})
    assert r.status_code == 401
    assert r.json()["error"]["message"] == "Email or password is incorrect."
    unknown = anon.post("/api/v1/auth/login", json={"email": "ghost@test.local", "password": "nope"})
    assert unknown.json()["error"]["message"] == r.json()["error"]["message"]  # no user enumeration
    logs = admin.get("/api/v1/admin/audit-logs?action=auth.login_failed").json()
    assert logs["total"] == 2


def test_login_rate_limited(anon):
    for _ in range(10):
        anon.post("/api/v1/auth/login", json={"email": "viewer@test.local", "password": "bad"})
    r = anon.post("/api/v1/auth/login", json={"email": "viewer@test.local", "password": PASSWORD})
    assert r.status_code == 429 and r.json()["error"]["code"] == "rate_limited"


def test_unauthenticated_requests_rejected(anon):
    assert anon.get("/api/v1/businesses").status_code == 401
    assert anon.get("/api/v1/dashboard/overview").status_code == 401


def test_cookie_writes_require_csrf_header(analyst):
    del analyst.headers["x-mm-csrf"]
    r = analyst.post("/api/v1/feasibility", json={})
    assert r.status_code == 403 and r.json()["error"]["code"] == "csrf"


def test_role_enforcement(viewer, analyst, admin):
    assert viewer.get("/api/v1/admin/users").status_code == 403
    assert analyst.get("/api/v1/admin/users").status_code == 403
    assert admin.get("/api/v1/admin/users").status_code == 200
    assert viewer.post("/api/v1/research/projects", json={"title": "x" * 5, "objective": "y" * 20}).status_code == 403


def test_logout_revokes_token():
    c = make_client("viewer")
    token = c.cookies.get("mm_session")
    assert c.post("/api/v1/auth/logout").status_code == 204
    other = make_client(None)
    r = other.get("/api/v1/auth/me", headers={"authorization": f"Bearer {token}"})
    assert r.status_code == 401


def test_admin_user_management(admin):
    r = admin.post(
        "/api/v1/admin/users",
        json={"email": "new@test.local", "full_name": "New Analyst", "role": "analyst", "password": "short"},
    )
    assert r.status_code == 422  # password policy
    r = admin.post(
        "/api/v1/admin/users",
        json={
            "email": "new@test.local",
            "full_name": "New Analyst",
            "role": "analyst",
            "password": "a-long-enough-password",
        },
    )
    assert r.status_code == 201
    uid = r.json()["id"]
    assert (
        admin.post(
            "/api/v1/admin/users",
            json={
                "email": "NEW@test.local",
                "full_name": "Dup",
                "role": "viewer",
                "password": "a-long-enough-password",
            },
        ).status_code
        == 409
    )
    me = admin.get("/api/v1/auth/me").json()
    assert admin.patch(f"/api/v1/admin/users/{me['id']}", json={"role": "viewer"}).status_code == 409
    assert admin.patch(f"/api/v1/admin/users/{uid}", json={"is_active": False}).json()["is_active"] is False


def test_security_headers(anon):
    r = anon.get("/api/health")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert "x-request-id" in r.headers
