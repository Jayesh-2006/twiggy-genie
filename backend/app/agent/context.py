"""Bounded conversation context and restrictive commerce arguments."""
import re
from dataclasses import dataclass, field
from decimal import Decimal

from app.guardrails import ActiveConstraints, merge_active_constraints
from app.schemas.auth import ALLERGEN_ALIASES, ALLERGEN_LABELS, normalize_allergen
from app.schemas.cart import CartConstraintRequest, CartResponse


FILTER_FIELDS = ("diet", "allergens", "budget", "budget_override", "max_price", "max_eta", "spice_min")
AMOUNT = r"(?:₹\s*|(?:rs\.?|inr)\s*)?(\d+(?:\.\d{1,2})?)\s*(?:rupees|rs\.?|inr)?"


def explicit_constraints(message: str) -> CartConstraintRequest:
    """Capture common explicit hard limits even if a model omits them from a call."""
    text = re.sub(r"(?<=\d),(?=\d{3}\b)", "", message.casefold())
    fields = {}
    if re.search(r"\bjain\b", text):
        fields["diet"] = "jain"
    elif re.search(r"\b(?:vegetarian|veg(?: only)?)\b", text) and not re.search(r"\bnon[- ]?veg", text):
        fields["diet"] = "veg"
    elif re.search(r"\beggetarian\b", text):
        fields["diet"] = "eggetarian"
    aliases = sorted(set(ALLERGEN_ALIASES) | set(ALLERGEN_LABELS), key=len, reverse=True)
    allergens = set()
    for label in aliases:
        pattern = re.escape(label).replace("_", "[ _-]")
        if re.search(r"\b(?:no|without|avoid|allergic to|allergy to|free of)\s+(?:any\s+)?" + pattern + r"\b|\b" + pattern + r"[- ]free\b", text):
            allergens.add(normalize_allergen(label))
    # Recognize conjunctions within an explicitly excluded list (e.g. 'no peanuts and soy').
    for group in re.findall(r"\b(?:no|without|avoid|allergic to|allergy to|free of)\s+([^.;!?]+)", text):
        for part in re.split(r"\s+(?:and|or)\s+|,\s*", group):
            for label in aliases:
                if re.match(r"(?:any\s+)?" + re.escape(label) + r"\b", part.strip()):
                    allergens.add(normalize_allergen(label))
    allergy_phrase = re.search(r"\b(?:allergic to|allergy to)\s+(?:any\s+)?([^.;!?]+)", text)
    if allergy_phrase:
        for part in re.split(r"\s+(?:and|or)\s+|,\s*", allergy_phrase.group(1)):
            part = part.strip()
            if re.match(r"(?:please|find|order|recommend|show|add|i\b|my\b|also\b|but\b|within\b|under\b)", part):
                break
            if not any(re.match(re.escape(label) + r"\b", part) for label in aliases):
                raise ValueError("Unsupported allergen")
    fields["allergens"] = sorted(allergens)
    # These limits are restrictive. A separate explicit override is required to raise a saved budget.
    cap = re.search(r"\b(?:under|below|at most|up to|within|max(?:imum)?|budget(?: of| is)?|no more than)\s+" + AMOUNT + r"(?!\d|\s*(?:minutes?|mins?|km)\b)", text)
    if cap:
        key = "max_price" if re.match(r"\s*(?:each|per (?:item|dish|person))\b", text[cap.end():]) else "budget"
        fields[key] = Decimal(cap.group(1))
    eta = re.search(r"\b(?:within|under|in|at most|no more than)\s+(\d+)\s*(?:minutes?|mins?)\b", text)
    if eta:
        fields["max_eta"] = int(eta.group(1))
    override = re.search(r"\b(?:raise|increase|change|set|override)\s+(?:my\s+|the\s+|default\s+|saved\s+)*budget\s+to\s+" + AMOUNT, text)
    if override:
        fields["budget_override"] = Decimal(override.group(1))
    return CartConstraintRequest(**fields)


def inr(paise: int | None) -> str | None:
    return str(Decimal(paise) / 100) if paise is not None else None


