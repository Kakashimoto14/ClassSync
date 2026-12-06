import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import './faculty-wizard.css';
import { Button } from '../components/ui/Button';
import { Disclosure } from '../components/ui/Disclosure';
import { revealHosts, useRevealHost } from '../lib/reveal-host';
import { SlideOverDrawer } from '../components/workspace/SlideOverDrawer';
import { AlertBanner, FailureBanner } from '../components/ui/AlertBanner';
import type { AcademicFaculty, Window } from '../../../../packages/shared-types/src/scheduling';
import { saveAcademicRecord, type AcademicSnapshot } from '../lib/academic-api';
import { academicRecords } from '../lib/academic-labels';
import { appMode } from '../config/runtime-config';
import { formatTime12h } from '../lib/time-format';
import { useFailure } from '../lib/failure';
import { useFieldErrors } from '../lib/field-errors';
import { isValidAccountEmail, normalizeAccountEmail } from '../auth/student-number';
import { accountRequest } from '../auth/account-actions';
import { CopyValue } from '../components/ui/CopyValue';

type Faculty = AcademicFaculty & { id: string; kind: 'faculty' };
type Entry = AcademicSnapshot['records'][number];

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const STARTS = Array.from({ length: 48 }, (_, index) => index * 30);
const ENDS = [...STARTS.slice(1), 1440];
const timeLabel = (minute: number) => (minute === 1440 ? '12:00 AM · midnight' : formatTime12h(minute));
const STEPS = ['Identity & subjects', 'Availability & workload', 'Readiness & invite'] as const;
const PRESETS: Array<{ label: string; days: number[]; start: number; end: number }> = [
  { label: 'Mon–Fri · 7:00 AM–5:00 PM', days: [0, 1, 2, 3, 4], start: 420, end: 1020 },
  { label: 'Mon–Sat · 8:00 AM–5:00 PM', days: [0, 1, 2, 3, 4, 5], start: 480, end: 1020 },
];

/** Per window index, the reason it cannot be saved: an empty range or an overlap on its day. */
function windowProblems(windows: Window[]): Map<number, string> {
  const problems = new Map<number, string>();
  windows.forEach((window, index) => {
    if (window.end <= window.start) {
      problems.set(index, 'End must be later than start.');
      return;
    }
    const clash = windows.findIndex(
      (other, otherIndex) =>
        otherIndex !== index && other.day === window.day && other.end > other.start &&
        other.start < window.end && window.start < other.end,
    );
    if (clash >= 0) problems.set(index, `Overlaps another ${DAYS[window.day]} window.`);
  });
  return problems;
}

const overlaps = (windows: Window[], next: Window) =>
  windows.some((w) => w.day === next.day && w.start < next.end && next.start < w.end);

/** Which wizard step holds a field named by a rejected save. */
function stepForField(field: string): number | null {
  const name = field.replace(/^(body\.)?(record\.)?/, '');
  if (/^(name|institutional_id|subject_ids|synthetic)\b/.test(name)) return 0;
  if (/^(availability|unavailable|preferred_days|max_|weekly_unit_cap)/.test(name)) return 1;
  if (/^(eligibility_verified|availability_verified|workload_verified|verification_reference|active)\b/.test(name)) return 2;
  return null;
}
function stepForMessage(message: string): number | null {
  if (/verif|reference/i.test(message)) return 2;
  if (/availab|unavailable|workload|daily|weekly|minutes|window/i.test(message)) return 1;
  if (/subject|eligib|name|identifier/i.test(message)) return 0;
  return null;
}

