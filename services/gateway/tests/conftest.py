import pytest

from services.gateway.app import main


@pytest.fixture(autouse=True)
def fresh_gateway_read_cache(monkeypatch):
    """No test may be answered by another test's cached read."""
    monkeypatch.setattr(main, "read_cache", main.GatewayReadCache())
