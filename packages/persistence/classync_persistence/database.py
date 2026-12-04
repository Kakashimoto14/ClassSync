"""PostgreSQL transaction boundary; no implicit URL, identity or data fallback."""

import time
from collections.abc import Iterator, Mapping
from contextlib import contextmanager

from sqlalchemy import Connection, Engine, create_engine, event
from sqlalchemy.engine import URL
from sqlalchemy.exc import DisconnectionError

# A connection used this recently is trusted without a check. A ping is a full round trip, and
# against a database in another region that cost as much as the query it protected.
IDLE_PING_SECONDS = 15.0
# Managed PostgreSQL closes idle connections; retire pooled ones before that happens.
POOL_RECYCLE_SECONDS = 240


def postgres_engine(
    url: URL, *, connect_args: Mapping | None = None, pool_timeout: float = 30,
    pool_size: int = 5, max_overflow: int = 10,
) -> Engine:
    if url.drivername != "postgresql+psycopg":
        raise ValueError("The shared persistence boundary requires PostgreSQL with Psycopg")
    engine = create_engine(
        url,
        connect_args=dict(connect_args or {}),
        echo=False,
        hide_parameters=True,
        pool_pre_ping=False,
        pool_recycle=POOL_RECYCLE_SECONDS,
        pool_reset_on_return="rollback",
        pool_timeout=pool_timeout,
        pool_size=pool_size,
        max_overflow=max_overflow,
    )
    _ping_idle_connections(engine)
    return engine


def _ping_idle_connections(engine: Engine) -> None:
    """Replace `pool_pre_ping`: only a connection idle for a while is tested before use."""

    @event.listens_for(engine, "checkin")
    def _remember(dbapi_connection, record):
        record.info["last_used"] = time.monotonic()

    @event.listens_for(engine, "checkout")
    def _ping_if_idle(dbapi_connection, record, proxy):
        last = record.info.get("last_used")
        if last is None or time.monotonic() - last < IDLE_PING_SECONDS:
            return
        try:
            cursor = dbapi_connection.cursor()
            try:
                cursor.execute("SELECT 1")
            finally:
                cursor.close()
            # Leave no transaction open: the pool hands the connection out clean.
            dbapi_connection.rollback()
        except Exception as error:
            raise DisconnectionError("The pooled connection is no longer usable") from error


@contextmanager
def transaction(engine: Engine) -> Iterator[Connection]:
    """Commit once on success, roll back on every exception, release the connection."""
    with engine.begin() as connection:
        yield connection
