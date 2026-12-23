"""Bounded conversation context and restrictive commerce arguments."""
import re
from dataclasses import dataclass, field
from decimal import Decimal

from app.guardrails import ActiveConstraints, merge_active_constraints
from app.schemas.auth import ALLERGEN_ALIASES, ALLERGEN_LABELS, normalize_allergen
from app.schemas.cart import CartConstraintRequest, CartResponse


FILTER_FIELDS = ("diet", "allergens", "budget", "budget_override", "max_price", "max_eta", "spice_min")
CART_TOOLS = {"add_to_cart", "update_cart_item", "swap_cart_item", "clear_cart", "replace_cart"}
AMOUNT = r"(?:₹\s*|(?:rs\.?|inr)\s*)?(\d+(?:\.\d{1,2})?)\s*(?:rupees|rs\.?|inr)?"


def explicit_diet(text: str) -> str | None:
    # A dish name (e.g. Veg Hakka Noodles) describes the dish, not the whole cart.
    # Require a dietary declaration, a restriction, or a general dietary category.
    for label, pattern in (("jain", r"jain"), ("veg", r"(?:vegetarian|veg)"),
                           ("eggetarian", r"eggetarian")):
        diet = rf"(?<!non-)(?<!non )\b{pattern}\b"
        if re.search(rf"\b(?:only|strictly|purely|pure)\s+{diet}|{diet}\s+only\b|"
                     rf"\b(?:i am|i'm|we are|we're|my diet is|our diet is)\s+(?:a\s+)?{diet}", text):
            return label
        if re.search(rf"{diet}\s+(?:food|meals?|options?|dishes|diet|restaurants?|dinner|lunch|breakfast)\b|"
                     rf"{diet}(?=\s*(?:[,.;!?]|$|under\b|within\b|below\b|without\b|and no\b))", text):
            if not re.search(r"\bnon[- ]?veg(?:etarian)?\b", text):
                return label
    if re.search(r"\b(?:no|avoid|without)\s+(?:any\s+)?non[- ]?veg(?:etarian)?(?: food)?\b", text):
        return "veg"
    if re.search(r"\b(?:no|avoid|without)\s+(?:any\s+)?meat\b", text):
        return "eggetarian"  # Meat exclusion alone does not establish an egg exclusion.
    return None


def explicit_constraints(message: str) -> CartConstraintRequest:
    """Capture common explicit hard limits even if a model omits them from a call."""
    text = re.sub(r"(?<=\d),(?=\d{3}\b)", "", message.casefold())
    fields = {}
    fields["diet"] = explicit_diet(text)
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


def dish_family(name: str) -> str:
    return re.sub(r"\s*\([^()]+\)$", "", name).casefold()


def dish_variant(name: str) -> str | None:
    match = re.search(r"\(([^()]+)\)$", name.casefold())
    return match.group(1) if match else None


def mentions(text: str, value: str) -> bool:
    return bool(value and re.search(r"(?<!\w)" + re.escape(value.casefold()) + r"(?!\w)", text.casefold()))


