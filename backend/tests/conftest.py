import os
import tempfile

# Tests run on a throwaway database with every AI provider switched off, so they are repeatable
_tmp = tempfile.mkdtemp(prefix="klh-test-")
# TEST_DATABASE_URL=postgresql://.../{worker} runs the same tests on Postgres, one empty database per worker
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", "").replace("{worker}", os.environ.get("PYTEST_XDIST_WORKER", "gw0"))
os.environ.update(DATABASE_PATH=f"{_tmp}/t.db", UPLOAD_DIR=f"{_tmp}/uploads", GENERATED_DIR=f"{_tmp}/generated", GEMINI_API_KEY="", OLLAMA_URL="http://127.0.0.1:9",
                  DEMO_MODE="true", OFFLINE_MODE="false", FACULTY_SIGNUP_CODE="", JWT_SECRET="test-secret-test-secret-test-secret-1234", MAX_UPLOAD_MB="2")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def api():
    with TestClient(app) as c:
        yield c


def _login(api, role):
    return {"Authorization": "Bearer " + api.post("/api/auth/demo", json={"role": role}).json()["access_token"]}


@pytest.fixture(scope="session")
def student(api):
    return _login(api, "student")


@pytest.fixture(scope="session")
def faculty(api):
    return _login(api, "faculty")


@pytest.fixture(scope="session")
def admin(api):
    return _login(api, "admin")
