"""Test harness: a dedicated Postgres database (marketmind_test), migrated with Alembic, truncated per test.
Language models are switched off so results are deterministic; the fallback paths are what gets tested."""

import os
import tempfile

from app.core.config import Settings

_base = Settings()  # reads the project .env
assert _base.test_database_url, "Set TEST_DATABASE_URL in .env"
os.environ["DATABASE_URL"] = _base.test_database_url
os.environ["OLLAMA_BASE_URL"] = "http://127.0.0.1:9"  # closed port -> deterministic fallbacks
os.environ["EXTERNAL_LLM_BASE_URL"] = ""
# Scout: local provider only (closed port), never a real cloud key from the developer's .env.
os.environ["SCOUT_PROVIDER_ORDER"] = "ollama"
os.environ["GROQ_API_KEY"] = ""
os.environ["GEMINI_API_KEY"] = ""
os.environ["SCOUT_ENABLED"] = "true"
os.environ["STORAGE_DIR"] = tempfile.mkdtemp(prefix="mm-test-")
os.environ["BOOTSTRAP_ADMIN_EMAIL"] = ""
os.environ["DEMO_LOGIN_ENABLED"] = "false"  # tests that need the demo switch it on
# Tiny test models train far faster on two threads than on every core of a busy machine.
os.environ.setdefault("OMP_NUM_THREADS", "2")

import pytest  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from alembic import command  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.core.db import get_engine, session_factory  # noqa: E402
from app.core.security import demo_limiter, hash_password, login_limiter  # noqa: E402
from app.models.geo import Business, Region  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services import bootstrap  # noqa: E402
from app.services.businesses import point_wkt  # noqa: E402
from app.services.taxonomy import dedupe_key, industry_of  # noqa: E402

get_settings.cache_clear()
PASSWORD = "correct-horse-battery"
PASSWORD_HASH = hash_password(PASSWORD)  # hashing is slow on purpose; once is enough for test accounts
BACKEND = os.path.dirname(os.path.dirname(__file__))


@pytest.fixture(scope="session", autouse=True)
def migrated():
    cfg = Config(os.path.join(BACKEND, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(BACKEND, "alembic"))
    cfg.cmd_opts = type("o", (), {"x": [f"url={get_settings().database_url}"]})()
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    with session_factory()() as db:
        bootstrap.ensure_regions(db)
        db.commit()
    yield


@pytest.fixture(autouse=True)
def clean(migrated):
    # The 39 regions are fixed reference data and slow to reload, so they stay between tests (test_regions checks
    # loading them). No other table is emptied by keeping them: regions only points at itself.
    with get_engine().begin() as c:
        tables = (
            c.execute(
                text("""SELECT tablename FROM pg_tables WHERE schemaname='public'
                                   AND tablename NOT IN ('alembic_version','spatial_ref_sys','regions')""")
            )
            .scalars()
            .all()
        )
        c.execute(text(f"TRUNCATE {', '.join(tables)} RESTART IDENTITY CASCADE"))
    login_limiter.reset()
    demo_limiter.reset()
    from app.api.v1 import scout as scout_api

    scout_api.chat_limiter.reset()
    scout_api.action_limiter.reset()
    import app.rag.llm as llm

    llm._status_cache.clear()
    with session_factory()() as db:
        import app.pipelines  # noqa: F401
        from app.pipelines.base import sync_definitions

        sync_definitions(db)
        for role in ("admin", "analyst", "viewer"):
            db.add(User(email=f"{role}@test.local", full_name=role.title(), role=role, password_hash=PASSWORD_HASH))
        db.commit()
    yield


@pytest.fixture
def db():
    s = session_factory()()
    yield s
    s.rollback()
    s.close()


@pytest.fixture
def region(db) -> Region:
    return db.query(Region).filter_by(slug="tenkasi").one()


def make_client(role: str | None) -> TestClient:
    from app.main import app

    c = TestClient(app)
    if role:
        r = c.post("/api/v1/auth/login", json={"email": f"{role}@test.local", "password": PASSWORD})
        assert r.status_code == 200, r.text
        c.headers["x-mm-csrf"] = "1"
    return c


@pytest.fixture
def admin():
    return make_client("admin")


@pytest.fixture
def analyst():
    return make_client("analyst")


@pytest.fixture
def viewer():
    return make_client("viewer")


@pytest.fixture
def anon():
    return make_client(None)


def add_business(db, region, name, category, lat, lon, **kw) -> Business:
    """Synthetic TEST fixtures only (lives in the test database, never in the app database)."""
    b = Business(
        name=name,
        category=category,
        industry=industry_of(category),
        latitude=lat,
        longitude=lon,
        geog=point_wkt(lat, lon),
        region_id=region.id,
        dedupe_key=dedupe_key(name, category),
        verification_status=kw.pop("verification_status", "unverified"),
        **kw,
    )
    db.add(b)
    db.flush()
    return b


# One degree of latitude ~ 110.6 km at this latitude; 0.009 deg ~ 1 km north.
CENTER = (8.9594, 77.3152)


@pytest.fixture
def town(db, region):
    """A small synthetic town around Tenkasi centre with known distances."""
    lat, lon = CENTER
    out = {
        "s_100m": add_business(db, region, "Alpha Supermarket", "supermarket", lat + 0.0009, lon),
        "s_1km": add_business(db, region, "Beta Supermarket", "supermarket", lat + 0.009, lon),
        "s_3km": add_business(db, region, "Gamma Mart", "supermarket", lat + 0.027, lon),
        "pharmacy": add_business(db, region, "Care Pharmacy", "pharmacy", lat, lon + 0.002),
        "school": add_business(db, region, "Town School", "school", lat - 0.001, lon),
        "bank": add_business(db, region, "State Bank Branch", "bank", lat, lon - 0.001),
    }
    db.commit()
    return out
