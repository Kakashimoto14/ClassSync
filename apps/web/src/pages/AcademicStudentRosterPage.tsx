import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { loadAcademicRoster, createAcademicRosterStudent,
  updateAcademicRosterStudent, deleteAcademicRosterStudent,
  type AcademicPeriod, type AcademicRosterPage, type RosterStudentWrite } from '../lib/academic-api';
import { Button } from '../components/ui/Button';
import { InlineError } from '../components/ui/InlineError';
import { DataTable } from '../components/ui/DataTable';
import { PageHeader } from '../components/layout/PageHeader';
import { CommandBar, CommandField } from '../components/layout/CommandBar';
import { FilterChips, FilterDisclosure } from '../components/workspace/FilterChips';
import './roster.css';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { appMode } from '../config/runtime-config';
import { FailureBanner } from '../components/ui/AlertBanner';
import { useFailure } from '../lib/failure';
import { defaultAdminPeriod, fetchPeriods, periodChoices } from '../lib/admin-queries';
import { setActivePeriod } from '../lib/active-period';
import { AcademicSetupTabs } from './AcademicSetupTabs';
import { useAppQueryClient, useAuthorityKey } from '../lib/app-query';
import { useFieldErrors } from '../lib/field-errors';
import { formatStudentNumber } from '../auth/student-number';
import { NAME_PATTERN } from './roster-fields';
import { useConfirm } from '../components/ui/ConfirmDialog';
import { EmailLink } from '../components/ui/CopyValue';

const RosterImportDialog = lazy(() =>
  import('./RosterImportDialog').then((module) => ({ default: module.RosterImportDialog })),
);
const BULK_LIMIT = 500;
const statusLabels = { active: 'Active', inactive: 'Inactive', unverified: 'Unverified' } as const;

type StudentForm = Omit<RosterStudentWrite, 'expected_period_revision'>;
const blankStudent = (): StudentForm => ({
  student_id: '', full_name: '', email: '', year_level: 1, section_id: '',
  enrollment_status: 'unverified',
});