@dataclass
class TurnContext:
    message: str
    prior: dict
    profile: dict = field(default_factory=dict)
    cart: CartResponse | None = None
    initial_cart: CartResponse | None = None
    cart_actions: list[dict] = field(default_factory=list)
    preferences: dict = field(default_factory=dict)
    menu: dict | None = None
    dishes: dict[str, str] = field(default_factory=dict)
    dish_details: dict[str, dict] = field(default_factory=dict)
    shown_dishes: list[str] = field(default_factory=list)
    pending_add: list[str] = field(default_factory=list)
    accepted_add: list[str] = field(default_factory=list)
    restaurants: dict[str, str] = field(default_factory=dict)
    orders: set[str] = field(default_factory=set)
    constraints: ActiveConstraints = field(default_factory=ActiveConstraints)
    focus_dish_id: str | None = None
    edit_target: str | None = None
    ambiguous_edit: bool = False

    def initialize(self, profile: dict, cart: dict, preferences: dict) -> None:
        self.profile = profile
        self.cart = CartResponse.model_validate(cart)
        self.initial_cart = self.cart
        self.preferences = preferences.get("learned_preferences", {}) if preferences.get("learning_enabled") else {}
        self.dishes = dict(self.prior.get("dishes", {}))
        self.dish_details = dict(self.prior.get("dish_details", {}))
        self.shown_dishes = list(self.prior.get("shown_dishes", []))
        # An ordinary offer, like a checkout preview, is relevant only to the
        # next turn. It is never carried forward implicitly.
        self.pending_add = []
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
        if name in CART_TOOLS | {"view_cart"}:
            result = CartResponse.model_validate(data)
            if name in CART_TOOLS and self.cart is not None:
                before = {item.dish_id: item for item in self.cart.items}
                after = {item.dish_id: item for item in result.items}
                changes = []
                for dish_id in sorted(before.keys() | after.keys()):
                    old, new = before.get(dish_id), after.get(dish_id)
                    old_quantity, new_quantity = old.quantity if old else 0, new.quantity if new else 0
                    if old_quantity != new_quantity or (args and args.get("dish_id") == dish_id):
                        item = new or old
                        changes.append({"dish_id": dish_id, "name": item.name, "price_paise": item.unit_price_paise,
                                        "quantity_before": old_quantity, "quantity_after": new_quantity})
                self.cart_actions.append({"operation": name, "version_before": self.cart.version,
                                          "version_after": result.version, "changes": changes})
            self.cart = result
            if self.cart.restaurant:
                self.restaurants[self.cart.restaurant.id] = self.cart.restaurant.name
            for item in self.cart.items:
                self.dishes[item.dish_id] = item.name
                self.dish_details[item.dish_id] = {"name": item.name, "restaurant_id": self.cart.restaurant_id,
                                                   "price_paise": item.unit_price_paise}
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
                    self.dish_details[dish["id"]] = {key: dish[key] for key in ("name", "restaurant_id", "price_paise")}
            if name == "get_menu" and self.cart and data["restaurant"]["id"] == self.cart.restaurant_id:
                self.menu = data
        elif name == "get_order_history":
            self.orders.update(order["order_id"] for order in data["orders"])
        elif name in {"track_order", "place_order"} and "order_id" in data:
            self.orders.add(data["order_id"])

    def merge_filters(self, raw: dict, *, browsing: bool = False) -> dict:
        requested = CartConstraintRequest.model_validate({key: raw[key] for key in FILTER_FIELDS if key in raw})
        if requested.budget_override is not None and requested.as_active(self.profile["version"]).budget_override_paise != self.constraints.budget_override_paise:
            raise ValueError("Budget override needs explicit numeric authorization")
        active = requested.as_active(self.profile["version"])
        # Model-supplied dietary filters may narrow a particular search, but only
        # an explicit user dietary restriction may become a conversation/cart cap.
        self.constraints = merge_active_constraints(self.constraints, active.model_copy(update={"diet": None}))
        active = merge_active_constraints(self.constraints, ActiveConstraints(diet=active.diet)) if browsing else self.constraints
        return {key: value for key, value in {
            "diet": active.diet, "allergens": active.allergens, "budget": inr(active.budget_paise),
            "budget_override": inr(active.budget_override_paise), "max_price": inr(active.max_price_paise),
            "max_eta": active.max_eta, "spice_min": active.spice_min,
        }.items() if value is not None}

    def snapshot(self) -> dict:
        # Keep shown dishes even if a later menu/search returns many other IDs.
        retained = list(dict.fromkeys([*list(self.dishes)[-100:], *self.shown_dishes, *self.pending_add]))
        return {"dishes": {key: self.dishes[key] for key in retained if key in self.dishes},
                "dish_details": {key: self.dish_details[key] for key in retained if key in self.dish_details},
                "shown_dishes": self.shown_dishes, "pending_add": self.pending_add,
                "restaurants": dict(list(self.restaurants.items())[-60:]),
                "orders": sorted(self.orders)[-50:], "constraints": self.constraints.model_dump(mode="json"),
                "focus_dish_id": self.focus_dish_id}

    def mentioned_dishes(self, reply: str) -> list[str]:
        shown = []
        for line in reply.splitlines():
            ids = [key for key in self.dish_details if mentions(line, key)]
            if not ids:
                names = [detail["name"] for detail in self.dish_details.values() if mentions(line, detail["name"])]
                # A base name contained in a longer displayed variant is not another recommendation.
                names = [name for name in names if not any(name != other and mentions(other, name) for other in names)]
                for name in set(names):
                    matches = [key for key, detail in self.dish_details.items() if detail["name"] == name]
                    restaurants = [key for key in matches if mentions(line, self.restaurants.get(self.dish_details[key]["restaurant_id"], ""))]
                    matches = restaurants or matches
                    prices = [key for key in matches if mentions(line, inr(self.dish_details[key]["price_paise"]))]
                    ids.extend(prices or matches)
            shown.extend(ids)
        return list(dict.fromkeys(shown))[-30:]

    def record_reply(self, reply: str) -> str:
        """Remember the actual displayed variants, not every candidate in a search."""
        shown = self.mentioned_dishes(reply)
        questions = re.findall(r"[^.!?]*\?", reply)
        self.pending_add = []
        if (questions and re.search(r"\b(?:would you like|shall i|should i|want me to|can i)\b.*\b(?:add|put)\b", questions[-1], re.I | re.S)
                and not re.search(r"\b(?:any|some|which|either|one of|or)\b", questions[-1], re.I)):
            offered = self.mentioned_dishes(questions[-1])
            if not offered and re.search(r"\b(?:it|this|that|them|these|those|both)\b", questions[-1], re.I):
                offered = shown or self.shown_dishes
            if any(self.conflicting_dish_selection(key) for key in offered):
                options = [f"{self.dishes[key]} ({key}) from {self.restaurants.get(self.dish_details[key]['restaurant_id'], 'the listed restaurant')} — ₹{inr(self.dish_details[key]['price_paise'])}"
                           for key in self.shown_dishes if key in self.dish_details]
                if options:
                    return "Which of the earlier dishes did you mean?\n" + "\n".join(f"- {option}" for option in options)
            # Identical names without a unique ID/restaurant/price are ambiguous.
            if (len({self.dishes[key] for key in offered}) == len(offered)
                    and len({self.dish_details[key]["restaurant_id"] for key in offered}) <= 1):
                self.pending_add = offered
        if shown:
            self.shown_dishes = shown
        return reply

    def conflicting_dish_selection(self, dish_id: str) -> bool:
        if self.accepted_add:
            return dish_id not in self.accepted_add
        detail = self.dish_details.get(dish_id)
        if not detail:
            return False
        if mentions(self.message, dish_id):
            return False
        family = dish_family(detail["name"])
        related = [key for key in self.shown_dishes if key in self.dish_details and
                   dish_family(self.dish_details[key]["name"]) == family]
        # Validate explicitly named variants even on the first turn, before any
        # recommendation exists. A broad search can rank a base dish first.
        variants = {dish_variant(item["name"]) for item in self.dish_details.values()} - {None}
        variant_words = "|".join(re.escape(value) for value in sorted(variants)) or r"(?!)"
        references = list(re.finditer(r"(?<!\w)" + re.escape(family) + r"(?!\w)(?:\s*\(([^()]+)\)|\s+(" + variant_words + r")\b)?",
                                      self.message.casefold()))
        requested_variants = {match.group(1) or match.group(2) for match in references}
        if requested_variants - {None} and dish_variant(detail["name"]) not in requested_variants:
            return True
        if requested_variants - {None}:
            duplicates = [key for key, candidate in self.dish_details.items() if candidate["name"] == detail["name"]
                          and candidate["restaurant_id"] == detail["restaurant_id"]]
            if len(duplicates) > 1 and set(duplicates).intersection(related) != {dish_id}:
                return True
        referential = re.search(r"\b(?:it|this|that|them|those|both|these)\b", self.message.casefold())
        if not related:
            return bool(referential and self.shown_dishes and not mentions(self.message, detail["name"]) and
                        not mentions(self.message, dish_id))
        # An exact ID, named variant or named restaurant in the request can select
        # a different item. A shortened reference preserves the displayed choice.
        variant_named = dish_variant(detail["name"]) in (requested_variants - {None})
        restaurant = self.restaurants.get(detail["restaurant_id"])
        if variant_named or (restaurant and mentions(self.message, restaurant) and
                             not any(self.dish_details[key]["restaurant_id"] == detail["restaurant_id"] for key in related)):
            return False
        if re.search(r"\b(?:them|those|both|these)\b", self.message.casefold()) and dish_id in related:
            return len({self.dishes[key] for key in related}) != len(related)
        if mentions(self.message, family) or referential:
            return len(related) != 1 or dish_id != related[0]
        return False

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
        conversation = self.snapshot()
        conversation["dish_details"] = {key: self.dish_details[key] for key in self.shown_dishes if key in self.dish_details}
        return {"profile": self.profile, "cart": self.cart.model_dump(mode="json"), "preferences": self.preferences,
                "initial_cart": self.initial_cart.model_dump(mode="json"), "completed_cart_actions": self.cart_actions,
                "conversation": conversation, "accepted_add": self.accepted_add,
                "current_restaurant_menu": self.menu}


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
