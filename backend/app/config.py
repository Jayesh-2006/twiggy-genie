import os
from urllib.parse import urlsplit

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import Literal


def mcp_allowlist(variable: str, *, origins: bool) -> list[str]:
    entries = [value.strip() for value in os.getenv(variable, "").split(",") if value.strip()]
    for entry in entries:
        url = urlsplit(entry if origins else f"//{entry}")
        if (
            (origins and url.scheme not in {"http", "https"})
            or not url.hostname
            or url.username is not None
            or url.path or url.query or url.fragment
            or "*" in entry or any(char.isspace() for char in entry)
            or url.port == 0
        ):
            raise ValueError(f"{variable} requires exact hosts or HTTP(S) origins without wildcards or paths")
    return entries


class Settings(BaseSettings):
    model_config = SettingsConfigDict(extra="ignore")

    database_url: str
    jwt_secret: SecretStr | None = None
    jwt_issuer: str = Field(default="twiggy-genie", min_length=1)
    jwt_audience: str = Field(default="twiggy-genie-api", min_length=1)
    genie_provider: str = "google"
    genie_model: str = "gemini-3.5-flash-lite"
    gemini_api_key: SecretStr | None = None
    genie_max_output_tokens: int = 4000
    genie_timeout_seconds: int = 20
    genie_max_retries: int = 2
    genie_thinking_level: Literal["minimal", "low", "medium", "high"] = "medium"

    def signing_key(self) -> str:
        key = self.jwt_secret.get_secret_value() if self.jwt_secret else ""
        if len(key.encode()) < 32 or key.startswith("replace_with_"):
            raise ValueError("JWT_SECRET must be a random secret of at least 32 bytes")
        return key
