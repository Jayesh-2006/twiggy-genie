from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import Literal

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
