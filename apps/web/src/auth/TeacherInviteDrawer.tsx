import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '../components/ui/Button';
import { FailureBanner } from '../components/ui/AlertBanner';
import { SlideOverDrawer } from '../components/workspace/SlideOverDrawer';
import { useFailure } from '../lib/failure';
import { isValidAccountEmail, normalizeAccountEmail } from './student-number';
import '../pages/faculty-wizard.css';

const EXPIRY_HOURS = [24, 48, 72, 168];
const expiryLabel = (hours: number) => (hours % 24 === 0 ? `${hours / 24} day${hours === 24 ? '' : 's'} (${hours} hours)` : `${hours} hours`);

/** The account service's refusal, worded for the next step the Administrator can take. */
function inviteProblem(error: unknown): unknown {
  const failure = error as { status?: number; message?: string };
  if (failure?.status === 403 && /sign in again/i.test(failure.message ?? ''))
    return new Error('For security, invitations need a sign-in within the last 10 minutes. Sign out, sign in again, then send the invitation.');
  if (failure?.status === 409)
    return new Error('This faculty record is already linked or has no Teacher Portal identity yet. Choose another record or check its identity.');
  return error;
}

/**
 * Two-step Teacher Portal invitation: choose an approved faculty record, then the approved
 * email and expiry. The invitation is created only by the account service's POST.
 */
export function TeacherInviteDrawer({ faculty, loadFaculty, onSend, onClose }: {
  faculty: Array<{ id: string }>;
  /** Fetches the approved faculty records when none are loaded yet. */
  loadFaculty: () => Promise<void>;
  onSend: (facultyId: string, email: string, hours: number) => Promise<void>;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [email, setEmail] = useState('');
  const [hours, setHours] = useState(48);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [touched, setTouched] = useState(false);
  const [failure, setFailure] = useFailure();
  const headings = useRef<Array<HTMLHeadingElement | null>>([]);
  const moved = useRef(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current || faculty.length) return;
    started.current = true;
    setLoading(true);
    loadFaculty().catch((error) => setFailure(error, 'Faculty records could not be loaded.')).finally(() => setLoading(false));
  }, [faculty.length, loadFaculty, setFailure]);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    headings.current[step]?.focus();
  }, [step]);

  const needle = query.trim().toLowerCase();
  const shown = faculty.filter((record) => !needle || record.id.toLowerCase().includes(needle));
  const emailValid = isValidAccountEmail(email);
  const go = (next: number) => {
    moved.current = true;
    setStep(next);
  };
  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (step === 0) {
      if (selected) go(1);
      return;
    }
    setTouched(true);
    if (!emailValid || busy) return;
    setBusy(true);
    setFailure('');
    try {
      await onSend(selected, normalizeAccountEmail(email), hours);
    } catch (error) {
      setFailure(inviteProblem(error), 'Account service unavailable.');
    } finally {
      setBusy(false);
    }
  };

  const primary = step === 0
    ? <Button type="button" disabled={!selected} onClick={() => go(1)}>Next</Button>
    : <Button type="submit" form="teacher-invite-form" disabled={busy} loading={busy}>{busy ? 'Sending invitation…' : 'Send invitation'}</Button>;
  const back = step === 1 ? <Button type="button" variant="secondary" disabled={busy} onClick={() => go(0)}>Back</Button> : undefined;

  return (
    <SlideOverDrawer title="Invite a faculty member" eyebrow="Teacher Portal" onClose={() => { if (!busy) onClose(); }} busy={busy} back={back} primary={primary}>
      <form id="teacher-invite-form" className="faculty-wizard" noValidate aria-busy={busy} onSubmit={(e) => void send(e)}>
        <nav className="faculty-wizard__nav" aria-label="Invitation steps">
          <ol className="faculty-wizard__steps faculty-wizard__steps--two">
            {['Select faculty', 'Email & send'].map((title, index) => (
              <li key={title}>
                <button type="button" className="faculty-wizard__tab" aria-current={step === index ? 'step' : undefined}
                  disabled={busy || (index === 1 && !selected)} onClick={() => go(index)}>
                  <span className="faculty-wizard__num" aria-hidden="true">{index + 1}</span>
                  <span className="faculty-wizard__tab-label"><span className="visually-hidden">Step {index + 1}: </span>{title}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <section className="faculty-wizard__step" hidden={step !== 0} aria-labelledby="invite-step-0">
          <h3 id="invite-step-0" className="faculty-wizard__step-title" tabIndex={-1} ref={(n) => { headings.current[0] = n; }}>Step 1 of 2 · Select faculty</h3>
          <p className="muted">Only Teacher accounts are invited here. Administrator accounts are provisioned through the secure server CLI to protect role integrity.</p>
          <label>Search faculty records
            <input type="search" value={query} placeholder="Faculty record ID" onChange={(e) => setQuery(e.target.value)} />
          </label>
          {loading && <p role="status">Loading faculty records…</p>}
          {!loading && !faculty.length && <p className="muted">No approved faculty records are available.</p>}
          {faculty.length > 0 && <p className="muted" aria-live="polite">Showing {shown.length} of {faculty.length} faculty records</p>}
          {shown.length > 0 && (
            <fieldset className="subject-picker__list invite-picker__list">
              <legend className="visually-hidden">Approved faculty record</legend>
              {shown.map((record) => (
                <label className="academic-checkbox" key={record.id}>
                  <input type="radio" name="faculty-record" value={record.id} checked={selected === record.id} onChange={() => setSelected(record.id)} />
                  {record.id}
                </label>
              ))}
            </fieldset>
          )}
        </section>
        <section className="faculty-wizard__step" hidden={step !== 1} aria-labelledby="invite-step-1">
          <h3 id="invite-step-1" className="faculty-wizard__step-title" tabIndex={-1} ref={(n) => { headings.current[1] = n; }}>Step 2 of 2 · Email, expiry & send</h3>
          <label htmlFor="faculty-email">Approved email</label>
          <input id="faculty-email" type="email" required maxLength={320} autoCapitalize="none" autoComplete="email" value={email}
            aria-invalid={touched && !emailValid ? true : undefined} aria-describedby={touched && !emailValid ? 'faculty-email-error' : undefined}
            onChange={(e) => setEmail(e.target.value)} />
          {touched && !emailValid && <p id="faculty-email-error" className="academic-field-error">Enter a valid email address.</p>}
          <label htmlFor="invite-expiry">Invitation expires after</label>
          <select id="invite-expiry" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            {EXPIRY_HOURS.map((h) => <option key={h} value={h}>{expiryLabel(h)}</option>)}
          </select>
          <dl className="invite-summary" aria-label="Invitation summary">
            <div><dt>Faculty record</dt><dd>{selected || 'Not selected'}</dd></div>
            <div><dt>Email</dt><dd>{emailValid ? normalizeAccountEmail(email) : 'Not entered'}</dd></div>
            <div><dt>Expires</dt><dd>{expiryLabel(hours)} after sending · single use</dd></div>
          </dl>
        </section>
        <FailureBanner failure={failure} />
      </form>
    </SlideOverDrawer>
  );
}
