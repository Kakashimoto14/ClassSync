import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { InstitutionalEntrance } from './InstitutionalEntrance';
import { UniversitySessionContext } from '../auth/university-session-context';

const actions = vi.hoisted(() => ({ request: vi.fn(), resend: vi.fn(), refresh: vi.fn() }));
vi.mock('../auth/account-profile-actions', () => import('../auth/account-actions'));
vi.mock('../auth/account-actions', async (original) => ({
  ...(await original<typeof import('../auth/account-actions')>()),
  accountRequest: actions.request,
  resendVerification: actions.resend,
  refreshVerifiedAccount: actions.refresh,
  completeGoogleRedirectSignIn: vi.fn().mockResolvedValue(null),
  observeAccountProfile: vi.fn(async (next: (profile: unknown) => void) => {
    next({ uid: 'u1', name: '', email: 'juan.delacruz@example.com', emailVerified: false });
    return vi.fn();
  }),
}));

const signOut = vi.fn();
function screenAt() {
  render(
    <UniversitySessionContext.Provider
      value={{ available: true, state: { status: 'verification-required' }, refresh: vi.fn(), signOut }}
    >
      <MemoryRouter initialEntries={['/auth/verify']}>
        <InstitutionalEntrance />
      </MemoryRouter>
    </UniversitySessionContext.Provider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  actions.request.mockResolvedValue({
    email_verified: false, claim_state: null, membership_state: null,
    status: 'verify-email', verification_mode: 'cor_or_roster',
  });
  actions.resend.mockResolvedValue(undefined);
  actions.refresh.mockResolvedValue(undefined);
});

it('has one heading, the address, three actions and no clutter', async () => {
  screenAt();
  const heading = await screen.findByRole(
    'heading',
    { level: 1, name: 'Verify your email' },
    { timeout: 5000 },
  );
  // The showcase loads separately; count headings only after it has arrived.
  await screen.findByRole('complementary', { name: 'ClassSync campus services' });
  expect(screen.getAllByRole('heading')).toHaveLength(1);
  await waitFor(() => expect(heading).toHaveFocus());
  // The address may break only at the at-sign, so it is read from the whole pill.
  expect(document.querySelector('.verify-email__address')?.textContent).toBe('juan.delacruz@example.com');
  expect(screen.getByText('Check your Inbox and Spam/Junk folder. It may take a minute to arrive.')).toBeInTheDocument();
  const steps = screen.getByRole('list', { name: 'Account setup steps' });
  expect(steps).toHaveTextContent('Email');
  expect(steps.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
    'I’ve verified — Continue',
    'Resend email',
    'Wrong email? Sign out and use another',
  ]);
  expect(screen.queryByText(/Email verification required|Set up your account|mail service/)).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('shows a banner only after a resend succeeds', async () => {
  screenAt();
  fireEvent.click(await screen.findByRole('button', { name: 'Resend email' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Verification email sent at');
  expect(screen.getByRole('button', { name: /Resend email in \d+s/ })).toBeDisabled();
});

it('alerts when verification is not complete yet', async () => {
  screenAt();
  fireEvent.click(await screen.findByRole('button', { name: 'I’ve verified — Continue' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Your email is not verified yet');
});

it('signs out from the single recovery link', async () => {
  screenAt();
  fireEvent.click(await screen.findByRole('button', { name: 'Wrong email? Sign out and use another' }));
  await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
  expect(sessionStorage.getItem('classsync.after-signout')).toBe('signup');
});
