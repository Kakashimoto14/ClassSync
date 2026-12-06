import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '../components/ui/Button';
import { FailureBanner } from '../components/ui/AlertBanner';
import { CopyValue } from '../components/ui/CopyValue';
import { SlideOverDrawer } from '../components/workspace/SlideOverDrawer';
import { useFailure } from '../lib/failure';
import { isValidAccountEmail, normalizeAccountEmail } from './student-number';
import '../pages/faculty-wizard.css';

export interface FacultyRecord {
  id: string;
  display_name?: string | null;
  has_active_account?: boolean;
}
export interface Invitation {
  id: string;
  token: string;
  expires_in_hours: number;
  invite_url?: string;
  email_sent?: boolean;
}
export interface ProvisionRequest {
  role: 'teacher' | 'administrator';
  email: string;
  display_name: string;
  faculty_id?: string;
  send_setup_email: boolean;
}
export interface ProvisionResult {
  uid: string;
  roles: string[];
  revision: number;
  faculty_id?: string | null;
  account_existed: boolean;
  membership_changed: boolean;
  email_sent: boolean;
}

type Role = 'teacher' | 'administrator';
type Method = 'invite' | 'provision';
type Outcome =
  | { kind: 'invite'; email: string; result: Invitation }
  | { kind: 'provision'; email: string; result: ProvisionResult };

const EXPIRY_HOURS = [24, 48, 72, 168];
const expiryLabel = (hours: number) => (hours % 24 === 0 ? `${hours / 24} day${hours === 24 ? '' : 's'} (${hours} hours)` : `${hours} hours`);
const ROLE_NAMES: Record<string, string> = { student: 'Student', teacher: 'Teacher', administrator: 'Administrator' };

/** The account service's refusal, worded for the next step the Administrator can take. */
function accountProblem(error: unknown): unknown {
  const failure = error as { status?: number; message?: string };
  if (failure?.status === 403 && /sign in again/i.test(failure.message ?? ''))
    return new Error('For security, account changes need a sign-in within the last 10 minutes. Sign out, sign in again, then retry. Nothing was changed.');
  if (failure?.status === 409)
    return new Error(failure.message || 'This account or faculty record is already linked. Choose another and retry.');
  return error;
}

/**
 * Two-step University account wizard in a centred dialog (a full-screen form on phones).
 * Step 1 picks the account type, and for a Teacher the faculty record and whether to invite or
 * create the account now. Step 2 takes the email and sends. Nothing is created before Step 2.
 */
