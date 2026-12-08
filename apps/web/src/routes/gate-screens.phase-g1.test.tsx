import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleRoute } from './RouteGuard';
import { SystemErrorGate } from './SystemErrorGate';
import { createAppRoutes } from './app-routes';
import { routeDefinitions } from './route-config';
import { UniversitySessionContext } from '../auth/university-session-context';
import { UniversitySessionPanel } from '../auth/UniversitySessionPanel';
import type { UniversitySession } from '../auth/university-session';
import { InstitutionalEntrance } from '../pages/InstitutionalEntrance';
import { ClassSyncPageLoader } from '../components/loading/ClassSyncLoading';

vi.mock('../config/runtime-config', async (original) => ({
  ...(await original<typeof import('../config/runtime-config')>()),
  capabilities: { previewRoles: false, description: '' },
}));
vi.mock('../auth/useDevelopmentRole', () => ({
  useDevelopmentRole: () => ({ role: null, signOut: vi.fn() }),
}));
vi.mock('../auth/account-actions', async (original) => ({
  ...(await original<typeof import('../auth/account-actions')>()),
  completeGoogleRedirectSignIn: vi.fn().mockResolvedValue(null),
}));

const refresh = vi.fn();
const signOut = vi.fn();
const admin = routeDefinitions.find((route) => route.path === '/admin/dashboard')!;
const session = (state: UniversitySession, children: React.ReactNode, at = admin.path) =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <UniversitySessionContext.Provider value={{ available: true, state, refresh, signOut }}>
        {children}
      </UniversitySessionContext.Provider>
    </MemoryRouter>,
  );

beforeEach(() => vi.clearAllMocks());

describe('session gates', () => {
  it('gives an expired session one clear action', () => {
    session({ status: 'expired' }, <RoleRoute definition={admin} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Please sign in again' })).toBeInTheDocument();
    const again = screen.getByRole('button', { name: 'Sign in again' });
    expect(screen.getAllByRole('button')).toEqual([again]);
    fireEvent.click(again);
    expect(signOut).toHaveBeenCalledOnce();
  });

  it('lets an offline visitor retry without signing out', () => {
    session({ status: 'offline' }, <RoleRoute definition={admin} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry access check' }));
    expect(refresh).toHaveBeenCalledOnce();
    expect(signOut).not.toHaveBeenCalled();
  });

  it('gives up the primary action when a setup form shares the screen', () => {
    session({ status: 'denied' }, <UniversitySessionPanel quiet />);
    expect(screen.getByRole('button', { name: 'Retry access check' })).toHaveClass('button--secondary');
    expect(screen.getByRole('button', { name: 'Sign out' })).toHaveClass('button--ghost');
  });

  it.each([
    ['expired', 'Your session expired'],
    ['offline', 'You are offline'],
  ] as const)('tells sign-in why it is showing when %s', (status, title) => {
    session({ status }, <InstitutionalEntrance />, '/auth/login');
    expect(screen.getByRole('status')).toHaveTextContent(title);
    expect(screen.getByRole('button', { name: 'Sign in to ClassSync →' })).toBeInTheDocument();
  });

  it('adds no session notice to an ordinary sign-in', () => {
    session({ status: 'signed-out' }, <InstitutionalEntrance />, '/auth/login');
    expect(screen.queryByText('Your session expired')).not.toBeInTheDocument();
    expect(screen.queryByText('You are offline')).not.toBeInTheDocument();
  });

  it('explains an inactivity sign-out once, then forgets it', () => {
    sessionStorage.setItem('classsync.after-signout', 'idle');
    const first = session({ status: 'signed-out' }, <InstitutionalEntrance />, '/auth/login');
    expect(screen.getByText('Signed out due to inactivity. Sign in again to continue.')).toBeInTheDocument();
    expect(sessionStorage.getItem('classsync.after-signout')).toBeNull();
    first.unmount();
    session({ status: 'signed-out' }, <InstitutionalEntrance />, '/auth/login');
    expect(screen.queryByText(/Signed out due to inactivity/)).not.toBeInTheDocument();
  });

  it('confirms a changed email address on the sign-in page', () => {
    session({ status: 'signed-out' }, <InstitutionalEntrance />, '/auth/login?notice=email-changed');
    expect(screen.getByText(/Your email address has been changed/)).toBeInTheDocument();
  });

  it('replaces a spent reset form with the only useful action', () => {
    session({ status: 'signed-out' }, <InstitutionalEntrance />, '/auth/reset-password');
    expect(screen.getByRole('alert')).toHaveTextContent('invalid or expired');
    expect(screen.getByRole('link', { name: 'Request a new reset link' })).toHaveAttribute(
      'href',
      '/auth/forgot-password',
    );
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save new password' })).not.toBeInTheDocument();
  });

  it('keeps the loader out of the landmarks so a gate has exactly one main', () => {
    const { container } = session({ status: 'checking' }, <RoleRoute definition={admin} />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(within(screen.getByRole('main')).getByRole('status')).toBeInTheDocument();
    expect(container.querySelectorAll('main')).toHaveLength(1);
  });

  it('renders the standalone loader without a main landmark', () => {
    render(<ClassSyncPageLoader label="Opening account setup…" />);
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
  });
});

describe('system error gate', () => {
  const crash = (message: string) => {
    const Boom = () => {
      throw new TypeError(message);
    };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(
      <RouterProvider
        router={createMemoryRouter([
          { path: '/', element: <Boom />, errorElement: <SystemErrorGate /> },
        ])}
      />,
    );
  };

  it('is wired as the fallback for every application route', () => {
    expect(createAppRoutes('institutional')[0].errorElement).toBeTruthy();
  });

  it('replaces the router error dump with recovery actions and no error text', () => {
    crash('Failed to fetch dynamically imported module: /assets/secret-chunk.js');
    const heading = screen.getByRole('heading', { level: 1, name: 'This page could not load' });
    expect(heading).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Reload page' })).toHaveClass('button');
    expect(screen.getByRole('link', { name: 'Return to sign in' })).toHaveAttribute('href', '/auth/login');
    expect(screen.queryByText(/secret-chunk|Application Error/)).not.toBeInTheDocument();
  });

  it('names the network when the browser is offline', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    crash('Load failed');
    expect(screen.getByRole('heading', { level: 1, name: 'You are offline' })).toBeInTheDocument();
  });
});
