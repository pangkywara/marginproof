"""Settings from environment variables. Secrets live only here, never in code or logs."""

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    database_path: str
    web_url: str
    cors_origins: list[str]
    shopify_client_id: str | None
    shopify_client_secret: str | None
    token_encryption_key: str | None

    @property
    def shopify_ready(self) -> bool:
        return bool(self.shopify_client_id and self.shopify_client_secret and self.token_encryption_key)


def load_settings() -> Settings:
    env = os.environ.get
    return Settings(
        database_path=env("DATABASE_URL", "sqlite:///./marginproof.db").removeprefix("sqlite:///"),
        web_url=env("WEB_URL", "http://localhost:3000").rstrip("/"),
        cors_origins=[
            o.strip() for o in env("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()
        ],
        shopify_client_id=env("SHOPIFY_CLIENT_ID") or None,
        shopify_client_secret=env("SHOPIFY_CLIENT_SECRET") or None,
        token_encryption_key=env("TOKEN_ENCRYPTION_KEY") or None,
    )