/** A step body: hidden while another step is shown, but kept mounted so values and validation survive. */
function StepPanel({ index, current, onReveal, headingRef, children }: {
  index: number;
  current: number;
  onReveal: (index: number) => void;
  headingRef: (node: HTMLHeadingElement | null) => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  useRevealHost(panel, () => onReveal(index));
  return (
    <section ref={panel} className="faculty-wizard__step" data-reveal-host="" hidden={current !== index} aria-labelledby={`faculty-step-${index}`}>
      <h3 id={`faculty-step-${index}`} ref={headingRef} tabIndex={-1} className="faculty-wizard__step-title">
        Step {index + 1} of {STEPS.length} · {STEPS[index]}
      </h3>
      {children}
    </section>
  );
}

/** Searchable, program-filtered subject picker with removable chips. */
export function SubjectPicker({ snapshot, value, onChange, defaultOpen = true }: {
  snapshot: AcademicSnapshot;
  value: string[];
  onChange: (ids: string[]) => void;
  defaultOpen?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [program, setProgram] = useState('');
  const subjects = useMemo(
    () => academicRecords(snapshot, 'subjects').flatMap((r) => (r.kind === 'subjects' ? [r] : [])),
    [snapshot],
  );
  const programs = useMemo(
    () => academicRecords(snapshot, 'programs').flatMap((p) =>
      p.kind === 'programs' && subjects.some((s) => s.program_ids?.includes(p.id)) ? [p] : []),
    [snapshot, subjects],
  );
  // Programs share subject codes (PAHFIT1 in every program): the acronym tells copies apart.
  const acronyms = useMemo(() => {
    const names = new Map(academicRecords(snapshot, 'programs').flatMap((p) => (p.kind === 'programs' ? [[p.id, p.acronym] as const] : [])));
    return new Map(subjects.map((s) => [s.id, (s.program_ids ?? []).map((id) => names.get(id)).filter(Boolean).join('/')]));
  }, [snapshot, subjects]);
  const tag = (id: string) => {
    const subject = subjects.find((s) => s.id === id);
    const acronym = acronyms.get(id);
    return subject ? (acronym ? `${subject.code} · ${acronym}` : subject.code) : id;
  };
  const needle = query.trim().toLowerCase();
  const shown = subjects.filter((s) =>
    (!program || s.program_ids?.includes(program)) &&
    (!needle || s.code.toLowerCase().includes(needle) || s.name.toLowerCase().includes(needle) ||
      (acronyms.get(s.id) ?? '').toLowerCase().includes(needle)));
  const toggle = (id: string, on: boolean) => onChange(on ? [...value, id] : value.filter((v) => v !== id));
  return (
    <Disclosure label="Eligible teaching subjects" count={value.length} defaultOpen={defaultOpen} className="subject-picker">
      {value.length > 0 && (
        <ul className="subject-picker__chips" aria-label="Selected subjects">
          {value.map((id) => {
            const label = tag(id);
            return (
              <li key={id}>
                <button type="button" className="subject-picker__chip" aria-label={`Remove ${label}`} onClick={() => toggle(id, false)}>
                  <span>{label}</span>
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <label className="subject-picker__search">
        Search subjects by code or title
        <input type="search" value={query} placeholder="e.g. ITE 101 or Programming" onChange={(e) => setQuery(e.target.value)} />
      </label>
      {programs.length > 0 && (
        <div className="subject-picker__programs" role="group" aria-label="Filter subjects by program">
          {[{ id: '', acronym: 'All' }, ...programs].map((p) => (
            <button key={p.id || 'all'} type="button" className="wizard-chip" aria-pressed={program === p.id} onClick={() => setProgram(p.id)}>
              {p.acronym}
            </button>
          ))}
        </div>
      )}
      <div className="subject-picker__bar">
        <p className="muted" aria-live="polite">Showing {shown.length} of {subjects.length} subjects</p>
        <Button type="button" variant="ghost" disabled={!shown.length} onClick={() => onChange([...new Set([...value, ...shown.map((s) => s.id)])])}>Select shown</Button>
        <Button type="button" variant="ghost" disabled={!value.length} onClick={() => onChange([])}>Clear</Button>
      </div>
      {!subjects.length && <p>No subjects saved for this period yet. Save subjects first.</p>}
      {subjects.length > 0 && !shown.length && <p className="muted">No subjects match this search.</p>}
      <fieldset className="subject-picker__list">
        <legend className="visually-hidden">Eligible teaching subjects</legend>
        {shown.map((s) => (
          <label className="academic-checkbox" key={s.id}>
            <input type="checkbox" checked={value.includes(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} />
            {tag(s.id)} — {s.name}
          </label>
        ))}
      </fieldset>
    </Disclosure>
  );
}

/** Day pills plus one shared time range, applied to every selected day at once. */
export function WindowBuilder({ label, prefix, value, onChange, presets = false }: {
  label: string;
  prefix: string;
  value: Window[];
  onChange: (windows: Window[]) => void;
  presets?: boolean;
}) {
  const [days, setDays] = useState<number[]>([]);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [note, setNote] = useState('');
  const problems = windowProblems(value);
  const order = value.map((w, index) => ({ w, index })).sort((a, b) => a.w.day - b.w.day || a.w.start - b.w.start);
  const add = (chosen: number[], from: number, to: number) => {
    const added: Window[] = [];
    const skipped: string[] = [];
    for (const day of [...chosen].sort((a, b) => a - b)) {
      const next = { day, start: from, end: to };
      if (overlaps([...value, ...added], next)) skipped.push(DAYS[day].slice(0, 3));
      else added.push(next);
    }
    if (added.length) onChange([...value, ...added]);
    setNote(
      `${added.length ? `Added ${added.length} window${added.length === 1 ? '' : 's'}` : 'No windows added'}` +
        (skipped.length ? `; skipped ${skipped.join(', ')} because it overlaps an existing window.` : '.'),
    );
    return added.length;
  };
  const addSelected = () => {
    if (!days.length) return setNote('Choose at least one day.');
    if (start === '' || end === '') return setNote('Choose a start and an end time.');
    if (Number(end) <= Number(start)) return setNote('End must be later than start.');
    if (add(days, Number(start), Number(end))) setDays([]);
  };
  return (
    <fieldset className="window-builder" aria-describedby={`${prefix}-hint`}>
      <legend>{label}</legend>
      <p id={`${prefix}-hint`} className="muted">Choose days, set one time range, then add it to every selected day. Menus use 30-minute steps and do not assert institutional availability.</p>
      {presets && (
        <div className="window-builder__presets" role="group" aria-label={`${label} quick fill`}>
          {PRESETS.map((preset) => (
            <Button key={preset.label} type="button" variant="secondary" onClick={() => add(preset.days, preset.start, preset.end)}>
              {preset.label}
            </Button>
          ))}
        </div>
      )}
      <div className="window-builder__days" role="group" aria-label={`${label} days`}>
        {DAYS.map((day, index) => (
          <button key={day} type="button" className="wizard-chip" aria-pressed={days.includes(index)} aria-label={day}
            onClick={() => setDays(days.includes(index) ? days.filter((d) => d !== index) : [...days, index])}>
            {day.slice(0, 3)}
          </button>
        ))}
      </div>
      <div className="window-builder__range">
        <label>Start
          <select aria-label={`${label} start`} value={start} onChange={(e) => setStart(e.target.value)}>
            <option value="">Start time</option>
            {STARTS.map((m) => <option key={m} value={m}>{timeLabel(m)}</option>)}
          </select>
        </label>
        <label>End
          <select aria-label={`${label} end`} value={end} onChange={(e) => setEnd(e.target.value)}>
            <option value="">End time</option>
            {ENDS.map((m) => <option key={m} value={m}>{timeLabel(m)}</option>)}
          </select>
        </label>
        <Button type="button" variant="secondary" onClick={addSelected}>Add to selected days</Button>
      </div>
      <p className="window-builder__note" role="status">{note}</p>
      {!value.length && <p className="muted">No windows supplied.</p>}
      {value.length > 0 && (
        <ul className="window-builder__rows" aria-label={`${label} windows`}>
          {order.map(({ w, index }) => {
            const problem = problems.get(index);
            const errorId = `${prefix}-${index}-error`;
            const set = (change: Partial<Window>) => onChange(value.map((item, i) => (i === index ? { ...item, ...change } : item)));
            return (
              <li key={`${index}:${w.day}`} className={problem ? 'window-builder__row is-invalid' : 'window-builder__row'}>
                <span className="window-builder__day">{DAYS[w.day].slice(0, 3)}</span>
                <select name={`${prefix}-${index}-start`} aria-label={`${DAYS[w.day]} start`} aria-invalid={problem ? true : undefined} aria-describedby={problem ? errorId : undefined}
                  value={w.start} onChange={(e) => set({ start: Number(e.target.value) })}>
                  {STARTS.map((m) => <option key={m} value={m}>{timeLabel(m)}</option>)}
                </select>
                <span aria-hidden="true">–</span>
                <select name={`${prefix}-${index}-end`} aria-label={`${DAYS[w.day]} end`} aria-invalid={problem ? true : undefined} aria-describedby={problem ? errorId : undefined}
                  value={w.end} onChange={(e) => set({ end: Number(e.target.value) })}>
                  {ENDS.map((m) => <option key={m} value={m}>{timeLabel(m)}</option>)}
                </select>
                <Button type="button" variant="ghost" aria-label={`Remove ${DAYS[w.day]} ${timeLabel(w.start)} to ${timeLabel(w.end)}`} onClick={() => onChange(value.filter((_, i) => i !== index))}>Remove</Button>
                {problem && <p id={errorId} className="academic-field-error window-builder__error">{problem}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </fieldset>
  );
}

type InviteState =
  | { status: 'idle' }
  | { status: 'sending' }
  | { status: 'sent'; url: string; emailed: boolean; hours: number }
  | { status: 'failed'; message: string };

function inviteFailure(error: unknown): string {
  const failure = error as { status?: number; message?: string };
  if (failure?.status === 403 && /sign in again/i.test(failure.message ?? ''))
    return 'For security, invitations need a sign-in within the last 10 minutes. Sign out and sign in again, then send the invitation from University accounts. The faculty record is already saved.';
  if (failure?.status === 409)
    return `The faculty record is saved, but no invitation was created: ${failure.message || 'this faculty record already has a Teacher account.'}`;
  if (failure?.status === 429) return 'Too many account requests. Wait a minute, then retry the invitation. The faculty record is already saved.';
  return `${failure?.message || 'Account service unavailable.'} The faculty record is already saved.`;
}

/**
 * New or edit faculty record as a three-step centred dialog (a full-screen form on phones):
 * identity and subjects, availability and workload, then readiness and an optional invitation.
 */
export function FacultyWizard({ snapshot, existing, onSaved, onCancel, onReload, teacherInvites = appMode === 'institutional' }: {
  snapshot: AcademicSnapshot;
  existing?: Entry;
  onSaved: (snapshot: AcademicSnapshot) => void;
  onCancel: () => void;
  onReload?: () => void;
  /** Offer the post-save Teacher Portal invitation (needs university sign-in). */
  teacherInvites?: boolean;
}) {
  const editing = !!existing;
  const [record, setRecord] = useState<Faculty>(() =>
    existing ? (structuredClone(existing.record) as Faculty) : { id: crypto.randomUUID(), kind: 'faculty', name: '', subject_ids: [], availability: [], active: true });
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(editing ? STEPS.length - 1 : 0);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useFailure();
  const [saved, setSaved] = useState<AcademicSnapshot | null>(null);
  const [inviteOn, setInviteOn] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [invite, setInvite] = useState<InviteState>({ status: 'idle' });
  const fields = useFieldErrors();
  const formRef = useRef<HTMLFormElement | null>(null);
  const sending = useRef(false);
  const headings = useRef<Array<HTMLHeadingElement | null>>([]);
  const moved = useRef(false);

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    headings.current[step]?.focus();
  }, [step]);

  const go = (next: number, focusHeading = true) => {
    moved.current = focusHeading;
    setStep(next);
    setReached((r) => Math.max(r, next));
  };

  const update = <K extends keyof Faculty>(name: K, value: Faculty[K]) => setRecord((r) => {
    const next = { ...r, [name]: value };
    if (name === 'subject_ids') next.eligibility_verified = false;
    if (name === 'availability' || name === 'unavailable') next.availability_verified = false;
    if (name === 'max_weekly_minutes' || name === 'max_daily_minutes' || name === 'weekly_unit_cap') next.workload_verified = false;
    return next;
  });

  /** Focus the first control a client-side rule rejects; false when one did. */
  const focusProblem = (name: string) => {
    const control = formRef.current?.querySelector<HTMLElement>(`[name="${name}"]`);
    if (!control) return false;
    revealHosts(control);
    control.focus();
    return true;
  };
  const stepTwoValid = () => {
    for (const [prefix, windows] of [['availability', record.availability ?? []], ['unavailable', record.unavailable ?? []]] as const) {
      const first = [...windowProblems(windows).keys()][0];
      if (first !== undefined) {
        focusProblem(`${prefix}-${first}-start`);
        return false;
      }
    }
    if (record.max_daily_minutes != null && record.max_weekly_minutes != null && record.max_daily_minutes > record.max_weekly_minutes) {
      fields.reject([{ name: 'max_daily_minutes', message: 'Daily teaching minutes cannot exceed the weekly maximum.' }]);
      return false;
    }
    return true;
  };
  const stepValid = (index: number) => {
    if (!fields.check(formRef.current?.querySelectorAll<HTMLElement>('.faculty-wizard__step')[index])) return false;
    if (index === 1) return stepTwoValid();
    if (index === 2 && inviteOn && !isValidAccountEmail(inviteEmail)) {
      fields.reject([{ name: 'invite_email', message: 'Enter a valid email address.' }]);
      return false;
    }
    return true;
  };

  const next = () => {
    if (!editing && !stepValid(step)) return;
    go(Math.min(step + 1, STEPS.length - 1));
  };

  async function sendInvitation() {
    setInvite({ status: 'sending' });
    try {
      const result = await accountRequest<{ token: string; expires_in_hours: number; invite_url?: string; email_sent?: boolean }>('faculty-invitations', 'POST', {
        faculty_id: record.id,
        email: normalizeAccountEmail(inviteEmail),
        expires_in_hours: 48,
      });
      setInvite({ status: 'sent', url: result.invite_url ?? `${location.origin}/auth/teacher-invite#invite=${result.token}`, emailed: !!result.email_sent, hours: result.expires_in_hours });
    } catch (failure) {
      setInvite({ status: 'failed', message: inviteFailure(failure) });
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (sending.current || saved) return;
    if (step < STEPS.length - 1) return next();
    // Every step, in order, so the first problem decides where the form returns to.
    for (let index = 0; index < STEPS.length; index += 1) if (!stepValid(index)) return;
    sending.current = true;
    setBusy(true);
    setError('');
    setStale(false);
    try {
      const result = await saveAcademicRecord(snapshot.period.id, { expected_revision: existing?.revision ?? 0, record });
      if (teacherInvites && inviteOn) {
        setSaved(result);
        await sendInvitation();
      } else onSaved(result);
    } catch (failure) {
      const problem = failure as { status?: number; message?: string; fields?: Array<{ field: string }> };
      if (fields.place(failure)) return;
      if (problem.status === 409 && /Employee \/ HR ID|institutional identifier/i.test(problem.message ?? '')) {
        fields.reject([{ name: 'institutional_id', message: `Employee / HR ID '${record.institutional_id ?? ''}' is already assigned to another faculty record in this period. Leave it blank or enter a unique ID.` }]);
        return;
      }
      setError(failure, 'Record save failed.');
      const target = problem.status === 422
        ? (problem.fields?.map((f) => stepForField(f.field)).find((s) => s !== null) ?? stepForMessage(problem.message ?? ''))
        : null;
      if (target !== null && target !== undefined) go(target);
      setStale(![400, 422].includes(problem.status ?? 0));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const finish = () => {
    if (saved) onSaved(saved);
  };
  const noun = `${editing ? 'Edit' : 'New'} faculty member`;
  const verifiedKeys = ['eligibility_verified', 'availability_verified', 'workload_verified'] as const;
  const verifiedCount = verifiedKeys.filter((k) => record[k]).length;
  const allVerified = verifiedCount === verifiedKeys.length;
  const subjectsCount = record.subject_ids?.length ?? 0;
  const windowsCount = record.availability?.length ?? 0;
  const caps = [
    record.weekly_unit_cap != null && `${record.weekly_unit_cap} units/week`,
    record.max_weekly_minutes != null && `${record.max_weekly_minutes} min/week`,
    record.max_daily_minutes != null && `${record.max_daily_minutes} min/day`,
  ].filter(Boolean).join(' · ');
  const checks = [
    { key: 'eligibility_verified' as const, title: 'Subject eligibility', label: 'Subject eligibility is verified', detail: subjectsCount ? `${subjectsCount} eligible subject${subjectsCount === 1 ? '' : 's'} selected` : 'No eligible subjects selected yet (Step 1)', empty: !subjectsCount },
    { key: 'availability_verified' as const, title: 'Availability', label: 'Availability is verified', detail: windowsCount ? `${windowsCount} weekly availability window${windowsCount === 1 ? '' : 's'}` : 'No availability windows yet (Step 2)', empty: !windowsCount },
    { key: 'workload_verified' as const, title: 'Workload limits', label: 'Workload is verified', detail: caps || 'No workload limits entered', empty: false },
  ];
  const referenceRequired = verifiedCount > 0;

  const primary = saved ? (
    <Button type="button" disabled={invite.status === 'sending'} onClick={finish}>Done</Button>
  ) : step < STEPS.length - 1 ? (
    <Button key="next" type="button" disabled={busy} onClick={next}>Next</Button>
  ) : (
    <Button key="save" type="submit" form="faculty-wizard-form" disabled={busy} loading={busy}>{busy ? 'Saving academic record…' : 'Save record'}</Button>
  );
  const back = !saved && step > 0 ? <Button type="button" variant="secondary" disabled={busy} onClick={() => go(step - 1)}>Back</Button> : undefined;

  return (
    <SlideOverDrawer centered title={noun} eyebrow="Faculty record" busy={busy || invite.status === 'sending'} back={back} primary={primary}
      cancelLabel={saved ? 'Close' : 'Cancel'}
      onClose={() => { if (busy || invite.status === 'sending') return; if (saved) finish(); else onCancel(); }}>
      {saved ? (
        <div className="faculty-wizard__result">
          <p className="faculty-wizard__saved" role="status">Faculty record saved.{invite.status === 'sending' ? ' Sending Teacher Portal invitation…' : ''}</p>
          {invite.status === 'sent' && (
            <div className="invite-link">
              <p role="status">
                {invite.emailed
                  ? `Invitation emailed to ${normalizeAccountEmail(inviteEmail)}.`
                  : `Invitation created for ${normalizeAccountEmail(inviteEmail)}, but the email was not confirmed. Share the link below privately.`}
                {` It works once, only for that email account, and expires in ${invite.hours} hours. The link is shown only now.`}
              </p>
              <CopyValue value={invite.url} label="invite link" text="Copy invite link" />
            </div>
          )}
          {invite.status === 'failed' && (
            <div className="faculty-wizard__invite-failed">
              <AlertBanner tone="danger" title="Invitation not sent" focus={invite} action={<Button type="button" variant="secondary" onClick={() => void sendInvitation()}>Retry invitation</Button>}>
                {invite.message}
              </AlertBanner>
            </div>
          )}
        </div>
      ) : (
        <form id="faculty-wizard-form" className="faculty-wizard" noValidate aria-label={`${noun} record`} aria-busy={busy}
          ref={(node) => { formRef.current = node; fields.ref(node); }} onSubmit={(e) => void save(e)}>
          <nav className="faculty-wizard__nav" aria-label="Faculty record steps">
            <ol className="faculty-wizard__steps">
              {STEPS.map((title, index) => (
                <li key={title}>
                  <button type="button" className="faculty-wizard__tab" aria-current={step === index ? 'step' : undefined}
                    disabled={busy || index > reached} onClick={() => go(index)}>
                    <span className="faculty-wizard__num" aria-hidden="true">{index + 1}</span>
                    <span className="faculty-wizard__tab-label"><span className="visually-hidden">Step {index + 1}: </span>{title}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <fieldset disabled={busy} className="faculty-wizard__fields">
            <legend className="visually-hidden">{noun}</legend>
            <StepPanel index={0} current={step} onReveal={(i) => go(i, false)} headingRef={(n) => { headings.current[0] = n; }}>
              {record.synthetic && <p role="status">Synthetic candidate · cannot satisfy institutional scheduling or publication.</p>}
              <div className="faculty-wizard__pair">
                <label>Faculty name <span className="academic-field-indicator" aria-hidden="true">Required</span>
                  <input name="name" required value={record.name} placeholder="e.g. Dela Cruz, Maria, LPT" onChange={(e) => update('name', e.target.value)} />
                </label>
                <label>Employee / HR ID <span className="academic-field-indicator" aria-hidden="true">Optional</span>
                  <input name="institutional_id" value={record.institutional_id ?? ''} placeholder="e.g. CDM-FAC-014" aria-describedby="faculty-hr-id-help" onChange={(e) => update('institutional_id', e.target.value || null)} />
                  <span id="faculty-hr-id-help" className="faculty-wizard__help" aria-hidden="true">Must be unique per teacher (e.g., CDM-FAC-014). Put titles like LPT or MIT in Faculty name.</span>
                </label>
              </div>
              <SubjectPicker snapshot={snapshot} value={record.subject_ids ?? []} onChange={(ids) => update('subject_ids', ids)} />
              {existing && <p className="muted">Referenced by {academicRecords(snapshot, 'offerings').filter((o) => o.kind === 'offerings' && o.teacher_ids?.includes(record.id)).length} offerings in this period. Manage assignments in Subject Offerings.</p>}
            </StepPanel>
            <StepPanel index={1} current={step} onReveal={(i) => go(i, false)} headingRef={(n) => { headings.current[1] = n; }}>
              <WindowBuilder label="Faculty availability" prefix="availability" presets value={record.availability ?? []} onChange={(v) => update('availability', v)} />
              <div className="faculty-wizard__workload">
                <label>Weekly unit cap <span className="academic-field-indicator" aria-hidden="true">Optional</span>
                  <input name="weekly_unit_cap" type="number" min={1} step={1} value={record.weekly_unit_cap ?? ''} onChange={(e) => update('weekly_unit_cap', e.target.value === '' ? null : Number(e.target.value))} />
                </label>
                <label>Max weekly mins <span className="academic-field-indicator" aria-hidden="true">Optional</span>
                  <input name="max_weekly_minutes" type="number" min={0} step={30} value={record.max_weekly_minutes ?? ''} onChange={(e) => update('max_weekly_minutes', e.target.value === '' ? null : Number(e.target.value))} />
                </label>
                <label>Max daily mins <span className="academic-field-indicator" aria-hidden="true">Optional</span>
                  <input name="max_daily_minutes" type="number" min={0} step={30} value={record.max_daily_minutes ?? ''} onChange={(e) => update('max_daily_minutes', e.target.value === '' ? null : Number(e.target.value))} />
                </label>
              </div>
              <p className="faculty-wizard__help">Weekly and daily limits are teaching minutes, in 30-minute steps.</p>
              <Disclosure label="Unavailable times" count={record.unavailable?.length ?? 0} countLabel="blocked">
                <WindowBuilder label="Faculty unavailable" prefix="unavailable" value={record.unavailable ?? []} onChange={(v) => update('unavailable', v)} />
              </Disclosure>
            </StepPanel>
            <StepPanel index={2} current={step} onReveal={(i) => go(i, false)} headingRef={(n) => { headings.current[2] = n; }}>
              <section className="readiness-checklist" aria-labelledby="readiness-heading">
                <div className="readiness-checklist__head">
                  <h4 id="readiness-heading">Scheduling readiness checklist</h4>
                  <p className="readiness-checklist__status" role="status">{verifiedCount} of {verifiedKeys.length} readiness checks verified</p>
                </div>
                <p className="muted">Confirm each item against an approved institutional source. Unverified items keep this faculty member out of institutional scheduling.</p>
                <Button type="button" variant="secondary" aria-pressed={allVerified}
                  onClick={() => setRecord((r) => ({ ...r, eligibility_verified: !allVerified, availability_verified: !allVerified, workload_verified: !allVerified }))}>
                  {allVerified ? 'Clear all readiness checks' : 'Mark all readiness checks verified'}
                </Button>
                <ul className="readiness-checklist__items">
                  {checks.map((item) => (
                    <li key={item.key} className={record[item.key] ? 'is-verified' : undefined}>
                      <label className="readiness-checklist__toggle">
                        <input type="checkbox" checked={record[item.key] ?? false} onChange={(e) => setRecord((r) => ({ ...r, [item.key]: e.target.checked }))} />
                        <span className="visually-hidden">{item.label}</span>
                        <span aria-hidden="true" className="readiness-checklist__title">{item.title}</span>
                      </label>
                      <span className="readiness-checklist__detail">{item.detail}</span>
                      <span className="readiness-checklist__state">{record[item.key] ? 'Verified' : 'Not verified'}</span>
                      {record[item.key] && item.empty && <span className="readiness-checklist__warn">Nothing to verify yet</span>}
                    </li>
                  ))}
                </ul>
                <label>Verification source/reference <span className="academic-field-indicator" aria-hidden="true">{referenceRequired ? 'Required' : 'Optional'}</span>
                  <input name="verification_reference" required={referenceRequired} value={record.verification_reference ?? ''} placeholder="e.g., CDM Academic Calendar AY 2026-2027 · Registrar Memo"
                    onChange={(e) => update('verification_reference', e.target.value || null)} />
                </label>
              </section>
              <label className="academic-checkbox">
                <input type="checkbox" checked={record.active ?? false} onChange={(e) => update('active', e.target.checked)} />
                Active in this academic period
              </label>
              {teacherInvites ? (
                <section className="faculty-wizard__invite" aria-label="Teacher Portal invitation">
                  <label className="academic-checkbox">
                    <input type="checkbox" checked={inviteOn} onChange={(e) => setInviteOn(e.target.checked)} />
                    Also invite to Teacher Portal after saving
                  </label>
                  {inviteOn && (
                    <>
                      <label>Teacher email <span className="academic-field-indicator" aria-hidden="true">Required</span>
                        <input name="invite_email" type="email" required maxLength={320} autoCapitalize="none" autoComplete="off" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} />
                      </label>
                      <p className="muted">Right after the record saves, ClassSync emails a one-time invitation (valid 48 hours) and shows a copyable link as a backup. Invitations need a sign-in within the last 10 minutes; if it has lapsed, the record still saves and you can retry after signing in again.</p>
                    </>
                  )}
                </section>
              ) : (
                <p className="muted">Teacher Portal invitations are sent from University accounts when university sign-in is connected.</p>
              )}
              <p className="muted">Existing generated drafts keep their original snapshots. Current-record edits do not rewrite them.</p>
            </StepPanel>
          </fieldset>
          <FailureBanner failure={error} />
          {error && stale && onReload && (
            <>
              <Button type="button" variant="secondary" onClick={onReload}>Reload saved records</Button>
              <p className="muted">Reload discards this unsaved form and retrieves the server-confirmed records.</p>
            </>
          )}
        </form>
      )}
    </SlideOverDrawer>
  );
}
