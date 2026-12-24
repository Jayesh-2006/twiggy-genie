"""Bounded catalogue references and authoritative per-turn cart state."""
from dataclasses import dataclass, field
from decimal import Decimal
import re

from app.schemas.cart import CartResponse


# A complete command is required for sensitive edits. A matching fragment in a
# question, quotation, hypothetical or conflicting instruction is insufficient.
def explicit_command(message: str, action: str) -> re.Match | None:
    return re.fullmatch(rf"(?:please\s+)?{action}(?:\s+please)?[.!]?", message.strip(), re.I)


_AMOUNT = (r"(?:₹\s*|rs\.?\s*|inr\s*)?((?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3}|\d+)(?:\.\d{1,2})?)"
           r"(?!\w|[.,]\d)(?:\s*(?:rupees?|inr|rs)\b)?")
_LIMIT = r"under|below|up to|less than|at most|max(?:imum)?|within"
_REVISION = r"(?:raise|increase|change|set|revise|adjust|lower|reduce)"
_CART_BUDGET = r"(?:my |the )?(?:temporary )?(?:(?:cart |meal |order )?budget|spending limit|spending cap|cart cap)"


def cart_budget_revision(message: str) -> str | None:
    match = explicit_command(message, rf"{_REVISION}\s+{_CART_BUDGET}\s+(?:to|of)\s+{_AMOUNT}")
    return match.group(1).replace(",", "") if match else None


def meal_budget(message: str) -> str | None:
    if re.search(r"\b(?:per\s+(?:dish|item|portion|serving|person)|each|apiece)\b", message, re.I):
        return None
    limits = re.finditer(
        rf"\b(?:{_LIMIT}|budget\s+(?:of|is)|budget\s*:|(?:spending|meal|order|cart)\s+(?:limit|cap)\s+(?:of|is))\s*{_AMOUNT}"
        r"(?!\s*(?:minutes?|mins?|hours?|hrs?|seconds?|secs?|days?|km|kilometers?|per|items?|dishes?|servings?|people|persons?)\b)",
        message, re.I,
    )
    return min((m.group(1).replace(",", "") for m in limits), key=Decimal, default=None)


def restaurant_request(message: str) -> str | None:
    """Recognize explicit restaurant references; leave generic discovery to the model."""
    match = re.search(r"\b(?:order|buy|get|add|menu)\b[^,.;!?]*?\bfrom\s+([^,.;!?]+)", message, re.I)
    if not match:
        match = re.search(r"\bfrom\s+([\w &'-]+?\s+\d+)\b", message, re.I)
    if not match:
        return None
    name = re.split(r"\s+(?:please|and|with|for|whatever|under|within)\b", match.group(1), maxsplit=1, flags=re.I)[0].strip(" \'\"")
    if not name or re.match(r"^(?:the cart|my cart|my previous|my last|one of)\b", name, re.I):
        return None
    if re.match(r"^(?:any|a|an|some|nearby|different|another|every|each|which|anywhere|several|all)\b", name, re.I):
        return None
    if re.match(r"^other\b", name, re.I) and not re.search(r"\d$", name):
        return None
    if re.fullmatch(r"(?:(?:the|my|our|local|best|top|favorite|favourite|same|nearest|good|new|popular) )*(?:restaurants?|places?)", name, re.I):
        return None
    return name


def same_restaurant(requested: str, actual: str | None) -> bool:
    return bool(actual and requested.casefold().split() == actual.casefold().split())


