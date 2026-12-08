"""Atomic immutable publication versions and a durable, ordered event log.

Uses the draft database's transaction boundary. Publication never mutates a saved draft.
"""

import json
from uuid import uuid4

from .draft_repository import DraftError, digest, encode, now
from .publication_rules import PublicationRules, overlap

SCHEMA = [
    """CREATE TABLE IF NOT EXISTS publication_heads (
 tenant TEXT NOT NULL,dataset TEXT NOT NULL,period_id TEXT NOT NULL,revision INTEGER NOT NULL,
 PRIMARY KEY(tenant,dataset,period_id))""",
    """CREATE TABLE IF NOT EXISTS published_versions (
 sequence INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,
 tenant TEXT NOT NULL,dataset TEXT NOT NULL,period_id TEXT NOT NULL,revision INTEGER NOT NULL,
 draft_id TEXT NOT NULL REFERENCES scheduling_drafts(id),
 actor TEXT NOT NULL,created_at TEXT NOT NULL,
 idempotency_key TEXT NOT NULL,request_hash TEXT NOT NULL,
 payload TEXT NOT NULL,checksum TEXT NOT NULL,
 UNIQUE(tenant,dataset,idempotency_key),UNIQUE(tenant,dataset,period_id,revision))""",
    """CREATE TRIGGER IF NOT EXISTS immutable_publication_update
 BEFORE UPDATE ON published_versions
 BEGIN SELECT RAISE(ABORT,'Published versions are immutable'); END""",
    """CREATE TRIGGER IF NOT EXISTS immutable_publication_delete
 BEFORE DELETE ON published_versions
 BEGIN SELECT RAISE(ABORT,'Publication history is retained'); END""",
    """CREATE TABLE IF NOT EXISTS publication_late_enrollments (
 tenant TEXT NOT NULL,dataset TEXT NOT NULL,period_id TEXT NOT NULL,revision INTEGER NOT NULL,
 student_id TEXT NOT NULL,section_id TEXT NOT NULL,offering_ids TEXT NOT NULL,
 actor TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(tenant,dataset,period_id,revision,student_id))""",
    """CREATE TRIGGER IF NOT EXISTS immutable_late_enrollment_update
 BEFORE UPDATE ON publication_late_enrollments
 BEGIN SELECT RAISE(ABORT,'Late enrollments are append-only'); END""",
    """CREATE TRIGGER IF NOT EXISTS immutable_late_enrollment_delete
 BEFORE DELETE ON publication_late_enrollments
 BEGIN SELECT RAISE(ABORT,'Late enrollments are append-only'); END""",
    """CREATE TABLE IF NOT EXISTS publication_room_restrictions (
 tenant TEXT NOT NULL,dataset TEXT NOT NULL,id TEXT NOT NULL,payload TEXT NOT NULL,
 PRIMARY KEY(tenant,dataset,id))""",
]


