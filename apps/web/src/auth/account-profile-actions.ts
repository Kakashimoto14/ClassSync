/**
 * Signed-in account actions used only by lazily loaded pages (profile, onboarding, email links),
 * kept out of the main entry chunk. Firebase stays the authority for the sign-in email; the
 * gateway copies a verified change into the student roster.
 */
import { accountRequest, AUTH_TIMEOUT_MS, currentAccount, provider } from './account-actions';
import { isValidAccountEmail, normalizeAccountEmail } from './student-number';

export async function applyEmailVerificationCode(code: string) {
  if (!code || code.length > 2048) throw new Error('This verification link is invalid or expired.');
  const { auth, sdk } = await provider();
  try {
    await sdk.applyActionCode(auth, code);
    if (auth.currentUser) {
      await sdk.reload(auth.currentUser);
      await auth.currentUser.getIdToken(true);
    }
  } catch {
    throw new Error('This verification link is invalid or expired.');
  }
}

/**
 * Confirms an email change (`verifyAndChangeEmail`) or its undo (`recoverEmail`). Firebase then
 * ends the sessions that used the previous address, so this browser signs out as well.
 */
export async function applyEmailChangeCode(code: string) {
  if (!code || code.length > 2048) throw new Error('This link is invalid or expired.');
  const { auth, sdk } = await provider();
  try {
    await sdk.applyActionCode(auth, code);
  } catch {
    throw new Error('This link is invalid or expired.');
  }
  await sdk.signOut(auth).catch(() => undefined);
}

export async function resendVerification(expectedUid?: string) {
  await accountRequest('send-verification-email', 'POST', {}, AUTH_TIMEOUT_MS, expectedUid);
}

export async function refreshVerifiedAccount(expectedUid?: string) {
  const { auth, sdk } = await provider();
  const user = currentAccount(auth, expectedUid);
  await sdk.reload(user);
  if (auth.currentUser !== user) throw new Error('Your account changed. Sign in again.');
  await user.getIdToken(true);
}

export async function observeAccount(next: (uid: string | null) => void) {
  const { auth, sdk } = await provider();
  return sdk.onAuthStateChanged(auth, (user) => next(user?.uid ?? null));
}

export interface AccountProfile {
  uid: string;
  name: string;
  email: string;
  emailVerified: boolean;
  /** True when a password was already chosen (email sign-up), so no second one is requested. */
  hasPassword?: boolean;
}
const profileOf = (user: import('firebase/auth').User): AccountProfile => ({
  uid: user.uid,
  name: user.displayName ?? '',
  email: user.email ?? '',
  emailVerified: user.emailVerified,
  hasPassword: (user.providerData ?? []).some((item) => item.providerId === 'password'),
});
export async function observeAccountProfile(next: (profile: AccountProfile | null) => void) {
  const { auth, sdk } = await provider();
  return sdk.onAuthStateChanged(auth, (user) => next(user ? profileOf(user) : null));
}
export async function updateAccountName(
  name: string,
  expectedUid?: string,
): Promise<AccountProfile> {
  const { auth, sdk } = await provider();
  const user = currentAccount(auth, expectedUid);
  const displayName = name.trim();
  if (!displayName || displayName.length > 100)
    throw new Error('Enter a name of up to 100 characters.');
  await sdk.updateProfile(user, { displayName });
  if (auth.currentUser !== user) throw new Error('Your account changed. Sign in again.');
  return profileOf(user);
}

/** A field-level problem with the new address, or '' when it can be requested. */
export function newEmailProblem(value: string, current: string) {
  const address = normalizeAccountEmail(value);
  if (!address) return 'Enter the new email address.';
  if (!isValidAccountEmail(address)) return 'Enter a valid email address, such as juan.delacruz@gmail.com.';
  if (address === normalizeAccountEmail(current)) return 'This is already your sign-in email.';
  return '';
}

function emailChangeError(error: unknown) {
  const code = (error as { code?: string })?.code;
  if (code === 'auth/wrong-password' || code === 'auth/invalid-credential' || code === 'auth/invalid-login-credentials')
    return Object.assign(new Error('That password is not correct.'), { field: 'password' });
  if (code === 'auth/email-already-in-use')
    return Object.assign(new Error('That email cannot be used for this account.'), { field: 'email' });
  if (code === 'auth/invalid-email' || code === 'auth/invalid-new-email')
    return Object.assign(new Error('Enter a valid email address.'), { field: 'email' });
  if (code === 'auth/too-many-requests') return new Error('Too many attempts. Wait a moment, then try again.');
  if (code === 'auth/operation-not-allowed')
    return new Error('Email changes are not enabled for this university. Contact your administrator.');
  if (error instanceof Error && !code) return error;
  return new Error('The change could not be requested. Check your connection and try again.');
}

/**
 * Re-authenticate with the current password, then ask Firebase to mail a confirmation link to
 * the new address. Nothing changes until that link is opened; Firebase then ends the sessions
 * that used the old address, and the next sign-in copies the verified address to the roster.
 */
export async function requestEmailChange(newEmail: string, password: string, expectedUid: string) {
  const { auth, sdk } = await provider();
  const user = currentAccount(auth, expectedUid);
  const problem = newEmailProblem(newEmail, user.email ?? '');
  if (problem) throw Object.assign(new Error(problem), { field: 'email' });
  if (!(user.providerData ?? []).some((item) => item.providerId === 'password') || !user.email)
    throw new Error('This account signs in with Google. Change the address in your Google account instead.');
  if (!password) throw Object.assign(new Error('Enter your current password.'), { field: 'password' });
  try {
    await sdk.reauthenticateWithCredential(user, sdk.EmailAuthProvider.credential(user.email, password));
    if (auth.currentUser !== user) throw new Error('Your account changed. Sign in again.');
    await sdk.verifyBeforeUpdateEmail(user, normalizeAccountEmail(newEmail), {
      url: `${window.location.origin}/auth/login?notice=email-changed`,
    });
  } catch (error) {
    throw emailChangeError(error);
  }
}

export interface EmailSyncResult {
  status: 'unchanged' | 'updated' | 'not_student';
}

/** Copy a verified sign-in address to the student roster; the server reads it from the token. */
export const syncAccountEmail = (expectedUid: string) =>
  accountRequest<EmailSyncResult>('profile/email-sync', 'POST', {}, AUTH_TIMEOUT_MS, expectedUid);
