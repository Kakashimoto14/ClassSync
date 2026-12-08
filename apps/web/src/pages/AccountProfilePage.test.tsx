import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { AccountProfilePage } from './AccountProfilePage';
const fixture = vi.hoisted(() => ({
  profile: {
    uid: 'synthetic-user',
    name: 'Synthetic account',
    email: 'synthetic@example.invalid',
    emailVerified: true,
  },
  update: vi.fn(),
  recover: vi.fn(),
  signOut: vi.fn(),
  onTurnstileToken: vi.fn(),
}));
vi.mock('../auth/account-profile-actions', () => import('../auth/account-actions'));
vi.mock('../auth/account-actions', () => ({
  observeAccountProfile: async (next: (value: unknown) => void) => {
    next(fixture.profile);
    return vi.fn();
  },
  updateAccountName: fixture.update,
  recoverPassword: fixture.recover,
}));
vi.mock('../auth/university-session-context', () => ({
  useUniversitySession: () => ({
    state: { status: 'authorized', membership: { uid: 'synthetic-user', role: 'teacher' } },
    signOut: fixture.signOut,
  }),
}));
vi.mock('../auth/TurnstileWidget', () => ({
  TurnstileWidget: ({ onToken }: { onToken: (token: string) => void }) => (
    <button type="button" onClick={() => onToken('single-use-test-token')}>
      Verify challenge
    </button>
  ),
}));
beforeEach(() => {
  fixture.profile = {
    uid: 'synthetic-user',
    name: 'Synthetic account',
    email: 'synthetic@example.invalid',
    emailVerified: true,
  };
  fixture.update.mockReset();
  fixture.recover.mockReset();
  fixture.signOut.mockReset();
  fixture.onTurnstileToken.mockReset();
});
const show = (settings = false) =>
  render(
    <MemoryRouter>
      <AccountProfilePage role="teacher" settings={settings} />
    </MemoryRouter>,
  );
it('shows the email as a mail link with copy on the profile, and no sign-in controls there', async () => {
  show();
  expect(await screen.findByRole('link', { name: fixture.profile.email })).toHaveAttribute(
    'href',
    `mailto:${fixture.profile.email}`,
  );
  expect(screen.getByRole('button', { name: 'Copy email address' })).toBeInTheDocument();
  expect(screen.getByLabelText('Account name')).toBeInTheDocument();
  // Password and display choices live in Account settings, not on the profile.
  expect(screen.queryByRole('checkbox', { name: 'Pause motion' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send password reset email' })).not.toBeInTheDocument();
});

it('keeps sign-in and the one shared Pause motion choice in settings, not the identity details', async () => {
  localStorage.removeItem('classsync.landing-motion');
  show(true);
  expect(await screen.findByRole('heading', { name: 'Security & sign-in' })).toBeInTheDocument();
  expect(screen.queryByLabelText('Account name')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Send password reset email' })).toBeInTheDocument();
  const pause = screen.getByRole('checkbox', { name: 'Pause motion' });
  expect(pause).not.toBeChecked();
  fireEvent.click(pause);
  expect(pause).toBeChecked();
  expect(document.documentElement.dataset.motion).toBe('paused');
  expect(localStorage.getItem('classsync.landing-motion')).toBe('paused');
  fireEvent.click(pause);
  expect(document.documentElement.dataset.motion).toBe('running');
  localStorage.removeItem('classsync.landing-motion');
});

it('hides account details when the SDK identity does not match current verified membership', async () => {
  fixture.profile.uid = 'other-user';
  show();
  await screen.findByText('Loading your account…');
  expect(screen.queryByText(fixture.profile.email)).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Account name')).not.toBeInTheDocument();
});
it('waits for the confirmed account-name update and exposes no role editor', async () => {
  let complete!: (value: unknown) => void;
  fixture.update.mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  show();
  fireEvent.change(await screen.findByLabelText('Account name'), {
    target: { value: 'Updated account' },
  });
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Save account name' }));
  await waitFor(() => expect(complete).toBeTypeOf('function'));
  expect(screen.queryByText('Account name saved.')).not.toBeInTheDocument();
  complete({ ...fixture.profile, name: 'Updated account' });
  expect(await screen.findByText('Account name saved.')).toBeInTheDocument();
});
it('reports password recovery failure without pretending an email was sent', async () => {
  fixture.recover.mockRejectedValue(new Error('Offline'));
  show(true);
  await screen.findByRole('heading', { name: 'Security & sign-in' });
  fireEvent.click(screen.getByRole('button', { name: 'Verify challenge' }));
  fireEvent.click(screen.getByRole('button', { name: 'Send password reset email' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be requested');
  expect(fixture.recover).toHaveBeenCalledWith(fixture.profile.email, 'single-use-test-token');
  expect(
    screen.queryByText('Password recovery requested. Check your email for the next steps.'),
  ).not.toBeInTheDocument();
});
