import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { markAcademicWrite } from './app-query';
import { PERSIST_KEY, forget, restore } from './query-persist';

const AUTHORITY = 'uid-1:tenant:administrator:3';

function filled() {
  const client = new QueryClient();
  client.setQueryData(['admin', AUTHORITY, 'periods'], { periods: [{ id: 'p1' }] });
  client.setQueryData(['admin', 'someone-else', 'periods'], { periods: [{ id: 'secret' }] });
  return client;
}

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
});
afterEach(() => {
  forget();
  vi.useRealTimers();
});

it('saves only this membership’s confirmed reads and restores them for the same membership', async () => {
  const first = filled();
  restore(first, AUTHORITY);
  first.setQueryData(['admin', AUTHORITY, 'drafts'], { drafts: [] });
  await vi.advanceTimersByTimeAsync(1000);
  const raw = sessionStorage.getItem(PERSIST_KEY)!;
  expect(raw).toContain('p1');
  expect(raw).not.toContain('secret');

  const reloaded = new QueryClient();
  restore(reloaded, AUTHORITY);
  expect(reloaded.getQueryData(['admin', AUTHORITY, 'periods'])).toEqual({
    periods: [{ id: 'p1' }],
  });
});

it('restores nothing for another membership and removes the copy', async () => {
  const first = filled();
  restore(first, AUTHORITY);
  first.setQueryData(['admin', AUTHORITY, 'drafts'], { drafts: [] });
  await vi.advanceTimersByTimeAsync(1000);
  const other = new QueryClient();
  restore(other, 'uid-2:tenant:student:1');
  expect(other.getQueryData(['admin', AUTHORITY, 'periods'])).toBeUndefined();
  expect(sessionStorage.getItem(PERSIST_KEY)).toBeNull();
});

it('expires after fifteen minutes and clears on sign-out or a local write', async () => {
  const first = filled();
  restore(first, AUTHORITY);
  first.setQueryData(['admin', AUTHORITY, 'drafts'], { drafts: [] });
  await vi.advanceTimersByTimeAsync(1000);
  await vi.advanceTimersByTimeAsync(16 * 60_000);
  const late = new QueryClient();
  restore(late, AUTHORITY);
  expect(late.getQueryData(['admin', AUTHORITY, 'periods'])).toBeUndefined();

  const again = filled();
  restore(again, AUTHORITY);
  again.setQueryData(['admin', AUTHORITY, 'drafts'], { drafts: [] });
  await vi.advanceTimersByTimeAsync(1000);
  expect(sessionStorage.getItem(PERSIST_KEY)).not.toBeNull();
  markAcademicWrite();
  expect(sessionStorage.getItem(PERSIST_KEY)).toBeNull();
  forget();
  expect(sessionStorage.getItem(PERSIST_KEY)).toBeNull();
});

it('survives unreadable stored text without throwing', () => {
  sessionStorage.setItem(PERSIST_KEY, '{not json');
  expect(() => restore(new QueryClient(), AUTHORITY)).not.toThrow();
  expect(sessionStorage.getItem(PERSIST_KEY)).toBeNull();
});
