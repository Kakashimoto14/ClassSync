# ruff: noqa: E501 -- Markdown table rows in the templates cannot wrap.
"""Generate the ERD, PostgreSQL schema and data dictionary from the real Alembic migrations.

A new throwaway loopback PostgreSQL cluster is created, migrated to head, introspected and
removed. No configured or hosted database is ever contacted.

Usage (repository root):
    python scripts/generate_database_docs.py [--output docs/manuscript]
"""

import argparse
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
for entry in (ROOT, ROOT / "packages/api-contracts", ROOT / "packages/persistence"):
    sys.path.insert(0, str(entry))

from classync_contracts.academic import (  # noqa: E402
    AcademicConstraints,
    AcademicFaculty,
    AcademicOffering,
    AcademicProgram,
    AcademicResource,
    AcademicSection,
    AcademicSubject,
)
from classync_persistence.database import transaction  # noqa: E402

from scripts import database_descriptions as described  # noqa: E402
from services.testing.postgres_cluster import (  # noqa: E402
    execute,
    provision,
    server_binaries,
    throwaway_cluster,
)

DOCUMENT = "DATABASE_ERD_AND_DICTIONARY.md"
SCHEMA_FILE = "postgresql_schema.sql"
IN_SCHEMAS = "('classsync_identity','classsync_academic','classsync_scheduling')"
KINDS = {
    "programs": AcademicProgram,
    "subjects": AcademicSubject,
    "sections": AcademicSection,
    "faculty": AcademicFaculty,
    "resources": AcademicResource,
    "offerings": AcademicOffering,
    "constraints": AcademicConstraints,
}

QUERIES = {
    "tables": f"""
        SELECT n.nspname || '.' || c.relname AS name, c.relrowsecurity AS rls,
               c.relforcerowsecurity AS forced
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname IN {IN_SCHEMAS} AND c.relkind IN ('r','p') ORDER BY 1""",
    "columns": f"""
        SELECT n.nspname || '.' || c.relname AS table, a.attname AS name,
               format_type(a.atttypid,a.atttypmod) AS type, a.attnotnull AS required,
               a.attidentity <> '' AS identity, pg_get_expr(d.adbin,d.adrelid) AS default
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
        LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
        WHERE n.nspname IN {IN_SCHEMAS} AND c.relkind IN ('r','p')
        ORDER BY 1, a.attnum""",
    # PostgreSQL 18 also lists NOT NULL as constraints; the column table already shows that.
    "constraints": f"""
        SELECT n.nspname || '.' || c.relname AS table, k.conname AS name, k.contype AS kind,
               pg_get_constraintdef(k.oid) AS definition,
               (SELECT array_agg(a.attname ORDER BY u.ord)
                  FROM unnest(k.conkey) WITH ORDINALITY u(num,ord)
                  JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=u.num) AS columns,
               fn.nspname || '.' || f.relname AS target
        FROM pg_constraint k
        JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
        LEFT JOIN pg_class f ON f.oid=k.confrelid
        LEFT JOIN pg_namespace fn ON fn.oid=f.relnamespace
        WHERE n.nspname IN {IN_SCHEMAS} AND k.contype IN ('p','u','f','c')
        ORDER BY 1, k.contype, k.conname""",
    "indexes": f"""
        SELECT schemaname || '.' || tablename AS table, indexname AS name, indexdef AS definition
        FROM pg_indexes WHERE schemaname IN {IN_SCHEMAS} ORDER BY 1, 2""",
    "policies": f"""
        SELECT schemaname || '.' || tablename AS table, policyname AS name, cmd AS command
        FROM pg_policies WHERE schemaname IN {IN_SCHEMAS} ORDER BY 1, 2""",
    "triggers": f"""
        SELECT n.nspname || '.' || c.relname AS table, t.tgname AS name,
               fn.nspname || '.' || p.proname AS function
        FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
        JOIN pg_namespace n ON n.oid=c.relnamespace
        JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace fn ON fn.oid=p.pronamespace
        WHERE n.nspname IN {IN_SCHEMAS} AND NOT t.tgisinternal ORDER BY 1, 2""",
    "functions": f"""
        SELECT n.nspname || '.' || p.proname AS name, p.prosecdef AS definer,
               EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,
                   acldefault('f',p.proowner))) x
                   WHERE x.grantee=0 AND x.privilege_type='EXECUTE') AS public_execute
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname IN {IN_SCHEMAS} ORDER BY 1""",
}