export function AccountWizard({ faculty, loadFaculty, onInvite, onProvision, onClose }: {
  faculty: FacultyRecord[];
  /** Fetches the faculty records when none are loaded yet. */
  loadFaculty: () => Promise<void>;
  onInvite: (facultyId: string, email: string, hours: number) => Promise<Invitation>;
  onProvision: (request: ProvisionRequest) => Promise<ProvisionResult>;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const [role, setRole] = useState<Role>('teacher');
  const [method, setMethod] = useState<Method>('invite');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [hours, setHours] = useState(48);
  const [setupEmail, setSetupEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [touched, setTouched] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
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
    headings.current[outcome ? 2 : step]?.focus();
  }, [step, outcome]);

  const teacher = role === 'teacher';
  const effective: Method = teacher ? method : 'provision';
  const record = faculty.find((item) => item.id === selected);
  const recordName = (item?: FacultyRecord) => item?.display_name || item?.id || '';
  const needle = query.trim().toLowerCase();
  const shown = faculty.filter((item) => !needle || item.id.toLowerCase().includes(needle) || (item.display_name ?? '').toLowerCase().includes(needle));
  const ready = !teacher || (!!record && !record.has_active_account);
  const emailValid = isValidAccountEmail(email);
  const nameValid = effective === 'invite' || name.trim().length > 0;
  const go = (next: number) => {
    moved.current = true;
    if (next === 1 && !name && record?.display_name) setName(record.display_name);
    setStep(next);
  };
  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (step === 0) {
      if (ready) go(1);
      return;
    }
    setTouched(true);
    if (!emailValid || !nameValid || busy) return;
    setBusy(true);
    setFailure('');
    const address = normalizeAccountEmail(email);
    try {
      if (effective === 'invite') setOutcome({ kind: 'invite', email: address, result: await onInvite(selected, address, hours) });
      else
        setOutcome({
          kind: 'provision',
          email: address,
          result: await onProvision({
            role,
            email: address,
            display_name: name.trim(),
            ...(teacher ? { faculty_id: selected } : {}),
            send_setup_email: setupEmail,
          }),
        });
      moved.current = true;
    } catch (error) {
      setFailure(accountProblem(error), 'Account service unavailable.');
    } finally {
      setBusy(false);
    }
  };

  const submitLabel = effective === 'invite' ? 'Send invitation' : 'Create account';
  const primary = outcome
    ? <Button type="button" onClick={onClose}>Done</Button>
    : step === 0
      ? <Button key="next" type="button" disabled={!ready} onClick={() => go(1)}>Next</Button>
      : <Button key="submit" type="submit" form="account-wizard-form" disabled={busy} loading={busy}>{busy ? (effective === 'invite' ? 'Sending invitation…' : 'Creating account…') : submitLabel}</Button>;
  const back = !outcome && step === 1 ? <Button type="button" variant="secondary" disabled={busy} onClick={() => go(0)}>Back</Button> : undefined;

  return (
    <SlideOverDrawer centered title="Add a university account" eyebrow="University accounts" onClose={() => { if (!busy) onClose(); }}
      busy={busy} back={back} primary={primary} cancelLabel={outcome ? 'Close' : 'Cancel'}>
      {outcome ? (
        <section className="faculty-wizard" aria-labelledby="account-wizard-done">
          <h3 id="account-wizard-done" className="faculty-wizard__step-title" tabIndex={-1} ref={(n) => { headings.current[2] = n; }}>
            {outcome.kind === 'invite' ? 'Invitation created' : 'Account ready'}
          </h3>
          {outcome.kind === 'invite' ? (
            <div className="invite-link">
              <p role="status">
                {outcome.result.email_sent
                  ? `Invitation emailed to ${outcome.email}.`
                  : `Invitation created for ${outcome.email}, but the email was not confirmed. Share the link below privately.`}
                {` It works once, only for that email account, and expires in ${outcome.result.expires_in_hours} hours. The link is shown only now.`}
              </p>
              <CopyValue value={outcome.result.invite_url ?? `${location.origin}/auth/teacher-invite#invite=${outcome.result.token}`} label="invite link" text="Copy invite link" />
            </div>
          ) : (
            <div className="invite-link">
              <p role="status">
                {outcome.result.membership_changed
                  ? `${outcome.email} now has ${outcome.result.roles.map((r) => ROLE_NAMES[r] ?? r).join(' and ')} access (membership revision ${outcome.result.revision}).`
                  : `${outcome.email} already had this access; nothing was changed.`}
                {outcome.result.email_sent
                  ? ' A password-setup link was emailed.'
                  : ' No setup email was confirmed.'}
                {' They can sign in now with Continue with Google'}
                {outcome.result.email_sent ? ' or the emailed link.' : outcome.result.account_existed ? ' or their existing password.' : ', or use Forgot password to set one.'}
              </p>
            </div>
          )}
        </section>
      ) : (
        <form id="account-wizard-form" className="faculty-wizard" noValidate aria-busy={busy} onSubmit={(e) => void send(e)}>
          <nav className="faculty-wizard__nav" aria-label="Account steps">
            <ol className="faculty-wizard__steps faculty-wizard__steps--two">
              {['Account type', 'Email & send'].map((title, index) => (
                <li key={title}>
                  <button type="button" className="faculty-wizard__tab" aria-current={step === index ? 'step' : undefined}
                    disabled={busy || (index === 1 && !ready)} onClick={() => go(index)}>
                    <span className="faculty-wizard__num" aria-hidden="true">{index + 1}</span>
                    <span className="faculty-wizard__tab-label"><span className="visually-hidden">Step {index + 1}: </span>{title}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <section className="faculty-wizard__step" hidden={step !== 0} aria-labelledby="account-step-0">
            <h3 id="account-step-0" className="faculty-wizard__step-title" tabIndex={-1} ref={(n) => { headings.current[0] = n; }}>Step 1 of 2 · Account type</h3>
            <fieldset className="account-wizard__choices">
              <legend>Account type</legend>
              <label className="academic-checkbox"><input type="radio" name="account-role" checked={teacher} onChange={() => setRole('teacher')} /> Teacher</label>
              <label className="academic-checkbox"><input type="radio" name="account-role" checked={!teacher} onChange={() => setRole('administrator')} /> Administrator</label>
            </fieldset>
            {teacher ? (
              <>
                <fieldset className="account-wizard__choices">
                  <legend>How to give access</legend>
                  <label className="academic-checkbox"><input type="radio" name="account-method" checked={method === 'invite'} onChange={() => setMethod('invite')} /> Send an invite link (they sign in, then accept)</label>
                  <label className="academic-checkbox"><input type="radio" name="account-method" checked={method === 'provision'} onChange={() => setMethod('provision')} /> Create the account now (they can sign in at once)</label>
                </fieldset>
                <label>Search faculty
                  <input type="search" value={query} placeholder="Name or record ID" onChange={(e) => setQuery(e.target.value)} />
                </label>
                {loading && <p role="status">Loading faculty records…</p>}
                {!loading && !faculty.length && <p className="muted">No faculty records yet. Save a faculty record in Academic Setup first.</p>}
                {faculty.length > 0 && <p className="muted" aria-live="polite">Showing {shown.length} of {faculty.length} faculty records · without an account first</p>}
                {shown.length > 0 && (
                  <fieldset className="subject-picker__list invite-picker__list">
                    <legend className="visually-hidden">Faculty record</legend>
                    {shown.map((item) => (
                      <label className="academic-checkbox" key={item.id}>
                        <input type="radio" name="faculty-record" value={item.id} checked={selected === item.id} disabled={item.has_active_account}
                          onChange={() => setSelected(item.id)} />
                        <span className="faculty-pick">
                          <span>{recordName(item)}</span>
                          {item.display_name && <span className="faculty-pick__id">{item.id}</span>}
                          {item.has_active_account && <span className="faculty-pick__linked">Has account</span>}
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )}
              </>
            ) : (
              <p className="account-wizard__notice">
                Administrator accounts get full access to academic data, schedules and accounts. The change is recorded in the membership audit log with your account as the actor, and needs a sign-in within the last 10 minutes.
              </p>
            )}
          </section>
          <section className="faculty-wizard__step" hidden={step !== 1} aria-labelledby="account-step-1">
            <h3 id="account-step-1" className="faculty-wizard__step-title" tabIndex={-1} ref={(n) => { headings.current[1] = n; }}>Step 2 of 2 · Email & send</h3>
            <div className="faculty-wizard__pair">
              <label htmlFor="account-email">Email address
                <input id="account-email" type="email" required maxLength={320} autoCapitalize="none" autoComplete="off" value={email}
                  aria-invalid={touched && !emailValid ? true : undefined} aria-describedby={touched && !emailValid ? 'account-email-error' : undefined}
                  onChange={(e) => setEmail(e.target.value)} />
                {touched && !emailValid && <span id="account-email-error" className="field-error" aria-hidden="true">Enter a valid email address.</span>}
              </label>
              {effective === 'provision' && (
                <label htmlFor="account-name">Display name
                  <input id="account-name" required maxLength={160} autoComplete="off" value={name}
                    aria-invalid={touched && !nameValid ? true : undefined} aria-describedby={touched && !nameValid ? 'account-name-error' : undefined}
                    onChange={(e) => setName(e.target.value)} />
                  {touched && !nameValid && <span id="account-name-error" className="field-error" aria-hidden="true">Enter the person's name.</span>}
                </label>
              )}
            </div>
            {effective === 'invite' ? (
              <label>Invitation expires after
                <select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                  {EXPIRY_HOURS.map((h) => <option key={h} value={h}>{expiryLabel(h)}</option>)}
                </select>
              </label>
            ) : (
              <label className="academic-checkbox">
                <input type="checkbox" checked={setupEmail} onChange={(e) => setSetupEmail(e.target.checked)} />
                Email a password-setup link (no password is ever chosen or seen by you)
              </label>
            )}
            <dl className="invite-summary" aria-label="Account summary">
              <div><dt>Access</dt><dd>{ROLE_NAMES[role]}{teacher ? ` · ${effective === 'invite' ? 'invite link' : 'created now'}` : ' · created now'}</dd></div>
              {teacher && <div><dt>Faculty record</dt><dd>{record ? recordName(record) : 'Not selected'}</dd></div>}
              <div><dt>Email</dt><dd>{emailValid ? normalizeAccountEmail(email) : 'Not entered'}</dd></div>
              {effective === 'invite' && <div><dt>Expires</dt><dd>{expiryLabel(hours)} after sending · single use</dd></div>}
            </dl>
          </section>
          <FailureBanner failure={failure} />
        </form>
      )}
    </SlideOverDrawer>
  );
}
