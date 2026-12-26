from contextlib import asynccontextmanager
import logging
import os
from fastapi.middleware.cors import CORSMiddleware

from fastapi import FastAPI, Request, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from starlette.exceptions import HTTPException

from app.api.auth import router as auth_router
from app.api.cart import router as cart_router
from app.api.catalogue import router as catalogue_router
from app.api.orders import router as orders_router
from app.agent.api import create_resources, router as genie_router
from app.config import Settings
from app.db.session import make_engine, make_session_factory
from app.mcp import create_mcp
from app.schemas.common import HealthResponse, ReadinessResponse

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = Settings()
    settings.signing_key()
    app.state.settings = settings
    app.state.engine = make_engine(settings)
    app.state.session_factory = make_session_factory(app.state.engine)
    app.state.genie = create_resources(settings)
    try:
        async with mcp_server.session_manager.run():
            try:
                yield
            finally:
                await app.state.genie.aclose()
    finally:
        await app.state.engine.dispose()


app = FastAPI(title="Twiggy Genie", lifespan=lifespan)
origins = [origin.strip() for origin in os.getenv("CORS_ORIGINS", "").split(",") if origin.strip()]
if origins:
    app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"], allow_headers=["Authorization", "Content-Type", "Accept"], expose_headers=["Mcp-Session-Id"])
app.include_router(auth_router)
app.include_router(catalogue_router)
app.include_router(cart_router)
app.include_router(orders_router)
app.include_router(genie_router)
mcp_server, mcp_endpoint = create_mcp(app)
# Bind the exact public path without a trailing-slash mount redirect.
app.add_route("/mcp", mcp_endpoint, methods=["POST", "GET", "DELETE"], name="mcp")


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException):
    detail = exc.detail if isinstance(exc.detail, dict) else {"code": "HTTP_ERROR", "message": exc.detail}
    return JSONResponse(status_code=exc.status_code, content=detail, headers=exc.headers)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    # Never echo input values (including submitted passwords) in validation errors.
    return JSONResponse(status_code=422, content={
        "code": "VALIDATION_ERROR", "message": "Invalid request fields",
        "details": [{"field": list(error["loc"]), "type": error["type"]} for error in exc.errors()],
    })


@app.get("/health", response_model=HealthResponse)
async def health():
    return {"status": "ok"}


@app.get("/ready", response_model=ReadinessResponse, responses={503: {"model": ReadinessResponse}})
async def ready(response: Response):
    try:
        async with app.state.engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
    except (SQLAlchemyError, OSError, TimeoutError):
        logger.warning("Database readiness check failed")
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"status": "unavailable"}
    return {"status": "ready"}