def explicit_spice(message: str) -> int | None:
    text = message.casefold()
    if re.search(r"\b(?:not|no|never|less|non|avoid)\s+(?:too\s+|very\s+)?spicy\b", text):
        return None
    if re.search(r"\bspicy\b", text) and not re.search(r"\b(?:optional|prefer|maybe|ideally)\s+(?:something\s+)?spicy\b|\bspicy\s+(?:if possible|if available)\b", text):
        return 3
    return None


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
    historical_orders: dict[str, dict] = field(init=False)
    last_cart: dict = field(init=False)
    planned_budget: str | None = field(init=False)
    requested_restaurant: str | None = field(init=False)
    planned_spice_min: int | None = field(init=False)
    planned_max_eta: int | None = field(init=False)
    weather_location: tuple[str, float, float] | None = None

    def __post_init__(self):
        self.dishes = dict(self.prior.get("dish_details", {}))
        self.restaurants = dict(self.prior.get("restaurants", {}))
        self.orders = set(self.prior.get("orders", []))
        self.historical_orders = dict(self.prior.get("historical_orders", {}))
        self.last_cart = dict(self.prior.get("last_cart", {}))
        self.planned_budget = self.prior.get("planned_budget")
        budget = cart_budget_revision(self.message)
        if budget is not None:
            self.planned_budget = budget
        elif (cap := meal_budget(self.message)) is not None:
            self.planned_budget = min((self.planned_budget, cap), key=Decimal) if self.planned_budget is not None else cap

        self.planned_max_eta = self.prior.get("planned_max_eta")
        revision = explicit_command(
            self.message, rf"{_REVISION}\s+(?:my |the )?(?:max(?:imum)? )?(?:delivery time|eta|delivery limit)\s+to\s+(\d+)\s*(?:minutes?|mins?)"
        )
        if revision:
            self.planned_max_eta = int(revision.group(1))
        else:
            times = re.finditer(rf"\b(?:arriv(?:e|es|ing) in|deliver(?:ed|y)? in|{_LIMIT})\s+(\d+)\s*(?:minutes?|mins?)\b", self.message, re.I)
            for eta in times:
                minutes = int(eta.group(1))
                self.planned_max_eta = min(self.planned_max_eta, minutes) if self.planned_max_eta is not None else minutes

        requested = restaurant_request(self.message)
        self.requested_restaurant = requested or self.prior.get("requested_restaurant")
        if not requested and re.search(r"\b(?:another|different|other|any|nearby)\b[^,.;!?]*\b(?:restaurants?|places?)\b", self.message, re.I):
            self.requested_restaurant = None
        # A later explicit restaurant selection can replace the earlier name.
        if re.search(r"\b(?:choose|select|add|order|switch to)\b", self.message, re.I):
            named = [name for name in self.restaurants.values()
                     if re.search(r"(?<!\w)" + re.escape(name) + r"(?!\w)", self.message, re.I)]
            if len(named) == 1 and requested is None:
                self.requested_restaurant = named[0]
        self.planned_spice_min = explicit_spice(self.message)
        if self.planned_spice_min is None and not re.search(r"\b(?:not spicy|less spicy|mild|no spice)\b", self.message, re.I):
            self.planned_spice_min = self.prior.get("planned_spice_min")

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
            if name == "set_cart_budget":
                cap = result.active_constraints.budget_paise
                self.planned_budget = str(Decimal(cap) / 100) if cap is not None else None
            if name == "clear_cart":
                self.planned_budget = None
                self.requested_restaurant = None
                self.planned_spice_min = None
                self.planned_max_eta = None
            self.last_cart = {"restaurant_id": result.restaurant_id,
                              "items": [{"dish_id": item.dish_id, "name": item.name} for item in result.items]}
            if result.restaurant:
                self.restaurants[result.restaurant.id] = result.restaurant.name
            for item in result.items:
                self.dishes[item.dish_id] = {**self.dishes.get(item.dish_id, {}), "name": item.name, "restaurant_id": result.restaurant_id,
                                             "price_paise": item.unit_price_paise}
        elif name in {"search_restaurants", "get_menu"}:
            if args and args.get("budget") is not None:
                self.planned_budget = str(min(Decimal(self.planned_budget), Decimal(str(args["budget"])))) if self.planned_budget is not None else str(args["budget"])
            restaurants = data["restaurants"] if name == "search_restaurants" else [data["restaurant"]]
            for restaurant in restaurants:
                self.restaurants[restaurant["id"]] = restaurant["name"]
                for dish in restaurant.get("dishes", data.get("dishes", [])):
                    self.dishes[dish["id"]] = {key: dish[key] for key in ("name", "restaurant_id", "price_paise", "veg_type", "jain_friendly", "spice_level") if key in dish}
        elif name == "get_order_history":
            for order in data["orders"]:
                self.orders.add(order["order_id"])
                self.historical_orders[order["order_id"]] = {
                    "restaurant_id": order["restaurant_id"], "placed_at": order["placed_at"],
                    "items": [{key: item[key] for key in ("dish_id", "name", "quantity", "unit_price_paise")}
                              for item in order["items"]],
                }
                # A historical restaurant is a valid menu lookup reference, but
                # historical prices and dishes are not current catalogue evidence.
                self.restaurants.setdefault(order["restaurant_id"], order["restaurant_id"])
        elif name in {"track_order", "place_order"}:
            self.orders.add(data["order_id"])
            if name == "place_order":
                self.last_cart = {}
                self.planned_budget = None
                self.requested_restaurant = None
                self.planned_spice_min = None
                self.planned_max_eta = None

    def snapshot(self) -> dict:
        return {"dish_details": dict(list(self.dishes.items())[-100:]),
                "restaurants": dict(list(self.restaurants.items())[-60:]),
                "orders": sorted(self.orders)[-50:], "historical_orders": dict(list(self.historical_orders.items())[-50:]), "last_cart": self.last_cart, "planned_budget": self.planned_budget, "requested_restaurant": self.requested_restaurant, "planned_spice_min": self.planned_spice_min, "planned_max_eta": self.planned_max_eta}


def authorized_budget_override(message: str, raw: dict) -> bool:
    """Relaxing a saved budget still requires an explicit matching numeric instruction."""
    if not isinstance(raw, dict):
        return False
    if raw.get("budget_override") is None:
        return True
    match = explicit_command(
        message, rf"(?:override\s+(?:my |the )?(?:saved |default )?budget|"
        rf"{_REVISION}\s+(?:my |the )?(?:saved |default )budget)\s+to\s+{_AMOUNT}(?: for this (?:cart|order))?"
    )
    return bool(match and matching_amount(raw["budget_override"], match.group(1)))


def matching_amount(value: object, amount: str) -> bool:
    try:
        return Decimal(str(value)) == Decimal(amount.replace(",", ""))
    except ArithmeticError:
        return False


def authorized_cart_budget(message: str, value: object) -> bool:
    if value is None:
        return bool(explicit_command(message, rf"(?:remove|clear|drop|unset)\s+{_CART_BUDGET}"))
    amount = cart_budget_revision(message)
    return amount is not None and matching_amount(value, amount)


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
