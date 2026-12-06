"""Save and load a user's app progress, and store camera photos as files."""
import io
import secrets
from typing import Any

from fastapi import APIRouter, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel

from . import settings
from .auth import DB, CurrentUser
from .db import Photo, Progress, utcnow

router = APIRouter(prefix="/api", tags=["progress"])

MAX_PROGRESS_BYTES = 2 * 1024 * 1024


class ProgressIn(BaseModel):
    data: dict[str, Any]
    # The updated_at this device last saw. If the server copy is newer, the save is refused (409)
    # so one device can't silently overwrite memories saved from another.
    base_updated_at: str | None = None


class ProgressOut(BaseModel):
    data: dict[str, Any] | None
    updated_at: str | None


@router.get("/progress", response_model=ProgressOut)
def get_progress(user: CurrentUser, session: DB):
    row = session.get(Progress, user.id)
    return ProgressOut(data=row.data if row else None, updated_at=row.updated_at.isoformat() if row else None)


@router.put("/progress", response_model=ProgressOut)
def put_progress(body: ProgressIn, user: CurrentUser, session: DB):
    import json

    if len(json.dumps(body.data)) > MAX_PROGRESS_BYTES:
        raise HTTPException(413, "Progress is too large. Upload photos with /api/photos instead of embedding them.")
    row = session.get(Progress, user.id)
    if row and body.base_updated_at is not None and body.base_updated_at != row.updated_at.isoformat():
        raise HTTPException(409, "Progress changed on another device. Load the latest copy first.")
    row = row or Progress(user_id=user.id)
    row.data = body.data
    row.updated_at = utcnow()
    # Mirror the headline stats onto the user row.
    d = body.data
    comp = d.get("companion") or {}
    user.companion_kind = str(comp.get("kind", user.companion_kind))[:16]
    user.companion_name = str(comp.get("name", user.companion_name))[:16]
    user.has_pet = bool(d.get("hasPet", user.has_pet))
    for field, key in (("tokens", "tokens"), ("streak", "streak"), ("best_streak", "bestStreak")):
        if isinstance(d.get(key), int):
            setattr(user, field, d[key])
    session.add(row)
    session.add(user)
    session.commit()
    return ProgressOut(data=row.data, updated_at=row.updated_at.isoformat())


class PhotoOut(BaseModel):
    id: str
    url: str


@router.post("/photos", response_model=PhotoOut, status_code=201)
async def upload_photo(file: UploadFile, user: CurrentUser, session: DB):
    raw = await file.read(settings.MAX_UPLOAD_BYTES + 1)
    if len(raw) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Photo is too large (max 4 MB)")
    try:
        img = Image.open(io.BytesIO(raw))
        img.load()
    except (UnidentifiedImageError, OSError):
        raise HTTPException(415, "That isn't an image")
    # Re-encode: strips metadata such as GPS location and normalises the format.
    img = img.convert("RGB")
    img.thumbnail((1200, 1200))
    photo_id = secrets.token_urlsafe(12)
    settings.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    filename = f"{photo_id}.jpg"
    img.save(settings.UPLOAD_DIR / filename, "JPEG", quality=82)
    session.add(Photo(id=photo_id, user_id=user.id, filename=filename))
    session.commit()
    return PhotoOut(id=photo_id, url=f"/api/photos/{photo_id}")


@router.get("/photos/{photo_id}")
def get_photo(photo_id: str, user: CurrentUser, session: DB):
    # Only the owner can load a photo. (Friends are not on the server yet; when they are,
    # check the post's audience here.) A wrong owner gets 404 so ids can't be probed.
    row = session.get(Photo, photo_id)
    if not row or row.user_id != user.id:
        raise HTTPException(404, "Photo not found")
    return FileResponse(settings.UPLOAD_DIR / row.filename, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=86400"})