def cell(value):
    return str(value).replace("\n", " ").replace("|", "\\|")


def table_rows(headers, rows):
    lines = ["| " + " | ".join(headers) + " |", "| " + " | ".join("---" for _ in headers) + " |"]
    lines += ["| " + " | ".join(cell(value) for value in row) + " |" for row in rows]
    return lines


def short(name):
    return name.split(".", 1)[1]


def describe(table, column):
    return described.COLUMNS.get(f"{table}.{column}") or described.COMMON.get(column)


def check_coverage(catalog):
    tables = {row["name"] for row in catalog["tables"]}
    columns = {f"{row['table']}.{row['name']}" for row in catalog["columns"]}
    problems = [f"table without description: {t}" for t in sorted(tables - set(described.TABLES))]
    problems += [f"description for missing table: {t}" for t in sorted(set(described.TABLES) - tables)]
    problems += [
        f"column without description: {row['table']}.{row['name']}"
        for row in catalog["columns"]
        if not describe(row["table"], row["name"])
    ]
    stale = (set(described.COLUMNS) | described.TRIGGER_SET) - columns
    problems += [f"description for missing column: {c}" for c in sorted(stale)]
    if problems:
        raise SystemExit("Data dictionary is out of date:\n  " + "\n  ".join(problems))


def keys(catalog, table, kind):
    return [
        set(row["columns"])
        for row in catalog["constraints"]
        if row["table"] == table and row["kind"] == kind
    ]


def relationships(catalog):
    required = {(c["table"], c["name"]): c["required"] for c in catalog["columns"]}
    lines = []
    for row in catalog["constraints"]:
        if row["kind"] != "f":
            continue
        child, columns = row["table"], set(row["columns"])
        parent_end = "||" if all(required[(child, c)] for c in columns) else "|o"
        unique = keys(catalog, child, "p") + keys(catalog, child, "u")
        child_end = "o|" if any(key <= columns for key in unique) else "o{"
        label = ", ".join(row["columns"])
        lines.append(
            f'    {short(row["target"])} {parent_end}--{child_end} {short(child)} : "{label}"'
        )
    return sorted(set(lines))


def mermaid_type(value):
    return {"timestamp with time zone": "timestamptz"}.get(value, value.replace("[]", "_array"))


def entity(catalog, table):
    primary = set().union(*keys(catalog, table, "p") or [set()])
    foreign = set().union(*keys(catalog, table, "f") or [set()])
    lines = [f"    {short(table)} {{"]
    for column in catalog["columns"]:
        if column["table"] != table:
            continue
        marks = [m for m, member in (("PK", primary), ("FK", foreign)) if column["name"] in member]
        suffix = " " + ", ".join(marks) if marks else ""
        lines.append(f"        {mermaid_type(column['type'])} {column['name']}{suffix}")
    lines.append("    }")
    return lines


def diagrams(catalog):
    lines = ["### 3.1 Overview: all enforced relationships", "", "```mermaid", "erDiagram"]
    lines += relationships(catalog) + ["```", ""]
    for number, schema in enumerate(described.SCHEMAS, start=2):
        names = [t["name"] for t in catalog["tables"] if t["name"].startswith(schema + ".")]
        lines += [f"### 3.{number} Entities in `{schema}`", "", "```mermaid", "erDiagram"]
        local = {short(name) for name in names}
        lines += [
            line
            for line in relationships(catalog)
            if line.split()[0] in local and line.split()[2] in local
        ]
        for name in names:
            lines += entity(catalog, name)
        lines += ["```", ""]
    return lines


def source_of(table, column):
    name = f"{table}.{column['name']}"
    if table in described.SYSTEM_TABLES or name in described.TRIGGER_SET:
        return "System (trigger)"
    if column["identity"]:
        return "System (identity)"
    if column["default"] is not None:
        return f"Default `{column['default']}`"
    return "Application"


