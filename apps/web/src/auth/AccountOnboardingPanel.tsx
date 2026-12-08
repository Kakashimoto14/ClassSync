import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { Button } from '../components/ui/Button';
import { Link } from 'react-router-dom';
import { useUniversitySession } from './university-session-context';
import { accountRequest, accountError, type OnboardingStatus } from './account-actions';
import {
  refreshVerifiedAccount,
  resendVerification,
  observeAccountProfile,
  type AccountProfile,
} from './account-profile-actions';
import { TurnstileWidget } from './TurnstileWidget';
import { PasswordStrengthChecklist } from './PasswordStrengthChecklist';
import { passwordStrengthComplete } from './password-strength';
import {
  clearOnboardingProgress,
  readOnboardingProgress,
  saveOnboardingProgress,
  VERIFIED_WINDOW_MS,
  type OnboardingChallenge,
} from './onboarding-progress';
import { cooldownRemaining, retryAfterFrom, startCooldown } from './cooldown';
import { formatStudentNumber } from './student-number';
import { PasswordInput } from './PasswordInput';
import { AlertBanner, FailureBanner, FieldError } from '../components/ui/AlertBanner';
import { describeFailure, type Failure } from '../lib/failure';
import {
  readVerificationDelivery,
  recordVerificationDelivery,
  watchVerificationDelivery,
} from './verification-delivery';

const STEPS = ['Email', 'Student record', 'Password'];
const STUDENT_NUMBER = /^[0-9]{2}-[0-9]{5}$/;

/** Provider codes get mapped copy; server messages are already sanitised. */
function toFailure(error: unknown, title?: string): Failure {
  const mapped =
    error && typeof error === 'object' && 'code' in error ? new Error(accountError(error)) : error;
  const failure = describeFailure(mapped, accountError(error));
  return title ? { ...failure, title } : failure;
}

type Area = 'status' | 'verify' | 'student' | 'code' | 'password' | 'invite';

const HUMAN_CHECK = 'Complete the human verification check before continuing.';

export function AccountOnboardingPanel({
  entryRole,
  verifyScreen,
}: {
  entryRole?: 'student' | 'teacher';
  /** The panel is the whole page: it supplies the page heading. */
  verifyScreen?: boolean;
} = {}) {
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  useEffect(() => {
    let closed = false;
    let stop: (() => void) | undefined;
    void observeAccountProfile((next) => {
      if (!closed) setProfile(next);
    })
      .then((unsubscribe) => {
        if (closed) unsubscribe();
        else stop = unsubscribe;
      })
      .catch(() => {
        if (!closed) setProfile(null);
      });
    return () => {
      closed = true;
      stop?.();
    };
  }, []);
  return profile ? (
    <PendingAccount
      key={profile.uid}
      profile={profile}
      entryRole={entryRole}
      verifyScreen={verifyScreen}
    />
  ) : null;
}

