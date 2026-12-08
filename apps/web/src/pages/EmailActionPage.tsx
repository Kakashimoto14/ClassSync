import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { PasswordStrengthChecklist } from '../auth/PasswordStrengthChecklist';
import { PasswordInput } from '../auth/PasswordInput';
import { passwordStrengthComplete } from '../auth/password-strength';
import { completePasswordReset, verifyPasswordResetCode } from '../auth/account-actions';
import { applyEmailChangeCode, applyEmailVerificationCode } from '../auth/account-profile-actions';
import { passwordResetProblem, type PasswordResetError } from '../auth/password-reset';
import { useUniversitySession } from '../auth/university-session-context';
import { EntranceLayout } from './InstitutionalEntrance';
import './institutional-entrance.css';
import { AlertBanner } from '../components/ui/AlertBanner';
import { ClassSyncInlineSpinner } from '../components/loading/ClassSyncLoading';

type ActionState = 'checking' | 'verified' | 'reset-ready' | 'complete' | 'email-changed' | 'invalid';

const EMAIL_CHANGE_MODES = new Set(['verifyAndChangeEmail', 'recoverEmail']);

export function EmailActionPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const session = useUniversitySession();
  const mode = params.get('mode');
  const code = params.get('oobCode') ?? '';
  const [state, setState] = useState<ActionState>('checking');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<PasswordResetError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const started = useRef(false);
  const [visible, setVisible] = useState(false);
  const passwordField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (state === 'reset-ready') passwordField.current?.focus();
  }, [state]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const check = mode === 'verifyEmail'
      ? applyEmailVerificationCode(code).then(() => {
          setState('verified');
          session.refresh();
          navigate('/auth/action?mode=verifyEmail', { replace: true });
        })
      : mode === 'resetPassword'
        ? verifyPasswordResetCode(code).then(() => setState('reset-ready'))
        : mode && EMAIL_CHANGE_MODES.has(mode)
          ? applyEmailChangeCode(code).then(() => {
              setState('email-changed');
              navigate(`/auth/action?mode=${mode}`, { replace: true });
            })
          : Promise.reject(new Error('Invalid account action'));
    void check.catch((failure) => {
      if (mode === 'resetPassword') setProblem(passwordResetProblem(failure));
      setState('invalid');
    });
    // Firebase action codes are single-use: do not cancel the first request during
    // React StrictMode's development-only setup/cleanup/setup replay.
  }, [attempt, code, mode, navigate, session]);

  const retryCheck = () => {
    started.current = false;
    setProblem(null);
    setState('checking');
    setAttempt((value) => value + 1);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !passwordStrengthComplete(password, confirmPassword)) return;
    setBusy(true);
    setProblem(null);
    try {
      await completePasswordReset(code, password);
      setPassword('');
      setConfirmPassword('');
      setState('complete');
    } catch (failure) {
      const next = passwordResetProblem(failure);
      setProblem(next);
      if (next.needsNewLink) setState('invalid');
    } finally {
      setBusy(false);
    }
  };

  return (
    <EntranceLayout>
      <section className="email-action-card" aria-busy={state === 'checking' || busy}>
        <h1>
          {mode === 'verifyEmail'
            ? 'Verify your email'
            : mode === 'verifyAndChangeEmail'
              ? 'Confirm your new email'
              : mode === 'recoverEmail'
                ? 'Restore your email'
                : 'Reset your password'}
        </h1>
        {state === 'checking' && (
          <p role="status">
            <ClassSyncInlineSpinner />
            Checking your secure link…
          </p>
        )}
        {state === 'verified' && (
          <>
            <p role="status">Email verified!</p>
            <Button onClick={() => navigate('/auth/student-onboarding', { replace: true })}>
              Continue to student access
            </Button>
          </>
        )}
        {state === 'reset-ready' && (
          <form onSubmit={submit} noValidate>
            <p>Choose a new password for your ClassSync account.</p>
            <label htmlFor="action-new-password">New password</label>
            <PasswordInput id="action-new-password" ref={passwordField} visible={visible}
              onToggle={() => setVisible(!visible)} autoComplete="new-password" minLength={12}
              value={password} disabled={busy} onChange={(event) => setPassword(event.target.value)} />
            <label htmlFor="action-confirm-password">Confirm password</label>
            <PasswordInput id="action-confirm-password" visible={visible} autoComplete="new-password" minLength={12}
              value={confirmPassword} disabled={busy} onChange={(event) => setConfirmPassword(event.target.value)} />
            <PasswordStrengthChecklist password={password} confirmPassword={confirmPassword} />
            {problem && (
              <AlertBanner title={problem.title} focus={problem}>
                {problem.message}
              </AlertBanner>
            )}
            <Button type="submit" loading={busy} disabled={busy || !passwordStrengthComplete(password, confirmPassword)}>
              {busy ? 'Saving…' : 'Save new password'}
            </Button>
          </form>
        )}
        {state === 'email-changed' && (
          <>
            <p role="status">
              {mode === 'recoverEmail'
                ? 'Your previous sign-in email is restored. If you did not ask for the change, reset your password now.'
                : 'Your sign-in email is changed. Sign in again with the new address.'}
            </p>
            <Link className="button" to="/auth/login">Sign in</Link>
          </>
        )}
        {state === 'complete' && (
          <>
            <p role="status">Your password has been updated.</p>
            <Link className="button" to="/auth/login">Return to sign in</Link>
          </>
        )}
        {state === 'invalid' && mode === 'resetPassword' && problem && (
          <AlertBanner
            title={problem.title}
            focus={problem}
            action={
              problem.retryable ? (
                <Button type="button" variant="secondary" onClick={retryCheck}>
                  Retry
                </Button>
              ) : (
                <Link className="button" to="/auth/forgot-password">
                  Request a new reset link
                </Link>
              )
            }
          >
            {problem.message}
          </AlertBanner>
        )}
        {state === 'invalid' && !(mode === 'resetPassword' && problem) && (
          <>
            <AlertBanner>This link has expired or was already used.</AlertBanner>
            <Link className="button" to={mode === 'verifyEmail' ? '/auth/verify' : '/auth/forgot-password'}>
              Request a new link
            </Link>
          </>
        )}
        {state !== 'complete' && state !== 'email-changed' && <p><Link to="/auth/login">Return to sign in</Link></p>}
      </section>
    </EntranceLayout>
  );
}
