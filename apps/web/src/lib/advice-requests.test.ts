import { afterEach, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ user: null as null | { getIdToken: () => Promise<string> } }));
vi.mock('../config/runtime-config', () => ({
  appMode: 'institutional',
  requireLiveCapability: () => {},
}));
vi.mock('./firebase', () => ({ firebaseApp: {} }));
vi.mock('./env', () => ({ env: { apiBaseUrl: '/api/v1' } }));
vi.mock('firebase/auth', () => ({ getAuth: () => ({ currentUser: auth.user }) }));

import { institutionalRequest } from './institutional-api';
import { academicWrittenAt } from './app-query';
import { draftsQuery, DRAFTS_STALE_MS } from './admin-queries';
import { requestDraftAdvice, saveDraftRevision } from './scheduling-api';
import { retryTransientRead, serviceUnavailable } from './transient';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const unavailable = () =>
  json(503, { error: { code: 'membership_unavailable', message: 'University access is unavailable' } });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  auth.user = null;
});

function signedIn() {
  auth.user = { getIdToken: vi.fn().mockResolvedValue('synthetic-token') };
}

it('repeats a read-only advice POST after a 503, because that is answered before any work', async () => {
  signedIn();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(unavailable())
    .mockResolvedValueOnce(json(200, { data: { available: true } }));
  vi.stubGlobal('fetch', fetcher);
  vi.useFakeTimers();
  const result = requestDraftAdvice('11111111-1111-1111-1111-111111111111', 'health');
  await vi.advanceTimersByTimeAsync(1600);
  await expect(result).resolves.toEqual({ available: true });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('does not repeat an ordinary mutation after a 503', async () => {
  signedIn();
  const fetcher = vi.fn().mockResolvedValue(unavailable());
  vi.stubGlobal('fetch', fetcher);
  await expect(
    saveDraftRevision('11111111-1111-1111-1111-111111111111', {
      assignments: [],
      title: 'Revision',
      idempotency_key: 'revision-key-1',
    }),
  ).rejects.toMatchObject({ status: 503 });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('does not repeat advice after anything other than a 503, so Gemini is never asked twice', async () => {
  signedIn();
  const fetcher = vi.fn().mockResolvedValue(json(500, { error: { message: 'Failed' } }));
  vi.stubGlobal('fetch', fetcher);
  await expect(
    requestDraftAdvice('11111111-1111-1111-1111-111111111111', 'health'),
  ).rejects.toMatchObject({ status: 500 });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('lets advice run well past the 50 seconds ordinary scheduling requests get', async () => {
  signedIn();
  vi.useFakeTimers();
  const fetcher = vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
        window.setTimeout(() => resolve(json(200, { data: { available: false } })), 80_000);
      }),
  );
  vi.stubGlobal('fetch', fetcher);
  const result = requestDraftAdvice('11111111-1111-1111-1111-111111111111', 'health');
  await vi.advanceTimersByTimeAsync(81_000);
  await expect(result).resolves.toEqual({ available: false });
});

it('retryTransientRead honours a custom acceptance rule and the delay list', async () => {
  vi.useFakeTimers();
  const read = vi
    .fn()
    .mockRejectedValueOnce({ status: 503 })
    .mockRejectedValueOnce({ status: 503 })
    .mockRejectedValue({ status: 503 });
  const result = retryTransientRead(read, undefined, [10, 10], serviceUnavailable);
  const expectation = expect(result).rejects.toMatchObject({ status: 503 });
  await vi.advanceTimersByTimeAsync(50);
  await expectation;
  expect(read).toHaveBeenCalledTimes(3);
  const other = vi.fn().mockRejectedValue({ status: 500 });
  await expect(retryTransientRead(other, undefined, [10], serviceUnavailable)).rejects.toMatchObject({
    status: 500,
  });
  expect(other).toHaveBeenCalledTimes(1);
});

it('keeps institutionalRequest GET retry behaviour for a cold start', async () => {
  signedIn();
  vi.useFakeTimers();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(unavailable())
    .mockResolvedValueOnce(json(200, { data: { ok: true } }));
  vi.stubGlobal('fetch', fetcher);
  const result = institutionalRequest('scheduling/drafts?limit=25&offset=0');
  await vi.advanceTimersByTimeAsync(1600);
  await expect(result).resolves.toEqual({ ok: true });
});

it('reads the drafts list once for a burst of mounts, but again after a draft is saved', () => {
  const { staleTime } = draftsQuery('authority');
  const fresh = { state: { dataUpdatedAt: academicWrittenAt() + 1000 } };
  expect(staleTime(fresh)).toBe(DRAFTS_STALE_MS);
  const beforeSave = { state: { dataUpdatedAt: academicWrittenAt() - 1 } };
  expect(staleTime(beforeSave)).toBe(0);
});

it('marks drafts stale when a revision is saved', async () => {
  signedIn();
  const before = academicWrittenAt();
  await new Promise((resolve) => setTimeout(resolve, 5));
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, { data: { id: 'saved' } })));
  await saveDraftRevision('11111111-1111-1111-1111-111111111111', {
    assignments: [],
    title: 'Revision',
    idempotency_key: 'revision-key-1',
  });
  expect(academicWrittenAt()).toBeGreaterThan(before);
});

it('does not mark drafts stale for read-only advice', async () => {
  signedIn();
  const before = academicWrittenAt();
  await new Promise((resolve) => setTimeout(resolve, 5));
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, { data: { available: true } })));
  await requestDraftAdvice('11111111-1111-1111-1111-111111111111', 'health');
  expect(academicWrittenAt()).toBe(before);
});
