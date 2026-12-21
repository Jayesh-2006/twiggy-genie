from typing import Annotated

from fastapi import APIRouter, Query

from app.auth import CurrentIdentity, Session
from app.schemas.catalogue import MenuFilters, MenuResponse, SearchFilters, SearchResponse
from app.schemas.common import ApiErrorResponse
from app.services.catalogue import get_menu, search_restaurants

router = APIRouter(prefix="/api/restaurants", tags=["catalogue"], responses={
    401: {"model": ApiErrorResponse}, 422: {"model": ApiErrorResponse},
})


@router.get("", response_model=SearchResponse)
async def search(filters: Annotated[SearchFilters, Query()], identity: CurrentIdentity, session: Session):
    return await search_restaurants(session, identity.profile, filters)


@router.get("/{restaurant_id}/menu", response_model=MenuResponse, responses={404: {"model": ApiErrorResponse}})
async def menu(
    restaurant_id: str, filters: Annotated[MenuFilters, Query()], identity: CurrentIdentity, session: Session,
):
    return await get_menu(session, identity.profile, restaurant_id, filters)
