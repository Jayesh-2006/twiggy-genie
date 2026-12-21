"""Validate the supplied v1 JSON catalogue, then upsert it in one transaction."""
import argparse
import asyncio
import json
from collections import Counter
from decimal import Decimal
from pathlib import Path, PurePosixPath
from typing import Annotated, Literal
from zipfile import ZipFile

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, field_validator, model_validator
from sqlalchemy import or_
from sqlalchemy.dialects.postgresql import insert

from app.config import Settings
from app.db.session import make_engine, make_session_factory
from app.models import Dish, Restaurant

NonemptyText = Annotated[str, Field(min_length=1, pattern=r"\S")]
Allergen = Literal["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"]


class SeedRecord(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", allow_inf_nan=False)


class RestaurantRecord(SeedRecord):
    id: Annotated[str, Field(pattern=r"^R[0-9]{3}$")]
    name: NonemptyText
    city: NonemptyText
    cuisine: NonemptyText
    description: str
    lat: Annotated[float, Field(ge=-90, le=90)]
    lng: Annotated[float, Field(ge=-180, le=180)]
    rating: Annotated[float, Field(ge=0, le=5)]
    open_hours: Annotated[str, Field(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]-(?:[01][0-9]|2[0-3]):[0-5][0-9]$")]
    is_open: bool
    price_band: Annotated[int, Field(ge=1, le=4)]


class DishRecord(SeedRecord):
    id: Annotated[str, Field(pattern=r"^D[0-9]{4}$")]
    restaurant_id: Annotated[str, Field(pattern=r"^R[0-9]{3}$")]
    name: NonemptyText
    veg_type: Literal["veg", "egg", "nonveg"]
    jain_friendly: bool
    spice_level: Annotated[int, Field(ge=0, le=5)]
    allergens: list[Allergen]
    price: Decimal
    prep_minutes: Annotated[int, Field(gt=0, le=2**31 - 1)]
    rating: Annotated[float, Field(ge=0, le=5)]

    @field_validator("price", mode="before")
    @classmethod
    def validate_price(cls, value):
        if type(value) not in (int, Decimal):
            raise ValueError("price must be a JSON number in rupees")
        price = Decimal(value)
        if not price.is_finite() or price < 0 or price > Decimal("92233720368547758.07"):
            raise ValueError("price is outside the supported paise range")
        numerator, denominator = price.as_integer_ratio()
        if (numerator * 100) % denominator:
            raise ValueError("price must be exactly representable in paise")
        return price

    @model_validator(mode="after")
    def validate_metadata(self):
        if self.jain_friendly and self.veg_type != "veg":
            raise ValueError("a Jain-friendly dish must be vegetarian")
        if len(self.allergens) != len(set(self.allergens)):
            raise ValueError("duplicate allergen labels")
        return self

    def database_values(self):
        values = self.model_dump(exclude={"price"})
        numerator, denominator = self.price.as_integer_ratio()
        values["price_paise"] = numerator * 100 // denominator
        return values


def read_json(source: Path, filename: str):
    if source.is_dir():
        raw = (source / filename).read_bytes()
    else:
        with ZipFile(source) as archive:
            matches = [name for name in archive.namelist() if PurePosixPath(name).name == filename]
            if len(matches) != 1:
                raise ValueError(f"Archive must contain exactly one {filename}")
            raw = archive.read(matches[0])
    return json.loads(raw, parse_float=Decimal)


def load_catalogue(source: Path) -> tuple[list[RestaurantRecord], list[DishRecord]]:
    restaurants = TypeAdapter(list[RestaurantRecord]).validate_python(read_json(source, "restaurants.json"))
    dishes = TypeAdapter(list[DishRecord]).validate_python(read_json(source, "dishes.json"))
    restaurant_ids = {record.id for record in restaurants}
    dish_ids = {record.id for record in dishes}
    if len(restaurants) != 120 or restaurant_ids != {f"R{i:03d}" for i in range(1, 121)}:
        raise ValueError("Expected unique source restaurant IDs R001–R120")
    if len(dishes) != 3000 or dish_ids != {f"D{i:04d}" for i in range(1, 3001)}:
        raise ValueError("Expected unique source dish IDs D0001–D3000")
    counts = Counter(dish.restaurant_id for dish in dishes)
    if set(counts) != restaurant_ids or any(count != 25 for count in counts.values()):
        raise ValueError("Expected 25 dishes per restaurant with no orphaned dishes")
    return sorted(restaurants, key=lambda record: record.id), sorted(dishes, key=lambda record: record.id)


async def upsert(session, table, rows):
    statement = insert(table)
    updated = {column.name: statement.excluded[column.name] for column in table.columns if not column.primary_key}
    statement = statement.on_conflict_do_update(
        index_elements=[table.c.id],
        set_=updated,
        where=or_(*(table.c[name].is_distinct_from(value) for name, value in updated.items())),
    )
    await session.execute(statement, rows)


async def seed(source: Path):
    restaurants, dishes = load_catalogue(source)
    engine = make_engine(Settings())
    session_factory = make_session_factory(engine)
    try:
        async with session_factory.begin() as session:
            await upsert(session, Restaurant.__table__, [record.model_dump() for record in restaurants])
            await upsert(session, Dish.__table__, [record.database_values() for record in dishes])
    finally:
        await engine.dispose()
    print(f"Seed committed: {len(restaurants)} restaurants, {len(dishes)} dishes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Dataset ZIP or directory containing the JSON files")
    args = parser.parse_args()
    asyncio.run(seed(args.source))


if __name__ == "__main__":
    main()
