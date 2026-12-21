from typing import Any, Literal

from pydantic import BaseModel


class ValidationField(BaseModel):
    field: list[str | int]
    type: str


class ApiErrorResponse(BaseModel):
    code: str
    message: str
    details: dict[str, Any] | list[ValidationField] | None = None


class HealthResponse(BaseModel):
    status: Literal["ok"]


class ReadinessResponse(BaseModel):
    status: Literal["ready", "unavailable"]
