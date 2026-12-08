/**
 * Profile building blocks (lazy chunk with the profile page). Institutional facts are shown,
 * never edited: they come from the verified membership and the published timetable, and the
 * server takes no request that could change them from here.
 */
import { useState, type FormEvent } from 'react';
import { Lock, Mail } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { FailureBanner } from '../components/ui/AlertBanner';
import { PasswordInput } from '../auth/PasswordInput';
import {
  newEmailProblem,
  requestEmailChange,
  type AccountProfile,
} from '../auth/account-profile-actions';
import type { UniversityMembership } from '../auth/university-session';
import { useScheduleWorkspace } from '../lib/use-schedule-workspace';
import { useFailure } from '../lib/failure';
import type { UserRole } from '../types/ui';

const ROLE_LABEL: Record<UserRole, string> = {
  administrator: 'Administrator',
  teacher: 'Teacher',
  student: 'Student',
};

/** The student's program and section, as the current published timetable places them. */
function StudentPlacement() {
  const w = useScheduleWorkspace('student', true);
  const ids = new Set(w.records.map((item) => item.section.id));
  const placed = (w.data?.sections ?? []).filter((item) => ids.has(item.id));
  const programs = [...new Set(placed.map((item) => item.program_id.toUpperCase()))];
  const names = placed.map(
    (item) =>
      item.custom_label ??
      `${item.program_id.toUpperCase()} ${item.year_level ?? ''}${item.section_letter ?? ''}`.trim(),
  );
  const pending = w.loading && !w.data;
  const none = 'Not on a published timetable yet';
  return (
    <>
      <dt>Program</dt>
      <dd>{pending ? 'Loading…' : programs.join(', ') || none}</dd>
      <dt>Section</dt>
      <dd>{pending ? 'Loading…' : names.join(', ') || none}</dd>
    </>
  );
}

export function InstitutionalRecord({
  role,
  membership,
}: {
  role: UserRole;
  membership: UniversityMembership;
}) {
  return (
    <section className="account-card" aria-labelledby="account-record-heading">
      <h2 id="account-record-heading">
        <Lock size={18} aria-hidden="true" /> University record
      </h2>
      <p className="muted" id="account-record-note">
        Managed by your university. To correct anything here, contact the Registrar or your
        ClassSync administrator.
      </p>
      <dl className="detail-list account-readonly" aria-describedby="account-record-note">
        <dt>Role</dt>
        <dd>{ROLE_LABEL[role]}</dd>
        {role === 'student' && (
          <>
            <dt>Student number</dt>
            <dd data-numeric="">{membership.student_id ?? 'Not linked'}</dd>
            <StudentPlacement />
          </>
        )}
        {role === 'teacher' && (
          <>
            <dt>Faculty ID</dt>
            <dd>{membership.faculty_id ?? 'Not linked'}</dd>
          </>
        )}
      </dl>
    </section>
  );
}

/**
 * Change the sign-in email: confirm the current password, then Firebase mails a link to the
 * new address. Nothing changes until that link is opened.
 */
export function EmailChangeForm({ profile, role }: { profile: AccountProfile; role: UserRole }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [problems, setProblems] = useState<{ email?: string; password?: string }>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState('');
  const [error, setError] = useFailure();

  if (!profile.hasPassword)
    return (
      <section className="account-card" aria-labelledby="account-email-heading">
        <h2 id="account-email-heading">
          <Mail size={18} aria-hidden="true" /> Sign-in email
        </h2>
        <p className="muted">
          This account signs in with Google, so its email is your Google account’s address. To use
          a different address, sign in with that Google account or ask your administrator.
        </p>
      </section>
    );

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const next: typeof problems = {};
    const emailProblem = newEmailProblem(email, profile.email);
    if (emailProblem) next.email = emailProblem;
    if (!password) next.password = 'Enter your current password.';
    setProblems(next);
    if (next.email || next.password) {
      document.getElementById(next.email ? 'account-new-email' : 'account-current-password')?.focus();
      return;
    }
    setBusy(true);
    setError('');
    setSent('');
    try {
      const address = email.trim().toLowerCase();
      await requestEmailChange(address, password, profile.uid);
      setSent(address);
      setEmail('');
    } catch (failure) {
      const field = (failure as { field?: 'email' | 'password' }).field;
      if (field) {
        setProblems({ [field]: (failure as Error).message });
        document.getElementById(field === 'email' ? 'account-new-email' : 'account-current-password')?.focus();
      } else setError(failure, 'The change could not be requested.');
    } finally {
      setPassword('');
      setVisible(false);
      setBusy(false);
    }
  }

  return (
    <section className="account-card" aria-labelledby="account-email-heading">
      <h2 id="account-email-heading">
        <Mail size={18} aria-hidden="true" /> Sign-in email
      </h2>
      <p className="muted">
        Current: <strong>{profile.email}</strong>. A new address takes effect only after you open
        the confirmation link sent to it.
      </p>
      {sent && (
        <div className="account-notice" role="status">
          <strong>Check {sent}</strong>
          <p>
            Open the link we sent to confirm the change. Your sign-in email stays the same until
            then. Afterwards you are signed out on every device: sign in again with the new address
            {role === 'student' ? ', and student-number sign-in follows it from then on' : ''}.
          </p>
        </div>
      )}
      <form className="account-form" noValidate onSubmit={submit} aria-busy={busy}>
        <label htmlFor="account-new-email">New email</label>
        <input
          id="account-new-email"
          type="email"
          autoComplete="email"
          maxLength={320}
          placeholder="e.g., juan.delacruz@gmail.com"
          value={email}
          disabled={busy}
          aria-invalid={!!problems.email}
          aria-describedby={problems.email ? 'account-new-email-error' : undefined}
          onChange={(event) => {
            setEmail(event.target.value);
            setProblems((current) => ({ ...current, email: undefined }));
          }}
        />
        {problems.email && (
          <span id="account-new-email-error" className="field-error">
            {problems.email}
          </span>
        )}
        <label htmlFor="account-current-password">Current password</label>
        <PasswordInput
          id="account-current-password"
          autoComplete="current-password"
          maxLength={128}
          visible={visible}
          onToggle={() => setVisible((value) => !value)}
          value={password}
          disabled={busy}
          aria-invalid={!!problems.password}
          aria-describedby={problems.password ? 'account-current-password-error' : 'account-current-password-hint'}
          onChange={(event) => {
            setPassword(event.target.value);
            setProblems((current) => ({ ...current, password: undefined }));
          }}
        />
        {problems.password ? (
          <span id="account-current-password-error" className="field-error">
            {problems.password}
          </span>
        ) : (
          <small id="account-current-password-hint" className="muted">
            Required to confirm it is you. It is checked by Firebase, not stored by ClassSync.
          </small>
        )}
        <FailureBanner failure={error} />
        <Button type="submit" loading={busy} disabled={busy}>
          {busy ? 'Sending link…' : 'Send confirmation link'}
        </Button>
      </form>
    </section>
  );
}
