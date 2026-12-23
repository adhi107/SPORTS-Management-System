from functools import lru_cache

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=("../.env", ".env"), extra="ignore")

    app_env: str = "development"
    app_name: str = "Sportiva"
    mongodb_uri: str = "mongodb://127.0.0.1:27028/?replicaSet=rs0"
    mongodb_database: str = "sportiva"
    redis_url: str = "redis://127.0.0.1:6379/11"
    jwt_secret: str
    public_origin: str = "http://localhost:3000"
    access_minutes: int = 15
    development_seed: bool = False
    seed_password: str = ""
    email_provider: str = "disabled"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_from: str = ""
    smtp_user: str = ""
    smtp_password: str = ""

    @model_validator(mode="after")
    def validate_environment(self):
        if len(self.jwt_secret) < 32:
            raise ValueError("JWT_SECRET must be at least 32 characters")
        if self.app_env != "development":
            if self.development_seed or self.email_provider == "mock" or self.seed_password:
                raise ValueError("Development authentication is disabled outside development")
            if not self.public_origin.startswith("https://"):
                raise ValueError("PUBLIC_ORIGIN must use HTTPS outside development")
        if self.development_seed and len(self.seed_password) < 12:
            raise ValueError("Set a strong generated development seed password")
        if self.email_provider not in {"disabled", "mock", "smtp"}:
            raise ValueError("Unknown email provider")
        if self.email_provider == "smtp" and not (self.smtp_host and self.smtp_from):
            raise ValueError("SMTP_HOST and SMTP_FROM are required for SMTP")
        return self

    @property
    def secure_cookies(self):
        return self.app_env != "development"


@lru_cache
def settings():
    return Settings()
