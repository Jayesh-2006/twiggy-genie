from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI, Request, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from starlette.exceptions import HTTPException

from app.api.auth import router as auth_router
from app.api.cart import router as cart_router
from app.api.catalogue import router as catalogue_router
from app.config import Settings
from app.db.session import make_engine, make_session_factory

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = Settings()
    settings.signing_key()
    app.state.settings = settings
    app.state.engine = make_engine(settings)
    app.state.session_factory = make_session_factory(app.state.engine)
    try:
        yield
    finally:
        await app.state.engine.dispose()


app = FastAPI(title="Twiggy Genie", lifespan=lifespan)
app.include_router(auth_router)
app.include_router(catalogue_router)
app.include_router(cart_router)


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


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/ready")
async def ready(response: Response):
    try:
        async with app.state.engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
    except (SQLAlchemyError, OSError, TimeoutError):
        logger.warning("Database readiness check failed")
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"status": "unavailable"}
    return {"status": "ready"}

