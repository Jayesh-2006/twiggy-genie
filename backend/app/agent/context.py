"""Bounded catalogue references and authoritative per-turn cart state."""
from dataclasses import dataclass, field
from decimal import Decimal
import re

from app.schemas.cart import CartResponse

CART_TOOLS = {"add_to_cart", "update_cart_item", "swap_cart_item", "clear_cart", "replace_cart", "set_cart_budget"}


@dataclass
class TurnContext:
    message: str
    prior: dict
    previous_reply: str = ""
    cart: CartResponse | None = None
    cart_actions: list[dict] = field(default_factory=list)
    dishes: dict[str, dict] = field(init=False)
    restaurants: dict[str, str] = field(init=False)
    orders: set[str] = field(init=False)
    last_cart: dict = field(init=False)

    def __post_init__(self):
        self.dishes = dict(self.prior.get("dish_details", {}))
        self.restaurants = dict(self.prior.get("restaurants", {}))
        self.orders = set(self.prior.get("orders", []))
        self.last_cart = dict(self.prior.get("last_cart", {}))

    def observe(self, name: str, data: dict, args: dict | None = None) -> None:
        if name in CART_TOOLS | {"view_cart"}:
            result = CartResponse.model_validate(data)
            if name in CART_TOOLS and self.cart is not None:
                before = {item.dish_id: item for item in self.cart.items}
                after = {item.dish_id: item for item in result.items}
                changes = []
                for dish_id in sorted(before.keys() | after.keys()):
                    old, new = before.get(dish_id), after.get(dish_id)
                    old_quantity = old.quantity if old else 0
                    new_quantity = new.quantity if new else 0
                    if old_quantity != new_quantity or (args and args.get("dish_id") == dish_id):
                        item = new or old
                        changes.append({"dish_id": dish_id, "name": item.name,
                                        "price_paise": item.unit_price_paise,
                                        "quantity_before": old_quantity, "quantity_after": new_quantity})
                self.cart_actions.append({"operation": name, "changes": changes,
                                          "restaurant": result.restaurant.name if result.restaurant else None})
            self.cart = result
            self.last_cart = {"restaurant_id": result.restaurant_id,
                              "items": [{"dish_id": item.dish_id, "name": item.name} for item in result.items]}
            if result.restaurant:
                self.restaurants[result.restaurant.id] = result.restaurant.name
            for item in result.items:
                self.dishes[item.dish_id] = {"name": item.name, "restaurant_id": result.restaurant_id,
                                             "price_paise": item.unit_price_paise}
        elif name in {"search_restaurants", "get_menu"}:
            restaurants = data["restaurants"] if name == "search_restaurants" else [data["restaurant"]]
            for restaurant in restaurants:
                self.restaurants[restaurant["id"]] = restaurant["name"]
                for dish in restaurant.get("dishes", data.get("dishes", [])):
                    self.dishes[dish["id"]] = {key: dish[key] for key in ("name", "restaurant_id", "price_paise")}
        elif name == "get_order_history":
            self.orders.update(order["order_id"] for order in data["orders"])
        elif name in {"track_order", "place_order"}:
            self.orders.add(data["order_id"])
            if name == "place_order":
                self.last_cart = {}

    def snapshot(self) -> dict:
        return {"dish_details": dict(list(self.dishes.items())[-100:]),
                "restaurants": dict(list(self.restaurants.items())[-60:]),
                "orders": sorted(self.orders)[-50:], "last_cart": self.last_cart}


def authorized_budget_override(message: str, raw: dict) -> bool:
    """Relaxing a saved budget still requires an explicit matching numeric instruction."""
    if not isinstance(raw, dict):
        return False
    if raw.get("budget_override") is None:
        return True
    match = re.search(
        r"\b(?:override\s+(?:my\s+|the\s+)?(?:saved\s+|default\s+)?budget|"
        r"(?:raise|increase|change|set)\s+(?:my\s+|the\s+)?(?:saved\s+|default\s+)budget)"
        r"\s+to\s+(?:₹\s*|rs\.?\s*|inr\s*)?(\d+(?:\.\d{1,2})?)\b",
        message.casefold().replace(",", ""),
    )
    if not match or re.search(r"\b(?:don't|do not|never|without|if|could i)\b", message.casefold()):
        return False
    try:
        return Decimal(str(raw["budget_override"])) == Decimal(match.group(1))
    except ArithmeticError:
        return False


def unknown_ids(name: str, args: dict, context: TurnContext) -> bool:
    def known(value, entities):
        return isinstance(value, str) and (value in entities or bool(re.search(r"(?<!\w)" + re.escape(value) + r"(?!\w)", context.message, re.I)))

    if name == "get_menu":
        return not known(args.get("restaurant_id"), context.restaurants)
    if name in {"add_to_cart", "update_cart_item"}:
        return not known(args.get("dish_id"), context.dishes)
    if name == "swap_cart_item":
        return any(not known(args.get(key), context.dishes) for key in ("old_dish_id", "new_dish_id"))
    if name == "replace_cart":
        items = args.get("items")
        return isinstance(items, list) and any(not known(item.get("dish_id"), context.dishes)
                                               for item in items if isinstance(item, dict))
    # Order IDs may be provided by the user; the commerce service always checks ownership.
    return False
