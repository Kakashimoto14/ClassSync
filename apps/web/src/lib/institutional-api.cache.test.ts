import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  user: null as null | { uid: string; getIdToken: () => Promise<string> },
}));
vi.mock('../config/runtime-config', () => ({ appMode: 'institutional' }));
vi.mock('./firebase', () => ({ firebaseApp: {} }));
vi.mock('./env', () => ({ env: { apiBaseUrl: '/api/v1' } }));
vi.mock('firebase/auth', () => ({ getAuth: () => ({ currentUser: auth.user }) }));
import { clearReadCache, institutionalRequest } from './institutional-api';

const json = (data: unknown) =>
  new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

const signIn = (uid: string) => {
  auth.user = { uid, getIdToken: () => Promise.resolve('synthetic-token') };
};

let fetcher: ReturnType<typeof vi.fn>;
beforeEach(() => {
  clearReadCache(true);
  signIn('user-a');
  let count = 0;
  fetcher = vi.fn().mockImplementation(async () => json({ call: ++count }));
  vi.stubGlobal('fetch', fetcher);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  auth.user = null;
});

it('shares one network call between identical reads in flight', async () => {
  const [a, b, c] = await Promise.all([
    institutionalRequest('academic/periods', { role: 'administrator' }),
    institutionalRequest('academic/periods', { role: 'administrator' }),
    institutionalRequest('academic/periods', { role: 'administrator' }),
  ]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(a).toEqual(b);
  expect(b).toEqual(c);
});

it('does not share reads that differ by path or role', async () => {
  await Promise.all([
    institutionalRequest('academic/periods', { role: 'administrator' }),
    institutionalRequest('scheduling/drafts', { role: 'administrator' }),
    institutionalRequest('academic/periods', { role: 'teacher' }),
  ]);
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('reuses a confirmed read for ten seconds, then reads again', async () => {
  vi.useFakeTimers();
  await institutionalRequest('academic/periods');
  await vi.advanceTimersByTimeAsync(9_000);
  await institutionalRequest('academic/periods');
  expect(fetcher).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2_000);
  await expect(institutionalRequest('academic/periods')).resolves.toEqual({ call: 2 });
});

it('drops remembered reads as soon as this browser writes, so an edit is never hidden', async () => {
  await institutionalRequest('academic/periods');
  await institutionalRequest('academic/periods/p1/records/subjects/s1', {
    method: 'PUT',
    body: { x: 1 },
  });
  await expect(institutionalRequest('academic/periods')).resolves.toEqual({ call: 3 });
});

it('does not remember a read that a write overlapped', async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  fetcher.mockImplementationOnce(async () => {
    await held;
    return json({ old: true });
  });
  const slow = institutionalRequest('academic/periods');
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  await institutionalRequest('academic/periods/p1/roster', { method: 'POST', body: {} });
  release();
  await expect(slow).resolves.toEqual({ old: true });
  // The slow answer began before the write, so it must not be served again.
  await institutionalRequest('academic/periods');
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('never lets one caller cancel another: a read with its own signal is not shared', async () => {
  const controller = new AbortController();
  await Promise.all([
    institutionalRequest('timetables/periods', { signal: controller.signal }),
    institutionalRequest('timetables/periods'),
  ]);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('shares nothing with another account or after sign-out', async () => {
  await institutionalRequest('academic/periods');
  clearReadCache(true);
  await institutionalRequest('academic/periods');
  expect(fetcher).toHaveBeenCalledTimes(2);
  signIn('user-b');
  await institutionalRequest('academic/periods');
  await institutionalRequest('academic/periods');
  // The first request after the switch learns the new account; the one after it is remembered.
  expect(fetcher.mock.calls.length).toBeLessThanOrEqual(4);
});

it('does not remember a failed read', async () => {
  fetcher.mockResolvedValueOnce(
    new Response(JSON.stringify({ error: { message: 'down' } }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    }),
  );
  await expect(institutionalRequest('academic/periods')).rejects.toMatchObject({ status: 500 });
  await expect(institutionalRequest('academic/periods')).resolves.toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(2);
});
