"""Small bounded in-process TTL cache; thread-safe, no persistence, no cross-process sharing.

It exists to save cross-region round trips on hot reads. A value is only ever served inside its
TTL and after the caller has already authorized the request; it is never an authority by itself.
"""

import threading
import time
from collections import OrderedDict
from collections.abc import Callable, Hashable


class TTLCache[V]:
    def __init__(
        self,
        *,
        ttl_seconds: float,
        max_entries: int = 256,
        clock: Callable[[], float] = time.monotonic,
    ):
        if ttl_seconds <= 0 or max_entries < 1:
            raise ValueError("A positive TTL and entry bound are required")
        self.ttl, self.max_entries, self.clock = ttl_seconds, max_entries, clock
        self.lock = threading.Lock()
        self.items: OrderedDict[Hashable, tuple[float, V]] = OrderedDict()

    def get(self, key: Hashable) -> V | None:
        with self.lock:
            found = self.items.get(key)
            if found is None:
                return None
            if found[0] <= self.clock():
                del self.items[key]
                return None
            self.items.move_to_end(key)
            return found[1]

    def put(self, key: Hashable, value: V) -> None:
        with self.lock:
            self.items[key] = (self.clock() + self.ttl, value)
            self.items.move_to_end(key)
            while len(self.items) > self.max_entries:
                self.items.popitem(last=False)

    def discard(self, key: Hashable) -> None:
        with self.lock:
            self.items.pop(key, None)

    def discard_where(self, matches: Callable[[Hashable], bool]) -> int:
        with self.lock:
            doomed = [key for key in self.items if matches(key)]
            for key in doomed:
                del self.items[key]
            return len(doomed)

    def clear(self) -> None:
        with self.lock:
            self.items.clear()

    def __len__(self) -> int:
        with self.lock:
            return len(self.items)