class PublicationRepository(PublicationRules):
    def __init__(self, drafts):
        self.drafts = drafts
        with drafts.connection(write=True) as db:
            for sql in SCHEMA:
                db.execute(sql)

    def rows(self, db, tenant, dataset, period=None):
        sql = "SELECT * FROM published_versions WHERE tenant=? AND dataset=?"
        values = [tenant, dataset]
        if period:
            sql += " AND period_id=?"
            values.append(period)
        return db.execute(sql + " ORDER BY sequence", values).fetchall()

    def head(self, db, tenant, dataset, period):
        row = db.execute(
            "SELECT revision FROM publication_heads WHERE tenant=? AND dataset=? AND period_id=?",
            (tenant, dataset, period),
        ).fetchone()
        return row[0] if row else 0

    def late_students(self, db, tenant, dataset, period, revision):
        rows = db.execute(
            "SELECT student_id,offering_ids FROM publication_late_enrollments "
            "WHERE tenant=? AND dataset=? AND period_id=? AND revision=?",
            (tenant, dataset, period, revision),
        ).fetchall()
        return {row["student_id"]: set(json.loads(row["offering_ids"])) for row in rows}

    def add_late_student(self, tenant, dataset, period, student_id, section_id, actor):
        """Show one student their section's classes on the current published timetable.

        Nothing in the published version changes: no session, room or instructor moves. The
        addition applies only to the revision that is current now, so a later publication
        (which reads the academic roster again) supersedes it.
        """
        with self.drafts.connection(write=True) as db:
            revision = self.head(db, tenant, dataset, period)
            rows = self.rows(db, tenant, dataset, period)
            if not rows or rows[-1]["revision"] != revision:
                raise DraftError(
                    404, "not_published", "No timetable has been published for this period."
                )
            snapshot = self.decode(rows[-1])["draft"].input_snapshot
            if all(section.id != section_id for section in snapshot.sections):
                raise DraftError(
                    422, "late_student_section", "That section is not on the published timetable."
                )
            offerings = sorted(o.id for o in snapshot.offerings if o.section_id == section_id)
            if not offerings:
                raise DraftError(
                    422, "late_student_section", "That section has no published classes."
                )
            result = {
                "student_id": student_id,
                "revision": revision,
                "offerings": len(offerings),
            }
            existing = set()
            for enrollment in snapshot.enrollments:
                if enrollment.student_id == student_id:
                    existing |= set(enrollment.offering_ids)
            late = self.late_students(db, tenant, dataset, period, revision)
            if student_id in late and set(late[student_id]) != set(offerings):
                raise DraftError(
                    409,
                    "late_student_section_mismatch",
                    "This student was already added to another section on this publication.",
                )
            if existing >= set(offerings) or student_id in late:
                return {**result, "status": "already_visible"}
            db.execute(
                "INSERT INTO publication_late_enrollments VALUES (?,?,?,?,?,?,?,?,?)",
                (tenant, dataset, period, revision, student_id, section_id,
                 json.dumps(offerings), actor, now()),
            )
            return {**result, "status": "added"}

    def restrictions(self, db, tenant, dataset, events):
        rows = db.execute(
            "SELECT payload FROM publication_room_restrictions WHERE tenant=? AND dataset=?",
            (tenant, dataset),
        ).fetchall()
        restrictions = [json.loads(r[0]) for r in rows]
        restrictions = [r for r in restrictions if r.get("status", "active") == "active"]
        for event in events:
            if any(r["room_id"] == event["room"]["id"] and overlap(r, event) for r in restrictions):
                raise DraftError(
                    422,
                    "room_restricted",
                    "Published occupancy overlaps a room restriction or reservation.",
                )

    def publish(self, command, draft, tenant, actor, *, commit):
        self.validate_candidate(command, draft)
        value = encode(command.model_dump(mode="json"))
        with self.drafts.connection(write=True) as db:
            # Re-read immutable draft under the publication write transaction.
            row = db.execute("SELECT * FROM scheduling_drafts WHERE id=?", (draft.id,)).fetchone()
            if row is None or self.drafts.detail(row) != draft:
                raise DraftError(
                    409, "draft_changed", "The permitted saved draft was not found unchanged."
                )
            existing = db.execute(
                "SELECT * FROM published_versions WHERE tenant=? AND dataset=? "
                "AND idempotency_key=?",
                (tenant, command.dataset, command.idempotency_key),
            ).fetchone()
            if existing:
                if existing["request_hash"] != digest(value):
                    raise DraftError(
                        409,
                        "publish_key_conflict",
                        "This publish key belongs to a different command.",
                    )
                return self.summary(existing, db)
            revision = self.head(db, tenant, command.dataset, draft.period_id)
            if revision != command.expected_version:
                raise DraftError(
                    409,
                    "publication_version_conflict",
                    "A competing publication changed this scope. Review the latest version.",
                )
            rows = self.rows(db, tenant, command.dataset)
            report = self.review_scope(db, tenant, command, draft, rows, revision)
            if not commit:
                return report
            duplicate = db.execute(
                "SELECT * FROM published_versions WHERE tenant=? AND dataset=? "
                "AND period_id=? AND draft_id=? AND revision=?",
                (tenant, command.dataset, draft.period_id, draft.id, revision),
            ).fetchall()
            for old in duplicate:
                if self.decode(old)["calendar"] == command.calendar:
                    raise DraftError(
                        409,
                        "duplicate_publication",
                        "This draft and effective calendar are currently published.",
                    )
            identity = str(uuid4())
            created = now()
            payload = encode(
                {
                    "draft": draft.model_dump(mode="json"),
                    "calendar": command.calendar.model_dump(mode="json"),
                    "review": report,
                }
            )
            db.execute(
                "INSERT INTO published_versions "
                "(id,tenant,dataset,period_id,revision,draft_id,actor,"
                "created_at,idempotency_key,request_hash,payload,checksum) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    identity,
                    tenant,
                    command.dataset,
                    draft.period_id,
                    revision + 1,
                    draft.id,
                    actor,
                    created,
                    command.idempotency_key,
                    digest(value),
                    payload,
                    digest(payload),
                ),
            )
            db.execute(
                "INSERT INTO publication_heads VALUES (?,?,?,?) "
                "ON CONFLICT(tenant,dataset,period_id) "
                "DO UPDATE SET revision=excluded.revision",
                (tenant, command.dataset, draft.period_id, revision + 1),
            )
            return self.summary(
                db.execute("SELECT * FROM published_versions WHERE id=?", (identity,)).fetchone(),
                db,
            )

    def calendar(self, tenant, dataset, period, start, end, viewer):
        with self.drafts.connection() as db:
            return self.project(db, tenant, dataset, period, start, end, viewer)

    def history(self, tenant, dataset, period, *, limit=50, offset=0, include_details=False):
        if not 1 <= limit <= 101 or not 0 <= offset <= 10000:
            raise DraftError(422, "publication_page", "Choose a valid publication history page.")
        with self.drafts.connection() as db:
            columns = (
                "*"
                if include_details
                else "id,sequence,revision,period_id,draft_id,actor,created_at,dataset,tenant"
            )
            rows = db.execute(
                "SELECT " + columns + " FROM published_versions "
                "WHERE tenant=? AND dataset=? AND period_id=? "
                "ORDER BY sequence DESC LIMIT ? OFFSET ?",
                (tenant, dataset, period, limit, offset),
            ).fetchall()
            current = self.head(db, tenant, dataset, period)
            result = []
            for row in rows:
                if include_details:
                    result.append(self.summary(row, db))
                else:
                    result.append({
                        key: row[key]
                        for key in (
                            "id", "sequence", "revision", "period_id", "draft_id",
                            "actor", "created_at", "dataset",
                        )
                    } | {
                        "status": "published" if row["revision"] == current else "superseded"
                    })
            return result
