import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { LogOut, ShieldCheck, SlidersHorizontal, UserRound } from 'lucide-react';
import { ReminderAlertsToggle } from '../components/scheduling/ClassReminders';
import { recoverPassword } from '../auth/account-actions';
import {
  observeAccountProfile,
  updateAccountName,
  type AccountProfile,
} from '../auth/account-profile-actions';
import { useUniversitySession } from '../auth/university-session-context';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { Button } from '../components/ui/Button';
import { TurnstileWidget } from '../auth/TurnstileWidget';
import type { TurnstileWidgetHandle } from '../auth/TurnstileWidget';
import type { UserRole } from '../types/ui';
import { PageHeader } from '../components/layout/PageHeader';
import './account-profile.css';
import '../components/scheduling/class-reminders.css';
import { FailureBanner } from '../components/ui/AlertBanner';
import { useFailure } from '../lib/failure';
import { EmailLink } from '../components/ui/CopyValue';
import { useMotionPreference } from './motion-preference';

/** The one "Pause motion" choice, shared with the public overview and every workspace. */
function MotionSetting() {
  const { reduced, paused, toggle } = useMotionPreference();
  return (
    <div className="account-section">
      <label className="account-check">
        <input type="checkbox" checked={paused} onChange={toggle} />
        <span>Pause motion</span>
      </label>
      <p className="muted">
        {reduced
          ? 'Your device already asks apps to reduce motion.'
          : 'Stops animations across ClassSync on this device.'}
      </p>
    </div>
  );
}

export function AccountProfilePage({
  role,
  settings = false,
}: {
  role: UserRole;
  settings?: boolean;
}) {
  const university = useUniversitySession();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useFailure();
  const [notice, setNotice] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileRef = useRef<TurnstileWidgetHandle>(null);
  const base = role === 'administrator' ? '/admin' : `/${role}`;
  useEffect(() => {
    let closed = false;
    let unsubscribe: (() => void) | undefined;
    observeAccountProfile((value) => {
      if (!closed) {
        setProfile(value);
        setName(value?.name ?? '');
      }
    })
      .then((stop) => {
        if (closed) stop();
        else unsubscribe = stop;
      })
      .catch(() => {
        if (!closed)
          setError(new Error('Your account information is unavailable. Refresh or sign in again.'));
      });
    return () => {
      closed = true;
      unsubscribe?.();
    };
  }, [setError]);
  const authorized =
    university.state.status === 'authorized' &&
    university.state.membership.role === role &&
    profile?.uid === university.state.membership.uid;
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!authorized || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const updated = await updateAccountName(name, profile.uid);
      setProfile(updated);
      setName(updated.name);
      setNotice('Account name saved.');
    } catch (failure) {
      setError(
        (failure as { code?: string }).code?.startsWith('auth/')
          ? new Error('Your name could not be saved. Check your connection or sign in again.')
          : failure,
        'Name not confirmed.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function reset() {
    if (!authorized || !profile?.email || !turnstileToken || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await recoverPassword(profile.email, turnstileToken);
      setNotice('Password recovery requested. Check your email for the next steps.');
    } catch {
      setError('Password recovery could not be requested. Try again.');
    } finally {
      turnstileRef.current?.reset();
      setTurnstileToken('');
      setBusy(false);
    }
  }
  return (
    <section className="account-page page-view" aria-busy={busy}>
      <PageHeader
        title={settings ? 'Account settings' : 'Your profile'}
        actions={
          authorized && (
            <Link
              className="button button--secondary"
              to={base + (settings ? '/profile' : '/settings')}
            >
              {settings ? 'Your profile' : 'Account settings'}
            </Link>
          )
        }
      />
      <FailureBanner failure={error} />
      {notice && <p role="status">{notice}</p>}
      {!authorized ? (
        error ? (
          <Link to="/auth/login">Restore account access</Link>
        ) : (
          <ClassSyncSkeleton label="Loading your account" />
        )
      ) : (
        <div className="account-surface">
          {!settings && (
            <section className="account-card" aria-labelledby="account-identity-heading">
              <h2 id="account-identity-heading">
                <UserRound size={18} aria-hidden="true" /> Account identity
              </h2>
              <dl className="detail-list">
                <dt>Email</dt>
                <dd>
                  <EmailLink address={profile.email} />
                </dd>
                <dt>Email status</dt>
                <dd>{profile.emailVerified ? 'Verified' : 'Verification required'}</dd>
                <dt>University access</dt>
                <dd>
                  {role === 'administrator'
                    ? 'Administrator'
                    : role === 'teacher'
                      ? 'Teacher'
                      : 'Student'}{' '}
                  · Active
                </dd>
                {role === 'student' && university.state.status === 'authorized' && (
                  <>
                    <dt>Linked student record</dt>
                    <dd>{university.state.membership.student_id}</dd>
                  </>
                )}
              </dl>
              <form onSubmit={save} className="account-form">
                <label htmlFor="account-display-name">Account name</label>
                <input
                  id="account-display-name"
                  autoComplete="name"
                  maxLength={100}
                  required
                  disabled={busy}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <Button loading={busy} disabled={busy}>
                  {busy ? 'Saving…' : 'Save account name'}
                </Button>
              </form>
            </section>
          )}
          {settings && (
            <>
              <section className="account-card" aria-labelledby="account-security-heading">
                <h2 id="account-security-heading">
                  <ShieldCheck size={18} aria-hidden="true" /> Security &amp; sign-in
                </h2>
                <TurnstileWidget ref={turnstileRef} onToken={setTurnstileToken} />
                <div className="draft-actions">
                  <Button
                    disabled={busy || !profile.email || !turnstileToken}
                    variant="secondary"
                    onClick={() => void reset()}
                  >
                    Send password reset email
                  </Button>
                  <Button
                    disabled={busy}
                    variant="secondary"
                    className="quiet-danger"
                    onClick={university.signOut}
                  >
                    <LogOut size={16} aria-hidden="true" /> Sign out
                  </Button>
                </div>
              </section>
              <section className="account-card" aria-labelledby="account-preferences-heading">
                <h2 id="account-preferences-heading">
                  <SlidersHorizontal size={18} aria-hidden="true" /> Preferences &amp; reminders
                </h2>
                <MotionSetting />
                {role !== 'administrator' && <ReminderAlertsToggle role={role} />}
                <nav className="draft-actions" aria-label="Account navigation">
                  <Link to={base + (role === 'administrator' ? '/schedule-manager' : '/schedule')}>
                    Open my schedule
                  </Link>
                </nav>
              </section>
            </>
          )}
        </div>
      )}
    </section>
  );
}