export function AcademicStudentRosterPage() {
  const fields = useFieldErrors();
  const [periods, setPeriods] = useState<AcademicPeriod[]>([]);
  const [periodId, setPeriodId] = useState('');
  const [page, setPage] = useState<AcademicRosterPage | null>(null);
  const [search, setSearch] = useState('');
  const [year, setYear] = useState('all');
  const [section, setSection] = useState('all');
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const [deletingId, setDeletingId] = useState('');
  const [error, setError] = useFailure();
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [statusFilter, setStatusFilter] = useState<'all' | StudentForm['enrollment_status']>('all');
  const [notice, setNotice] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [form, setForm] = useState<StudentForm>(blankStudent);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState<StudentForm['enrollment_status']>('active');
  const [importOpen, setImportOpen] = useState(false);

  const client = useAppQueryClient();
  const authority = useAuthorityKey();
  useEffect(() => {
    if (appMode !== 'institutional') return;
    let ignore = false;
    fetchPeriods(client, authority).then((result) => {
      if (ignore) return;
      setPeriods(result.periods);
      setPeriodId((current) => current || defaultAdminPeriod(result.periods));
    }).catch((cause: unknown) => {
      if (!ignore) setLoadError(cause instanceof Error ? cause.message : 'Roster periods could not be loaded.');
    }).finally(() => { if (!ignore) setLoading(false); });
    return () => { ignore = true; };
  }, [reload, client, authority]);

  useEffect(() => {
    if (appMode !== 'institutional' || !periodId) return;
    let ignore = false;
    setLoading(true);
    setError('');
    setLoadError('');
    loadAcademicRoster(periodId, {
      limit: 20, offset, search,
      ...(year === 'all' ? {} : { year_level: Number(year) }),
      ...(section === 'all' ? {} : { section_id: section }),
      ...(statusFilter === 'all' ? {} : { status: statusFilter }),
    }).then((result) => {
      if (ignore) return;
      // A filtered page can empty out (for example after activation): step back.
      if (!result.items.length && offset > 0) setOffset(Math.max(0, offset - 20));
      else setPage(result);
    })
      .catch((cause: unknown) => { if (!ignore) setLoadError(cause instanceof Error ? cause.message : 'Roster could not be loaded.'); })
      .finally(() => { if (!ignore) setLoading(false); });
    return () => { ignore = true; };
  }, [periodId, offset, search, year, section, statusFilter, reload, setError]);

  if (appMode !== 'institutional') {
    return <section className="workspace-card">
      <h2>Student roster</h2>
      <p>Roster records are available in the connected institutional workspace.</p>
    </section>;
  }

  const activeSections = (page?.sections ?? []).filter((item) => item.active);
  const sectionsForYear = activeSections.filter((item) => item.year_level === form.year_level);
  const busy = saving || Boolean(deletingId);
  const rows = page?.items ?? [];
  const pageIds = rows.map((item) => item.student_id);
  const unverified = rows.filter((item) => item.enrollment_status === 'unverified');
  // The server rejects a whole batch if one student lacks a name or email.
  const activatable = unverified.filter((item) => item.display_name && item.registered_email);
  const pageSelected = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));
  const toggle = (ids: string[], on: boolean) =>
    setSelected((current) =>
      on ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.includes(id)));
  async function applyBulkStatus(status: StudentForm['enrollment_status']) {
    if (!page || busy || !selected.length || selected.length > BULK_LIMIT) return;
    const confirmed = await confirm({
      title: `Set ${selected.length} ${selected.length === 1 ? 'student' : 'students'} to ${status}?`,
      message: 'Each selected roster record changes status immediately. You can change them back later.',
      confirmLabel: `Set to ${status}`,
      tone: 'primary',
    });
    if (!confirmed || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { bulkRosterStatus } = await import('../lib/admin-operations-api');
      const result = await bulkRosterStatus(periodId, {
        expected_period_revision: page.period_revision,
        student_ids: selected,
        enrollment_status: status,
      });
      setSelected([]);
      await reloadRoster(offset);
      setNotice(`${result.updated} students updated · ${result.skipped} already ${status}.`);
    } catch (cause) {
      setError(cause, 'Selected students could not be updated.');
    } finally {
      setSaving(false);
    }
  }
  function beginCreate() {
    const firstSection = activeSections[0];
    setEditingId('');
    setForm({ ...blankStudent(), ...(firstSection ? {
      year_level: firstSection.year_level, section_id: firstSection.id,
    } : {}) });
    setFormOpen(true);
    setError('');
    setNotice('');
  }
  function beginEdit(item: AcademicRosterPage['items'][number]) {
    setEditingId(item.student_id);
    setForm({
      student_id: item.student_id,
      full_name: item.display_name ?? '',
      email: item.registered_email ?? '',
      year_level: item.year_level,
      section_id: item.section_id,
      enrollment_status: item.enrollment_status,
    });
    setFormOpen(true);
    setError('');
    setNotice('');
  }
  async function reloadRoster(nextOffset: number): Promise<void> {
    const result = await loadAcademicRoster(periodId, {
      limit: 20, offset: nextOffset, search,
      ...(year === 'all' ? {} : { year_level: Number(year) }),
      ...(section === 'all' ? {} : { section_id: section }),
      ...(statusFilter === 'all' ? {} : { status: statusFilter }),
    });
    if (!result.items.length && nextOffset > 0) return reloadRoster(Math.max(0, nextOffset - 20));
    setPage(result);
    setOffset(nextOffset);
  }
  async function saveStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!page || saving || deletingId) return;
    setSaving(true);
    setError('');
    setNotice('');
    const body: RosterStudentWrite = {
      ...form,
      student_id: form.student_id.trim(),
      full_name: form.full_name.trim().replace(/\s+/g, ' '),
      email: form.email.trim().toLowerCase(),
      expected_period_revision: page.period_revision,
    };
    try {
      if (editingId) {
        await updateAcademicRosterStudent(periodId, editingId, body);
        await reloadRoster(offset);
        setNotice(`Student ${body.student_id} updated.`);
      } else {
        const result = await createAcademicRosterStudent(periodId, body);
        await reloadRoster(0);
        setNotice(result.continuing
          ? `Student ${body.student_id} already had a university record and is now enrolled in this period. Status stays ${result.enrollment_status}.`
          : `Student ${body.student_id} added to the roster.`);
      }
      setFormOpen(false);
      setEditingId('');
    } catch (cause) {
      if (!fields.place(cause)) setError(cause, 'Student record could not be saved.');
    } finally {
      setSaving(false);
    }
  }
  async function markActive(item: AcademicRosterPage['items'][number]) {
    if (!page || saving || deletingId || !item.registered_email || !item.display_name) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await updateAcademicRosterStudent(periodId, item.student_id, {
        student_id: item.student_id,
        full_name: item.display_name,
        email: item.registered_email,
        year_level: item.year_level,
        section_id: item.section_id,
        enrollment_status: 'active',
        expected_period_revision: page.period_revision,
      });
      await reloadRoster(offset);
      setNotice(`Student ${item.student_id} is now active and can be provisioned for sign-in.`);
    } catch (cause) {
      setError(cause, 'Student status could not be updated.');
    } finally {
      setSaving(false);
    }
  }
  async function removeStudent(item: AcademicRosterPage['items'][number]) {
    if (!page || saving || deletingId) return;
    const confirmed = await confirm({
      title: `Delete ${item.display_name ?? item.student_id}?`,
      message: `${item.student_id} is removed from this roster. This cannot be undone.`,
      confirmLabel: 'Delete student',
    });
    if (!confirmed || saving) return;
    setDeletingId(item.student_id);
    setError('');
    setNotice('');
    try {
      const nextOffset = offset > 0 && offset >= page.total - 1 ? Math.max(0, offset - 20) : offset;
      await deleteAcademicRosterStudent(periodId, item.student_id, page.period_revision);
      toggle([item.student_id], false);
      await reloadRoster(nextOffset);
      setNotice(`Student ${item.student_id} deleted from the roster.`);
    } catch (cause) {
      setError(cause, 'Student record could not be deleted.');
    } finally {
      setDeletingId('');
    }
  }

  return <section className="page-view student-roster" aria-labelledby="student-roster-title">
    {confirmDialog}
    <PageHeader title="Student roster" titleId="student-roster-title"
      meta={page && <span>{page.total} {statusFilter === 'all' ? 'roster' : statusFilter} records · 20 per page</span>}/>
    <AcademicSetupTabs current="roster" period={periodId}/>
    <CommandBar label="Roster filters">
      <CommandField label="Search roster" wide><input type="search" value={search} placeholder="Name, student ID, or email" onChange={(event) => { setSearch(event.target.value); setOffset(0); }}/></CommandField>
      <FilterDisclosure label="Roster filters" count={(year !== 'all' ? 1 : 0) + (section !== 'all' ? 1 : 0) + (statusFilter !== 'all' ? 1 : 0)}
        onClear={() => { setYear('all'); setSection('all'); setStatusFilter('all'); setOffset(0); setSelected([]); }}>
      <CommandField label="Academic period"><select value={periodId} onChange={(event) => { if (event.target.value) setActivePeriod(event.target.value); setPeriodId(event.target.value); setOffset(0); setFormOpen(false); setSelected([]); }}>
        {!periodId && <option value="">Choose a period</option>}{periodChoices(periods).map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
      </select></CommandField>
      <CommandField label="Year level"><select value={year} onChange={(event) => { setYear(event.target.value); setOffset(0); }}>
        <option value="all">All years</option>{[1, 2, 3, 4].map((value) => <option key={value} value={value}>{value}{value === 1 ? 'st' : value === 2 ? 'nd' : value === 3 ? 'rd' : 'th'} Year</option>)}
      </select></CommandField>
      <CommandField label="Section"><select value={section} onChange={(event) => { setSection(event.target.value); setOffset(0); }}>
        <option value="all">All sections</option>{page?.sections.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select></CommandField>
      <CommandField label="Status"><select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value as typeof statusFilter); setOffset(0); setSelected([]); }}>
        <option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="unverified">Unverified</option>
      </select></CommandField>
      </FilterDisclosure>
      <div className="command-bar__end">
        <Button type="button" variant="secondary" disabled={!page || loading || busy} onClick={() => { setNotice(''); setImportOpen(true); }}>Import CSV</Button>
        {/* While rows are selected the bulk bar carries the one solid action. */}
        <Button type="button" variant={selected.length ? 'secondary' : 'primary'} disabled={!page || loading || saving || Boolean(deletingId)} onClick={beginCreate}>+ Add Student</Button>
      </div>
    </CommandBar>
    {(year !== 'all' || section !== 'all' || statusFilter !== 'all') && <FilterChips
      filters={[
        ...(year !== 'all' ? [{ key: 'y', label: 'Year', value: `Year ${year}`, onClear: () => { setYear('all'); setOffset(0); } }] : []),
        ...(section !== 'all' ? [{ key: 's', label: 'Section', value: page?.sections.find((item) => item.id === section)?.label ?? section, onClear: () => { setSection('all'); setOffset(0); } }] : []),
        ...(statusFilter !== 'all' ? [{ key: 'st', label: 'Status', value: statusFilter[0].toUpperCase() + statusFilter.slice(1), onClear: () => { setStatusFilter('all'); setOffset(0); setSelected([]); } }] : []),
      ]}
      onClearAll={() => { setYear('all'); setSection('all'); setStatusFilter('all'); setOffset(0); setSelected([]); }}/>}
    {notice && <p role="status" aria-live="polite">{notice}</p>}
    {loading && <ClassSyncSkeleton label="Loading student roster" />}
    {loadError && <InlineError title="Couldn't load the roster" message={loadError}
      onRetry={() => { setLoadError(''); setLoading(true); setReload((value) => value + 1); }}/>}
    {!formOpen && <FailureBanner failure={error} />}
    {formOpen && <form className="student-roster-form" aria-label={editingId ? 'Edit student' : 'Add student'} ref={fields.ref} noValidate onSubmit={fields.submit(saveStudent)}>
      <h3>{editingId ? `Edit ${editingId}` : 'Add student'}</h3>
      {!editingId && <p>To enroll a student from an earlier period, enter the same student ID, name and email. Their university record and status are not changed.</p>}
      <label>Full name<input name="full_name" required maxLength={160} pattern={NAME_PATTERN} title="Enter the student’s name in letters." autoComplete="off" value={form.full_name} placeholder="e.g., Juan Dela Cruz" onChange={(event) => setForm({ ...form, full_name: event.target.value })}/><small>Enter the student’s registered full name. Required.</small></label>
      <label>Student ID<input name="student_id" required title="Use the format 24-00001." pattern="[0-9]{2}-[0-9]{5}" maxLength={8} inputMode="numeric" autoComplete="off" value={form.student_id} placeholder="24-00001" onChange={(event) => setForm({ ...form, student_id: formatStudentNumber(event.target.value) })}/><small>Use the student number from the roster. Required.</small></label>
      <label>Email<input name="email" required type="email" maxLength={320} autoComplete="off" value={form.email} placeholder="e.g., juan.delacruz@gmail.com" onChange={(event) => setForm({ ...form, email: event.target.value })}/><small>Enter the roster contact email. A changed address is marked unverified. Required.</small></label>
      <label>Year level<select name="year_level" required value={form.year_level} onChange={(event) => {
        const nextYear = Number(event.target.value);
        const nextSection = activeSections.find((item) => item.year_level === nextYear);
        setForm({ ...form, year_level: nextYear, section_id: nextSection?.id ?? '' });
      }}>
        {[1, 2, 3, 4].map((value) => <option key={value} value={value}>{value}{value === 1 ? 'st' : value === 2 ? 'nd' : value === 3 ? 'rd' : 'th'} Year</option>)}
      </select><small>Choose the student’s current year. Required.</small></label>
      <label>Section<select name="section_id" required value={form.section_id} onChange={(event) => setForm({ ...form, section_id: event.target.value })}>
        <option value="">Choose a section</option>{sectionsForYear.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select><small>Only active sections for this year are listed. Required.</small></label>
      <label>Enrollment status<select value={form.enrollment_status} onChange={(event) => setForm({ ...form, enrollment_status: event.target.value as StudentForm['enrollment_status'] })}>
        <option value="active">Active</option><option value="inactive">Inactive</option><option value="unverified">Unverified</option>
      </select><small>Set the roster status. Required.</small></label>
      <FailureBanner failure={error} />
      <div className="draft-actions">
        <Button type="submit" disabled={saving || Boolean(deletingId)} loading={saving}>{editingId ? 'Save Student' : 'Add Student'}</Button>
        <Button type="button" variant="secondary" disabled={saving || Boolean(deletingId)} onClick={() => { setFormOpen(false); setEditingId(''); }}>Cancel</Button>
      </div>
    </form>}
    {!loading && !error && !loadError && page && !rows.length && <p>No roster records match these filters.</p>}
    {importOpen && <Suspense fallback={null}>
      <RosterImportDialog periodId={periodId} onClose={() => setImportOpen(false)} onImported={(count) => {
        setImportOpen(false);
        void reloadRoster(0)
          .then(() => setNotice(`${count} students imported.`))
          .catch(() => setError(`${count} students imported, but the roster could not be reloaded.`));
      }}/>
    </Suspense>}
    {!loading && page?.items.length ? <>
      <div className="student-roster-select">
        <Button type="button" variant="secondary" disabled={busy || !activatable.length} onClick={() => toggle(activatable.map((item) => item.student_id), true)}>Select unverified on this page</Button>
        {unverified.length > activatable.length && <small className="muted">{unverified.length - activatable.length} need a name and email before activation.</small>}
      </div>
      <DataTable
        label="Student roster"
        rows={rows}
        rowKey={(item) => item.student_id}
        columns={[
          {
            header: 'Select',
            unlabelled: true,
            head: <label className="student-roster-check"><input type="checkbox" aria-label="Select all students on this page" checked={pageSelected} disabled={busy} onChange={(event) => toggle(pageIds, event.target.checked)}/></label>,
            cell: (item) => <label className="student-roster-check"><input type="checkbox" aria-label={`Select ${item.student_id}`} checked={selected.includes(item.student_id)} disabled={busy} onChange={(event) => toggle([item.student_id], event.target.checked)}/></label>,
          },
          {
            header: 'Student',
            className: 'student-roster-name',
            cell: (item) => <span><strong>{item.display_name ?? 'Name not entered'}</strong><small>{item.registered_email ? <EmailLink address={item.registered_email} copy={false} /> : 'Email not entered'}</small></span>,
          },
          { header: 'Student ID', className: 'student-roster-id', cell: (item) => <span data-numeric="">{item.student_id}</span> },
          { header: 'Section', className: 'student-roster-section', cell: (item) => <span>{item.section_label}<small>Year {item.year_level}</small></span> },
          {
            header: 'Enrollment',
            className: 'student-roster-status',
            cell: (item) => <StatusBadge tone={item.enrollment_status === 'active' ? 'success' : 'warning'}>{statusLabels[item.enrollment_status]}</StatusBadge>,
          },
          {
            header: 'Actions',
            unlabelled: true,
            cell: (item) => {
              const incomplete = !item.registered_email || !item.display_name;
              return <div>
                <div className="row-actions">
                  {item.enrollment_status !== 'active' &&
                    <Button type="button" variant="secondary" aria-label={`Activate ${item.student_id}`} disabled={saving || Boolean(deletingId) || incomplete} aria-describedby={incomplete ? `activate-hint-${item.student_id}` : undefined} onClick={() => void markActive(item)}>Activate</Button>}
                  <Button type="button" variant="secondary" aria-label={`Edit ${item.student_id}`} disabled={saving || Boolean(deletingId)} onClick={() => beginEdit(item)}>Edit</Button>
                  <Button type="button" variant="ghost" aria-label={`Delete ${item.student_id}`} loading={deletingId === item.student_id} disabled={saving || Boolean(deletingId)} onClick={() => void removeStudent(item)}>Delete</Button>
                </div>
                {item.enrollment_status !== 'active' && incomplete && <small className="student-roster-hint" id={`activate-hint-${item.student_id}`}>Add the student’s name and institutional email first.</small>}
              </div>;
            },
          },
        ]}
      />
      <div className="student-roster-pagination" aria-label="Roster pagination">
        <Button variant="secondary" disabled={offset === 0 || loading || saving || Boolean(deletingId)} onClick={() => setOffset((value) => Math.max(0, value - 20))}>Previous</Button>
        <span>{offset + 1}–{Math.min(offset + page.items.length, page.total)} of {page.total}</span>
        <Button variant="secondary" disabled={offset + 20 >= page.total || loading || saving || Boolean(deletingId)} onClick={() => setOffset((value) => value + 20)}>Next</Button>
      </div>
    </> : null}
    {selected.length > 0 && <div className="bulk-bar" role="group" aria-label="Bulk roster actions">
      <strong role="status">{selected.length} selected</strong>
      <label>New status <select value={bulkStatus} onChange={(event) => setBulkStatus(event.target.value as StudentForm['enrollment_status'])}>
        <option value="active">Active</option><option value="inactive">Inactive</option><option value="unverified">Unverified</option>
      </select></label>
      <Button type="button" loading={saving} disabled={busy || loading || selected.length > BULK_LIMIT} onClick={() => void applyBulkStatus('active')}>Activate selected</Button>
      <Button type="button" variant="secondary" disabled={busy || loading || selected.length > BULK_LIMIT} onClick={() => void applyBulkStatus(bulkStatus)}>Apply to selected</Button>
      <Button type="button" variant="secondary" disabled={busy} onClick={() => setSelected([])}>Clear selection</Button>
      {selected.length > BULK_LIMIT && <small>Select at most {BULK_LIMIT} students at a time.</small>}
    </div>}
  </section>;
}