def dictionary(catalog):
    lines, number = [], 0
    for table in catalog["tables"]:
        number += 1
        name = table["name"]
        security = "enabled and forced" if table["rls"] and table["forced"] else "NOT forced"
        lines += [f"### 4.{number} `{name}`", "", described.TABLES[name], ""]
        lines += [f"Row-level security: **{security}**.", ""]
        lines += table_rows(
            ["Column", "Type", "Required", "Value from", "Description"],
            [
                [
                    f"`{c['name']}`",
                    c["type"],
                    "Yes" if c["required"] else "No",
                    source_of(name, c),
                    describe(name, c["name"]),
                ]
                for c in catalog["columns"]
                if c["table"] == name
            ],
        )
        constraints = [c for c in catalog["constraints"] if c["table"] == name]
        lines += ["", "Constraints:", ""]
        lines += [f"- `{c['name']}`: `{' '.join(c['definition'].split())}`" for c in constraints]
        own = [i for i in catalog["indexes"] if i["table"] == name]
        lines += ["", "Indexes:", ""]
        lines += [f"- `{i['definition']}`" for i in own]
        policies = [p for p in catalog["policies"] if p["table"] == name]
        if policies:
            lines += ["", "Row-level security policies:", ""]
            lines += [f"- `{p['name']}` ({p['command']})" for p in policies]
        triggers = [t for t in catalog["triggers"] if t["table"] == name]
        if triggers:
            lines += ["", "Triggers:", ""]
            lines += [f"- `{t['name']}` runs `{t['function']}`" for t in triggers]
        lines.append("")
    return lines


def payload_models():
    lines = []
    for number, (kind, model) in enumerate(KINDS.items(), start=1):
        schema = model.model_json_schema()
        required = set(schema.get("required", []))
        lines += [f"### 5.{number} `records.kind = '{kind}'`", ""]
        rows = []
        for field, spec in schema["properties"].items():
            options = spec.get("anyOf", [spec])
            types = []
            for option in options:
                if "$ref" in option:
                    types.append(option["$ref"].rsplit("/", 1)[-1])
                elif option.get("type") == "array":
                    items = option.get("items", {})
                    inner = items.get("$ref", "").rsplit("/", 1)[-1] or items.get("type", "value")
                    types.append(f"array of {inner}")
                elif "const" in option:
                    types.append(f"constant `{option['const']}`")
                elif "enum" in option:
                    types.append("one of " + ", ".join(map(str, option["enum"])))
                else:
                    types.append(option.get("type", "value"))
            limits = [
                f"{key} {option[key]}"
                for option in options
                for key in ("minLength", "maxLength", "minimum", "maximum", "exclusiveMinimum",
                            "multipleOf", "pattern", "maxItems")
                if key in option
            ]
            rows.append([
                f"`{field}`",
                " or ".join(dict.fromkeys(types)),
                "Yes" if field in required else "No",
                "; ".join(limits) or "-",
            ])
        lines += table_rows(["Field", "Type", "Required", "Validation"], rows) + [""]
    return lines


