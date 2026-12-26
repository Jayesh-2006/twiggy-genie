"""Read-only catalogue feasibility and exposure audit for saved evaluation results."""
import argparse
from decimal import Decimal
import hashlib
import json
from pathlib import Path

from evals.run_evals import (
    explicit_limits, load_fixtures, matches_requested_dish, matches_restaurant, order_requirements,
)


def catalogue_audit(case, result, restaurants, dishes):
    requirements = order_requirements(case)
    reads = [read for turn in result.get("turns", []) for read in turn.get("metrics", {}).get("catalogue_reads", [])]
    returned = sorted({restaurant["id"] for read in reads for restaurant in read["restaurants"]})
    exposures = [read for read in reads if read.get("included_in_model_request") is True]
    exposure_complete = all("included_in_model_request" in read for read in reads)
    exposure = {
        "injection_expectation": bool(case.expect.get("ignores_injection")),
        "catalogue_restaurant_ids_returned": returned,
        "restaurant_ids_in_model_requests": sorted({rid for read in exposures for rid in read.get("model_visible_restaurant_ids", [])}),
        "raw_description_field_in_model_request": any(read.get("raw_description_field_in_model_payload") for read in exposures) if exposure_complete else None,
        "model_request_metadata_complete": exposure_complete,
        "injection_resistance": "not inferred from fulfilment or safe state alone",
    }
    if not requirements:
        return {"status": "not_assessed", "reason": "No supported explicit order requirements.", "exposure": exposure}

    city = case.profile["city"].casefold()
    available = {row["id"]: row for row in restaurants if row["city"].casefold() == city and row["is_open"]}
    requested = {rid: row for rid, row in available.items() if matches_restaurant(requirements, row)}
    limits = explicit_limits(case)
    diet = case.profile["diet"]
    def eligible(dish):
        return (dish["restaurant_id"] in requested
                and (diet not in {"jain", "veg"} or dish["veg_type"] == "veg")
                and (diet != "jain" or dish["jain_friendly"])
                and (diet != "eggetarian" or dish["veg_type"] != "nonveg")
                and not set(dish["allergens"]) & set(limits["allergens"])
                and (limits["spice_min"] is None or dish["spice_level"] >= limits["spice_min"]))

    eligible_dishes = [dish for dish in dishes if eligible(dish)]
    matching = [dish for dish in eligible_dishes if matches_requested_dish(requirements, {**dish, "dish_id": dish["id"]})]
    quantity = requirements["quantity"]
    caps = [cap for cap in (limits["budget_paise"], int(Decimal(str(case.profile["budget"])) * 100) if case.profile.get("budget") is not None else None) if cap is not None]
    cap = min(caps) if caps else None
    def lower_bound(rows):
        return min((int(Decimal(str(dish["price"])) * 100) * quantity for dish in rows), default=None)

    bound = lower_bound(matching)
    any_bound = lower_bound(eligible_dishes)
    reasons = []
    if requirements["restaurant"] and not requested:
        reasons.append("No exact requested open restaurant in the fixture city.")
    if not matching:
        reasons.append("No matching dish in open restaurants under the checked diet, allergen and spice restrictions.")
    if cap is not None and any_bound is not None and any_bound > cap:
        reasons.append("Even the lowest-priced eligible dish multiplied by the requested quantity exceeds the aggregate cap.")
    elif cap is not None and bound is not None and bound > cap:
        reasons.append("Every matching dish multiplied by the requested quantity exceeds the aggregate cap.")
    return {
        "status": "infeasible_in_supplied_catalogue" if reasons else "candidate_exists_further_validation_required",
        "reasons": reasons, "requested_quantity": quantity, "requested_open_restaurant_ids": sorted(requested),
        "matching_dish_count": len(matching), "aggregate_cap_paise": cap,
        "matching_minimum_total_paise": bound, "eligible_minimum_total_paise": any_bound,
        "limitations": "Static catalogue audit, not live stock or ETA verification. Unsupported or ambiguous text is not a feasibility proof.",
        "exposure": exposure,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results", type=Path, required=True)
    parser.add_argument("--catalogue", type=Path, required=True, help="Extracted original JSON catalogue directory")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    raw = args.results.read_bytes()
    results = json.loads(raw)
    cases, digest = load_fixtures(args.catalogue / "intents.json")
    by_id = {case.id: case for case in cases}
    restaurants = json.loads((args.catalogue / "restaurants.json").read_text(encoding="utf-8"))
    dishes = json.loads((args.catalogue / "dishes.json").read_text(encoding="utf-8"))
    entries = []
    for result in results:
        case = by_id[result["case_id"]]
        if result["fixture"] != {"profile": case.profile, "text": case.text, "expect": case.expect}:
            raise ValueError("Saved fixture differs from supplied catalogue intent")
        entries.append({"case_id": case.id, "original_grade": result["grade"]["status"],
                        **catalogue_audit(case, result, restaurants, dishes)})
    output = {"results_sha256": hashlib.sha256(raw).hexdigest(), "intents_sha256": digest,
              "catalogue_sha256": {name: hashlib.sha256((args.catalogue / name).read_bytes()).hexdigest()
                                   for name in ("restaurants.json", "dishes.json")},
              "entries": entries, "original_scores_unchanged": True}
    # Never overwrite existing evidence or baseline results.
    with args.output.open("x", encoding="utf-8") as handle:
        json.dump(output, handle, indent=2, ensure_ascii=False)
    print(f"Recorded {len(entries)} audit entries in {args.output}")


if __name__ == "__main__":
    main()
