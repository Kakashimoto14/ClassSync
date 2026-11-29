/** Phase F3: a dead server fails the 50-second Admin academic read after one retry, not two. */
import { afterEach, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  user: { getIdToken: () => Promise.resolve('synthetic-token') },
}));
vi.mock('../config/runtime-config', () => ({
  appMode: 'institutional',
  requireLiveCapability: vi.fn(),
}));
vi.mock('./firebase', () => ({ firebaseApp: {} }));
vi.mock('./env', () => ({ env: { apiBaseUrl: '/api/v1' } }));
vi.mock('firebase/auth', () => ({ getAuth: () => ({ currentUser: auth.user }) }));
import { listAcademicPeriods } from './academic-api';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('tries a stalled Admin academic read twice and then reports the failure', async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) =>
        init.signal!.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        ),
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  const failure = expect(listAcademicPeriods()).rejects.toThrow('timed out');

  await vi.advanceTimersByTimeAsync(50_000 + 1_500);
  expect(fetcher).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(50_000);
  await failure;
  expect(fetcher).toHaveBeenCalledTimes(2);
});