HEADER = """# ClassSync database documentation

Chapter 3.3 and Appendix D. **Generated by `python scripts/generate_database_docs.py` from the
Alembic migrations in `packages/persistence/classync_persistence/migrations`. Do not edit by
hand.** The structure below was read from a new local PostgreSQL cluster migrated to
`{head}`. It is not a reading of the hosted Neon database.

## 1. Architectural note: Neon PostgreSQL and Firebase Authentication

The CdM guide describes Firebase Firestore as the example cloud database. ClassSync uses a
different cloud stack, approved by the project owner (decision D8 in
`docs/autonomy/APPROVALS.md`):

| Concern | Service | Role in ClassSync |
| --- | --- | --- |
| Identity | Firebase Authentication | Proves who is signing in. It grants no role. |
| Authoritative data | Neon (managed PostgreSQL) | Memberships, academic records, drafts, publications, requests and audit history. |
| Authorization | FastAPI services and PostgreSQL row-level security | Check the verified token against current membership on every request. |

Reasons for a relational database in this project:

- A timetable is relational: sections, subjects, faculty, rooms and versions refer to each other,
  and foreign keys reject dangling references.
- Publication must be atomic and revision-checked: one transaction writes the version and moves
  the head, guarded by unique keys and triggers.
- Row-level security repeats tenant and role isolation inside the database.
- Audit history is append-only by trigger.

**Faculty approval needed.** The guide's checklist asks for Firestore Console evidence. Present
Neon Console evidence instead and obtain the instructor's written approval, as the guide's
reminders require when a listed item does not apply. An optional, disabled-by-default Firestore
demonstration exists (`/api/v1/coursework/preferences`, `COURSE_CLOUD_ENABLED=false`); it never
holds institutional records and has not been verified against a live project.

`[CAPTURE LIVE EVIDENCE]` Neon Console:

1. Sign in to the Neon console and open the ClassSync project and its production branch.
2. Open **Tables**, select the schema `classsync_scheduling`, and capture the table list.
3. Open **SQL Editor** and run the read-only query below; capture the query and its result.
4. Crop or blur host names, connection strings, e-mail addresses and UIDs before using the image.

```sql
SELECT table_schema, table_name
FROM information_schema.tables
WHERE table_schema LIKE 'classsync_%'
ORDER BY 1, 2;
```

`services/academic/migrations` and `services/scheduling/migrations` contain SQLite files used only
by the local development sandbox. They are not part of the cloud data model.

## 2. Database implementation (3.3.4)

- **Setup.** Migrations run only through `classync_persistence.schema.migrate` with an explicit
  connection and a non-superuser owner. Services never migrate at startup.
- **Access.** Gateway, Academic and Scheduling each use their own connection URL with verified TLS.
  Each transaction sets `classsync.tenant_id`, `classsync.uid` and related settings that the
  row-level security policies read.
- **CRUD.** Academic records, roster students and announcements support create, read and update;
  deletion is limited to academic records and roster students. Publications, drafts and audit rows
  are immutable by design.
- **Integrity.** Primary, unique and foreign keys, CHECK constraints, payload checksums, revision
  guards and append-only triggers, listed per table below.
- **Runtime privileges.** Table grants for the hosted runtime role are applied by the owner outside
  the migrations (only migrations 0030 and 0031 grant to `classsync_app`). See
  `docs/defense/RUNBOOK.md`; capture the live grants before claiming them.
- **Backups.** Take a Neon branch or restore point before migrating. Hosted backup and retention
  settings have not been verified.

The full DDL is in [`postgresql_schema.sql`](postgresql_schema.sql) (3.3.2).
"""

FOOTER = """## 7. Logical references not enforced by a foreign key

State these plainly in the manuscript; the application validates them, the database does not.

- Identifiers inside JSON payloads (room, teacher, section and subject ids in drafts and
  publications). `record_references` enforces references between current academic records only.
- `classroom_requests.period_id`, `proposed_room_id` and `occurrence_id`.
- `facility_issue_reports.room_id`, `occurrence_id` and `linked_restriction_id` (the last is
  checked by `transition_facility_issue`).
- `administrator_activity.entity_ref`, which is a one-way hash.

## 8. Sample anonymized records

**Illustrative synthetic values written for this document, not rows read from any database.**

| Table | Example |
| --- | --- |
| `classsync_identity.tenants` | `id=demo-tenant`, `firebase_project_id=demo-project` |
| `classsync_identity.memberships` | `uid=demo-uid-001`, `roles={{teacher}}`, `faculty_id=FAC-001`, `state=active`, `revision=1` |
| `classsync_academic.records` | `kind=programs`, `id=demo-program`, `revision=1`, payload and matching SHA-256 checksum |
| `classsync_scheduling.publication_heads` | `dataset=synthetic`, `period_id=demo-period`, `revision=2` |

`[CAPTURE LIVE EVIDENCE]` For real sample rows, use only the owner-authorized synthetic dataset.
In the Neon SQL Editor, select non-identifying columns, for example:

```sql
SELECT left(id, 8) AS id, title, revision, data_mode
FROM classsync_academic.period_metadata
ORDER BY created_at DESC LIMIT 5;
```

Row-level security hides rows from sessions without the tenant context, so an empty result from a
restricted role is expected; do not disable row-level security to take a screenshot.
"""


