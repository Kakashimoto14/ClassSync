import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Armchair,
  Info,
  MoreHorizontal,
  ShieldAlert,
  Sparkles,
  Wrench,
  Zap,
  Wand2,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { EmptyStateCard } from '../components/ui/EmptyStateCard';
import { InlineError } from '../components/ui/InlineError';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useScheduleWorkspace } from '../lib/use-schedule-workspace';
import { addDays, calendarDateLabel, manilaTime } from '../lib/calendar-model';
import { mondayOf } from '../lib/week-entries';
import {
  issueCategories,
  issueRoom,
  issueStatusLabel,
  issueTime,
  listIssues,
  reportIssue,
  schedulableRooms,
  type FacilityIssue,
  type IssueCategory,
} from '../lib/facility-issues';
import { roomBadge } from '../lib/teacher-load';
import { FailureBanner } from '../components/ui/AlertBanner';
import { useFailure } from '../lib/failure';
import { useFieldErrors } from '../lib/field-errors';
import { issueTone } from './teacher/status';
import { PeriodSelect, TeacherHeader } from './teacher/parts';
import './teacher/teacher-redesign.css';
import './teacher-workspace.css';

const categoryIcons: Record<IssueCategory, LucideIcon> = {
  equipment: Wrench,
  electrical: Zap,
  furniture: Armchair,
  cleanliness: Sparkles,
  safety: ShieldAlert,
  other: MoreHorizontal,
};
const categoryChips: Record<IssueCategory, string> = {
  equipment: 'Equipment',
  electrical: 'Electrical',
  furniture: 'Furniture',
  cleanliness: 'Cleanliness',
  safety: 'Safety',
  other: 'Other',
};
const templates: Array<{ label: string; text: string; category: IssueCategory }> = [
  { label: 'Projector / display not working', text: 'The projector or display is not working.', category: 'equipment' },
  { label: 'Air conditioning issue', text: 'The air conditioning is not cooling the room properly.', category: 'electrical' },
  { label: 'Power outlets / wiring', text: 'Power outlets are not working.', category: 'electrical' },
  { label: 'Missing chairs / desks', text: 'Chairs or desks are missing from the room.', category: 'furniture' },
];

