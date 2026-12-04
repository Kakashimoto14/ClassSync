import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { AlertBanner } from '../components/ui/AlertBanner';
import { PageHeader } from '../components/layout/PageHeader';
import { CommandBar, CommandField } from '../components/layout/CommandBar';
import { MetaDetails } from '../components/layout/MetaDetails';
import { AcademicRecordTable } from './AcademicRecordTable';
import { WorkspaceSelect } from '../components/workspace/WorkspaceSelect';
import { FilterChips } from '../components/workspace/FilterChips';
import './academic-setup.css';
import {
  checkAcademicReadiness,
  createAcademicPeriod,
  deleteAcademicRecord,
  loadAcademicPeriod,
  saveAcademicRecord,
  type AcademicKind,
  type AcademicPeriod,
  type AcademicReadiness,
  type AcademicRecord,
  type AcademicSnapshot,
} from '../lib/academic-api';
import { academicLabel, academicPath, academicTabs } from '../lib/academic-labels';
import { appMode } from '../config/runtime-config';
import { AcademicRecordEditor } from './AcademicRecordEditor';
import { ReadinessSummary } from './AcademicGenerationPage';
import { AcademicFixtureImport } from './AcademicFixtureImport';
import { periodLabel } from '../lib/workspace-context';
import { AcademicPeriodSetup } from './AcademicPeriodSetup';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { WakingNotice } from '../components/loading/WakingNotice';
import { isDenied, useAppQueryClient, useAuthorityKey, useSlow } from '../lib/app-query';
import { InlineError } from '../components/ui/InlineError';
import { provisionalCdmRooms } from '../data/cdm-room-inventory';
import { INSTITUTES, programScope, type ScopedRecord } from '../lib/program-scope';
import { fetchPeriods, periodsKey as periodsKeyFor } from '../lib/admin-queries';
import { markAcademicWrite } from '../lib/app-query';
import { useConfirm } from '../components/ui/ConfirmDialog';
import { pickPeriod, setActivePeriod } from '../lib/active-period';
import { useFieldErrors } from '../lib/field-errors';
const schedulingSandboxEnabled = appMode !== 'presentation';

export function AcademicManagementPage({
  initialKind = 'programs',
}: {
  initialKind?: AcademicKind;
}) {
  const [search, setSearch] = useSearchParams();
  const periodId = search.get('period') ?? '';
  const changePeriod = useCallback((id: string) => {
    setSearch((current) => {
      const next = new URLSearchParams(current);
      if (id) next.set('period', id);
      else next.delete('period');
      return next;
    });
  }, [setSearch]);
  return (
    <ManagementContent
      key={initialKind}
      kind={initialKind}
      periodId={periodId}
      onPeriod={changePeriod}
    />
  );
}

/** Clones share calendar dates with their source, so add the title when labels collide. */
function periodOption(period: AcademicPeriod, periods: AcademicPeriod[]) {
  const label = periodLabel(period);
  const repeated = periods.filter((item) => periodLabel(item) === label).length > 1;
  return `${label}${repeated ? ` · ${period.title}` : ''}${period.archived_at ? ' (Archived)' : ''}`;
}

