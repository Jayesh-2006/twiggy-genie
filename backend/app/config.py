from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(extra="ignore")

    database_url: str
    jwt_secret: SecretStr | None = None
    jwt_issuer: str = Field(default="twiggy-genie", min_length=1)
    jwt_audience: str = Field(default="twiggy-genie-api", min_length=1)

    def signing_key(self) -> str:
        key = self.jwt_secret.get_secret_value() if self.jwt_secret else ""
        if len(key.encode()) < 32 or key.startswith("replace_with_"):
            raise ValueError("JWT_SECRET must be a random secret of at least 32 bytes")
        return key