@dataclass
class TurnContext:
    message: str
    prior: dict
    profile: dict = field(default_factory=dict)
    cart: CartResponse | None = None
    preferences: dict = field(default_factory=dict)
    menu: dict | None = None
    dishes: dict[str, str] = field(default_factory=dict)
    restaurants: dict[str, str] = field(default_factory=dict)
    orders: set[str] = field(default_factory=set)
    constraints: ActiveConstraints = field(default_factory=ActiveConstraints)
    focus_dish_id: str | None = None
    edit_target: str | None = None
    ambiguous_edit: bool = False

    def initialize(self, profile: dict, cart: dict, preferences: dict) -> None:
        self.profile = profile
        self.cart = CartResponse.model_validate(cart)
        self.preferences = preferences.get("learned_preferences", {}) if preferences.get("learning_enabled") else {}
        self.dishes = dict(self.prior.get("dishes", {}))
        self.restaurants = dict(self.prior.get("restaurants", {}))
        self.orders = set(self.prior.get("orders", []))
        self.focus_dish_id = self.prior.get("focus_dish_id")
        self.constraints = ActiveConstraints.model_validate(self.prior.get("constraints", {}))
        # Reuse overrides already persisted in the commerce cart through that service.
        # A new override can only be forwarded in the explicit user turn that authorized it.
        self.constraints = self.constraints.model_copy(update={"budget_override_paise": None, "budget_override_profile_version": None})
        self.constraints = merge_active_constraints(self.constraints, explicit_constraints(self.message).as_active(profile["version"]))
        self.observe("view_cart", cart)
        self.edit_target, self.ambiguous_edit = self.cart_edit_target()

    def observe(self, name: str, data: dict, args: dict | None = None) -> None:
        if name in {"view_cart", "add_to_cart", "update_cart_item", "swap_cart_item", "clear_cart", "replace_cart"}:
            self.cart = CartResponse.model_validate(data)
            if self.cart.restaurant:
                self.restaurants[self.cart.restaurant.id] = self.cart.restaurant.name
            for item in self.cart.items:
                self.dishes[item.dish_id] = item.name
            if name in {"add_to_cart", "update_cart_item", "swap_cart_item"} and args:
                target = args.get("new_dish_id", args.get("dish_id"))
                self.focus_dish_id = target if any(item.dish_id == target for item in self.cart.items) else None
            elif name in {"clear_cart", "replace_cart"}:
                self.focus_dish_id = self.cart.items[0].dish_id if len(self.cart.items) == 1 else None
            if name != "view_cart" and not self.cart.items:
                self.constraints = explicit_constraints(self.message).as_active(self.profile["version"])
        elif name == "get_profile":
            if self.profile["version"] != data["version"]:
                self.constraints = self.constraints.model_copy(update={"budget_override_paise": None, "budget_override_profile_version": None})
            self.profile = data
        elif name in {"search_restaurants", "get_menu"}:
            restaurants = data.get("restaurants", []) if name == "search_restaurants" else [data["restaurant"]]
            for restaurant in restaurants:
                self.restaurants[restaurant["id"]] = restaurant["name"]
                for dish in restaurant.get("dishes", data.get("dishes", [])):
                    self.dishes[dish["id"]] = dish["name"]
            if name == "get_menu" and self.cart and data["restaurant"]["id"] == self.cart.restaurant_id:
                self.menu = data
        elif name == "get_order_history":
            self.orders.update(order["order_id"] for order in data["orders"])
        elif name in {"track_order", "place_order"} and "order_id" in data:
            self.orders.add(data["order_id"])

    def merge_filters(self, raw: dict) -> dict:
        requested = CartConstraintRequest.model_validate({key: raw[key] for key in FILTER_FIELDS if key in raw})
        if requested.budget_override is not None and requested.as_active(self.profile["version"]).budget_override_paise != self.constraints.budget_override_paise:
            raise ValueError("Budget override needs explicit numeric authorization")
        self.constraints = merge_active_constraints(self.constraints, requested.as_active(self.profile["version"]))
        active = self.constraints
        return {key: value for key, value in {
            "diet": active.diet, "allergens": active.allergens, "budget": inr(active.budget_paise),
            "budget_override": inr(active.budget_override_paise), "max_price": inr(active.max_price_paise),
            "max_eta": active.max_eta, "spice_min": active.spice_min,
        }.items() if value is not None}

    def snapshot(self) -> dict:
        return {"dishes": dict(list(self.dishes.items())[-100:]), "restaurants": dict(list(self.restaurants.items())[-60:]),
                "orders": sorted(self.orders)[-50:], "constraints": self.constraints.model_dump(mode="json"),
                "focus_dish_id": self.focus_dish_id}

    def cart_edit_target(self) -> tuple[str | None, bool]:
        """Resolve explicit singular cart-edit references; ask if several lines fit."""
        text = self.message.casefold()
        if not re.search(r"\b(?:make|set|change|increase|decrease|remove|swap)\b", text) or ("budget" in text and not re.search(r"\b(?:quantity|servings?|items?|swap|remove)\b", text)):
            return None, False
        if re.search(r"\b(?:both|all|each)\b", text):
            return None, False
        items = self.cart.items
        if len(items) <= 1:
            return (items[0].dish_id if items else None), False
        target_text = re.split(r"\b(?:for|with)\b", text, maxsplit=1)[0] if "swap" in text else text
        explicit_ids = [item.dish_id for item in items if re.search(r"\b" + re.escape(item.dish_id.casefold()) + r"\b", target_text)]
        if explicit_ids:
            return (explicit_ids[0], False) if len(explicit_ids) == 1 else (None, True)
        words = set(re.findall(r"\b[a-z]{3,}\b", target_text)) - {"make", "set", "change", "increase", "decrease", "remove", "swap", "the", "two", "one", "three", "serving", "servings", "quantity", "large", "special", "small", "regular", "medium", "please"}
        matches = [item.dish_id for item in items if words.intersection(re.findall(r"\b[a-z]{3,}\b", item.name.casefold()))]
        if matches:
            return (matches[0], False) if len(matches) == 1 else (None, True)
        if any(item.dish_id == self.focus_dish_id for item in items):
            return self.focus_dish_id, False
        return None, True

    def model_context(self) -> dict:
        return {"profile": self.profile, "cart": self.cart.model_dump(mode="json"), "preferences": self.preferences,
                "conversation": self.snapshot(), "current_restaurant_menu": self.menu}


def unknown_ids(name: str, args: dict, context: TurnContext) -> bool:
    if name == "get_menu":
        return args.get("restaurant_id") not in context.restaurants
    if name == "track_order":
        return args.get("order_id") not in context.orders
    if name in {"add_to_cart", "update_cart_item"}:
        return args.get("dish_id") not in context.dishes
    if name == "swap_cart_item":
        return any(args.get(key) not in context.dishes for key in ("old_dish_id", "new_dish_id"))
    if name == "replace_cart":
        return any(item.get("dish_id") not in context.dishes for item in args.get("items", []) if isinstance(item, dict))
    return False
