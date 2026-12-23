import os

import pytest
from pymongo import AsyncMongoClient

from app.core.config import settings
from app.core.database import new_id
from app.migrations.schema import migrate
from app.seeds.development import seed


@pytest.fixture(autouse=True)
def test_config(monkeypatch):
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("JWT_SECRET", "sportiva-testing-only-secret-at-least-32-characters")
    monkeypatch.setenv("DEVELOPMENT_SEED", "true")
    monkeypatch.setenv("SEED_PASSWORD", "Sportiva Integration Password")
    monkeypatch.setenv("EMAIL_PROVIDER", "mock")
    settings.cache_clear()
    yield
    settings.cache_clear()


@pytest.fixture
async def db():
    uri = os.getenv("SPORTIVA_TEST_MONGO")
    if not uri:
        pytest.skip("Set SPORTIVA_TEST_MONGO to an isolated replica set.")
    name = f"sportiva_test_{new_id()}"
    async with AsyncMongoClient(uri, tz_aware=True, serverSelectionTimeoutMS=5000) as client:
        hello = await client.admin.command("hello")
        assert hello.get("setName") and hello.get("isWritablePrimary"), "A writable replica set is required."
        test_database = client[name]
        await migrate(test_database)
        await seed(test_database)
        try:
            yield test_database
        finally:
            await client.drop_database(name)
