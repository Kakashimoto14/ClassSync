"""Administrator-only faculty identity sync and account provisioning, as functions only.

No table, column or index is added or changed (27 tables, 244 columns stay); the only
non-function object is one SELECT-only owner policy, explained below.

* `ensure_faculty_identity(faculty_id)` creates the `people` + `faculty` identity rows for an
  active faculty record that the calling Administrator owns in `classsync_academic.records`,
  so a Teacher invitation or account can reference it. A faculty ID with no such record is
  refused (SQLSTATE P0002), so invented IDs still fail.
* `admin_provision_membership(uid, role, faculty_id, display_name)` creates or extends one
  membership as `teacher` or `administrator`. Updates add exactly one role and raise the
  revision by one, so `membership_revision_guard` and `membership_audit_append` run as for
  every other write. Revoked or inactive rows, a different faculty link or person, and the
  caller's own membership are refused (SQLSTATE 55000); a faculty record already linked to
  another account fails its unique index (23505).

* `faculty_directory()` lists faculty identities plus the caller's active faculty records not
  yet synced, with a display name and whether an active account is linked, unlinked first.

All three are SECURITY DEFINER (as `manage_student_roster` in 0025): the runtime role needs no
new table privilege. Each checks the caller's active Administrator membership for the tenant
and Firebase project from the transaction settings. FORCE RLS still applies inside them, so the
membership write runs with `classsync.uid` set to the target account, then restored. To answer
"is this faculty record linked", one SELECT-only policy lets the table owner (the identity of
these functions, as in 0028's `occupancy_owner_read`) read memberships, and only while
`faculty_directory()` holds the transaction-local flag `classsync.directory_read`: other owner
sessions still see only their own row, and the runtime role (never the owner) gains nothing.
EXECUTE is revoked from PUBLIC and granted to `classsync_app` when it exists.
"""

from alembic import op

revision = "0032_faculty_identity_provisioning"
down_revision = "0031_late_student_enrollments"
branch_labels = None
depends_on = None

ENSURE = "classsync_identity.ensure_faculty_identity"
PROVISION = "classsync_identity.admin_provision_membership"
DIRECTORY = "classsync_identity.faculty_directory"
SIGNATURES = (f"{ENSURE}(text)", f"{PROVISION}(text,text,text,text)", f"{DIRECTORY}()")
MEMBERSHIPS = "classsync_identity.memberships"
SEARCH_PATH = "pg_catalog, classsync_identity, classsync_academic, pg_temp"

ADMIN_CHECK = """
            IF v_tenant IS NULL OR v_uid IS NULL OR NOT EXISTS (
                SELECT 1 FROM classsync_identity.memberships m
                JOIN classsync_identity.tenants t ON t.id=m.tenant_id
                WHERE m.tenant_id=v_tenant AND m.uid=v_uid AND m.state='active'
                  AND 'administrator'=ANY(m.roles) AND t.firebase_project_id=v_project
            ) THEN
                RAISE EXCEPTION 'Active Administrator context required' USING ERRCODE='42501';
            END IF;"""


