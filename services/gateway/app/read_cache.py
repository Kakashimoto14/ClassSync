"""Short-lived in-process cache for authorized GET reads that pass through the Gateway.

The Gateway has already verified the caller (token, current membership, role) before it asks
this cache, and a hit is only ever returned to the same tenant, user and selected role that
produced it. Any mutating request through the Gateway drops the whole tenant at once, and an
answer computed while a mutation was in flight is never stored. A change made outside the
Gateway (for example a maintenance script) shows up when the TTL runs out.
"""

import re
import threading
from dataclasses import dataclass

from classync_persistence.ttl_cache import TTLCache

READ_TTL_SECONDS = 20.0
MAX_ENTRIES = 160
MAX_ENTRY_BYTES = 1_500_000

_ID = r"[A-Za-z0-9._:-]{1,80}"
# Only reads whose answer follows from data a Gateway mutation would also change. Audit and
# history trails, live event streams and every write stay uncached.
CACHEABLE_READS = re.compile(
    "|".join(
        [
            r"academic/periods",
            rf"academic/periods/{_ID}",
            rf"academic/periods/{_ID}/roster",
            r"academic/curriculum-catalog",
            r"scheduling/drafts",
            rf"scheduling/drafts/{_ID}",
            r"scheduling/academic/drafts",
            rf"scheduling/academic/drafts/{_ID}",
            rf"scheduling/academic/{_ID}/readiness",
            r"timetables/periods",
            rf"timetables/calendar/{_ID}",
            rf"timetables/rooms/{_ID}",
            rf"timetables/rooms/{_ID}/slot",
            r"timetables/availability",
            rf"timetables/reports/{_ID}",
            r"timetables/restrictions",
        ]
    ).join(("^/api/v1/(?:", ")$"))
)


@dataclass(frozen=True)
class CachedRead:
    status: int
    payload: object


class GatewayReadCache:
    def __init__(self, *, ttl_seconds: float = READ_TTL_SECONDS, clock=None):
        options = {"clock": clock} if clock else {}
        self.entries: TTLCache[CachedRead] = TTLCache(
            ttl_seconds=ttl_seconds, max_entries=MAX_ENTRIES, **options
        )
        self.lock = threading.Lock()
        self.generations: dict[str, int] = {}

    @staticmethod
    def cacheable(method: str, path: str) -> bool:
        return method == "GET" and CACHEABLE_READS.fullmatch(path) is not None

    @staticmethod
    def key(tenant: str, uid: str, role: str, path: str, query: str) -> tuple:
        # The query string is sorted so reordered parameters share one entry.
        parts = tuple(sorted(query.split("&"))) if query else ()
        return (tenant, uid, role, path, parts)

    def generation(self, tenant: str) -> int:
        with self.lock:
            return self.generations.get(tenant, 0)

    def get(self, key: tuple) -> CachedRead | None:
        return self.entries.get(key)

    def put(self, key: tuple, generation: int, value: CachedRead, size: int) -> bool:
        """Store only an answer no mutation overlapped; return whether it was stored."""
        if size > MAX_ENTRY_BYTES:
            return False
        with self.lock:
            if self.generations.get(key[0], 0) != generation:
                return False
            self.entries.put(key, value)
        return True

    def invalidate(self, tenant: str) -> None:
        with self.lock:
            self.generations[tenant] = self.generations.get(tenant, 0) + 1
            self.entries.discard_where(lambda key: key[0] == tenant)
