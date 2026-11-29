"""The committed ERD and data dictionary match a database migrated to head.

Compares structure (tables, columns, types, nullability, indexes, policies, triggers), not the
server's constraint text, which differs between PostgreSQL versions.
"""

import re
from pathlib import Path

import pytest

from scripts.generate_database_docs import (
    DOCUMENT,
    SCHEMA_FILE,
    check_coverage,
    introspect,
    short,
)
from services.testing.postgres_cluster import cluster, provision  # noqa: F401

MANUSCRIPT = Path(__file__).resolve().parents[3] / "docs/manuscript"


@pytest.fixture(scope="module")
def migrated(cluster):  # noqa: F811
    provisioned = provision(cluster)
    try:
        yield introspect(provisioned.engine("boot"))
    finally:
        for engine in provisioned.engines.values():
            engine.dispose()


def sections():
    """Data dictionary text per table, keyed by `schema.table`."""
    text = (MANUSCRIPT / DOCUMENT).read_text(encoding="utf-8")
    body = text.split("## 4. Data dictionary", 1)[1].split("## 5. JSON payloads", 1)[0]
    parts = re.split(r"^### 4\.\d+ `([a-z_.]+)`$", body, flags=re.MULTILINE)
    return dict(zip(parts[1::2], parts[2::2], strict=True))


def test_every_table_and_column_has_a_description(migrated):
    catalog, _head = migrated
    check_coverage(catalog)


def test_committed_dictionary_matches_the_migrated_columns(migrated):
    catalog, head = migrated
    documented = sections()
    assert set(documented) == {table["name"] for table in catalog["tables"]}
    for name, text in documented.items():
        rows = re.findall(r"^\| `(\w+)` \| ([^|]+?) \| (Yes|No) \|", text, flags=re.MULTILINE)
        assert rows == [
            (c["name"], c["type"], "Yes" if c["required"] else "No")
            for c in catalog["columns"]
            if c["table"] == name
        ], name
    assert f"`{head}`" in (MANUSCRIPT / DOCUMENT).read_text(encoding="utf-8")


@pytest.mark.parametrize("kind", ["indexes", "policies", "triggers"])
def test_committed_dictionary_names_every_index_policy_and_trigger(migrated, kind):
    catalog, _head = migrated
    documented = sections()
    for row in catalog[kind]:
        assert row["name"] in documented[row["table"]], f"{kind}: {row['table']}.{row['name']}"


def test_every_tenant_table_is_documented_with_forced_row_security(migrated):
    catalog, _head = migrated
    assert all(table["rls"] and table["forced"] for table in catalog["tables"])
    assert all("**enabled and forced**" in text for text in sections().values())


def test_diagrams_and_schema_file_cover_every_table(migrated):
    catalog, _head = migrated
    document = (MANUSCRIPT / DOCUMENT).read_text(encoding="utf-8")
    schema = (MANUSCRIPT / SCHEMA_FILE).read_text(encoding="utf-8")
    for table in catalog["tables"]:
        assert f"    {short(table['name'])} {{" in document, table["name"]
        assert f"CREATE TABLE {table['name']} (" in schema, table["name"]
    assert "PASSWORD" not in schema
    with_foreign_keys = [c for c in catalog["constraints"] if c["kind"] == "f"]
    assert document.count(" : \"") >= len(with_foreign_keys)
