"""Late students on a published timetable, without changing any published version.

* `publication_late_enrollments` records, per published revision, that a student sees one
  section's offerings. It is append-only (updates and deletes are refused) and bound to the
  exact immutable revision by a composite foreign key. Nothing in `published_versions` or
  `publication_heads` is altered.
* Active Administrators of the tenant insert and read rows; a Student reads only their own.
* One new PERMISSIVE SELECT policy on `published_versions` lets a Student read the version a
  late row names, in addition to the existing 0009 record-scope policy (policies are OR-ed, so
  0009 is untouched). The late table's policies never read `published_versions`, so there is no
  policy cycle.
* Two SECURITY DEFINER functions (with an owner-only read policy, as in 0028) let policies and
  reads see late rows without any direct table grant to the caller.
* `classsync_app`, when present, gets SELECT and INSERT only.
* Downgrade refuses while any late row exists, so history is retained.
"""

from alembic import op

revision = "0031_late_student_enrollments"
down_revision = "0030_facility_issue_reports"
branch_labels = None
depends_on = None

TABLE = "classsync_scheduling.publication_late_enrollments"
VERSIONS = "classsync_scheduling.published_versions"
HAS = "classsync_scheduling.late_student_has_revision"
OFFERINGS = "classsync_scheduling.late_student_offerings"

MEMBER = """EXISTS (
    SELECT 1 FROM classsync_identity.memberships m
    JOIN classsync_identity.tenants t ON t.id=m.tenant_id
    WHERE m.tenant_id=current_setting('classsync.tenant_id',true)
      AND m.uid=current_setting('classsync.uid',true) AND m.state='active'
      AND t.firebase_project_id=current_setting('classsync.project_id',true)
      AND {role}
)"""
ANY_MEMBER = MEMBER.format(role="true")
ADMIN = MEMBER.format(role="'administrator'=ANY(m.roles)")
STUDENT = MEMBER.format(
    role="'student'=ANY(m.roles) AND m.student_id=current_setting('classsync.record_id',true)"
)
IS_STUDENT = "current_setting('classsync.role',true)='student'"


