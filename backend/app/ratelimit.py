"""A small in-memory rate limit per client, for endpoints that cost money or CPU.

It is per server process, so it resets on restart; it stops casual abuse, not a determined attacker.
"""
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request

_hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)


def client_key(request: Request) -> str:
    # Behind the Cloudflare worker the real client is in CF-Connecting-IP (Cloudflare sets it).
    ip = request.headers.get("cf-connecting-ip") or (request.client.host if request.client else "unknown")
    return ip


def rate_limit(name: str, per_minute: int):
    def check(request: Request) -> None:
        now = time.monotonic()
        q = _hits[(name, client_key(request))]
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= per_minute:
            raise HTTPException(429, "Too many requests. Try again in a minute.", headers={"Retry-After": "60"})
        q.append(now)
        if len(_hits) > 10_000:  # forget idle clients so memory stays bounded
            for k in [k for k, v in _hits.items() if not v or now - v[-1] > 60]:
                del _hits[k]

    return check


def reset() -> None:
    _hits.clear()
