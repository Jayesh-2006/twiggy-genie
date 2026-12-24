"""Server-owned, one-turn confirmation of exact sensitive cart actions."""
from datetime import datetime, timedelta, timezone
from copy import deepcopy
from app.agent.checkout import rupees
from app.schemas.auth import budget_to_paise
from app.schemas.cart import AddCartItem, SwapCartItem, ReplaceCart, CartBudgetRequest
from app.schemas.cart import UpdateCartArguments, ClearCartArguments

MODELS = {"add_to_cart": AddCartItem, "update_cart_item": UpdateCartArguments,
          "swap_cart_item": SwapCartItem, "replace_cart": ReplaceCart,
          "set_cart_budget": CartBudgetRequest, "clear_cart": ClearCartArguments}


def prepare_mutation(name, args, cart):
    # Validate the exact payload before storing or dispatching it. Versions are server-owned.
    form = MODELS[name].model_validate({**args, "expected_version": cart.version})
    return form.model_dump(mode="json", exclude_unset=True)


def prepare_genie_mutation(name, args, cart):
    """Genie passes explicit meal caps through the same commerce validation as MCP."""
    if name == "set_cart_budget":
        raise ValueError("Conversational budgets do not change cart settings")
    return prepare_mutation(name, args, cart)


def needs_approval(name, args, cart):
    # Ordinary reversible cart edits and temporary caps need no second approval.
    # Any new saved-budget override still requires a trusted confirmation.
    return name in {"clear_cart", "replace_cart"} or (args.get("constraints") or {}).get("budget_override") is not None


def validate_override(args, cart, profile):
    constraints = args.get("constraints") or {}
    override = constraints.get("budget_override")
    if override is None:
        return
    from decimal import Decimal
    requested = budget_to_paise(Decimal(str(override)))
    saved = profile.get("default_budget_paise")
    if saved is None or requested <= saved:
        raise ValueError("No saved-budget relaxation is needed; omit budget_override.")
    active = cart.active_constraints
    if (active.budget_override_profile_version == cart.profile_version
            and active.budget_override_paise == requested):
        raise ValueError("This override is already active; omit budget_override.")


def make_pending(name, args, cart):
    return {"name": name, "args": deepcopy(args), "cart_id": str(cart.id),
            "cart_version": cart.version, "profile_version": cart.profile_version,
            "expires_at": (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()}


def pending_current(action, cart):
    return (action["name"] in MODELS and action["cart_id"] == str(cart.id)
            and action["cart_version"] == cart.version and action["profile_version"] == cart.profile_version
            and action["args"].get("expected_version") == cart.version
            and datetime.fromisoformat(action["expires_at"]) > datetime.now(timezone.utc))


def approval_text(action, context):
    name, args = action["name"], action["args"]
    def dish(dish_id):
        info = context.dishes.get(dish_id, {})
        label = info.get("name", dish_id)
        price = info.get("price_paise")
        return f"{label} ({dish_id})" + (f" at {rupees(price)} each" if price is not None else "")
    if name == "set_cart_budget":
        text = "Remove the temporary budget and restore your saved budget" if args["budget"] is None else f"Set the temporary budget to ₹{args['budget']} (saved budget still applies)"
    elif name == "clear_cart":
        text = "Clear all cart items and temporary constraints"
    elif name == "replace_cart":
        text = "Replace the entire cart with " + ", ".join(f"{i.get('quantity', 1)} × {dish(i['dish_id'])}" for i in args["items"])
    elif name == "swap_cart_item":
        text = f"Swap {dish(args['old_dish_id'])} for {dish(args['new_dish_id'])}, quantity {args.get('quantity') or 'same as before'}"
    elif name == "update_cart_item":
        text = f"Set {dish(args['dish_id'])} quantity to {args['quantity']}"
    else:
        text = f"Add {args.get('quantity', 1)} × {dish(args['dish_id'])}"
    constraints = args.get("constraints") or {}
    if constraints.get("budget_override") is not None:
        text += f"; authorize a saved-budget override of ₹{constraints['budget_override']} for this cart (other active limits still apply)"
    if constraints.get("budget") is not None:
        text += f"; meal cap ₹{constraints['budget']}"
    return text + ". Reply 'yes' to approve this exact change or 'no' to decline. Nothing in this proposal has been applied yet."