def upgrade():
    op.execute(f"""
        CREATE FUNCTION {ENSURE}(p_faculty_id text)
        RETURNS text LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = {SEARCH_PATH} AS $$
        DECLARE
            v_tenant text := current_setting('classsync.tenant_id',true);
            v_uid text := current_setting('classsync.uid',true);
            v_project text := current_setting('classsync.project_id',true);
            v_person text;
            v_name text;
            v_found boolean := false;
        BEGIN
            {ADMIN_CHECK}
            IF p_faculty_id IS NULL OR length(btrim(p_faculty_id)) NOT BETWEEN 1 AND 128 THEN
                RAISE EXCEPTION 'Invalid faculty record ID' USING ERRCODE='22023';
            END IF;
            -- Newest active copy of this faculty record among the caller's periods.
            SELECT true, NULLIF(btrim(left((r.payload::jsonb)->>'name',160)),'')
            INTO v_found, v_name
            FROM classsync_academic.records r
            WHERE r.tenant_id=v_tenant AND r.owner_uid=v_uid AND r.kind='faculty'
              AND r.id=p_faculty_id
              AND COALESCE((r.payload::jsonb)->>'active','true')<>'false'
            ORDER BY r.updated_at DESC LIMIT 1;
            v_found := COALESCE(v_found,false);

            SELECT f.person_id INTO v_person FROM classsync_identity.faculty f
            WHERE f.tenant_id=v_tenant AND f.id=p_faculty_id;
            IF v_person IS NOT NULL THEN
                IF v_found AND v_name IS NOT NULL THEN
                    UPDATE classsync_identity.people SET display_name=v_name
                    WHERE tenant_id=v_tenant AND id=v_person
                      AND display_name IS DISTINCT FROM v_name;
                END IF;
                RETURN v_person;
            END IF;
            IF NOT v_found THEN
                RAISE EXCEPTION 'Faculty record is unavailable' USING ERRCODE='P0002';
            END IF;

            -- Deterministic, so concurrent callers converge on one person row.
            v_person := 'faculty-person-' || encode(
                sha256(convert_to(v_tenant || ':' || p_faculty_id,'UTF8')),'hex');
            INSERT INTO classsync_identity.people(tenant_id,id,display_name)
            VALUES (v_tenant,v_person,v_name)
            ON CONFLICT (tenant_id,id) DO UPDATE SET display_name=EXCLUDED.display_name
            WHERE EXCLUDED.display_name IS NOT NULL;
            INSERT INTO classsync_identity.faculty(tenant_id,id,person_id)
            VALUES (v_tenant,p_faculty_id,v_person)
            ON CONFLICT (tenant_id,id) DO NOTHING;
            SELECT f.person_id INTO v_person FROM classsync_identity.faculty f
            WHERE f.tenant_id=v_tenant AND f.id=p_faculty_id;
            RETURN v_person;
        END; $$
    """)
    op.execute(f"""
        CREATE FUNCTION {PROVISION}(
            p_uid text, p_role text, p_faculty_id text, p_display_name text
        ) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = {SEARCH_PATH} AS $$
        DECLARE
            v_tenant text := current_setting('classsync.tenant_id',true);
            v_uid text := current_setting('classsync.uid',true);
            v_project text := current_setting('classsync.project_id',true);
            v_name text := NULLIF(btrim(p_display_name),'');
            v_person text;
            v_row record;
            v_roles text[];
            v_revision bigint;
            v_faculty text;
            v_existed boolean;
            v_changed boolean := true;
        BEGIN
            {ADMIN_CHECK}
            IF p_uid IS NULL OR length(p_uid) NOT BETWEEN 1 AND 128 OR p_uid ~ '[[:space:]]'
                OR p_role IS NULL OR p_role NOT IN ('teacher','administrator')
                OR (p_role='teacher') <> (p_faculty_id IS NOT NULL)
                OR (v_name IS NOT NULL AND length(v_name)>160) THEN
                RAISE EXCEPTION 'Invalid account provisioning request' USING ERRCODE='22023';
            END IF;
            IF p_uid=v_uid THEN
                RAISE EXCEPTION 'Use another Administrator to change your own membership'
                    USING ERRCODE='55000';
            END IF;
            IF p_role='teacher' THEN
                v_person := {ENSURE}(p_faculty_id);
            END IF;

            -- Membership RLS shows only the row named by classsync.uid.
            PERFORM set_config('classsync.uid',p_uid,true);
            SELECT m.person_id,m.faculty_id,m.roles,m.state,m.revision INTO v_row
            FROM classsync_identity.memberships m
            WHERE m.tenant_id=v_tenant AND m.uid=p_uid FOR UPDATE;
            v_existed := FOUND;
            IF NOT v_existed THEN
                IF p_role='administrator' THEN
                    v_person := 'admin-person-' || encode(
                        sha256(convert_to(v_tenant || ':' || p_uid,'UTF8')),'hex');
                    INSERT INTO classsync_identity.people(tenant_id,id,display_name)
                    VALUES (v_tenant,v_person,v_name)
                    ON CONFLICT (tenant_id,id) DO NOTHING;
                END IF;
                v_roles := ARRAY[p_role];
                v_faculty := CASE WHEN p_role='teacher' THEN p_faculty_id END;
                v_revision := 1;
                INSERT INTO classsync_identity.memberships
                    (tenant_id,uid,person_id,faculty_id,roles,state,revision)
                VALUES (v_tenant,p_uid,v_person,v_faculty,v_roles,'active',1);
            ELSE
                IF v_row.state<>'active' THEN
                    RAISE EXCEPTION 'University membership is %; restore it first', v_row.state
                        USING ERRCODE='55000';
                END IF;
                IF p_role='teacher' AND (
                    (v_row.faculty_id IS NOT NULL AND v_row.faculty_id<>p_faculty_id)
                    OR v_row.person_id<>v_person
                ) THEN
                    RAISE EXCEPTION 'This account is linked to a different person or faculty record'
                        USING ERRCODE='55000';
                END IF;
                v_roles := v_row.roles;
                v_revision := v_row.revision;
                v_faculty := COALESCE(v_row.faculty_id,
                                      CASE WHEN p_role='teacher' THEN p_faculty_id END);
                IF p_role=ANY(v_row.roles) THEN
                    v_changed := false;
                ELSE
                    v_roles := v_row.roles || p_role;
                    v_revision := v_row.revision + 1;
                    UPDATE classsync_identity.memberships
                    SET roles=v_roles, faculty_id=v_faculty, revision=v_revision
                    WHERE tenant_id=v_tenant AND uid=p_uid;
                END IF;
            END IF;
            PERFORM set_config('classsync.uid',v_uid,true);
            RETURN jsonb_build_object(
                'account_existed', v_existed, 'changed', v_changed, 'roles', to_jsonb(v_roles),
                'revision', v_revision, 'faculty_id', v_faculty);
        END; $$
    """)
    op.execute(f"""
        CREATE POLICY membership_owner_read ON {MEMBERSHIPS} FOR SELECT USING (
            current_user=pg_catalog.pg_get_userbyid((
                SELECT relowner FROM pg_catalog.pg_class WHERE oid='{MEMBERSHIPS}'::regclass
            ))
            AND pg_catalog.current_setting('classsync.directory_read',true)='on'
        )
    """)
    op.execute(f"""
        CREATE FUNCTION {DIRECTORY}()
        RETURNS TABLE(id text, display_name text, has_active_account boolean)
        LANGUAGE plpgsql VOLATILE SECURITY DEFINER
        SET search_path = {SEARCH_PATH} AS $$
        #variable_conflict use_column
        DECLARE
            v_tenant text := current_setting('classsync.tenant_id',true);
            v_uid text := current_setting('classsync.uid',true);
            v_project text := current_setting('classsync.project_id',true);
        BEGIN
            {ADMIN_CHECK}
            -- Opens membership_owner_read for this query only (reset below; a failure rolls
            -- the transaction-local setting back with the statement).
            PERFORM pg_catalog.set_config('classsync.directory_read','on',true);
            RETURN QUERY
            WITH named AS (
                SELECT DISTINCT ON (r.id) r.id,
                       NULLIF(btrim(left((r.payload::jsonb)->>'name',160)),'') AS name
                FROM classsync_academic.records r
                WHERE r.tenant_id=v_tenant AND r.owner_uid=v_uid AND r.kind='faculty'
                  AND COALESCE((r.payload::jsonb)->>'active','true')<>'false'
                ORDER BY r.id, r.updated_at DESC
            ), listed AS (
                SELECT f.id, COALESCE(p.display_name, n.name) AS display_name
                FROM classsync_identity.faculty f
                JOIN classsync_identity.people p ON p.tenant_id=f.tenant_id AND p.id=f.person_id
                LEFT JOIN named n ON n.id=f.id
                WHERE f.tenant_id=v_tenant
                UNION ALL
                SELECT n.id, n.name FROM named n
                WHERE NOT EXISTS (SELECT 1 FROM classsync_identity.faculty f
                                  WHERE f.tenant_id=v_tenant AND f.id=n.id)
            )
            SELECT l.id, l.display_name, EXISTS (
                SELECT 1 FROM {MEMBERSHIPS} m
                WHERE m.tenant_id=v_tenant AND m.faculty_id=l.id AND m.state='active'
            )
            FROM listed l
            ORDER BY 3, l.display_name NULLS LAST, l.id
            LIMIT 1000;
            PERFORM pg_catalog.set_config('classsync.directory_read','',true);
        END; $$
    """)
    for signature in SIGNATURES:
        op.execute(f"REVOKE ALL ON FUNCTION {signature} FROM PUBLIC")
    grants = "\n".join(
        f"GRANT EXECUTE ON FUNCTION {signature} TO classsync_app;" for signature in SIGNATURES
    )
    op.execute(f"""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='classsync_app') THEN
                {grants}
            END IF;
        END $$
    """)


def downgrade():
    op.execute(f"DROP FUNCTION {DIRECTORY}()")
    op.execute(f"DROP POLICY membership_owner_read ON {MEMBERSHIPS}")
    op.execute(f"DROP FUNCTION {PROVISION}(text,text,text,text)")
    op.execute(f"DROP FUNCTION {ENSURE}(text)")
