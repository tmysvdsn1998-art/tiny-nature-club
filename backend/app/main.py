"""Tiny Nature Club API. Run: uv run uvicorn app.main:app --reload --reload-dir app --port 8010 (the app expects 8010)"""
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import settings
from .auth import router as auth_router
from .classify import clip, router as classify_router
from .db import init_db
from .places import router as places_router
from .progress import router as progress_router

logging.basicConfig(level=logging.INFO)
# httpx logs every request URL at INFO, and the Static Maps URL carries the API key.
for _name in ("httpx", "httpx2", "httpcore"):
    logging.getLogger(_name).setLevel(logging.WARNING)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    clip.load_in_background()  # ~10 s on first start; the API answers in demo mode meanwhile
    yield


app = FastAPI(title="Tiny Nature Club API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth_router)
app.include_router(progress_router)
app.include_router(places_router)
app.include_router(classify_router)


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/config")
def config():
    """What's live and what's demo, so the app can label things honestly."""
    return {
        "maps": "google" if settings.GOOGLE_MAPS_API_KEY else "demo",
        "classifier": clip.state,
        "classifier_model": settings.CLIP_MODEL if clip.state == "ready" else None,
    }