function PendingAccount({
  profile,
  entryRole,
  verifyScreen,
}: {
  profile: AccountProfile;
  entryRole?: 'student' | 'teacher';
  verifyScreen?: boolean;
}) {
  const verifyHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (verifyScreen) verifyHeading.current?.focus({ preventScroll: true });
  }, [verifyScreen]);
  const session = useUniversitySession();
  const [status, setStatus] = useState<OnboardingStatus | null>(null);
  // Resume an in-progress code or password step after the tab was left (mail app) or reloaded.
  const [saved] = useState(() => readOnboardingProgress(profile.uid));
  const [studentId, setStudentId] = useState(saved?.studentId ?? '');
  // A Teacher invite link (/auth/teacher-invite#invite=…) keeps its code in the fragment
  // through the sign-in redirects (InstitutionalEntrance); fill it in, then clear the address.
  const [token, setToken] = useState(() => /^#invite=([\w-]{40,128})$/.exec(window.location.hash)?.[1] ?? '');
  useEffect(() => {
    if (window.location.hash.startsWith('#invite='))
      history.replaceState(history.state, '', window.location.pathname + window.location.search);
  }, []);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState<{ at: Area; value: Failure; sent?: boolean } | null>(null);
  const [reload, setReload] = useState(0);
  const inFlight = useRef(false);
  const [studentIdError, setStudentIdError] = useState('');
  const [step, setStep] = useState<'student' | 'code' | 'password'>(saved?.step ?? 'student');
  const [challenge, setChallenge] = useState<OnboardingChallenge | null>(saved?.challenge ?? null);
  // Turnstile is asked once, to send the code. A resend asks again, only when it is requested.
  const [resendCheck, setResendCheck] = useState(false);
  const sendCodeRef = useRef<() => Promise<void>>(async () => undefined);
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileRevision, setTurnstileRevision] = useState(0);
  const onTurnstileToken = useCallback((value: string) => setTurnstileToken(value), []);
  const [verificationResendSeconds, setVerificationResendSeconds] = useState(() =>
    cooldownRemaining('verification-email', profile.email),
  );
  const [codeResendSeconds, setCodeResendSeconds] = useState(() =>
    cooldownRemaining('student-code', profile.email),
  );
  const digitRefs = useRef<Array<HTMLInputElement | null>>([]);
  const passwordField = useRef<HTMLInputElement>(null);
  const [passwordVisible, setPasswordVisible] = useState(false);
  useEffect(() => {
    if (step === 'code') digitRefs.current[0]?.focus();
    if (step === 'password') passwordField.current?.focus();
  }, [step]);
  const delivery = useSyncExternalStore(watchVerificationDelivery, () =>
    readVerificationDelivery(profile.email),
  );
  const [busy, setBusy] = useState(false);
  // A focus re-check briefly reports "checking"; the wizard (and its widget) must not unmount.
  const everSignedIn = useRef(false);
  const signedIn =
    ['denied', 'verification-required'].includes(session.state.status) ||
    (everSignedIn.current && session.state.status === 'checking');
  if (signedIn) everSignedIn.current = true;
  useEffect(() => {
    if (resendCheck && turnstileToken && !inFlight.current) {
      setResendCheck(false);
      void sendCodeRef.current();
    }
  }, [resendCheck, turnstileToken]);
  useEffect(() => {
    setVerificationResendSeconds(cooldownRemaining('verification-email', profile.email));
    setCodeResendSeconds(cooldownRemaining('student-code', profile.email));
  }, [profile.email]);
  const hasOnboardingCooldown = verificationResendSeconds > 0 || codeResendSeconds > 0;
  useEffect(() => {
    if (!hasOnboardingCooldown) return;
    const timer = window.setInterval(() => {
      setVerificationResendSeconds(cooldownRemaining('verification-email', profile.email));
      setCodeResendSeconds(cooldownRemaining('student-code', profile.email));
    }, 500);
    return () => window.clearInterval(timer);
  }, [hasOnboardingCooldown, profile.email]);
  useEffect(() => {
    if (!signedIn) return;
    let closed = false;
    void accountRequest<OnboardingStatus>('onboarding', 'GET', undefined, undefined, profile.uid)
      .then((next) => {
        if (!closed) setStatus(next);
      })
      .catch((error) => {
        if (!closed)
          setFailure({
            at: 'status',
            value: { ...toFailure(error, 'Account status could not be loaded'), retryable: true },
          });
      });
    return () => {
      closed = true;
    };
  }, [signedIn, profile.uid, reload]);
  if (!signedIn) return null;
  const fail = (at: Area, error: unknown, sent = false) =>
    setFailure({ at, value: toFailure(error), sent });
  /** One request at a time, even when two submits arrive before the next render. */
  const exclusive = async (work: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setNotice('');
    setFailure(null);
    try {
      await work();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const action = (
    at: Area,
    work: () => Promise<unknown>,
    success: string | ((next: OnboardingStatus) => string),
  ) =>
    exclusive(async () => {
      try {
        await work();
        const next = await accountRequest<OnboardingStatus>(
          'onboarding',
          'GET',
          undefined,
          undefined,
          profile.uid,
        );
        setStatus(next);
        setNotice(typeof success === 'string' ? success : success(next));
        session.refresh();
      } catch (error) {
        fail(at, error);
      }
    });
  const requestVerificationEmail = async () => {
    try {
      await resendVerification(profile.uid);
      setVerificationResendSeconds(startCooldown('verification-email', profile.email, 30));
    } catch (error) {
      const retryAfter = retryAfterFrom(error);
      if (retryAfter)
        setVerificationResendSeconds(
          startCooldown('verification-email', profile.email, retryAfter),
        );
      throw error;
    }
  };
  // Each Turnstile token is single-use, so any request that was sent spends it.
  const refreshHumanCheck = () => {
    setTurnstileToken('');
    setTurnstileRevision((revision) => revision + 1);
  };
  const sendCode = async () => {
    if (!status?.email_verified || status.membership_state || codeResendSeconds > 0) return;
    const at: Area = step === 'code' ? 'code' : 'student';
    if (!STUDENT_NUMBER.test(studentId.trim())) {
      setStudentIdError('Use the format 12-12345 for your student number.');
      return;
    }
    if (!turnstileToken) return fail(at, HUMAN_CHECK);
    setStudentIdError('');
    await exclusive(async () => {
      try {
        const next = await accountRequest<NonNullable<typeof challenge>>(
          'student-verification-challenges', 'POST', {
            student_id: studentId.trim(), turnstile_token: turnstileToken,
          },
          undefined, profile.uid,
        );
        setChallenge(next);
        setStep('code');
        setCode('');
        saveOnboardingProgress(profile.uid, {
          step: 'code', studentId: studentId.trim(), challenge: next,
          expiresAt: Date.now() + next.expires_in_seconds * 1000,
        });
        setCodeResendSeconds(startCooldown('student-code', profile.email, next.resend_after_seconds));
        setNotice(`A code was sent to ${next.masked_email}. It expires in 5 minutes.`);
        digitRefs.current[0]?.focus();
      } catch (error) {
        const retryAfter = retryAfterFrom(error);
        if (retryAfter) setCodeResendSeconds(startCooldown('student-code', profile.email, retryAfter));
        fail(at, error, true);
      } finally {
        refreshHumanCheck();
      }
    });
  };
  sendCodeRef.current = sendCode;
  const requestCode = (event: FormEvent) => {
    event.preventDefault();
    void sendCode();
  };
  /** Links the verified record. `password` is only sent for accounts that have none yet. */
  const finishOnboarding = async (password?: string) => {
    if (!challenge) return;
    await accountRequest(
      'complete-student-onboarding', 'POST',
      { student_id: studentId.trim(), challenge_id: challenge.challenge_id,
        ...(password ? { password } : {}) },
      undefined, profile.uid,
    );
    clearOnboardingProgress(profile.uid);
    setStatus(await accountRequest<OnboardingStatus>(
      'onboarding', 'GET', undefined, undefined, profile.uid,
    ));
    setNewPassword('');
    setConfirmPassword('');
    setNotice('Your student record is linked.');
    session.refresh();
  };
  const verifyCode = async (event: FormEvent) => {
    event.preventDefault();
    if (!challenge || code.length !== 6 || busy) return;
    await exclusive(async () => {
      try {
        await accountRequest(
          'verify-student', 'POST',
          { student_id: studentId.trim(), challenge_id: challenge.challenge_id, code },
          undefined, profile.uid,
        );
        setCode('');
        saveOnboardingProgress(profile.uid, {
          step: 'password', studentId: studentId.trim(), challenge,
          expiresAt: Date.now() + VERIFIED_WINDOW_MS,
        });
        if (profile.hasPassword) {
          // The password chosen at sign-up already works for student-number sign-in.
          try {
            await finishOnboarding();
          } catch (error) {
            setStep('password');
            fail('password', error);
          }
          return;
        }
        setStep('password');
        setNotice('Student record verified. Create a private password for future sign-ins.');
      } catch (error) {
        fail('code', error);
      }
    });
  };
  const backToStudentRecord = () => {
    clearOnboardingProgress(profile.uid);
    setStep('student');
    setChallenge(null);
    setCode('');
    setResendCheck(false);
    setNotice('');
    setFailure(null);
  };
  const resendCode = () => {
    if (codeResendSeconds === 0 && !busy) {
      refreshHumanCheck();
      setResendCheck(true);
    }
  };
  const completePasswordSetup = async (event: FormEvent) => {
    event.preventDefault();
    if (!challenge || busy) return;
    const needsPassword = !profile.hasPassword;
    if (
      needsPassword &&
      (newPassword.length > 128 || !passwordStrengthComplete(newPassword, confirmPassword))
    )
      return;
    await exclusive(async () => {
      try {
        await finishOnboarding(needsPassword ? newPassword : undefined);
      } catch (error) {
        fail('password', error);
      }
    });
  };
  // Neither action refreshes the session unless it succeeded in verifying, so feedback stays put.
  const resendVerificationEmail = () =>
    void exclusive(async () => {
      try {
        await requestVerificationEmail();
        recordVerificationDelivery(profile.email, null);
        setNotice(
          `Verification email sent at ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`,
        );
      } catch (error) {
        fail('verify', error);
      }
    });
  const confirmVerified = () =>
    void exclusive(async () => {
      try {
        await refreshVerifiedAccount(profile.uid);
        const next = await accountRequest<OnboardingStatus>(
          'onboarding', 'GET', undefined, undefined, profile.uid,
        );
        setStatus(next);
        if (next.email_verified) session.refresh();
        else
          setFailure({
            at: 'verify',
            value: {
              kind: 'input',
              title: 'Not verified yet',
              message: 'Your email is not verified yet. Open the link in your inbox, then try again.',
              retryable: false,
            },
          });
      } catch (error) {
        fail('verify', error);
      }
    });
  const signOutToUseAnotherEmail = () => {
    sessionStorage.setItem('classsync.after-signout', 'signup');
    session.signOut();
  };
  const studentNumberValid = STUDENT_NUMBER.test(studentId.trim());
  const sendReason = busy
    ? ''
    : codeResendSeconds > 0
      ? `You can request another code in ${codeResendSeconds}s.`
      : !studentNumberValid
        ? 'Enter your student number in the format 12-12345 to continue.'
        : !turnstileToken
          ? 'Waiting for the human verification check to finish.'
          : '';
  const codeReason =
    busy || code.length === 6
      ? ''
      : `Enter all 6 digits of the code (${code.length} of 6 entered).`;
  const passwordReason = busy
    ? ''
    : newPassword.length > 128
      ? 'Use a password of 128 characters or fewer.'
      : !passwordStrengthComplete(newPassword, confirmPassword)
        ? confirmPassword && newPassword !== confirmPassword
          ? 'The two passwords do not match.'
          : 'Meet every password requirement and confirm the password to continue.'
        : '';
  const failureAt = (at: Area, onRetry?: () => void) =>
    failure?.at === at ? (
      <FailureBanner failure={failure.value} onRetry={onRetry}>
        {failure.sent &&
          ' The security check was refreshed; wait for it to finish before trying again.'}
      </FailureBanner>
    ) : null;
  const stepLabels = profile.hasPassword ? STEPS.slice(0, 2) : STEPS;
  const currentStep = !status?.email_verified
    ? 0
    : step === 'password'
      ? stepLabels.length - 1
      : 1;
  const steps = (
    <ol className="account-onboarding__steps" aria-label="Account setup steps">
      {stepLabels.map((label, index) => (
        <li
          key={label}
          aria-current={index === currentStep ? 'step' : undefined}
          data-state={index < currentStep ? 'done' : index === currentStep ? 'current' : 'next'}
        >
          {label}
          {index < currentStep && <span className="visually-hidden"> (complete)</span>}
        </li>
      ))}
    </ol>
  );
  if (verifyScreen ? !status?.email_verified : status && !status.email_verified) {
    const Heading = verifyScreen ? 'h1' : 'h2';
    return (
      <section className="verify-email" aria-labelledby="verify-email-heading" aria-busy={busy}>
        {entryRole !== 'teacher' && steps}
        <Heading id="verify-email-heading" ref={verifyHeading} tabIndex={-1}>
          Verify your email
        </Heading>
        <p>
          {delivery === 'sending'
            ? 'Sending the verification link to:'
            : delivery
              ? 'The verification link goes to:'
              : 'Open the verification link sent to:'}
        </p>
        {/* Long addresses wrap before @ or a dot, never in the middle of a word. */}
        <p className="verify-email__address">
          {profile.email.split(/(?=[@.])/).map((part, index) => (
            <Fragment key={index}>
              <wbr />
              {part}
            </Fragment>
          ))}
        </p>
        <p className="entrance-hint">
          Check your Inbox and Spam/Junk folder. It may take a minute to arrive.
        </p>
        {notice && <AlertBanner tone="success">{notice}</AlertBanner>}
        {delivery.startsWith('failed:') && !failure && (
          <AlertBanner tone="danger" title="Account created, email not confirmed">
            {delivery.slice('failed:'.length)} Use Resend email below.
          </AlertBanner>
        )}
        {failureAt('verify')}
        {failureAt('status', () => {
          setFailure(null);
          setReload((value) => value + 1);
        })}
        <div className="verify-email__actions">
          <Button loading={busy} onClick={confirmVerified}>
            I&rsquo;ve verified — Continue
          </Button>
          <Button
            variant="secondary"
            disabled={busy || verificationResendSeconds > 0}
            onClick={resendVerificationEmail}
          >
            {verificationResendSeconds > 0
              ? `Resend email in ${verificationResendSeconds}s`
              : 'Resend email'}
          </Button>
          <button
            type="button"
            className="verify-email__link"
            disabled={busy}
            onClick={signOutToUseAnotherEmail}
          >
            Wrong email? Sign out and use another
          </button>
        </div>
      </section>
    );
  }
  return (
    <section className="account-onboarding" aria-label="Set up university access" aria-busy={busy}>
      <h2>{entryRole === 'teacher' ? 'Activate your invitation' : 'Set up your account'}</h2>
      {entryRole !== 'teacher' && status && !status.membership_state && steps}
      <p className={status?.status === 'pending' ? 'account-onboarding__note' : undefined}>
        {status?.status === 'pending'
          ? 'Your student record request is awaiting university verification.'
          : entryRole === 'teacher'
            ? 'Enter the private code provided by your university.'
            : 'Link your student record to see your published classes.'}
      </p>
      {notice && <AlertBanner tone="success">{notice}</AlertBanner>}
      {!status ? (
        failure?.at === 'status' ? (
          failureAt('status', () => {
            setFailure(null);
            setReload((value) => value + 1);
          })
        ) : (
          <Button
            loading={busy}
            variant="secondary"
            onClick={() => void action('status', () => Promise.resolve(), 'Account status refreshed.')}
          >
            Check account status
          </Button>
        )
      ) : (
        <>
          {entryRole !== 'teacher' && !status.membership_state && (
            step === 'student' ? <>
              <form noValidate onSubmit={requestCode}>
              <h3>Verify your student record</h3>
              <label htmlFor="claim-registered-email">Email address</label>
              <input
                id="claim-registered-email"
                type="email"
                readOnly
                value={profile.email}
                placeholder="student@example.com"
                autoComplete="email"
              />
              <p className="entrance-hint">
                This is your sign-in email, so it cannot be changed here. It is checked against the
                student record when one is available.
              </p>
              <label htmlFor="claim-student-id">Student number</label>
              <input
                id="claim-student-id"
                required
                minLength={8}
                maxLength={8}
                pattern="[0-9]{2}-[0-9]{5}"
                inputMode="numeric"
                placeholder="12-12345"
                autoComplete="off"
                disabled={busy}
                value={studentId}
                aria-invalid={!!studentIdError}
                aria-describedby={studentIdError ? 'student-number-error' : undefined}
                onChange={(event) => {
                  setStudentId(formatStudentNumber(event.target.value));
                  setStudentIdError('');
                  setFailure(null);
                }}
              />
              <FieldError id="student-number-error">{studentIdError}</FieldError>
              <TurnstileWidget key={turnstileRevision} onToken={onTurnstileToken} />
              {failureAt('student')}
              {sendReason && (
                <p id="send-code-reason" className="entrance-hint" role="status">
                  {sendReason}
                </p>
              )}
              <Button
                type="submit"
                loading={busy}
                disabled={!!sendReason}
                aria-describedby={sendReason ? 'send-code-reason' : undefined}
              >
                {busy ? 'Sending code…' : codeResendSeconds > 0
                  ? `Send verification code in ${codeResendSeconds}s`
                  : 'Send verification code'}
              </Button>
              </form>
              {status.verification_mode === 'cor_or_roster' && (
                <div className="account-onboarding__alternative">
                  <span>or</span>
                  <Link className="button button--secondary" to="/student/registration-scanner">
                    Scan Registration Form (COR)
                  </Link>
                </div>
              )}
            </> : step === 'code' && challenge ? <form noValidate onSubmit={verifyCode} className="account-onboarding__otp">
              <h3>Verify your student record</h3>
              <p>Enter the 6-digit code sent to {challenge.masked_email}. It expires in 5 minutes and can be used once.</p>
              <div className="account-onboarding__otp-digits" role="group" aria-label="Verification code">
                {Array.from({ length: 6 }, (_, index) => (
                  <input
                    key={index}
                    ref={(node) => { digitRefs.current[index] = node; }}
                    aria-label={`Verification digit ${index + 1}`}
                    inputMode="numeric"
                    autoComplete={index === 0 ? 'one-time-code' : 'off'}
                    pattern="[0-9]*"
                    maxLength={index === 0 ? 6 : 1}
                    value={code[index] ?? ''}
                    disabled={busy}
                    onPaste={(event) => {
                      const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
                      if (!pasted) return;
                      event.preventDefault();
                      setCode(pasted);
                      digitRefs.current[Math.min(pasted.length, 5)]?.focus();
                    }}
                    onChange={(event) => {
                      const digits = event.target.value.replace(/\D/g, '');
                      if (!digits) {
                        setCode((value) => value.slice(0, index) + value.slice(index + 1));
                        return;
                      }
                      const next = digits.length > 1
                        ? digits.slice(0, 6)
                        : (code.slice(0, index) + digits[0] + code.slice(index + 1)).slice(0, 6);
                      setCode(next);
                      digitRefs.current[Math.min(index + digits.length, 5)]?.focus();
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Backspace' && !code[index] && index > 0)
                        digitRefs.current[index - 1]?.focus();
                    }}
                  />
                ))}
              </div>
              {resendCheck && (
                <TurnstileWidget key={turnstileRevision} onToken={onTurnstileToken} />
              )}
              {failureAt('code')}
              {codeReason && (
                <p id="verify-code-reason" className="entrance-hint" role="status">
                  {codeReason}
                </p>
              )}
              <Button
                type="submit"
                loading={busy}
                disabled={!!codeReason}
                aria-describedby={codeReason ? 'verify-code-reason' : undefined}
              >
                {busy ? 'Verifying…' : 'Verify code'}
              </Button>
              <div className="account-onboarding__otp-actions">
                <Button type="button" variant="secondary" disabled={busy || resendCheck || codeResendSeconds > 0} onClick={resendCode}>
                  {codeResendSeconds ? `Resend code in ${codeResendSeconds}s` : 'Resend code'}
                </Button>
                <Button type="button" variant="ghost" disabled={busy} onClick={backToStudentRecord}>
                  Back
                </Button>
              </div>
              <p className="entrance-hint">If you cannot access this email, contact the Registrar for identity-checked account recovery.</p>
            </form> : step === 'password' && challenge ? <form noValidate onSubmit={completePasswordSetup} className="account-onboarding__password-setup">
              {profile.hasPassword ? (
                <>
                  <h3>Finish linking your student record</h3>
                  <p>Student Number <strong>{studentId}</strong></p>
                  <p className="entrance-hint">
                    You already chose a password when you created your account. You can use it with
                    your student number to sign in.
                  </p>
                  {failureAt('password')}
                  <Button type="submit" loading={busy}>{busy ? 'Finishing…' : 'Finish setup'}</Button>
                </>
              ) : (
                <>
                  <h3>Create your portal password</h3>
                  <p>Student Number <strong>{studentId}</strong></p>
                  <label htmlFor="student-new-password">New Password</label>
                  <PasswordInput id="student-new-password" ref={passwordField} visible={passwordVisible}
                    onToggle={() => setPasswordVisible(!passwordVisible)} autoComplete="new-password"
                    minLength={12} maxLength={128} required disabled={busy} value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)} />
                  <label htmlFor="student-confirm-password">Confirm Password</label>
                  <PasswordInput id="student-confirm-password" visible={passwordVisible} autoComplete="new-password"
                    minLength={12} maxLength={128} required disabled={busy} value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)} />
                  <PasswordStrengthChecklist password={newPassword} confirmPassword={confirmPassword} />
                  <p className="entrance-hint">Your password stays with your ClassSync account.</p>
                  {failureAt('password')}
                  {passwordReason && (
                    <p id="password-reason" className="entrance-hint" role="status">{passwordReason}</p>
                  )}
                  <Button
                    type="submit"
                    loading={busy}
                    disabled={!!passwordReason}
                    aria-describedby={passwordReason ? 'password-reason' : undefined}
                  >
                    {busy ? 'Securing your account…' : 'Create portal password'}
                  </Button>
                </>
              )}
            </form> : null
          )}
          {status.claim_state === 'rejected' && (
            <p className="account-onboarding__note">
              Your request was not approved. Contact your university to correct or review it.
            </p>
          )}
          {status.membership_state === 'revoked' && (
            <p className="account-onboarding__note">
              Your university access has been revoked. Contact your university for help.
            </p>
          )}
          {entryRole !== 'student' && !status.membership_state && (
            <details open={entryRole === 'teacher' || undefined}>
              <summary>Have a Teacher invitation?</summary>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void action(
                    'invite',
                    () =>
                      accountRequest(
                        'faculty-invitations/accept',
                        'POST',
                        { token: token.trim() },
                        undefined,
                        profile.uid,
                      ),
                    'Teacher invitation accepted.',
                  );
                }}
              >
                <label htmlFor="faculty-invitation">Invitation code</label>
                <input
                  id="faculty-invitation"
                  required
                  minLength={40}
                  maxLength={128}
                  autoComplete="off"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                />
                {failureAt('invite')}
                <Button loading={busy} type="submit">
                  Accept invitation
                </Button>
              </form>
            </details>
          )}
          {failureAt('status')}
          <Button
            loading={busy}
            variant="ghost"
            onClick={() =>
              void action('status', () => refreshVerifiedAccount(profile.uid), 'Account status refreshed.')
            }
          >
            Check account status
          </Button>
        </>
      )}
    </section>
  );
}
