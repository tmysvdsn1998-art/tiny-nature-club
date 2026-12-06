import io
import os

import pytest
from PIL import Image


def jpeg(color=(90, 160, 220), size=(64, 64)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, "JPEG")
    return buf.getvalue()


def test_health_and_config(client):
    assert client.get("/api/health").json() == {"ok": True}
    cfg = client.get("/api/config").json()
    assert cfg["maps"] == "demo"


def test_signup_login_me_logout(client):
    r = client.post("/api/auth/signup", json={"username": "Maya_C", "password": "longenough1", "display_name": "Maya"})
    assert r.status_code == 201
    assert r.json()["user"]["username"] == "maya_c"  # stored lowercase
    assert client.post("/api/auth/signup", json={"username": "maya_c", "password": "longenough1"}).status_code == 409
    assert client.post("/api/auth/login", json={"username": "maya_c", "password": "wrong-password"}).status_code == 401
    token = client.post("/api/auth/login", json={"username": "MAYA_C", "password": "longenough1"}).json()["token"]
    h = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/auth/me", headers=h).json()["display_name"] == "Maya"
    assert client.post("/api/auth/logout", headers=h).status_code == 204
    assert client.get("/api/auth/me", headers=h).status_code == 401


def test_rejects_bad_signup(client):
    assert client.post("/api/auth/signup", json={"username": "ab", "password": "longenough1"}).status_code == 422
    assert client.post("/api/auth/signup", json={"username": "fine_name", "password": "short"}).status_code == 422
    assert client.post("/api/auth/signup", json={"username": "no spaces!", "password": "longenough1"}).status_code == 422


def test_password_not_stored_in_plain_text(client):
    from sqlmodel import Session, select

    from app.db import User, engine

    client.post("/api/auth/signup", json={"username": "secretive", "password": "plaintext-pw-1"})
    with Session(engine) as s:
        u = s.exec(select(User).where(User.username == "secretive")).one()
    assert "plaintext-pw-1" not in u.password_hash and u.password_hash.startswith("scrypt$")


def test_progress_roundtrip_mirrors_stats(client, auth):
    h, _ = auth
    assert client.get("/api/progress", headers=h).json()["data"] is None
    data = {"version": 1, "tokens": 70, "streak": 3, "bestStreak": 5, "hasPet": False, "companion": {"kind": "hedgehog", "name": "Bramble"}, "posts": []}
    assert client.put("/api/progress", json={"data": data}, headers=h).status_code == 200
    assert client.get("/api/progress", headers=h).json()["data"]["companion"]["name"] == "Bramble"
    me = client.get("/api/auth/me", headers=h).json()
    assert (me["tokens"], me["streak"], me["companion_kind"]) == (70, 3, "hedgehog")


def test_progress_requires_login(client):
    assert client.get("/api/progress").status_code == 401
    assert client.put("/api/progress", json={"data": {}}).status_code == 401


def test_photo_upload_strips_and_serves(client, auth):
    h, _ = auth
    r = client.post("/api/photos", files={"file": ("p.jpg", jpeg(size=(2000, 1500)), "image/jpeg")}, headers=h)
    assert r.status_code == 201, r.text
    img = Image.open(io.BytesIO(client.get(r.json()["url"], headers=h).content))
    assert max(img.size) <= 1200
    assert client.post("/api/photos", files={"file": ("x.txt", b"not an image", "text/plain")}, headers=h).status_code == 415


def test_nearby_demo_respects_walking_limits(client):
    r = client.get("/api/places/nearby", params={"lat": 51.5007, "lng": -0.1246, "max_m": 1500, "max_min": 15, "seed": 7})
    body = r.json()
    assert r.status_code == 200 and body["mode"] == "demo"
    assert body["radius_m"] <= 1500
    for p in [body["place"], *body["alternatives"]]:
        assert p["walk_min"] <= 15 and p["distance_m"] <= 1500
        assert "travelmode=walking" in p["directions_url"]
        assert p["targets"]


def test_static_map_needs_key(client):
    assert client.get("/api/maps/static", params={"lat": 51.5, "lng": -0.12}).status_code == 404


def test_walk_maths():
    from app.places import haversine_m, search_radius, walk_minutes

    assert 440 < haversine_m(51.5007, -0.1246, 51.5033, -0.1196) < 460  # ~289 m north, ~346 m east
    assert walk_minutes(800) == 13
    assert search_radius(5000, 10) == pytest.approx(615.38, rel=1e-3)


def test_classify_demo_mode(client):
    r = client.post("/api/classify", files={"file": ("p.jpg", jpeg(), "image/jpeg")}, data={"prompt": "Capture today's sky.", "category": "sky"})
    assert r.status_code == 200 and r.json()["mode"] == "demo"


@pytest.mark.skipif(os.environ.get("RUN_MODEL_TESTS") != "1", reason="set RUN_MODEL_TESTS=1 to load MobileCLIP2")
def test_classify_with_model(client):
    from app.classify import clip

    clip.load()
    assert clip.state == "ready"
    sky = jpeg((120, 180, 235), (256, 256))
    r = client.post("/api/classify", files={"file": ("s.jpg", sky, "image/jpeg")}, data={"prompt": "Capture today's sky.", "category": "sky", "targets": ["a photo of the sky", "a photo of a clear blue sky"]}).json()
    assert r["mode"] == "model" and 0 <= r["score"] <= 1


def test_photo_only_visible_to_owner(client, auth):
    h, _ = auth
    url = client.post("/api/photos", files={"file": ("p.jpg", jpeg(), "image/jpeg")}, headers=h).json()["url"]
    assert client.get(url).status_code == 401
    other = client.post("/api/auth/signup", json={"username": "someone_else", "password": "longenough1"}).json()["token"]
    assert client.get(url, headers={"Authorization": f"Bearer {other}"}).status_code == 404
    assert client.get(url, headers=h).status_code == 200


def test_progress_refuses_stale_overwrite(client, auth):
    h, _ = auth
    first = client.put("/api/progress", json={"data": {"version": 1, "n": 1}}, headers=h).json()["updated_at"]
    second = client.put("/api/progress", json={"data": {"version": 1, "n": 2}, "base_updated_at": first}, headers=h)
    assert second.status_code == 200
    # A device still holding the first version must not overwrite the second.
    stale = client.put("/api/progress", json={"data": {"version": 1, "n": 0}, "base_updated_at": first}, headers=h)
    assert stale.status_code == 409
    assert client.get("/api/progress", headers=h).json()["data"]["n"] == 2


def test_paid_endpoints_are_rate_limited(client):
    from app import ratelimit

    ratelimit.reset()
    params = {"lat": 51.5, "lng": -0.12, "max_m": 1000, "max_min": 15}
    codes = [client.get("/api/places/nearby", params=params).status_code for _ in range(21)]
    assert codes[:20] == [200] * 20 and codes[20] == 429
    ratelimit.reset()
