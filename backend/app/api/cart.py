from typing import Annotated

from fastapi import APIRouter, Query

from app.auth import CurrentIdentity, Session
from app.schemas.cart import AddCartItem, CartBudgetRequest, CartResponse, ReplaceCart, SetCartItem, SwapCartItem
from app.schemas.common import ApiErrorResponse
from app.services.cart import add_to_cart, clear_cart, remove_cart_item, replace_cart, set_cart_budget, set_cart_item, swap_cart_item, view_cart

router = APIRouter(prefix="/api/cart", tags=["cart"], responses={
    401: {"model": ApiErrorResponse}, 409: {"model": ApiErrorResponse}, 422: {"model": ApiErrorResponse},
})


@router.get("", response_model=CartResponse)
async def get_cart(identity: CurrentIdentity, session: Session):
    return await view_cart(session, identity.user.id)


@router.delete("", response_model=CartResponse)
async def clear(identity: CurrentIdentity, session: Session, expected_version: Annotated[int | None, Query(ge=0)] = None):
    return await clear_cart(session, identity.user.id, expected_version)


@router.post("/swap", response_model=CartResponse, responses={404: {"model": ApiErrorResponse}})
async def swap(form: SwapCartItem, identity: CurrentIdentity, session: Session):
    return await swap_cart_item(session, identity.user.id, form)


@router.patch("/budget", response_model=CartResponse)
async def change_budget(form: CartBudgetRequest, identity: CurrentIdentity, session: Session):
    return await set_cart_budget(session, identity.user.id, form)


@router.post("/replace", response_model=CartResponse, responses={404: {"model": ApiErrorResponse}})
async def replace(form: ReplaceCart, identity: CurrentIdentity, session: Session):
    return await replace_cart(session, identity.user.id, form)


@router.post("/items", response_model=CartResponse, responses={404: {"model": ApiErrorResponse}})
async def add_item(form: AddCartItem, identity: CurrentIdentity, session: Session):
    return await add_to_cart(session, identity.user.id, form)


@router.patch("/items/{dish_id}", response_model=CartResponse, responses={404: {"model": ApiErrorResponse}})
async def set_item(dish_id: str, form: SetCartItem, identity: CurrentIdentity, session: Session):
    return await set_cart_item(session, identity.user.id, dish_id, form)


@router.delete("/items/{dish_id}", response_model=CartResponse, responses={404: {"model": ApiErrorResponse}})
async def remove_item(
    dish_id: str, identity: CurrentIdentity, session: Session,
    expected_version: Annotated[int | None, Query(ge=0)] = None,
):
    return await remove_cart_item(session, identity.user.id, dish_id, expected_version)
