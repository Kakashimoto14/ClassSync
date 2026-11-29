import { StrictMode, useState } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { UniversitySessionProvider } from './UniversitySessionProvider';
import { useUniversitySession } from './university-session-context';
import {
  UniversitySessionError,
  type UniversityIdentity,
  type UniversitySessionDriver,
} from './university-session';

const source = vi.hoisted(() => ({ mode: 'institutional', load: vi.fn() }));
vi.mock('../config/runtime-config', () => ({
  get appMode() {
    return source.mode;
  },
}));
vi.mock('./university-session-driver', () => ({ loadUniversitySessionDriver: source.load }));
function Status() {
  const { state } = useUniversitySession();
  return <p>{state.status}</p>;
}
beforeEach(() => {
  vi.clearAllMocks();
  source.mode = 'institutional';
});

it.each(['presentation', 'sandbox'])('does not mount university identity in %s mode', (mode) => {
  source.mode = mode;
  render(
    <UniversitySessionProvider>
      <Status />
    </UniversitySessionProvider>,
  );
  expect(source.load).not.toHaveBeenCalled();
});
it('cleans StrictMode observers, clears old data and never revives after unmount', async () => {
  let next!: (identity: UniversityIdentity | null) => void;
  const unsubscribe = vi.fn();
  const driver: UniversitySessionDriver = {
    observe: vi.fn((listener) => {
      next = listener;
      return unsubscribe;
    }),
    lookup: vi
      .fn()
      .mockResolvedValue({
        uid: 'u',
        tenant_id: 't',
        role: 'student',
        student_id: 's',
        membership_revision: 1,
      }),
    signOut: vi.fn(),
  };
  source.load.mockResolvedValue(driver);
  const queryClient = new QueryClient();
  queryClient.setQueryData(['private'], 'old identity data');
  const view = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <UniversitySessionProvider>
          <Status />
        </UniversitySessionProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
  await waitFor(() => expect(driver.observe).toHaveBeenCalledOnce());
  expect(queryClient.getQueryData(['private'])).toBeUndefined();
  await act(async () => next({ uid: 'u', getIdToken: vi.fn() }));
  expect(screen.getByText('authorized')).toBeInTheDocument();
  queryClient.setQueryData(['private'], 'current identity data');
  act(() => next(null));
  expect(screen.getByText('signed-out')).toBeInTheDocument();
  expect(queryClient.getQueryData(['private'])).toBeUndefined();
  view.unmount();
  expect(unsubscribe).toHaveBeenCalledOnce();
  const calls = vi.mocked(driver.lookup).mock.calls.length;
  next({ uid: 'u', getIdToken: vi.fn() });
  expect(driver.lookup).toHaveBeenCalledTimes(calls);
});
it('does not attach an observer when asynchronous setup finishes after unmount', async () => {
  let resolve!: (driver: UniversitySessionDriver) => void;
  source.load.mockReturnValue(
    new Promise<UniversitySessionDriver>((done) => {
      resolve = done;
    }),
  );
  const queryClient = new QueryClient();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <UniversitySessionProvider>
        <Status />
      </UniversitySessionProvider>
    </QueryClientProvider>,
  );
  view.unmount();
  const observe = vi.fn();
  await act(async () => resolve({ observe, lookup: vi.fn(), signOut: vi.fn() }));
  expect(observe).not.toHaveBeenCalled();
});
it('keeps the page and cached data across focus, visibility and resize events', async () => {
  let next!: (identity: UniversityIdentity | null) => void;
  const driver: UniversitySessionDriver = {
    observe: (listener) => {
      next = listener;
      return () => {};
    },
    lookup: vi.fn().mockResolvedValue({
      uid: 'u',
      tenant_id: 't',
      role: 'student',
      student_id: 's',
      membership_revision: 1,
    }),
    signOut: vi.fn(),
  };
  source.load.mockResolvedValue(driver);
  const queryClient = new QueryClient();
  let mounts = 0;
  function Workspace() {
    const { state } = useUniversitySession();
    const [mount] = useState(() => ++mounts);
    return state.status === 'authorized' ? <input aria-label={`draft ${mount}`} /> : <Status />;
  }
  render(
    <QueryClientProvider client={queryClient}>
      <UniversitySessionProvider>
        <Workspace />
      </UniversitySessionProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(source.load).toHaveBeenCalled());
  await act(async () => next({ uid: 'u', getIdToken: vi.fn() }));
  const input = screen.getByRole<HTMLInputElement>('textbox');
  input.value = 'unsaved';
  queryClient.setQueryData(['private'], 'kept');
  await act(async () => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('pageshow'));
    document.dispatchEvent(new Event('visibilitychange'));
    next({ uid: 'u', getIdToken: vi.fn() });
  });
  expect(screen.getByRole('textbox')).toBe(input);
  expect(input.value).toBe('unsaved');
  expect(queryClient.getQueryData(['private'])).toBe('kept');
  expect(driver.lookup).toHaveBeenCalledTimes(1);
});

it.each(['sign-out', 'account switch', 'expiry'])(
  'leaves no cached record behind after %s',
  async (event) => {
    let next!: (identity: UniversityIdentity | null) => void;
    const member = (uid: string) => ({
      uid,
      tenant_id: 't',
      role: 'student' as const,
      student_id: 's',
      membership_revision: 1,
    });
    const lookup = vi.fn().mockImplementation(async (identity: UniversityIdentity) =>
      member(identity.uid),
    );
    source.load.mockResolvedValue({
      observe: (listener: typeof next) => {
        next = listener;
        return () => {};
      },
      lookup,
      // The provider's own sign-out never settles: the cache must already be empty.
      signOut: vi.fn(() => new Promise<void>(() => {})),
    });
    const queryClient = new QueryClient();
    let session!: ReturnType<typeof useUniversitySession>;
    function Probe() {
      session = useUniversitySession();
      return <p>{session.state.status}</p>;
    }
    render(
      <QueryClientProvider client={queryClient}>
        <UniversitySessionProvider>
          <Probe />
        </UniversitySessionProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(source.load).toHaveBeenCalled());
    await act(async () => next({ uid: 'first', getIdToken: vi.fn() }));
    queryClient.setQueryData(['timetable', 'first'], 'private');
    queryClient.setQueryData(['alerts', 'first'], 'private');
    await act(async () => {
      if (event === 'sign-out') session.signOut();
      else if (event === 'account switch') next({ uid: 'second', getIdToken: vi.fn() });
      else {
        lookup.mockRejectedValue(new UniversitySessionError('expired'));
        session.refresh();
      }
    });
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
  },
);
