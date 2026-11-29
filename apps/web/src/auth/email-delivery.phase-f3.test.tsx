/** Phase F3: the browser says "sent" only when the mail provider accepted the message. */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { InstitutionalEntrance } from '../pages/InstitutionalEntrance';
import { UniversitySessionContext } from './university-session-context';

const EMAIL = 'juan.delacruz@example.com';
const FAILED = 'We could not send the email. Try again in a minute.';

const firebase = vi.hoisted(() => ({
  auth: { currentUser: null as null | { uid: string; getIdToken: () => Promise<string> } },
  signup: vi.fn(),
}));
vi.mock('../lib/firebase', () => ({ firebaseApp: {} }));
vi.mock('../config/runtime-config', async (original) => ({
  ...(await original<typeof import('../config/runtime-config')>()),
  appMode: 'institutional',
}));
vi.mock('firebase/auth', () => ({
  getAuth: () => firebase.auth,
  createUserWithEmailAndPassword: firebase.signup,
  onAuthStateChanged: (_: unknown, next: (user: unknown) => void) => {
    next({ uid: 'u1', displayName: '', email: EMAIL, emailVerified: false });
    return () => {};
  },
  getRedirectResult: vi.fn().mockResolvedValue(null),
}));

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
const rejected = () => reply(503, { error: { code: 'email_delivery_failed', message: FAILED } });
const pending = {
  email_verified: false,
  claim_state: null,
  membership_state: null,
  status: 'verify-email',
};

beforeEach(() => {
  sessionStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  const user = { uid: 'u1', getIdToken: vi.fn().mockResolvedValue('id-token') };
  firebase.auth.currentUser = user;
  firebase.signup.mockResolvedValue({ user });
});
afterEach(() => vi.restoreAllMocks());

function sends(fetch: { mock: { calls: unknown[][] } }) {
  return fetch.mock.calls.filter(([url]) => /send-verification-email|password-reset/.test(String(url)));
}

function verifyScreen() {
  render(
    <UniversitySessionContext.Provider
      value={{
        available: true,
        state: { status: 'verification-required' },
        refresh: vi.fn(),
        signOut: vi.fn(),
      }}
    >
      <MemoryRouter initialEntries={['/auth/verify']}>
        <InstitutionalEntrance />
      </MemoryRouter>
    </UniversitySessionContext.Provider>,
  );
}

it('keeps the new account but reports that no verification email was sent', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    String(url).endsWith('send-verification-email') ? rejected() : reply(200, { data: pending }),
  );
  const { createStudentAccount } = await import('./account-actions');

  await expect(createStudentAccount(EMAIL, 'Synthetic-password-42!')).resolves.toBe(false);
  // A reported delivery failure is not silently sent again.
  expect(sends(fetch)).toHaveLength(1);

  verifyScreen();
  const alert = await screen.findByRole('alert', {}, { timeout: 5000 });
  expect(alert).toHaveTextContent('Account created, email not confirmed');
  expect(alert).toHaveTextContent(FAILED);
  expect(screen.queryByText(/verification link sent to/i)).not.toBeInTheDocument();
});

it('says the link was sent once the provider accepted it', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    String(url).endsWith('send-verification-email')
      ? reply(202, { data: { accepted: true } })
      : reply(200, { data: pending }),
  );
  const { createStudentAccount } = await import('./account-actions');

  await expect(createStudentAccount(EMAIL, 'Synthetic-password-42!')).resolves.toBe(true);

  verifyScreen();
  expect(
    await screen.findByText('Open the verification link sent to:', {}, { timeout: 5000 }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('surfaces a failed password reset email with the server reason and sends it once', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => rejected());
  const { recoverPassword } = await import('./account-actions');

  await expect(recoverPassword(EMAIL, 'one-use-token')).rejects.toMatchObject({
    message: FAILED,
    status: 503,
    serverCode: 'email_delivery_failed',
  });
  // The single-use Turnstile token is not spent a second time.
  expect(sends(fetch)).toHaveLength(1);
});
