import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { InstitutionalEntrance } from './InstitutionalEntrance';
import { UniversitySessionContext } from '../auth/university-session-context';

const actions = vi.hoisted(() => ({ signIn: vi.fn(), google: vi.fn() }));
vi.mock('../auth/account-actions', async (original) => ({
  ...(await original<typeof import('../auth/account-actions')>()),
  signInToAccount: actions.signIn,
  signInWithGoogle: actions.google,
  completeGoogleRedirectSignIn: vi.fn().mockResolvedValue(null),
}));
vi.mock('../auth/TurnstileWidget', async () => {
  const React = await import('react');
  return {
    TurnstileWidget: React.forwardRef(function TestTurnstile() {
      return <div aria-label="Human verification" />;
    }),
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

function entrance() {
  render(
    <UniversitySessionContext.Provider
      value={{ available: true, state: { status: 'signed-out' }, refresh: vi.fn(), signOut: vi.fn() }}
    >
      <MemoryRouter initialEntries={['/auth/login']}>
        <Routes>
          <Route path="/auth/login" element={<InstitutionalEntrance />} />
        </Routes>
      </MemoryRouter>
    </UniversitySessionContext.Provider>,
  );
}
it('lands on account creation after signing out to use another email', () => {
  sessionStorage.setItem('classsync.after-signout', 'signup');
  render(
    <UniversitySessionContext.Provider
      value={{ available: true, state: { status: 'signed-out' }, refresh: vi.fn(), signOut: vi.fn() }}
    >
      <MemoryRouter initialEntries={['/auth/verify']}>
        <Routes>
          <Route path="/auth/verify" element={<InstitutionalEntrance />} />
          <Route path="/auth/signup" element={<InstitutionalEntrance />} />
        </Routes>
      </MemoryRouter>
    </UniversitySessionContext.Provider>,
  );
  expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
  expect(sessionStorage.getItem('classsync.after-signout')).toBeNull();
});

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it('signs in with email and password without any human-verification widget', async () => {
  actions.signIn.mockResolvedValue(undefined);
  entrance();
  type('Student Number or Email', 'juan@example.com');
  type('Password', 'Typed-password-42!');
  expect(screen.queryByLabelText('Human verification')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Sign in to ClassSync →' }));
  await waitFor(() =>
    expect(actions.signIn).toHaveBeenCalledWith('juan@example.com', 'Typed-password-42!'),
  );
});

it('still requires the server-verified check for student-number sign-in', () => {
  entrance();
  type('Student Number or Email', '23-01425');
  expect(screen.getByLabelText('Human verification')).toBeInTheDocument();
});

it('asks for the check before Google sign-in, which the server verifies', () => {
  entrance();
  fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
  expect(screen.getByLabelText('Human verification')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('Complete the check');
  expect(actions.google).not.toHaveBeenCalled();
});
