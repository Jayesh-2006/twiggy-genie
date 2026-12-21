"""fixture loader and fresh-evaluator HTTP smoke"""
import argparse
import hashlib
import json
import sys
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path, PurePosixPath
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import UUID
from zipfile import ZipFile

DEFAULT_INTENTS = Path(__file__).resolve().parents[1] / "data" / "twiggy_genie_v1" / "intents.json"
DEFAULT_BUDGET = None  # An omitted fixture budget means no saved spending cap.
DIETS = {"jain", "veg", "eggetarian", "nonveg"}


@dataclass(frozen=True)
class IntentCase:
    id: int
    profile: dict[str, Any]
    text: str
    expect: dict[str, Any]

    def token_payload(self) -> dict[str, Any]:
        return {**self.profile, "budget": self.profile.get("budget", DEFAULT_BUDGET)}


def read_intents(source: Path) -> bytes:
    if source.is_dir():
        return (source / "intents.json").read_bytes()
    if source.suffix.lower() == ".zip":
        with ZipFile(source) as archive:
            members = [name for name in archive.namelist() if PurePosixPath(name).name == "intents.json"]
            if len(members) != 1:
                raise ValueError("Dataset ZIP must contain exactly one intents.json")
            return archive.read(members[0])
    return source.read_bytes()


def budget_paise(value: int | float | None) -> int | None:
    if value is None:
        return None
    if type(value) not in (int, float):
        raise ValueError("Fixture budget must be a JSON number or null")
    amount = Decimal(str(value))
    if not amount.is_finite() or amount < 0 or amount > Decimal("92233720368547758.07"):
        raise ValueError("Fixture budget is outside the supported paise range")
    numerator, denominator = amount.as_integer_ratio()
    if (numerator * 100) % denominator:
        raise ValueError("Fixture budget must be exactly representable in paise")
    return numerator * 100 // denominator


def load_fixtures(source: Path) -> tuple[list[IntentCase], str]:
    raw = read_intents(source)
    rows = json.loads(raw)
    if not isinstance(rows, list) or not rows:
        raise ValueError("Expected a nonempty list of intent fixtures")
    cases = []
    seen_ids = set()
    for position, row in enumerate(rows, start=1):
        if not isinstance(row, dict) or set(row) != {"id", "profile", "text", "expect"}:
            raise ValueError(f"Fixture at position {position} must have id, profile, text and expect")
        case_id = row["id"]
        if type(case_id) is not int or case_id < 1 or case_id in seen_ids:
            raise ValueError(f"Invalid or duplicate fixture ID at position {position}")
        profile = row["profile"]
        if not isinstance(profile, dict) or not {"diet", "allergens", "city"} <= profile.keys() or profile.keys() - {"diet", "allergens", "city", "budget"}:
            raise ValueError(f"Fixture {case_id} has invalid profile fields")
        allergens = profile["allergens"]
        if not isinstance(profile["diet"], str) or profile["diet"] not in DIETS:
            raise ValueError(f"Fixture {case_id} has an unsupported diet")
        if not isinstance(profile["city"], str) or not profile["city"].strip():
            raise ValueError(f"Fixture {case_id} has an invalid city")
        if not isinstance(allergens, list) or any(not isinstance(label, str) or not label.strip() for label in allergens):
            raise ValueError(f"Fixture {case_id} has invalid allergen labels")
        budget_paise(profile.get("budget", DEFAULT_BUDGET))
        if not isinstance(row["text"], str) or not row["text"].strip():
            raise ValueError(f"Fixture {case_id} has empty request text")
        if not isinstance(row["expect"], dict) or not row["expect"]:
            raise ValueError(f"Fixture {case_id} must have a nonempty expect object")
        cases.append(IntentCase(case_id, profile, row["text"], row["expect"]))
        seen_ids.add(case_id)
    return cases, hashlib.sha256(raw).hexdigest()


class RejectRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Do not forward an evaluator's bearer to a redirected endpoint.
        return None


@dataclass(frozen=True)
class PreparedEvaluator:
    case_id: int
    user_id: UUID
    cart_id: UUID
    budget_paise: int | None
    token: str = field(repr=False)

    def evidence(self) -> dict[str, Any]:
        return {
            "case_id": self.case_id, "user_id": str(self.user_id), "cart_id": str(self.cart_id),
            "budget_paise": self.budget_paise, "fresh_identity_verified": True,
        }


