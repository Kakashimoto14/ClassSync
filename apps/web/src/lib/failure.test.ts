// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { describeFailure } from './failure';

const http = (status: number, message = 'Server said no.') =>
  Object.assign(new Error(message), { status });

describe('describeFailure', () => {
  it('treats validation and business rejections as input errors without a Retry', () => {
    for (const value of ['Choose a room.', http(422), http(400), http(404)]) {
      const failure = describeFailure(value);
      expect(failure.kind).toBe('input');
      expect(failure.retryable).toBe(false);
    }
    expect(describeFailure(http(403)).title).toBe('That was not allowed');
    expect(describeFailure(http(409)).title).toBe('This changed since you opened it');
    expect(describeFailure(http(401)).title).toBe('Your session ended');
  });

  it('treats network, timeout, gateway and rate-limit failures as system errors', () => {
    const values = [
      http(500),
      http(503),
      new TypeError('Failed to fetch'),
      Object.assign(new Error('x'), { name: 'AbortError' }),
      Object.assign(new Error('x'), { name: 'TimeoutError' }),
      new Error("Couldn't load from the university service. Please retry."),
      new Error('The university request timed out. No change was confirmed.'),
    ];
    for (const value of values) {
      const failure = describeFailure(value);
      expect(failure.kind).toBe('system');
      expect(failure.retryable).toBe(true);
    }
    const limited = describeFailure(Object.assign(new Error('Wait 30s.'), { name: 'RateLimitError' }));
    expect(limited).toMatchObject({ title: 'Please wait a moment', message: 'Wait 30s.' });
  });

  it('keeps the server message and falls back only when there is none', () => {
    expect(describeFailure(http(409, 'Period revision is stale.')).message).toBe('Period revision is stale.');
    expect(describeFailure({}, 'Save failed.').message).toBe('Save failed.');
  });
});
