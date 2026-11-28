// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { accountRequest, createStudentAccount, recoverPassword } from './account-actions';

const fixture = vi.hoisted(() => ({
  auth: { currentUser: null as null | {
    uid: string; getIdToken: ReturnType<typeof vi.fn>; email?: string;
    providerData?: Array<{ providerId: string }>;
  } },
  signup: vi.fn(),
  google: vi.fn(),
  googleProvider: vi.fn(),
  verify: vi.fn(),
  reset: vi.fn(),
  passwordSignIn: vi.fn(),
  customTokenSignIn: vi.fn(),
  linkCredential: vi.fn(),
  updatePassword: vi.fn(),
  verifyResetCode: vi.fn(),
  confirmReset: vi.fn(),
  redirect: vi.fn(),
  redirectResult: vi.fn(),
}));
vi.mock('../config/runtime-config', () => ({ appMode: 'institutional' }));
vi.mock('../lib/firebase', () => ({ firebaseApp: {} }));
vi.mock('./university-session-driver', () => ({
  identityEndpoint: (path: string) => '/api/v1' + path,
}));
vi.mock('firebase/auth', () => ({
  getAuth: () => fixture.auth,
  signInWithRedirect: fixture.redirect,
  getRedirectResult: fixture.redirectResult,
  createUserWithEmailAndPassword: fixture.signup,
  GoogleAuthProvider: fixture.googleProvider,
  signInWithPopup: fixture.google,
  sendEmailVerification: fixture.verify,
  sendPasswordResetEmail: fixture.reset,
  verifyPasswordResetCode: fixture.verifyResetCode,
  confirmPasswordReset: fixture.confirmReset,
  signInWithEmailAndPassword: fixture.passwordSignIn,
  signInWithCustomToken: fixture.customTokenSignIn,
  EmailAuthProvider: { credential: (email: string, password: string) => ({ email, password }) },
  linkWithCredential: fixture.linkCredential,
  updatePassword: fixture.updatePassword,
}));
beforeEach(() => {
  vi.clearAllMocks();
  fixture.auth.currentUser = null;
});

it('creates a Firebase account then requests a branded verification email through the Gateway', async () => {
  const user = { uid: 'synthetic', getIdToken: vi.fn().mockResolvedValue('id-token') };
  fixture.signup.mockResolvedValue({ user });
  fixture.auth.currentUser = user;
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ data: { accepted: true } }),
  } as unknown as Response);
  await createStudentAccount(' student@synthetic.invalid ', 'Synthetic-password-42!');
  expect(fixture.signup).toHaveBeenCalledWith(
    fixture.auth,
    'student@synthetic.invalid',
    'Synthetic-password-42!',
  );
  expect(fetch).toHaveBeenCalledWith('/api/v1/auth/send-verification-email', expect.objectContaining({
    method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer id-token' }),
  }));
  expect(fixture.verify).not.toHaveBeenCalled();
  fetch.mockRestore();
});

it('opens Google popup synchronously with an existing Turnstile token', async () => {
  const provider = { setCustomParameters: vi.fn() };
  fixture.googleProvider.mockImplementation(function () {
    return provider;
  });
  fixture.google.mockResolvedValue({ user: { uid: 'google-student' } });

  await expect(import('./account-actions').then(({ signInWithGoogle }) => signInWithGoogle('turnstile-once')))
    .resolves.toEqual({ user: { uid: 'google-student' } });

  expect(fixture.googleProvider).toHaveBeenCalledOnce();
  expect(provider.setCustomParameters).toHaveBeenCalledWith({ prompt: 'select_account' });
  expect(fixture.google).toHaveBeenCalledWith(fixture.auth, provider);
});

it('requests password recovery through the Gateway once with its Turnstile token', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ data: { accepted: true } }),
  } as unknown as Response);
  await expect(recoverPassword('juan.delacruz@student.pnm.edu.ph', 'one-use-token'))
    .resolves.toBeUndefined();
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith('/api/v1/auth/request-password-reset', expect.objectContaining({
    method: 'POST',
    signal: expect.any(AbortSignal),
    credentials: 'omit',
    cache: 'no-store',
    body: JSON.stringify({
      email: 'juan.delacruz@student.pnm.edu.ph', turnstile_token: 'one-use-token',
    }),
  }));
  expect(fixture.reset).not.toHaveBeenCalled();
  fetch.mockRestore();
});

it('retries a transient auth-service 503 once with the cold-start timeout', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce({
      ok: false,
      status: 503,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ error: { message: 'warming' } }),
    } as unknown as Response)
    .mockResolvedValueOnce({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ data: { accepted: true } }),
    } as unknown as Response);

  await expect(recoverPassword('juan.delacruz@student.pnm.edu.ph', 'one-use-token'))
    .resolves.toBeUndefined();

  expect(fetch).toHaveBeenCalledTimes(2);
  for (const [, options] of fetch.mock.calls) {
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect((options?.signal as AbortSignal).aborted).toBe(false);
  }
  fetch.mockRestore();
});