export function TeacherIssueReportPage() {
  const fields = useFieldErrors();
  const workspace = useScheduleWorkspace('teacher');
  const [selected, setSelected] = useState('');
  const [room, setRoom] = useState('');
  const [category, setCategory] = useState<IssueCategory>('equipment');
  const [description, setDescription] = useState('');
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useFailure();
  const [notice, setNotice] = useState('');
  const [issues, setIssues] = useState<FacilityIssue[] | null>(null);
  const [listError, setListError] = useState('');
  const [reload, setReload] = useState(0);
  const [tab, setTab] = useState<'new' | 'mine'>('new');
  const [otherDate, setOtherDate] = useState(false);
  const event = workspace.records.find((item) => item.id === selected);
  const [params] = useSearchParams();
  const requested = params.get('occurrence') ?? '';
  const prefilled = useRef(false);

  // A changed report is a new submission; an unchanged retry keeps its key.
  useEffect(() => setKey(crypto.randomUUID()), [event?.id, room, category, description]);
  useEffect(() => {
    const controller = new AbortController();
    setListError('');
    listIssues('teacher', controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setIssues(value.issues);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setListError(failure.message);
      });
    return () => controller.abort();
  }, [reload]);

  function chooseClass(id: string) {
    setSelected(id);
    const next = workspace.records.find((item) => item.id === id);
    if (next && schedulableRooms.some((item) => item.id === next.room.id)) setRoom(next.room.id);
  }
  // Prefill once, after the classes arrive, and never over a choice already made.
  useEffect(() => {
    if (prefilled.current || !requested) return;
    if (!workspace.records.some((item) => item.id === requested)) return;
    prefilled.current = true;
    if (!selected && !room) chooseClass(requested);
  });
  const requestedMissing =
    Boolean(requested) &&
    !workspace.loading &&
    !workspace.error &&
    !workspace.records.some((item) => item.id === requested);
  // This week's published classes by default; any other date is one click away.
  const monday = mondayOf(workspace.date);
  const classes = workspace.records
    .filter((item) => otherDate || (item.date >= monday && item.date < addDays(monday, 7)) || item.id === selected)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));

  function applyTemplate(template: (typeof templates)[number]) {
    setCategory(template.category);
    setDescription((current) =>
      current.includes(template.text) ? current : current.trim() ? `${current.trim()} ${template.text}` : template.text,
    );
  }

  async function submit(submitEvent: FormEvent) {
    submitEvent.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await reportIssue({
        id: key,
        room_id: room,
        category,
        description: description.trim(),
        ...(event
          ? {
              period_id: workspace.context.period,
              occurrence_id: event.id,
              occurrence_date: event.date,
            }
          : {}),
      });
      setDescription('');
      setSelected('');
      setNotice('Report sent. An Administrator will review it.');
      setReload((value) => value + 1);
    } catch (failure) {
      if (fields.place(failure)) return;
      setError(
        failure instanceof Error
          ? failure.message
          : 'The report was not confirmed. Check your reports before retrying.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tw-page tw-issue">
      <TeacherHeader title="Report a Classroom Issue">
        <PeriodSelect
          periods={workspace.periods}
          value={workspace.context.period}
          onChange={(id) => workspace.change({ period: id })}
        />
      </TeacherHeader>
      <div className="tw-tabs" role="tablist" aria-label="Report sections">
        <button type="button" role="tab" id="tab-new" aria-selected={tab === 'new'} aria-controls="panel-new" onClick={() => setTab('new')}>
          New Report
        </button>
        <button type="button" role="tab" id="tab-mine" aria-selected={tab === 'mine'} aria-controls="panel-mine" onClick={() => setTab('mine')}>
          My Reports{issues ? ` (${issues.length})` : ''}
        </button>
      </div>
      <div className="tw-issue-grid">
        <section
          className="tw-card tw-panel issue-report__form"
          id="panel-new"
          role="tabpanel"
          aria-labelledby="tab-new"
          data-active={tab === 'new' || undefined}
          aria-busy={busy}
        >
          <h2 id="new-issue-heading">Report an Issue</h2>
          <p className="tw-info">
            <Info size={16} aria-hidden="true" />
            Sent to Campus Admin · Does not alter your published schedule
          </p>
          {notice && <p role="status">{notice}</p>}
          {workspace.error && (
            <InlineError title="Couldn't load your classes" message="You can still report a room." onRetry={workspace.retry} />
          )}
          {requestedMissing && (
            <p role="status">That class is not in the loaded dates. Choose the class or room below.</p>
          )}
          <form className="tw-form" ref={fields.ref} noValidate onSubmit={fields.submit(submit)}>
            <div className="tw-form__field">
              <label htmlFor="issue-class">Link to a scheduled class (optional)</label>
              <select id="issue-class" value={selected} onChange={(e) => chooseClass(e.target.value)}>
                <option value="">No specific class</option>
                {classes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {calendarDateLabel(item.date)} · {manilaTime(item.starts_at)} · {item.subject.code} · {item.section.name} · {item.room.name}
                  </option>
                ))}
              </select>
              {!otherDate ? (
                <button type="button" className="tw-link-button" onClick={() => setOtherDate(true)}>
                  Show classes from other dates
                </button>
              ) : (
                <label className="tw-field tw-field--inline">
                  <span className="tw-field__label">Classes around</span>
                  <input
                    type="date"
                    value={workspace.date}
                    onChange={(e) => e.target.value && workspace.change({ date: e.target.value })}
                  />
                </label>
              )}
            </div>
            <div className="tw-form__field">
              <label htmlFor="issue-room">Room</label>
              <select id="issue-room" name="room_id" required value={room} onChange={(e) => setRoom(e.target.value)}>
                <option value="">Choose a room</option>
                {schedulableRooms.map((item) => (
                  <option key={item.id} value={item.id}>
                    {roomBadge(item)}
                  </option>
                ))}
              </select>
            </div>
            <fieldset className="tw-form__field tw-categories">
              <legend>Issue type</legend>
              <div role="radiogroup" aria-label="Issue type" className="tw-presets">
                {(Object.keys(issueCategories) as IssueCategory[]).map((value) => {
                  const Icon = categoryIcons[value];
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={category === value}
                      className="tw-chip"
                      onClick={() => setCategory(value)}
                    >
                      <Icon size={16} aria-hidden="true" />
                      {categoryChips[value]}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <div className="tw-form__field">
              <span className="tw-form__hint" id="template-hint">
                Quick templates
              </span>
              <div className="tw-presets" role="group" aria-labelledby="template-hint">
                {templates.map((template) => (
                  <button key={template.label} type="button" className="tw-chip tw-chip--soft" onClick={() => applyTemplate(template)}>
                    <Wand2 size={14} aria-hidden="true" />
                    {template.label}
                  </button>
                ))}
              </div>
              <label htmlFor="issue-description">Describe the issue</label>
              <textarea
                id="issue-description"
                name="description"
                required
                minLength={3}
                maxLength={2000}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <FailureBanner failure={error} />
            <Button type="submit" loading={busy} disabled={busy}>
              {busy ? 'Sending report…' : 'Submit report'}
            </Button>
          </form>
        </section>
        <section
          className="tw-card tw-panel"
          id="panel-mine"
          role="tabpanel"
          aria-labelledby="tab-mine"
          data-active={tab === 'mine' || undefined}
        >
          <h2 id="own-issues-heading">My Submitted Reports</h2>
          {listError ? (
            <InlineError title="Couldn't load your reports" message={listError} onRetry={() => setReload((value) => value + 1)} />
          ) : !issues ? (
            <ClassSyncSkeleton rows={2} label="Loading your reports" />
          ) : issues.length ? (
            <ul className="tw-report-list">
              {issues.map((issue) => (
                <li key={issue.id} className="tw-report">
                  <div className="tw-report__top">
                    <strong>
                      {issueRoom(issue.room_id) ? roomBadge(issueRoom(issue.room_id)!) : issue.room_id}
                    </strong>
                    <StatusBadge tone={issueTone[issue.status]}>{issueStatusLabel[issue.status]}</StatusBadge>
                  </div>
                  <p className="tw-muted" data-numeric>
                    {issueCategories[issue.category]} · {issueTime(issue.created_at)}
                  </p>
                  <p>{issue.description}</p>
                  {issue.resolution_note && (
                    <p className="tw-report__note">
                      <span className="tw-request__label">Administrator note</span>
                      {issue.resolution_note}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyStateCard
              icon={ShieldAlert}
              title="You have not reported any issues"
              detail="Reports you submit appear here with their status."
              action={
                <button type="button" className="button button--secondary" onClick={() => setTab('new')}>
                  Start a report
                </button>
              }
            />
          )}
          <Link className="tw-link" to="/teacher/notifications">
            See report updates in Alerts →
          </Link>
        </section>
      </div>
    </div>
  );
}
