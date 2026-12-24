"""Optional current weather for the delivery city, without user coordinates or credentials."""
import asyncio
from datetime import datetime, timezone
from math import isfinite

import httpx2

WEATHER_CONDITIONS = {
    0: "clear", 1: "mainly clear", 2: "partly cloudy", 3: "overcast",
    45: "fog", 48: "freezing fog", 51: "light drizzle", 53: "drizzle", 55: "heavy drizzle",
    56: "light freezing drizzle", 57: "heavy freezing drizzle", 61: "light rain", 63: "rain",
    65: "heavy rain", 66: "light freezing rain", 67: "heavy freezing rain", 71: "light snow",
    73: "snow", 75: "heavy snow", 77: "snow grains", 80: "light showers", 81: "showers",
    82: "heavy showers", 85: "light snow showers", 86: "heavy snow showers",
    95: "thunderstorm", 96: "thunderstorm with light hail", 99: "thunderstorm with heavy hail",
}


async def current_weather(location: tuple[str, float, float] | None) -> dict | None:
    if location is None:
        return None
    city, lat, lng = location
    try:
        async with asyncio.timeout(3):
            async with httpx2.AsyncClient(timeout=3, follow_redirects=False) as client:
                response = await client.get("https://api.open-meteo.com/v1/forecast", params={
                    "latitude": round(lat, 2), "longitude": round(lng, 2),
                    "current": "temperature_2m,precipitation,weather_code",
                    "temperature_unit": "celsius", "timeformat": "unixtime", "timezone": "GMT",
                })
                response.raise_for_status()
                data = response.json()["current"]
        timestamp = datetime.fromtimestamp(data["time"], timezone.utc)
        temperature = float(data["temperature_2m"])
        precipitation = float(data["precipitation"])
        code = data["weather_code"]
        if (abs((datetime.now(timezone.utc) - timestamp).total_seconds()) > 3600
                or not isfinite(temperature) or not isfinite(precipitation) or precipitation < 0
                or type(code) is not int or code not in WEATHER_CONDITIONS):
            return None
        return {"city": city, "source": "Open-Meteo", "valid_at_utc": timestamp.isoformat(),
                "temperature_c": temperature, "precipitation_mm": precipitation,
                "condition": WEATHER_CONDITIONS[code], "wmo_weather_code": code}
    except (TimeoutError, httpx2.HTTPError, ValueError, TypeError, KeyError, OverflowError, OSError):
        return None