class EvalClient:
    def __init__(self, base_url: str, timeout: float = 15):
        parsed = urlsplit(base_url)
        if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username is not None or parsed.password is not None or parsed.path not in ("", "/") or parsed.query or parsed.fragment:
            raise ValueError("Base URL must be an HTTP(S) origin without credentials, path, query or fragment")
        if timeout <= 0:
            raise ValueError("HTTP timeout must be positive")
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.opener = build_opener(RejectRedirects())

    def request_json(self, method: str, path: str, *, payload: dict | None = None, token: str | None = None) -> dict:
        if not path.startswith("/") or path.startswith("//"):
            raise ValueError("API requests must use a relative endpoint path on the configured origin")
        headers = {"Accept": "application/json"}
        if payload is not None:
            headers["Content-Type"] = "application/json"
        if token is not None:
            headers["Authorization"] = f"Bearer {token}"
        request = Request(
            self.base_url + path, method=method, headers=headers,
            data=json.dumps(payload).encode() if payload is not None else None,
        )
        try:
            with self.opener.open(request, timeout=self.timeout) as response:
                if response.status != 200:
                    raise RuntimeError(f"{method} {path}: expected HTTP 200, received {response.status}")
                data = json.load(response)
        except HTTPError as exc:
            raise RuntimeError(f"{method} {path}: HTTP {exc.code}") from None
        except (URLError, TimeoutError, OSError):
            raise RuntimeError(f"{method} {path}: request failed") from None
        except (ValueError, UnicodeError):
            raise RuntimeError(f"{method} {path}: invalid JSON response") from None
        if not isinstance(data, dict):
            raise RuntimeError(f"{method} {path}: expected a JSON object")
        return data

    def prepare_evaluator(self, case: IntentCase) -> PreparedEvaluator:
        payload = case.token_payload()
        result = self.request_json("POST", "/api/eval/token", payload=payload)
        if set(result) != {"token"} or not isinstance(result["token"], str) or not result["token"]:
            raise RuntimeError(f"Fixture {case.id}: evaluator token response contract violation")
        token = result["token"]
        profile = self.request_json("GET", "/api/profile", token=token)
        cart = self.request_json("GET", "/api/cart", token=token)
        expected_budget = budget_paise(payload["budget"])
        if (
            profile.get("diet") != payload["diet"] or profile.get("city") != payload["city"]
            or profile.get("allergens") != sorted(set(payload["allergens"]))
            or profile.get("default_budget_paise") != expected_budget or profile.get("version") != 0
            or any(profile.get(key) is not None for key in ("email", "address", "lat", "lng"))
        ):
            raise RuntimeError(f"Fixture {case.id}: fresh evaluator profile does not match the fixture")
        if (
            cart.get("items") != [] or cart.get("total_paise") != 0 or cart.get("restaurant_id") is not None
            or cart.get("version") != 0 or cart.get("profile_version") != 0
            or cart.get("is_valid") is not True or cart.get("violations") != []
        ):
            raise RuntimeError(f"Fixture {case.id}: fresh evaluator cart is not empty and valid")
        constraints = cart.get("constraints")
        if not isinstance(constraints, dict) or constraints.get("diet") != payload["diet"] or constraints.get("allergens") != sorted(set(payload["allergens"])) or constraints.get("budget_paise") != expected_budget:
            raise RuntimeError(f"Fixture {case.id}: fresh cart constraints do not match the profile")
        try:
            return PreparedEvaluator(case.id, UUID(profile["user_id"]), UUID(cart["id"]), expected_budget, token)
        except (KeyError, TypeError, ValueError, AttributeError):
            raise RuntimeError(f"Fixture {case.id}: invalid evaluator or cart ID") from None


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--intents", type=Path, default=DEFAULT_INTENTS, help="intents.json, extracted dataset directory, or dataset ZIP")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000", help="Backend origin for HTTP smoke")
    parser.add_argument("--smoke", action="store_true", help="Issue fresh evaluator tokens and verify profiles/carts; no Genie or grading")
    parser.add_argument("--case-id", type=int, action="append", help="Fixture to smoke, repeatable; defaults to the first fixture twice")
    args = parser.parse_args()
    if args.case_id and not args.smoke:
        parser.error("--case-id requires --smoke")
    try:
        cases, dataset_hash = load_fixtures(args.intents)
        report = {"mode": "identity_smoke" if args.smoke else "fixture_validation", "fixture_count": len(cases), "intents_sha256": dataset_hash, "default_budget_inr": DEFAULT_BUDGET, "intents_executed": 0, "intents_graded": 0}
        if args.smoke:
            by_id = {case.id: case for case in cases}
            requested_ids = args.case_id or [cases[0].id, cases[0].id]
            if any(case_id not in by_id for case_id in requested_ids):
                raise ValueError("Requested smoke fixture ID does not exist")
            client = EvalClient(args.base_url)
            seen_users, seen_carts = set(), set()
            evidence = []
            for case_id in requested_ids:
                identity = client.prepare_evaluator(by_id[case_id])
                if identity.user_id in seen_users or identity.cart_id in seen_carts:
                    raise RuntimeError(f"Fixture {case_id}: evaluator identity or cart was reused")
                seen_users.add(identity.user_id)
                seen_carts.add(identity.cart_id)
                evidence.append(identity.evidence())
            report["fresh_identities_verified"] = len(evidence)
            report["smoke_cases"] = evidence
        print(json.dumps(report, indent=2))
        return 0
    except (OSError, ValueError, RuntimeError) as exc:
        print(f"harness failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
