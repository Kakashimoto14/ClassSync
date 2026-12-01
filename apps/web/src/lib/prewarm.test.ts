import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { prewarmApi } from './prewarm';

const idle = () => new Promise((resolve) => setTimeout(resolve, 400));

beforeEach(() => sessionStorage.removeItem('classsync.prewarm'));
afterEach(() => vi.restoreAllMocks());

it('sends one credential-free GET to the zero-database ping, then stays quiet all session', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true } as Response);
  prewarmApi();
  prewarmApi();
  await idle();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(
    expect.stringMatching(/\/api\/v1\/health\/ping$/),
    expect.objectContaining({ method: 'GET', credentials: 'omit', cache: 'no-store' }),
  );
  prewarmApi();
  await idle();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('never throws or surfaces anything when the server is asleep or unreachable', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
  expect(() => prewarmApi()).not.toThrow();
  await idle();
});

it('does not throw when session storage is blocked', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError');
  });
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true } as Response);
  expect(() => prewarmApi()).not.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});
