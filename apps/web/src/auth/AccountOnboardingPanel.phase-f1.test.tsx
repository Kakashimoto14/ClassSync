import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { AccountOnboardingPanel } from './AccountOnboardingPanel';
import { UniversitySessionContext } from './university-session-context';

const source = vi.hoisted(() => ({
  request: vi.fn(),
  observe: vi.fn(),
  resend: vi.fn(),
  refresh: vi.fn(),
  mounts: 0,
}));
vi.mock('./account-profile-actions', () => import('./account-actions'));
vi.mock('./account-actions', () => ({
  accountRequest: source.request,
  observeAccountProfile: source.observe,
  resendVerification: source.resend,
  refreshVerifiedAccount: source.refresh,
  accountError: () => 'Request failed.',
}));
vi.mock('./TurnstileWidget', () => ({
  TurnstileWidget: ({ onToken }: { onToken: (token: string) => void }) => {
    useEffect(() => {
      source.mounts += 1;
      onToken(`token-${source.mounts}`);
    }, [onToken]);
    return <div aria-label="Human verification" />;
  },
}));

const NOT_FOUND =
  'No matching active student record was found. Scan your Registration Form or contact the Registrar.';
const status = (email_verified: boolean) => ({
  email_verified,
  claim_state: null,
  membership_state: null,
  status: 'unlinked',
  verification_mode: 'cor_or_roster',
});
const signOut = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  source.mounts = 0;
  Element.prototype.scrollIntoView = vi.fn();
  source.observe.mockImplementation(async (listener) => {
    listener({ uid: 'u1', name: '', email: 'juan@example.com', emailVerified: false });
    return vi.fn();
  });
});

function panel() {
  return render(
    <MemoryRouter>
      <UniversitySessionContext.Provider
        value={{ available: true, state: { status: 'denied' }, refresh: vi.fn(), signOut }}
      >
        <AccountOnboardingPanel />
      </UniversitySessionContext.Provider>
    </MemoryRouter>,
  );
}

it('shows an unmatched record as a focused alert beside the submit button', async () => {
  source.request.mockImplementation(async (_path, method) => {
    if (method === 'POST') throw Object.assign(new Error(NOT_FOUND), { status: 403 });
    return status(true);
  });
  panel();
  fireEvent.change(await screen.findByLabelText('Student number'), { target: { value: '24-98096' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(NOT_FOUND);
  // Focus moves to the alert after it renders; wait for it instead of racing the render.
  await waitFor(() => expect(alert).toHaveFocus());
  const form = screen.getByRole('button', { name: 'Send verification code' }).closest('form')!;
  expect(form).toContainElement(alert);
  const button = within(form).getByRole('button', { name: 'Send verification code' });
  expect(alert.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // The spent one-time token is replaced, and the person is told so.
  expect(alert).toHaveTextContent('security check was refreshed');
});

it('keeps sending disabled, with the reason, until the student number is well formed', async () => {
  source.request.mockResolvedValue(status(true));
  panel();
  const field = await screen.findByLabelText('Student number');
  fireEvent.change(field, { target: { value: 'abc' } });
  const send = screen.getByRole('button', { name: 'Send verification code' });
  expect(send).toBeDisabled();
  expect(send).toHaveAccessibleDescription(/format 12-12345/);
  fireEvent.click(send);
  fireEvent.change(field, { target: { value: '24-98096' } });
  expect(send).toBeEnabled();
  expect(source.request).toHaveBeenCalledTimes(1);
});

it('sends one code request for a double submit and disables the button while sending', async () => {
  let release!: () => void;
  source.request.mockImplementation(async (_path, method) => {
    if (method !== 'POST') return status(true);
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return { challenge_id: 'c', masked_email: 'j***@example.com', expires_in_seconds: 300, resend_after_seconds: 30 };
  });
  panel();
  fireEvent.change(await screen.findByLabelText('Student number'), { target: { value: '24-98096' } });
  const form = screen.getByRole('button', { name: 'Send verification code' }).closest('form')!;
  act(() => {
    fireEvent.submit(form);
    fireEvent.submit(form);
  });
  expect(screen.getByRole('button', { name: 'Sending code…' })).toBeDisabled();
  await act(async () => release());
  expect(source.request.mock.calls.filter(([, method]) => method === 'POST')).toHaveLength(1);
});

it('explains spam, confirms a resend and offers a wrong-email escape', async () => {
  source.request.mockResolvedValue(status(false));
  source.resend.mockResolvedValue(undefined);
  panel();
  expect(await screen.findByText(/Check your Inbox and Spam\/Junk folder/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Resend email' }));
  expect(await screen.findByText(/Verification email sent at/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Wrong email? Sign out and use another' }));
  await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
  expect(sessionStorage.getItem('classsync.after-signout')).toBe('signup');
});

it('nests setup headings under the page heading with a single primary action', async () => {
  source.request.mockResolvedValue(status(true));
  panel();
  expect(
    await screen.findByRole('heading', { level: 2, name: 'Set up your account' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { level: 3, name: 'Verify your student record' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Scan Registration Form (COR)' })).toHaveClass(
    'button--secondary',
  );
  // The only other primary sits inside the closed Teacher invitation disclosure.
  const visible = [...document.querySelectorAll('.button--primary')].filter(
    (button) => !button.closest('details:not([open])'),
  );
  expect(visible.map((button) => button.textContent)).toEqual(['Send verification code']);
});

it('offers wrap points in the verification address without changing its text', async () => {
  source.request.mockResolvedValue(status(false));
  panel();
  await screen.findByText(/Check your Inbox and Spam\/Junk folder/);
  const address = document.querySelector('.verify-email__address')!;
  expect(address.textContent).toBe('juan@example.com');
  expect(address.querySelectorAll('wbr')).toHaveLength(3);
});

it('offers a retry when the account status could not load', async () => {
  source.request.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  source.request.mockResolvedValue(status(true));
  panel();
  expect(await screen.findByRole('alert')).toHaveTextContent('Account status could not be loaded');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByLabelText('Student number')).toBeInTheDocument();
});
