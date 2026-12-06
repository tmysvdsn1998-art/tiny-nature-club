"""Location quests: find a real public place within walking range, and a pixel-friendly map image.

Uses Places API (New) Nearby Search and Maps Static API with a server-side key.
Without GOOGLE_MAPS_API_KEY it answers with clearly labelled demo places.
"""
import math
import random
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel

from . import settings
from .ratelimit import rate_limit

router = APIRouter(prefix="/api", tags=["places"])

WALK_M_PER_MIN = 80  # about 4.8 km/h
DETOUR = 1.3  # streets aren't straight lines
MIN_WALK_M = 150  # so there's actually a walk
PLACE_TYPES = ["park", "tourist_attraction", "museum", "library", "art_gallery"]

# Flat colours matching the app palette; labels off because they're unreadable when pixelated.
MAP_STYLE = [
    "feature:all|element:labels|visibility:off",
    "feature:landscape|element:geometry|color:0xf3ede2",
    "feature:landscape.man_made|element:geometry|color:0xddd3c2",
    "feature:poi|element:geometry|color:0xe4dccb",
    "feature:poi.park|element:geometry|color:0x6da34d",
    "feature:water|element:geometry|color:0x5dbedd",
    "feature:road|element:geometry.fill|color:0xfff9ee",
    "feature:road|element:geometry.stroke|color:0x2b2620",
    "feature:road.local|element:geometry.stroke|visibility:off",
    "feature:transit|visibility:off",
    "feature:administrative|visibility:off",
]


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6_371_000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def walk_minutes(distance_m: float) -> int:
    return max(1, math.ceil(distance_m * DETOUR / WALK_M_PER_MIN))


def search_radius(max_m: float, max_min: float) -> float:
    return max(250.0, min(max_m, max_min * WALK_M_PER_MIN / DETOUR))


QUEST_TEXT = {
    "park": ("Walk to {name} and photograph the most interesting plant there.", ["a photo of a park", "a photo of plants and trees", "a photo of a flower"]),
    "tourist_attraction": ("Walk to {name} and photograph a small detail most people miss.", ["a photo of a landmark", "a photo of an outdoor public place"]),
    "museum": ("Walk to {name} and photograph something interesting outside it.", ["a photo of a building", "a photo of an outdoor public place"]),
    "library": ("Walk to {name} and photograph the view from its steps.", ["a photo of a building", "a photo of a street"]),
    "art_gallery": ("Walk to {name} and photograph a colour you like nearby.", ["a photo of a building", "a photo of street art"]),
}


class Place(BaseModel):
    id: str
    name: str
    lat: float
    lng: float
    type: str
    distance_m: int
    walk_min: int
    prompt: str
    targets: list[str]
    directions_url: str


class NearbyOut(BaseModel):
    mode: Literal["google", "demo"]
    place: Place | None
    alternatives: list[Place]
    radius_m: int


def _place(pid: str, name: str, lat: float, lng: float, ptype: str, origin: tuple[float, float]) -> Place:
    d = haversine_m(origin[0], origin[1], lat, lng)
    text, targets = QUEST_TEXT.get(ptype, QUEST_TEXT["tourist_attraction"])
    return Place(
        id=pid,
        name=name,
        lat=lat,
        lng=lng,
        type=ptype,
        distance_m=round(d),
        walk_min=walk_minutes(d),
        prompt=text.format(name=name),
        targets=targets,
        directions_url=f"https://www.google.com/maps/dir/?api=1&destination={lat:.6f},{lng:.6f}&travelmode=walking",
    )


DEMO_NAMES = [
    ("Pocket park", "park"),
    ("Community garden", "park"),
    ("Old stone bridge", "tourist_attraction"),
    ("Riverside lookout", "tourist_attraction"),
    ("Library steps", "library"),
    ("Mural wall", "art_gallery"),
]


def demo_places(lat: float, lng: float, radius: float, seed: int | None = None) -> list[Place]:
    rnd = random.Random(seed)
    out = []
    for i, (name, ptype) in enumerate(DEMO_NAMES):
        dist = rnd.uniform(max(MIN_WALK_M, radius * 0.35), radius)
        bearing = rnd.uniform(0, 2 * math.pi)
        dlat = (dist * math.cos(bearing)) / 111_320
        dlng = (dist * math.sin(bearing)) / (111_320 * math.cos(math.radians(lat)))
        out.append(_place(f"demo-{i}", f"{name} (demo)", lat + dlat, lng + dlng, ptype, (lat, lng)))
    return out