function ManagementContent({
  kind,
  periodId,
  onPeriod,
}: {
  kind: AcademicKind;
  periodId: string;
  onPeriod: (id: string) => void;
}) {
  const fields = useFieldErrors();
  const location = useLocation();
  const [params] = useSearchParams();
  const linkedRecord = params.get('record');
  const openedRecord = useRef('');
  // Reads are cached per signed-in identity so returning here paints at once.
  const client = useAppQueryClient();
  const authority = useAuthorityKey();
  const periodsKey = periodsKeyFor(authority);
  const snapshotKey = ['admin', authority, 'academic-period', periodId];
  const isCached = () =>
    !!client.getQueryData(periodsKey) && (!periodId || !!client.getQueryData(snapshotKey));
  const [periods, setPeriods] = useState<AcademicPeriod[]>(
    () =>
      client.getQueryData<{ periods: AcademicPeriod[] }>(periodsKey)?.periods ?? [],
  );
  const [snapshot, setSnapshot] = useState<AcademicSnapshot | null>(
    () => client.getQueryData<AcademicSnapshot>(snapshotKey) ?? null,
  );
  // Cached records stay read-only until the server confirms their revisions.
  const [revalidating, setRevalidating] = useState(isCached);
  // Bumped when the server differs from the cache, so forms never keep superseded values.
  const [epoch, setEpoch] = useState(0);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(() => !isCached());
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState('');
  const [title, setTitle] = useState('AY 2026-2027 · 1st Semester');
  const [includeCatalog, setIncludeCatalog] = useState(true);
  const [recordFilter, setRecordFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [recordSearch, setRecordSearch] = useState('');
  const [yearFilter, setYearFilter] = useState<'all' | '1' | '2' | '3' | '4'>('all');
  const [sectionFilter, setSectionFilter] = useState('all');
  const [instituteFilter, setInstituteFilter] = useState('all');
  const [programFilter, setProgramFilter] = useState('all');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [editingKind, setEditingKind] = useState<AcademicKind>(kind);
  const [checked, setChecked] = useState<AcademicReadiness | null>(null);
  const [retry, setRetry] = useState(0);
  const waking = useSlow(loading);
  const active = useRef(false);
  const feedback = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!schedulingSandboxEnabled) return;
    let ignore = false;
    const warm = isCached();
    const held = warm ? client.getQueryData<AcademicSnapshot>(snapshotKey) : undefined;
    setRevalidating(warm);
    if (held) setSnapshot(held);
    if (!warm) setLoading(true);
    setError('');
    setLoadError('');
    const periodsRequest = fetchPeriods(client, authority, true, periodId)
      .then((data) => {
        if (!ignore) {
          setPeriods(data.periods);
          if (periodId && !data.periods.some((period) => period.id === periodId)) {
            onPeriod(data.periods[0]?.id ?? '');
          } else if (periodId) {
            setActivePeriod(periodId);
          } else {
            // No term in the address: start from the Active Academic Period chosen elsewhere.
            const shared = pickPeriod(data.periods.map((period) => period.id));
            if (shared) onPeriod(shared);
          }
        }
      })
      .catch((e) => {
        if (ignore) return;
        if (isDenied(e)) {
          client.removeQueries({ queryKey: periodsKey });
          setPeriods([]);
        }
        setLoadError(e.message);
      });
    const selectedPeriodRequest = periodId
      ? loadAcademicPeriod(periodId)
          .then((period) => {
            if (!ignore) {
              if (held && JSON.stringify(held) !== JSON.stringify(period)) setEpoch((n) => n + 1);
              setSnapshot(period);
            }
          })
          .catch((e) => {
            if (!ignore) {
              // A transient refresh failure keeps the cached records; a denial removes them.
              if (!warm || isDenied(e)) {
                client.removeQueries({ queryKey: snapshotKey });
                setSnapshot(null);
              }
              setLoadError(e instanceof Error ? e.message : 'Academic period could not be loaded.');
            }
          })
      : Promise.resolve().then(() => {
          if (!ignore) setSnapshot(null);
        });
    void Promise.all([periodsRequest, selectedPeriodRequest]).finally(() => {
        if (!ignore) {
          setLoading(false);
          setRevalidating(false);
        }
      });
    return () => {
      ignore = true;
    };
    // The cache keys and client derive from periodId and the signed-in identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodId, retry, onPeriod]);
  // Every confirmed load or save writes through to the cache.
  useEffect(() => {
    if (snapshot && snapshot.period.id === periodId) client.setQueryData(snapshotKey, snapshot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot]);
  useEffect(() => {
    if (notice) feedback.current?.focus({ preventScroll: true });
  }, [notice]);
  // Once per link: closing the editor must not reopen it.
  useEffect(() => {
    if (!linkedRecord || openedRecord.current === linkedRecord) return;
    if (snapshot?.period.id !== periodId) return;
    if (!snapshot.records.some((e) => e.record.kind === kind && e.record.id === linkedRecord))
      return;
    openedRecord.current = linkedRecord;
    setEditingKind(kind);
    setEditing(linkedRecord);
  }, [linkedRecord, snapshot, periodId, kind]);
  if (!schedulingSandboxEnabled)
    return (
      <p>
        Academic data management requires verified Administrator sign-in. The unauthenticated
        development workspace is unavailable in this build.
      </p>
    );
  const current = academicTabs.find((t) => t.kind === kind)!;
  const setupLanding = location.pathname === '/admin/academic' || location.pathname === '/admin/dashboard';
  async function create(event: FormEvent) {
    event.preventDefault();
    if (active.current || !title.trim()) return;
    active.current = true;
    setBusy(true);
    setCreateError('');
    try {
      const saved = await createAcademicPeriod({
        title: title.trim(),
        include_cdm_catalog: includeCatalog,
      });
      markAcademicWrite();
      setCreateOpen(false);
      onPeriod(saved.period.id);
    } catch (e) {
      if (!fields.place(e))
        setCreateError(e instanceof Error ? e.message : 'Could not save academic period.');
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  function openCreate() {
    setCreateError('');
    setCreateOpen(true);
  }
  function closeCreate() {
    // A save in flight owns the dialog, so its result is never lost.
    if (!active.current) setCreateOpen(false);
  }
  async function readiness() {
    if (!snapshot || active.current) return;
    active.current = true;
    setBusy(true);
    setError('');
    try {
      setChecked(await checkAcademicReadiness(snapshot.period.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Readiness check unavailable.');
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  async function removeRecord(entry: AcademicSnapshot['records'][number]) {
    if (!snapshot || active.current) return;
    const label = academicLabel(entry.record as AcademicRecord, snapshot);
    const confirmed = await confirm({
      title: `Delete ${label}?`,
      message: 'Records that still reference it must be updated first. This removes it from the period’s academic data.',
      confirmLabel: 'Delete record',
    });
    if (!confirmed || active.current) return;
    active.current = true;
    setBusy(true);
    setError('');
    try {
      setSnapshot(await deleteAcademicRecord(snapshot.period.id, kind, entry.record.id ?? '', entry.revision));
      setChecked(null);
      setNotice(`${label} deleted.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Record could not be deleted.');
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  const all = snapshot?.records.filter((e) => e.record.kind === kind) ?? [];
  const sections = (snapshot?.records ?? []).flatMap((entry) =>
    entry.record.kind === 'sections' ? [entry.record as AcademicRecord] : [],
  );
  const scope = programScope((snapshot?.records ?? []).map((entry) => entry.record as unknown as ScopedRecord));
  const scopedKinds = ['subjects', 'sections', 'faculty', 'offerings'];
  const programChoices = scope.programs.filter((p) => instituteFilter === 'all' || p.institute === instituteFilter);
  const matching = snapshot
    ? all.filter((e) => {
        const record = e.record;
        if (scopedKinds.includes(kind) && !scope.matches(record as unknown as ScopedRecord, instituteFilter, programFilter)) return false;
        const inactive = 'active' in record && record.active === false;
        if (recordFilter !== 'all' && (recordFilter === 'inactive' ? !inactive : inactive)) return false;
        const searchText = `${academicLabel(record as Parameters<typeof academicLabel>[0], snapshot)} ${JSON.stringify(record)}`.toLowerCase();
        if (recordSearch.trim() && !searchText.includes(recordSearch.trim().toLowerCase())) return false;
        const relatedSection = record.kind === 'offerings'
          ? sections.find((section) => section.kind === 'sections' && section.id === record.section_id)
          : record.kind === 'sections' ? record : undefined;
        const year = record.kind === 'subjects' ? record.year_level : relatedSection?.kind === 'sections' ? relatedSection.year_level : undefined;
        if (yearFilter !== 'all' && year !== Number(yearFilter)) return false;
        if (sectionFilter !== 'all' && (record.kind !== 'offerings' || record.section_id !== sectionFilter)) return false;
        return true;
      })
    : [];
  const schedulableCatalogIds = new Set(provisionalCdmRooms.filter((room) => room.schedulable).map((room) => room.id));
  const excludedCatalogIds = new Set(provisionalCdmRooms.filter((room) => !room.schedulable).map((room) => room.id));
  const schedulableRooms = all.filter((entry) => entry.record.kind === 'resources' && schedulableCatalogIds.has(entry.record.id) && entry.record.schedulable);
  const verifiedRooms = schedulableRooms.filter((entry) => entry.record.kind === 'resources' && entry.record.condition === 'operational' && entry.record.type_verified && entry.record.capacity_verified && entry.record.availability_verified).length;
  const excludedRooms = all.filter((entry) => entry.record.kind === 'resources' && excludedCatalogIds.has(entry.record.id));
  const roomsNeedingVerification = schedulableRooms.filter((entry) => entry.record.kind === 'resources' && entry.record.condition !== 'maintenance' && !(entry.record.condition === 'operational' && entry.record.type_verified && entry.record.capacity_verified && entry.record.availability_verified));
  const yearName = (year: number) => `${year}${year === 1 ? 'st' : year === 2 ? 'nd' : year === 3 ? 'rd' : 'th'} Year`;
  const activeFilters = [
    ...(instituteFilter !== 'all' ? [{ key: 'institute', label: 'Institute', value: instituteFilter, onClear: () => { setInstituteFilter('all'); setProgramFilter('all'); setPage(0); } }] : []),
    ...(programFilter !== 'all' ? [{ key: 'program', label: 'Program', value: programChoices.find((p) => p.id === programFilter)?.acronym ?? programFilter, onClear: () => { setProgramFilter('all'); setPage(0); } }] : []),
    ...(yearFilter !== 'all' ? [{ key: 'year', label: 'Year level', value: yearName(Number(yearFilter)), onClear: () => { setYearFilter('all'); setPage(0); } }] : []),
    ...(sectionFilter !== 'all' ? [{ key: 'section', label: 'Section', value: (() => { const found = sections.find((x) => x.kind === 'sections' && x.id === sectionFilter); return found && snapshot ? academicLabel(found, snapshot) : sectionFilter; })(), onClear: () => { setSectionFilter('all'); setPage(0); } }] : []),
    ...(recordFilter !== 'all' ? [{ key: 'status', label: 'Status', value: recordFilter === 'active' ? 'Active' : 'Inactive', onClear: () => { setRecordFilter('all'); setPage(0); } }] : []),
    ...(recordSearch.trim() ? [{ key: 'q', label: 'Search', value: recordSearch.trim(), onClear: () => { setRecordSearch(''); setPage(0); } }] : []),
  ];
  const clearFilters = () => {
    setInstituteFilter('all');
    setProgramFilter('all');
    setYearFilter('all');
    setSectionFilter('all');
    setRecordFilter('all');
    setRecordSearch('');
    setPage(0);
  };
  const visible = matching.slice(page * 20, page * 20 + 20);
  const editRecord = snapshot?.records.find(
    (e) => e.record.kind === editingKind && e.record.id === editing,
  );
  const hasSelectedPeriod = Boolean(periodId && periods.some((period) => period.id === periodId));
  const unified = setupLanding && hasSelectedPeriod && snapshot !== null;
  const workspaceNote =
    appMode === 'institutional'
      ? 'Connected academic records · source and revision are shown for each period'
      : 'Server-saved workspace · not verified institutional records';
  const periodControls = (
    <>
      <CommandField label="Academic period" wide>
        <select value={periodId} disabled={busy} onChange={(e) => onPeriod(e.target.value)}>
          <option value="">Choose a period</option>
          {periods.map((p) => (
            <option value={p.id} key={p.id}>
              {periodOption(p, periods)}
            </option>
          ))}
        </select>
      </CommandField>
      {setupLanding && (
        <div className="command-bar__end">
          <Button variant="secondary" disabled={busy} aria-haspopup="dialog" onClick={openCreate}>
            New academic period
          </Button>
        </div>
      )}
    </>
  );
  // Exactly one solid action: validate first, then generate once the period is ready.
  const ready = checked?.ready === true;
  // Record pages keep their solid action for adding a record.
  const validateAction = (
    <Button
      key="validate"
      variant={ready || !setupLanding ? 'secondary' : 'primary'}
      disabled={busy}
      loading={busy}
      onClick={readiness}
    >
      {busy ? 'Checking inputs…' : 'Validate Readiness'}
    </Button>
  );
  const generateAction = (
    <Link
      key="generate"
      className={ready && setupLanding ? 'button' : 'button button--secondary'}
      to={`/admin/ai-scheduling?source=academic&period=${encodeURIComponent(periodId)}`}
    >
      Generate from this period
    </Link>
  );
  const readinessActions = (
    <div className="draft-actions academic-cta">
      {ready ? [generateAction, validateAction] : [validateAction, generateAction]}
    </div>
  );
  async function verifySchedulableRooms() {
    if (!snapshot || active.current || !roomsNeedingVerification.length) return;
    const summary = `${roomsNeedingVerification.length} schedulable rooms will receive editable capacity and availability defaults. ${excludedRooms.length} excluded spaces will be preserved.`;
    const confirmed = await confirm({
      title: 'Verify schedulable rooms?',
      message: summary,
      confirmLabel: 'Apply defaults',
      tone: 'primary',
    });
    if (!confirmed || active.current) return;
    active.current = true;
    setBusy(true);
    setError('');
    let currentSnapshot = snapshot;
    try {
      for (const entry of roomsNeedingVerification) {
        if (entry.record.kind !== 'resources' || !entry.record.schedulable) continue;
        const room = entry.record;
        const type = room.room_type ?? (room.allowed_activity_types?.includes('sports') || room.allowed_activity_types?.includes('pahfit') ? 'athletic_space' : room.name.toLowerCase().includes('lab') || room.name.toLowerCase().startsWith('cl-') ? 'computer_lab' : 'lecture_classroom');
        const capacity = type === 'computer_lab' ? 40 : type === 'athletic_space' || type === 'special_activity' ? 60 : 45;
        const next = {
          ...room,
          room_type: type,
          capacity: room.capacity ?? capacity,
          condition: 'operational' as const,
          schedulable: true,
          type_verified: true,
          capacity_verified: true,
          availability: room.availability?.length ? room.availability : [0, 1, 2, 3, 4, 5].map((day) => ({ day, start: 420, end: 1260 })),
          availability_verified: true,
          verification_note: room.verification_note || 'Owner-authorized defense dataset defaults; administrator review remains available.',
        };
        currentSnapshot = await saveAcademicRecord(snapshot.period.id, {
          expected_revision: currentSnapshot.records.find((candidate) => candidate.record.kind === 'resources' && candidate.record.id === room.id)?.revision ?? entry.revision,
          record: next,
        });
        setSnapshot(currentSnapshot);
      }
      setChecked(null);
      const ready = currentSnapshot.records.filter((entry) => entry.record.kind === 'resources' && schedulableCatalogIds.has(entry.record.id) && entry.record.schedulable && entry.record.condition === 'operational' && entry.record.type_verified && entry.record.capacity_verified && entry.record.availability_verified).length;
      setNotice(`${ready}/${schedulableRooms.length} schedulable rooms ready · ${excludedRooms.length} excluded spaces preserved`);
    } catch (e) {
      setSnapshot(currentSnapshot);
      setError(e instanceof Error ? e.message : 'Room verification stopped. Successfully saved changes are shown.');
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  const addLabel =
    kind === 'constraints'
      ? 'Edit Scheduling Constraints'
      : `Add ${kind === 'faculty' ? 'Faculty' : kind === 'offerings' ? 'Subject Offering' : kind === 'resources' ? 'Resource' : current.label.replace(/s$/, '')}`;
  return (
    <div className="weekly-scheduler academic-management">
      {confirmDialog}
      {snapshot && !setupLanding && (
        <>
          <nav className="academic-tabs" aria-label="Academic data categories">
            <Link to={academicPath('programs', periodId)}>Setup overview</Link>
            {academicTabs.map((t) => (
              <Link
                key={t.kind}
                to={academicPath(t.kind, periodId)}
                aria-current={kind === t.kind ? 'page' : undefined}
              >
                {t.label}
              </Link>
            ))}
          </nav>
          <PageHeader
            title={current.label}
            meta={<span>{periodLabel(snapshot.period)}</span>}
            actions={
              <>
                <Button variant="ghost" disabled={busy} aria-haspopup="dialog" onClick={openCreate}>
                  New academic period
                </Button>
                {readinessActions}
                {editing === null && (
                  <Button
                    onClick={() => {
                      setEditingKind(kind);
                      setEditing(kind === 'constraints' ? 'rules' : 'new');
                      setNotice('');
                    }}
                  >
                    {addLabel}
                  </Button>
                )}
              </>
            }
          />
        </>
      )}
      {!snapshot && <PageHeader title={setupLanding ? 'Academic setup' : current.label} />}
      {loadError && (
        <InlineError
          title="Couldn't load academic data"
          message={loadError}
          onRetry={() => {
            setLoadError('');
            setError('');
            setLoading(true);
            markAcademicWrite();
                setRetry((n) => n + 1);
          }}
        />
      )}
      {(!hasSelectedPeriod || loading) && !(loadError && !periods.length) && (
      <section className="workspace-card">
        {!hasSelectedPeriod && (
          <div className="academic-start">
            <div className="academic-start__intro">
              <h2>
                {periods.length
                  ? 'Choose a period to continue'
                  : 'Create your first academic period'}
              </h2>
              <p>Stage 0: every record and schedule belongs to one academic period.</p>
            </div>
            <div className="academic-start__controls">
              <label>
                Academic period
                <select
                  value={periodId}
                  disabled={busy || periods.length === 0}
                  onChange={(e) => onPeriod(e.target.value)}
                >
                  <option value="">
                    {periods.length ? 'Choose a period' : 'No periods saved yet'}
                  </option>
                  {periods.map((p) => (
                    <option value={p.id} key={p.id}>
                      {periodOption(p, periods)}
                    </option>
                  ))}
                </select>
              </label>
              {periods.length > 0 && (
                <Button variant="secondary" disabled={busy} aria-haspopup="dialog" onClick={openCreate}>
                  New academic period
                </Button>
              )}
              {!periods.length && !loading && !error && !loadError && (
                <Button disabled={busy} aria-haspopup="dialog" onClick={openCreate}>
                  Create Academic Period
                </Button>
              )}
            </div>
            <section
              className="academic-start__checklist"
              aria-labelledby="academic-start-checklist"
            >
              <h3 id="academic-start-checklist">What you’ll set up in one workspace</h3>
              <ul>
                <li>
                  <strong>Calendar</strong>
                  <span>Approved dates and instructional days</span>
                </li>
                <li>
                  <strong>Programs, subjects and sections</strong>
                  <span>Supplied catalogs and confirmed cohort records</span>
                </li>
                <li>
                  <strong>Faculty and availability</strong>
                  <span>Assigned subjects, windows and workload limits</span>
                </li>
                <li>
                  <strong>Offerings and rooms</strong>
                  <span>Confirmed classes and verified room suitability</span>
                </li>
                <li>
                  <strong>Scheduling rules</strong>
                  <span>Teaching windows, shared scope and fixed commitments</span>
                </li>
              </ul>
              <p>
                Readiness is checked from saved records; this overview does not assume any item is
                complete.
              </p>
            </section>
          </div>
        )}
        <WakingNotice show={waking} pending={loading} />
        {loading && <ClassSyncSkeleton label="Loading academic records" />}
      </section>
      )}
      {createOpen && (
        <Modal title="Create academic period" onClose={closeCreate}>
          <form
            className="modal-body academic-create-period"
            ref={fields.ref}
            noValidate
            onSubmit={fields.submit(create)}
          >
            <label>
              Academic period title <span className="academic-field-indicator" aria-hidden="true">Required</span>
              <input
                name="title"
                required
                maxLength={160}
                placeholder="AY 2026-2027 · 1st Semester"
                value={title}
                disabled={busy}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className="academic-checkbox">
              <input
                type="checkbox"
                checked={includeCatalog}
                disabled={busy}
                aria-describedby="academic-catalog-help"
                onChange={(e) => setIncludeCatalog(e.target.checked)}
              />
              Include the supplied program and room catalog <span className="academic-field-indicator" aria-hidden="true">Optional</span>
            </label>
            <p className="muted" id="academic-catalog-help">
              Adds program and room names only; availability, capacity and curriculum stay
              unconfirmed.
            </p>
            {createError && (
              <AlertBanner title="Period not created">{createError}</AlertBanner>
            )}
            <div className="modal-actions">
              <Button type="button" variant="secondary" disabled={busy} onClick={closeCreate}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy} loading={busy}>
                {busy ? 'Creating period…' : 'Create Period'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {hasSelectedPeriod && !snapshot && (
        <CommandBar label="Period selection">{periodControls}</CommandBar>
      )}
      {error && (
        <div className="scheduler-error" role="alert">
          <p>{error}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setError('');
              setLoading(true);
              markAcademicWrite();
                setRetry((n) => n + 1);
            }}
          >
            Reload academic data
          </Button>
        </div>
      )}
      {revalidating && snapshot && (
        <p role="status" className="muted">
          Updating saved records…
        </p>
      )}
      {snapshot && (
        <div className="academic-snapshot" key={epoch} inert={revalidating}>
          {checked && !setupLanding && <ReadinessSummary checked={checked} />}
          {setupLanding ? (
            <AcademicPeriodSetup
              note={`${appMode === 'institutional' ? 'Institutional workspace' : 'Development sandbox'} · ${workspaceNote}`}
              periodControls={unified ? periodControls : undefined}
              actions={readinessActions}
              notices={checked && <ReadinessSummary checked={checked} />}
              snapshot={snapshot}
              readiness={checked}
              onCloned={(id) => {
                setEditing(null);
                setChecked(null);
                setSnapshot(null);
                setLoading(true);
                onPeriod(id);
              }}
              editing={editing}
              editingKind={editingKind}
              onEdit={(nextKind, id) => {
                setEditingKind(nextKind);
                setEditing(id);
                setNotice('');
              }}
              onCancel={() => setEditing(null)}
              onReload={() => {
                setEditing(null);
                setSnapshot(null);
                setLoading(true);
                setError('');
                markAcademicWrite();
                setRetry((n) => n + 1);
              }}
              onSaved={(next) => {
                setSnapshot(next);
                setEditing(null);
                setChecked(null);
                setNotice('Academic record saved. Existing drafts are unchanged.');
              }}
            />
          ) : (
            <section className="academic-records" aria-label={`${current.label} records`}>
              <CommandBar label={`${current.label} filters`}>
                {periodControls}
                <CommandField label="Search records" wide>
                  <input type="search" value={recordSearch} placeholder={`Search ${current.label.toLowerCase()}`} onChange={(e) => { setRecordSearch(e.target.value); setPage(0); }} />
                </CommandField>
                {scopedKinds.includes(kind) && <>
                  <WorkspaceSelect
                    label="Institute"
                    value={instituteFilter}
                    options={[{ value: 'all', label: 'All institutes' }, ...INSTITUTES.map((code) => ({ value: code, label: code }))]}
                    onChange={(value) => { setInstituteFilter(value); setProgramFilter('all'); setPage(0); }}
                  />
                  <WorkspaceSelect
                    label="Program"
                    value={programFilter}
                    options={[{ value: 'all', label: 'All programs' }, ...programChoices.map((p) => ({ value: p.id, label: p.acronym }))]}
                    onChange={(value) => { setProgramFilter(value); setPage(0); }}
                  />
                </>}
                {['subjects', 'sections', 'offerings'].includes(kind) && (
                  <WorkspaceSelect
                    label="Year level"
                    value={yearFilter}
                    options={[{ value: 'all', label: 'All years' }, ...[1, 2, 3, 4].map((year) => ({ value: String(year), label: yearName(year) }))]}
                    onChange={(value) => { setYearFilter(value as typeof yearFilter); setPage(0); }}
                  />
                )}
                {kind === 'offerings' && (
                  <WorkspaceSelect
                    label="Section"
                    value={sectionFilter}
                    options={[{ value: 'all', label: 'All sections' }, ...sections.flatMap((section) => section.kind === 'sections' ? [{ value: section.id, label: academicLabel(section, snapshot!) }] : [])]}
                    onChange={(value) => { setSectionFilter(value); setPage(0); }}
                  />
                )}
                <WorkspaceSelect
                  label="Record status"
                  value={recordFilter}
                  options={[{ value: 'all', label: 'All records' }, { value: 'active', label: 'Active records' }, { value: 'inactive', label: 'Inactive records' }]}
                  onChange={(value) => { setRecordFilter(value as typeof recordFilter); setPage(0); }}
                />
              </CommandBar>
              <FilterChips
                filters={activeFilters}
                onClearAll={clearFilters}
                count={`${matching.length} ${current.label.toLowerCase()}`}
              />
              {kind === 'resources' && (
                <div className="section-bar">
                  <p role="status" className="academic-record-count">{verifiedRooms}/{schedulableRooms.length} schedulable rooms ready · {excludedRooms.length} excluded spaces preserved</p>
                  <Button type="button" variant="secondary" disabled={busy || roomsNeedingVerification.length === 0} loading={busy} onClick={verifySchedulableRooms}>Verify Schedulable Rooms</Button>
                </div>
              )}
              {!matching.length && (
                <p>
                  No {current.label.toLowerCase()}{' '}
                  {recordFilter !== 'all'
                    ? 'match this status.'
                    : 'saved for this period. Add the records required by the intended timetable.'}
                </p>
              )}
              {visible.length > 0 && (
                <AcademicRecordTable
                  kind={kind}
                  label={current.label}
                  snapshot={snapshot}
                  entries={visible}
                  busy={busy}
                  onEdit={(id) => {
                    setEditingKind(kind);
                    setEditing(id);
                    setNotice('');
                  }}
                  onDelete={(entry) => void removeRecord(entry)}
                />
              )}
              {matching.length > 20 && (
                <nav className="draft-actions" aria-label="Academic record pagination">
                  <Button
                    variant="secondary"
                    disabled={!page}
                    onClick={() => setPage((n) => n - 1)}
                  >
                    Previous
                  </Button>
                    <span>
                    {page * 20 + 1}–{Math.min(page * 20 + 20, matching.length)} of {matching.length}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={(page + 1) * 20 >= matching.length}
                    onClick={() => setPage((n) => n + 1)}
                  >
                    Next
                  </Button>
                </nav>
              )}
            </section>
          )}
          {!setupLanding && editing !== null && (
<AcademicRecordEditor
              drawer
              key={`${periodId}:${editingKind}:${editing}`}
              kind={editingKind}
              snapshot={snapshot}
              existing={editRecord}
              onCancel={() => setEditing(null)}
              onReload={() => {
                setEditing(null);
                setSnapshot(null);
                setLoading(true);
                setError('');
                markAcademicWrite();
                setRetry((n) => n + 1);
              }}
              onSaved={(next) => {
                setSnapshot(next);
                setEditing(null);
                setChecked(null);
                setNotice('Academic record saved. Existing drafts are unchanged.');
              }}
            />
          )}
          <p
            role="status"
            tabIndex={-1}
            ref={feedback}
            className={notice ? 'save-notice' : 'save-notice save-notice--empty'}
          >
            {notice && <CheckCircle2 size={18} aria-hidden="true" />}
            {notice}
          </p>
          {!setupLanding && (
            <>
              <Link
                className="text-action"
                to={`/admin/academic?period=${encodeURIComponent(periodId)}#stage-0`}
              >
                Term calendar (Stage 0)
              </Link>
              <MetaDetails summary="Source and revision">
                <p>Source revision {snapshot.period.revision}</p>
              </MetaDetails>
            </>
          )}
        </div>
      )}
      {!unified && (
        <MetaDetails summary="About this workspace">
          <p>
            <strong>
              {appMode === 'institutional' ? 'Institutional workspace' : 'Development sandbox'}
            </strong>{' '}
            · {workspaceNote}
          </p>
        </MetaDetails>
      )}
      {setupLanding && appMode === 'sandbox' && (
        <section className="academic-dev-tools" id="sample-scenario" aria-label="Development tools">
          <p className="academic-setup__eyebrow">Development tools</p>
          <AcademicFixtureImport />
        </section>
      )}
    </div>
  );
}