def upgrade():
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles
                       WHERE rolname=current_user AND (rolsuper OR rolbypassrls)) THEN
                RAISE EXCEPTION 'A non-superuser non-BYPASSRLS migration owner is required'
                    USING ERRCODE='42501';
            END IF;
        END $$
    """)
    op.execute(f"""CREATE TABLE {TABLE} (
        tenant_id text NOT NULL,
        dataset text NOT NULL CHECK (dataset IN ('institutional','synthetic')),
        period_id text NOT NULL,
        revision bigint NOT NULL CHECK (revision>=1),
        student_id text NOT NULL CHECK (student_id ~ '^[0-9]{{2}}-[0-9]{{5}}$'),
        section_id text NOT NULL CHECK (length(btrim(section_id)) BETWEEN 1 AND 80),
        offering_ids jsonb NOT NULL CHECK (jsonb_typeof(offering_ids)='array'
            AND jsonb_array_length(offering_ids) BETWEEN 1 AND 200),
        actor_uid text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
        PRIMARY KEY (tenant_id,dataset,period_id,revision,student_id),
        FOREIGN KEY (tenant_id,dataset,period_id,revision)
            REFERENCES {VERSIONS}(tenant_id,dataset,period_id,revision),
        FOREIGN KEY (tenant_id,actor_uid)
            REFERENCES classsync_identity.memberships(tenant_id,uid)
    )""")
    op.execute(f"ALTER TABLE {TABLE} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {TABLE} FORCE ROW LEVEL SECURITY")
    op.execute(f"REVOKE ALL ON {TABLE} FROM PUBLIC")
    tenant = "tenant_id=current_setting('classsync.tenant_id',true)"
    op.execute(f"""CREATE POLICY late_enrollment_read ON {TABLE} FOR SELECT
        USING ({tenant} AND (({ADMIN}) OR ({IS_STUDENT} AND {STUDENT}
            AND student_id=current_setting('classsync.record_id',true))))""")
    op.execute(f"""CREATE POLICY late_enrollment_create ON {TABLE} FOR INSERT
        WITH CHECK ({tenant} AND ({ADMIN}) AND actor_uid=current_setting('classsync.uid',true))""")
    op.execute(
        f"CREATE TRIGGER late_enrollment_immutable BEFORE UPDATE OR DELETE ON {TABLE} "
        "FOR EACH ROW EXECUTE FUNCTION classsync_scheduling.deny_snapshot_mutation()"
    )
    # FORCE RLS binds the owner too. As in 0028, an owner-only SELECT policy lets the SECURITY
    # DEFINER functions below read; the runtime role cannot SET ROLE to the owner.
    op.execute(f"""CREATE POLICY late_enrollment_owner_read ON {TABLE} FOR SELECT
        USING (current_user=pg_catalog.pg_get_userbyid((
            SELECT relowner FROM pg_catalog.pg_class WHERE oid='{TABLE}'::regclass)))""")
    # Both functions read the late table as its owner, so reading published versions never
    # needs a direct grant on it. They re-check the caller's active membership themselves.
    op.execute(f"""CREATE FUNCTION {HAS}(p_tenant text,p_dataset text,p_period text,
            p_revision bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path=pg_catalog AS $$
            SELECT EXISTS (SELECT 1 FROM {TABLE} l
                WHERE l.tenant_id=p_tenant AND l.dataset=p_dataset AND l.period_id=p_period
                  AND l.revision=p_revision
                  AND l.student_id=current_setting('classsync.record_id',true))
        $$""")
    op.execute(f"""CREATE FUNCTION {OFFERINGS}(p_dataset text,p_period text,p_revision bigint)
        RETURNS TABLE(student_id text, offering_ids jsonb)
        LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
        #variable_conflict use_column
        BEGIN
            IF p_dataset IS NULL OR p_dataset NOT IN ('institutional','synthetic')
                OR NOT ({ANY_MEMBER}) THEN
                RAISE EXCEPTION 'An active tenant membership is required'
                    USING ERRCODE='42501';
            END IF;
            RETURN QUERY
            SELECT l.student_id,l.offering_ids FROM {TABLE} l
            WHERE l.tenant_id=current_setting('classsync.tenant_id',true)
              AND l.dataset=p_dataset AND l.period_id=p_period AND l.revision=p_revision
              AND ({ADMIN} OR ({IS_STUDENT} AND {STUDENT}
                   AND l.student_id=current_setting('classsync.record_id',true)));
        END; $$""")
    for signature in (
        f"{HAS}(text,text,text,bigint)", f"{OFFERINGS}(text,text,bigint)",
    ):
        op.execute(f"REVOKE ALL ON FUNCTION {signature} FROM PUBLIC")
        op.execute(f"GRANT EXECUTE ON FUNCTION {signature} TO PUBLIC")
    # Additive: the existing publication_read policy (0009) is not altered.
    op.execute(f"""CREATE POLICY publication_late_student_read ON {VERSIONS} FOR SELECT
        USING (tenant_id=current_setting('classsync.tenant_id',true)
            AND {IS_STUDENT} AND {STUDENT}
            AND {HAS}(tenant_id,dataset,period_id,revision))""")
    # Revoke first so that default privileges can never leave the runtime role over-granted.
    op.execute(f"""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='classsync_app') THEN
                REVOKE ALL ON {TABLE} FROM classsync_app;
                GRANT SELECT, INSERT ON {TABLE} TO classsync_app;
            END IF;
        END $$
    """)


def downgrade():
    # FORCE RLS would hide rows from the owner and make this refusal vacuous.
    op.execute(f"ALTER TABLE {TABLE} NO FORCE ROW LEVEL SECURITY")
    op.execute(f"""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM {TABLE}) THEN
                RAISE EXCEPTION 'Late student enrollments must be retained';
            END IF;
        END $$
    """)
    op.execute(f"DROP POLICY publication_late_student_read ON {VERSIONS}")
    op.execute(f"DROP FUNCTION {HAS}(text,text,text,bigint)")
    op.execute(f"DROP FUNCTION {OFFERINGS}(text,text,bigint)")
    op.execute(f"DROP TABLE {TABLE}")
