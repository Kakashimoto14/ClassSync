import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { DevelopmentRoleProvider } from '../auth/DevelopmentRoleProvider';
import { UniversitySessionContext } from '../auth/university-session-context';
import type { UniversitySession } from '../auth/university-session';
import { HomeEntry } from './HomeEntry';
import { InstitutionalEntrance } from './InstitutionalEntrance';

vi.mock('../config/runtime-config', async (original) => ({
  ...(await original<typeof import('../config/runtime-config')>()),
  institutionalAccessRequired: true,
}));
vi.mock('./landing/LandingPage', () => ({ LandingPage: () => <h1>Public overview</h1> }));
vi.mock('../auth/account-actions', async (original) => ({
  ...(await original<typeof import('../auth/account-actions')>()),
  completeGoogleRedirectSignIn: vi.fn().mockResolvedValue(null),
}));

const member = (role: 'student' | 'teacher' | 'administrator'): UniversitySession => ({
  status: 'authorized',
  membership: { uid: 'synthetic', tenant_id: 'test', role, membership_revision: 1 },
});

function tree(state: UniversitySession, path = '/') {
  return (
    <MemoryRouter initialEntries={[path]}>
      <DevelopmentRoleProvider>
        <UniversitySessionContext.Provider
          value={{ available: state.status !== 'unavailable', state, refresh: vi.fn(), signOut: vi.fn() }}
        >
          <Routes>
            <Route path="/" element={<HomeEntry />} />
            <Route path="/student/dashboard" element={<h1>Student workspace</h1>} />
            <Route path="/teacher/dashboard" element={<h1>Teacher workspace</h1>} />
            <Route path="/admin/dashboard" element={<h1>Administrator workspace</h1>} />
            <Route path="/auth/verify" element={<h1>Verify step</h1>} />
          </Routes>
        </UniversitySessionContext.Provider>
      </DevelopmentRoleProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

it.each(['signed-out', 'unavailable', 'checking'] as const)(
  'shows the public overview to a visitor whose session is %s',
  async (status) => {
    render(tree({ status }));
    expect(await screen.findByRole('heading', { name: 'Public overview' })).toBeInTheDocument();
  },
);

it.each([
  ['student', 'Student workspace'],
  ['teacher', 'Teacher workspace'],
  ['administrator', 'Administrator workspace'],
] as const)('still sends a signed-in %s to their workspace', async (role, heading) => {
  render(tree(member(role)));
  expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
  expect(screen.queryByText('Public overview')).not.toBeInTheDocument();
});

it('keeps the verification redirect for an unverified account', async () => {
  render(tree({ status: 'verification-required' }));
  expect(await screen.findByRole('heading', { name: 'Verify step' })).toBeInTheDocument();
});

it('does not flash the overview while a returning person’s session is restored', async () => {
  render(tree(member('student'))).unmount();
  expect(localStorage.getItem('classsync.returning')).toBe('1');
  const view = render(tree({ status: 'checking' }));
  expect(screen.getByLabelText('Student Number or Email')).toBeInTheDocument();
  expect(screen.queryByText('Public overview')).not.toBeInTheDocument();
  view.unmount();
  render(tree({ status: 'signed-out' }));
  expect(await screen.findByRole('heading', { name: 'Public overview' })).toBeInTheDocument();
  expect(localStorage.getItem('classsync.returning')).toBeNull();
});

it('offers a way back to the overview from sign in', () => {
  render(
    <MemoryRouter initialEntries={['/auth/login']}>
      <UniversitySessionContext.Provider
        value={{ available: true, state: { status: 'signed-out' }, refresh: vi.fn(), signOut: vi.fn() }}
      >
        <InstitutionalEntrance />
      </UniversitySessionContext.Provider>
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: '← Back to overview' })).toHaveAttribute('href', '/');
});
