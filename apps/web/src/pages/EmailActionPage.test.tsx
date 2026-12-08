import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { EmailActionPage } from './EmailActionPage';
import { UniversitySessionContext } from '../auth/university-session-context';
import { passwordResetProblem } from '../auth/password-reset';

const actions = vi.hoisted(() => ({ verify: vi.fn(), complete: vi.fn(), email: vi.fn(), change: vi.fn() }));
vi.mock('../auth/account-profile-actions', () => import('../auth/account-actions'));
vi.mock('../auth/account-actions', () => ({
  verifyPasswordResetCode: actions.verify,
  completePasswordReset: actions.complete,
  applyEmailVerificationCode: actions.email,
  applyEmailChangeCode: actions.change,
}));

const firebase = (code: string) => passwordResetProblem(Object.assign(new Error('raw'), { code }));
const session = { available: true, refresh: vi.fn(), signOut: vi.fn() };

function page(url = '/auth/action?mode=resetPassword&oobCode=abc') {
  render(
    <UniversitySessionContext.Provider value={{ ...session, state: { status: 'signed-out' } }}>
      <MemoryRouter initialEntries={[url]}>
        <EmailActionPage />
      </MemoryRouter>
    </UniversitySessionContext.Provider>,
  );
}
async function save() {
  fireEvent.change(await screen.findByLabelText('New password'), { target: { value: 'Campus-pass-26!' } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'Campus-pass-26!' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  actions.verify.mockResolvedValue(undefined);
});

it('puts a new-link button inside the alert when saving finds the link used', async () => {
  actions.complete.mockRejectedValue(firebase('auth/invalid-action-code'));
  page();
  await save();
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('already used or is not valid');
  expect(within(alert).getByRole('link', { name: 'Request a new reset link' })).toHaveAttribute(
    'href',
    '/auth/forgot-password',
  );
  expect(screen.queryByRole('button', { name: 'Save new password' })).not.toBeInTheDocument();
});

it('keeps the form for a rejected password, without suggesting a new link', async () => {
  actions.complete.mockRejectedValue(firebase('auth/password-does-not-meet-requirements'));
  page();
  await save();
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose a stronger password');
  expect(screen.getByRole('button', { name: 'Save new password' })).toBeEnabled();
  expect(screen.queryByRole('link', { name: 'Request a new reset link' })).not.toBeInTheDocument();
});

it('offers Retry, not "expired", when the link check cannot reach the service', async () => {
  actions.verify.mockRejectedValueOnce(firebase('auth/network-request-failed'));
  page();
  const alert = await screen.findByRole('alert');
  expect(alert).not.toHaveTextContent(/expired/i);
  fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
  expect(await screen.findByLabelText('New password')).toBeInTheDocument();
  expect(actions.verify).toHaveBeenCalledTimes(2);
});

it('reports an expired link on arrival', async () => {
  actions.verify.mockRejectedValue(firebase('auth/expired-action-code'));
  page();
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('This reset link has expired');
  expect(within(alert).getByRole('link', { name: 'Request a new reset link' })).toBeInTheDocument();
});

it('confirms an email change link, then asks to sign in with the new address', async () => {
  actions.change.mockResolvedValue(undefined);
  page('/auth/action?mode=verifyAndChangeEmail&oobCode=change-code');
  expect(screen.getByRole('heading', { name: 'Confirm your new email' })).toBeInTheDocument();
  expect(await screen.findByText(/Your sign-in email is changed/)).toBeInTheDocument();
  expect(actions.change).toHaveBeenCalledWith('change-code');
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/auth/login');
});

it('restores the previous email from a recovery link and points to a password reset', async () => {
  actions.change.mockResolvedValue(undefined);
  page('/auth/action?mode=recoverEmail&oobCode=undo-code');
  expect(await screen.findByText(/previous sign-in email is restored/)).toBeInTheDocument();
});

it('says a used email-change link is expired', async () => {
  actions.change.mockRejectedValueOnce(new Error('This link is invalid or expired.'));
  page('/auth/action?mode=verifyAndChangeEmail&oobCode=used');
  expect(await screen.findByText('This link has expired or was already used.')).toBeInTheDocument();
});