def document(catalog, head):
    count = len(catalog["tables"])
    forced = sum(1 for t in catalog["tables"] if t["rls"] and t["forced"])
    lines = HEADER.format(head=head).splitlines()
    lines += [
        "",
        "## Summary",
        "",
        f"{len(described.SCHEMAS)} schemas, {count} tables, {len(catalog['columns'])} columns, "
        f"{len(catalog['indexes'])} indexes, {len(catalog['policies'])} row-level security "
        f"policies and {len(catalog['triggers'])} triggers. "
        f"{forced} of {count} tables have forced row-level security.",
        "",
    ]
    lines += table_rows(["Schema", "Purpose"], [[f"`{k}`", v] for k, v in described.SCHEMAS.items()])
    lines += ["", "## 3. Entity relationship diagrams (3.3.1)", ""] + diagrams(catalog)
    lines += ["## 4. Data dictionary (3.3.3)", ""] + dictionary(catalog)
    lines += [
        "## 5. JSON payloads of academic records",
        "",
        "`classsync_academic.records.payload` is validated by these Pydantic models before it is "
        "written. Drafts and publications hold the solver input, result and calendar as JSON.",
        "",
    ]
    lines += payload_models()
    lines += [
        "## 6. Database functions",
        "",
        "`SECURITY DEFINER` functions run with the owner's rights. Those executable by `PUBLIC` "
        "re-check the caller's current membership inside the function.",
        "",
    ]
    lines += table_rows(
        ["Function", "Security definer", "Executable by PUBLIC"],
        [
            [f"`{f['name']}`", "Yes" if f["definer"] else "No",
             "Yes" if f["public_execute"] else "No"]
            for f in catalog["functions"]
        ],
    )
    lines += [""] + FOOTER.replace("{{", "{").replace("}}", "}").splitlines()
    return "\n".join(lines).rstrip() + "\n"


def schema_dump(binaries, server):
    pg_dump = Path(binaries["pg_ctl"]).with_name("pg_dump" + Path(binaries["pg_ctl"]).suffix)
    environment = {k: v for k, v in os.environ.items() if not k.upper().startswith("PG")}
    environment["PGPASSWORD"] = server.password
    result = subprocess.run(
        [str(pg_dump), "-h", "127.0.0.1", "-p", str(server.port), "-U", "boot", "-d", "postgres",
         "--schema-only", "--no-owner", "--no-privileges", "--encoding=UTF8"]
        + [f"--schema={name}" for name in described.SCHEMAS],
        env=environment, stdin=subprocess.DEVNULL, capture_output=True, text=True,
        encoding="utf-8", timeout=120, check=True,
    )
    # Drop version banners and the random psql \restrict token so the file is reproducible.
    kept = [
        line.rstrip()
        for line in result.stdout.splitlines()
        if not line.startswith(("-- Dumped", "\\restrict", "\\unrestrict"))
    ]
    text = "\n".join(kept)
    while "\n\n\n" in text:
        text = text.replace("\n\n\n", "\n\n")
    notice = (
        "-- ClassSync PostgreSQL schema, generated by scripts/generate_database_docs.py from a\n"
        "-- throwaway database migrated with the repository's Alembic revisions. Documentation\n"
        "-- only: owners and grants are omitted. Apply changes through Alembic, not this file.\n\n"
    )
    return notice + text.strip() + "\n"


def introspect(engine):
    with transaction(engine) as db:
        catalog = {
            name: [dict(row) for row in execute(db, query).mappings()]
            for name, query in QUERIES.items()
        }
        head = execute(db, "SELECT version_num FROM public.alembic_version").scalar_one()
    return catalog, head


def generate(output: Path):
    binaries = server_binaries()
    if binaries is None:
        raise SystemExit("PostgreSQL server binaries are required (set CLASSSYNC_TEST_PG_BIN)")
    with tempfile.TemporaryDirectory(prefix="classsync-docs-", ignore_cleanup_errors=True) as tmp:
        with throwaway_cluster(Path(tmp), binaries) as server:
            database = provision(server)
            try:
                catalog, head = introspect(database.engine("boot"))
                check_coverage(catalog)
                schema = schema_dump(binaries, server)
            finally:
                for engine in database.engines.values():
                    engine.dispose()
    output.mkdir(parents=True, exist_ok=True)
    (output / DOCUMENT).write_text(document(catalog, head), encoding="utf-8", newline="\n")
    (output / SCHEMA_FILE).write_text(schema, encoding="utf-8", newline="\n")
    return catalog, head


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "docs/manuscript")
    options = parser.parse_args(argv)
    catalog, head = generate(options.output)
    print(f"{len(catalog['tables'])} tables documented at revision {head} in {options.output}")


if __name__ == "__main__":
    main()
