"""Boot the installed API against the dedicated, migrated CI smoke database."""
import os
import secrets

from fastapi.testclient import TestClient

from evix_api.app import create_app
from infrastructure.settings import Settings


def main():
    settings = Settings(
        mode="local_test",
        database_url=os.environ["EVIX_MIGRATION_DATABASE_URL"],
        allowed_origins=["http://localhost:3180"],
        invited_emails=["smoke@example.test"],
        auth_secret=secrets.token_hex(32),
        keyring={"v1": secrets.token_hex(32)},
        mail_mode="fixture",
        provider_mode="fixture",
    )
    with TestClient(create_app(settings)) as client:
        response = client.get("/api/health")
        response.raise_for_status()
        assert response.json()["database"] == "ok"


if __name__ == "__main__":
    main()
