from langchain_core.language_models import BaseChatModel
from langchain_google_genai import ChatGoogleGenerativeAI

from app.auth import api_error
from app.config import Settings


def create_model(settings: Settings) -> BaseChatModel:
    if settings.genie_provider != "google":
        raise api_error(503, "PROVIDER_UNAVAILABLE", "Genie's configured provider is unavailable")
    key = settings.gemini_api_key
    if not key or not key.get_secret_value():
        raise api_error(503, "PROVIDER_UNAVAILABLE", "Genie's model is not configured")
    return ChatGoogleGenerativeAI(
        model=settings.genie_model,
        google_api_key=key,
        vertexai=False,
        thinking_level=settings.genie_thinking_level,
        max_output_tokens=settings.genie_max_output_tokens,
        timeout=settings.genie_timeout_seconds,
        max_retries=settings.genie_max_retries,
    )
