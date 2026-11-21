"""In-process sliding-window rate limiter.

Adequate for a single API instance. A multi-instance deployment must swap this for a shared store
(e.g. Redis) — documented in docs/SECURITY.md.
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, status


class RateLimiter:
    def __init__(self, enabled: bool = True) -> None:
        self.enabled = enabled
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def _window(self, bucket: str, key: str, window: float, now: float) -> deque[float]:
        hits = self._hits[(bucket, key)]
        while hits and hits[0] <= now - window:
            hits.popleft()
        return hits

    def check(self, bucket: str, key: str, limit: int, window: float) -> None:
        """Raise 429 if the bucket is already full, without recording a hit."""
        if not self.enabled:
            return
        now = time.monotonic()
        with self._lock:
            hits = self._window(bucket, key, window, now)
            if len(hits) >= limit:
                self._raise(hits, window, now)

    def hit(self, bucket: str, key: str, limit: int, window: float) -> None:
        """Record a hit, raising 429 if the limit is exceeded."""
        if not self.enabled:
            return
        now = time.monotonic()
        with self._lock:
            hits = self._window(bucket, key, window, now)
            if len(hits) >= limit:
                self._raise(hits, window, now)
            hits.append(now)

    def record(self, bucket: str, key: str) -> None:
        if not self.enabled:
            return
        with self._lock:
            self._hits[(bucket, key)].append(time.monotonic())

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()

    @staticmethod
    def _raise(hits: deque[float], window: float, now: float) -> None:
        retry_after = max(1, int(hits[0] + window - now) + 1)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many attempts. Please wait and try again.",
            headers={"Retry-After": str(retry_after)},
        )
