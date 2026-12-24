"""Factual entity memory; conversation interpretation belongs to the model."""
from dataclasses import dataclass, field
from app.schemas.cart import CartResponse

CART_TOOLS = {"add_to_cart", "update_cart_item", "swap_cart_item", "clear_cart", "replace_cart", "set_cart_budget"}

@dataclass
class TurnContext:
    message: str
    prior: dict
    previous_reply: str = ""
    cart: CartResponse | None = None
    cart_actions: list[dict] = field(default_factory=list)
    profile: dict = field(default_factory=dict)
    pending_action: dict | None = None
    weather_location: tuple[str, float, float] | None = None

    def __post_init__(self):
        self.dishes = dict(self.prior.get("dish_details", {}))
        self.restaurants = dict(self.prior.get("restaurants", {}))
        self.orders = set(self.prior.get("orders", []))
        self.historical_orders = dict(self.prior.get("historical_orders", {}))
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
                self.dishes[item.dish_id] = {**self.dishes.get(item.dish_id, {}), "name": item.name, "restaurant_id": result.restaurant_id,
                                             "price_paise": item.unit_price_paise}
        elif name in {"search_restaurants", "get_menu"}:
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

    def snapshot(self) -> dict:
        return {"dish_details": dict(list(self.dishes.items())[-30:]),
                "restaurants": dict(list(self.restaurants.items())[-20:]),
                "orders": sorted(self.orders)[-15:], "historical_orders": dict(list(self.historical_orders.items())[-15:]), "last_cart": self.last_cart}