it('saves a new password with Firebase itself, using the code the link carried', async () => {
  fixture.verifyResetCode.mockResolvedValue('juan.delacruz@student.pnm.edu.ph');
  fixture.confirmReset.mockResolvedValue(undefined);
  const fetch = vi.spyOn(globalThis, 'fetch');
  const { verifyPasswordResetCode, completePasswordReset } = await import('./account-actions');
  await verifyPasswordResetCode('opaque-action-code');
  await expect(completePasswordReset('opaque-action-code', 'Short-1!')).rejects.toThrow(
    'Choose a password that meets all requirements.',
  );
  expect(fixture.confirmReset).not.toHaveBeenCalled();
  await completePasswordReset('opaque-action-code', 'Campus-password-26!');
  expect(fixture.verifyResetCode).toHaveBeenCalledWith(fixture.auth, 'opaque-action-code');
  expect(fixture.confirmReset).toHaveBeenCalledWith(
    fixture.auth, 'opaque-action-code', 'Campus-password-26!',
  );
  // No Gateway hop: the save depends on nothing the link check did not already prove.
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockRestore();
});

it('keeps the reason when Firebase rejects a reset', async () => {
  fixture.confirmReset.mockRejectedValue(
    Object.assign(new Error('raw'), { code: 'auth/expired-action-code' }),
  );
  const { completePasswordReset } = await import('./account-actions');
  await expect(
    completePasswordReset('opaque-action-code', 'Campus-password-26!'),
  ).rejects.toMatchObject({ title: 'This reset link has expired', needsNewLink: true });
});

it('exchanges a student number and Turnstile token for a Firebase custom-token session', async () => {
  fixture.auth.currentUser = null;
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ data: { custom_token: 'firebase-custom-token' } }),
  } as unknown as Response);
  const { signInToAccount } = await import('./account-actions');

  await signInToAccount('23-01425', 'campus-pass-2026', 'turnstile-token');

  expect(fetch).toHaveBeenCalledWith('/api/v1/auth/student-password-login', expect.objectContaining({
    method: 'POST', credentials: 'omit', cache: 'no-store',
    body: JSON.stringify({
      student_id: '23-01425', password: 'campus-pass-2026', turnstile_token: 'turnstile-token',
    }),
  }));
  expect(fixture.customTokenSignIn).toHaveBeenCalledWith(fixture.auth, 'firebase-custom-token');
  fetch.mockRestore();
});

it('opens the Firebase popup before returning control to any network continuation', async () => {
  fixture.google.mockReturnValue(new Promise(() => undefined));
  const { signInWithGoogle } = await import('./account-actions');
  void signInWithGoogle('turnstile-ready');
  expect(fixture.google).toHaveBeenCalledOnce();
  expect(fixture.google).toHaveBeenCalledWith(fixture.auth, expect.anything());
});

it('does not send a mutation when the account changes during token acquisition', async () => {
  let complete!: (value: string) => void;
  fixture.auth.currentUser = {
    uid: 'previous',
    getIdToken: vi.fn(
      () =>
        new Promise<string>((resolve) => {
          complete = resolve;
        }),
    ),
  };
  const fetch = vi.spyOn(globalThis, 'fetch');
  const pending = accountRequest('student-claims', 'POST', { student_id: 'synthetic' });
  await vi.waitFor(() => expect(fixture.auth.currentUser?.getIdToken).toHaveBeenCalled());
  fixture.auth.currentUser = null;
  complete('synthetic-token');
  await expect(pending).rejects.toThrow('Sign in to continue');
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockRestore();
});

it('rejects a late private response after the user changes while parsing', async () => {
  fixture.auth.currentUser = {
    uid: 'previous',
    getIdToken: vi.fn().mockResolvedValue('synthetic-token'),
  };
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => {
      fixture.auth.currentUser = null;
      return { data: 'private' };
    },
  } as unknown as Response);
  await expect(accountRequest('onboarding')).rejects.toThrow('Sign in to continue');
  fetch.mockRestore();
});

it('bounds token acquisition and does not send a timed-out mutation', async () => {
  vi.useFakeTimers();
  try {
    fixture.auth.currentUser = { uid: 'synthetic', getIdToken: vi.fn(() => new Promise(() => {})) };
    const fetch = vi.spyOn(globalThis, 'fetch');
    const result = expect(accountRequest('student-claims', 'POST', {})).rejects.toThrow(
      'timed out',
    );
    await vi.advanceTimersByTimeAsync(10_001);
    await result;
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
  } finally {
    vi.useRealTimers();
  }
});

it('replaces raw database diagnostics in account service responses with a safe message', async () => {
  fixture.auth.currentUser = { uid: 'synthetic', getIdToken: vi.fn().mockResolvedValue('token') };
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: false,
    status: 500,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ error: { message: 'relation classsync_identity.memberships does not exist' } }),
  } as unknown as Response);
  await expect(accountRequest('onboarding')).rejects.toThrow(
    'Account service unavailable. Please try again later.',
  );
  fetch.mockRestore();
});