async def google_places(lat: float, lng: float, radius: float) -> list[Place]:
    body = {
        "includedTypes": PLACE_TYPES,
        "maxResultCount": 20,
        "locationRestriction": {"circle": {"center": {"latitude": lat, "longitude": lng}, "radius": radius}},
    }
    headers = {
        "X-Goog-Api-Key": settings.GOOGLE_MAPS_API_KEY,
        "X-Goog-FieldMask": "places.id,places.displayName,places.location,places.primaryType,places.types",
    }
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.post("https://places.googleapis.com/v1/places:searchNearby", json=body, headers=headers)
    except httpx.HTTPError as e:
        raise HTTPException(502, f"Places API unreachable: {type(e).__name__}")
    if r.status_code != 200:
        raise HTTPException(502, f"Places API error {r.status_code}: {r.text[:200]}")
    out = []
    for p in r.json().get("places", []):
        loc = p.get("location") or {}
        if "latitude" not in loc:
            continue
        ptype = p.get("primaryType") or next((t for t in p.get("types", []) if t in QUEST_TEXT), "tourist_attraction")
        if ptype not in QUEST_TEXT:
            ptype = next((t for t in p.get("types", []) if t in QUEST_TEXT), "tourist_attraction")
        name = (p.get("displayName") or {}).get("text") or "A nearby place"
        out.append(_place(p.get("id", name), name, loc["latitude"], loc["longitude"], ptype, (lat, lng)))
    return out


@router.get("/places/nearby", response_model=NearbyOut, dependencies=[Depends(rate_limit("places", 20))])
async def nearby(
    lat: float = Query(ge=-90, le=90),
    lng: float = Query(ge=-180, le=180),
    max_m: float = Query(1000, gt=0, le=10_000, description="Furthest the user is willing to go, in metres"),
    max_min: float = Query(20, gt=0, le=120, description="Longest the user is willing to walk one way, in minutes"),
    seed: int | None = Query(None, description="Demo mode only: makes results repeatable"),
):
    radius = search_radius(max_m, max_min)
    mode: Literal["google", "demo"] = "google" if settings.GOOGLE_MAPS_API_KEY else "demo"
    places = await google_places(lat, lng, radius) if mode == "google" else demo_places(lat, lng, radius, seed)
    in_range = [p for p in places if p.walk_min <= max_min and p.distance_m <= max_m]
    walkable = [p for p in in_range if p.distance_m >= MIN_WALK_M] or in_range
    rnd = random.Random(seed)
    rnd.shuffle(walkable)
    return NearbyOut(mode=mode, place=walkable[0] if walkable else None, alternatives=walkable[1:4], radius_m=round(radius))


@router.get("/maps/static", dependencies=[Depends(rate_limit("maps", 60))])
async def static_map(
    lat: float = Query(ge=-90, le=90),
    lng: float = Query(ge=-180, le=180),
    zoom: int = Query(15, ge=3, le=20),
    w: int = Query(128, ge=32, le=320),
    h: int = Query(144, ge=32, le=320),
):
    """A small, flat-styled map image. The app enlarges it with crisp pixels."""
    if not settings.GOOGLE_MAPS_API_KEY:
        raise HTTPException(404, "Demo mode: no map key configured")
    params: list[tuple[str, str]] = [
        ("center", f"{lat:.6f},{lng:.6f}"),
        ("zoom", str(zoom)),
        ("size", f"{w}x{h}"),
        ("scale", "1"),
        ("format", "png"),
        ("key", settings.GOOGLE_MAPS_API_KEY),
    ] + [("style", s) for s in MAP_STYLE]
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.get("https://maps.googleapis.com/maps/api/staticmap", params=params)
    except httpx.HTTPError as e:
        raise HTTPException(502, f"Maps Static API unreachable: {type(e).__name__}")
    if r.status_code != 200 or not r.headers.get("content-type", "").startswith("image/"):
        raise HTTPException(502, f"Maps Static API error {r.status_code}")
    return Response(r.content, media_type=r.headers["content-type"], headers={"Cache-Control": "private, max-age=3600"})
