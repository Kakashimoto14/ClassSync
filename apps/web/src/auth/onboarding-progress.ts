/**
 * Non-sensitive wizard progress, kept in sessionStorage so switching to a mail app (and a
 * mobile browser discarding the tab) does not send the student back to an empty form.
 * Never stored: the one-time code, any password, or a Turnstile token. The challenge id is an
 * opaque identifier that is useless without the emailed code and the signed-in account.
 */
export interface OnboardingChallenge {
  challenge_id: string;
  masked_email: string;
  expires_in_seconds: number;
  resend_after_seconds: number;
}
export interface OnboardingProgress {
  step: 'code' | 'password';
  studentId: string;
  challenge: OnboardingChallenge;
  /** Epoch ms after which the saved step is no longer usable. */
  expiresAt: number;
}

const PREFIX = 'classsync.onboarding.';
/** The server accepts password completion for 10 minutes after the code is verified. */
export const VERIFIED_WINDOW_MS = 9 * 60_000;

const key = (uid: string) => PREFIX + uid;

export function saveOnboardingProgress(uid: string, progress: OnboardingProgress) {
  try {
    sessionStorage.setItem(key(uid), JSON.stringify(progress));
  } catch {
    /* storage unavailable: the wizard simply cannot resume */
  }
}

export function clearOnboardingProgress(uid: string) {
  try {
    sessionStorage.removeItem(key(uid));
  } catch {
    /* nothing to clear */
  }
}

export function readOnboardingProgress(uid: string, now = Date.now()): OnboardingProgress | null {
  try {
    const raw = sessionStorage.getItem(key(uid));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<OnboardingProgress> | null;
    const challenge = value?.challenge;
    if (
      !value ||
      (value.step !== 'code' && value.step !== 'password') ||
      typeof value.studentId !== 'string' ||
      !/^[0-9]{2}-[0-9]{5}$/.test(value.studentId) ||
      typeof value.expiresAt !== 'number' ||
      value.expiresAt <= now ||
      !challenge ||
      typeof challenge.challenge_id !== 'string' ||
      typeof challenge.masked_email !== 'string' ||
      typeof challenge.expires_in_seconds !== 'number' ||
      typeof challenge.resend_after_seconds !== 'number'
    ) {
      clearOnboardingProgress(uid);
      return null;
    }
    return value as OnboardingProgress;
  } catch {
    clearOnboardingProgress(uid);
    return null;
  }
}
