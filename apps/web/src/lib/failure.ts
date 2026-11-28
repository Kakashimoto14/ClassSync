import { useCallback, useState } from 'react';

/** Input failures are fixed by the person; system failures may succeed when tried again. */
export interface Failure {
  kind: 'input' | 'system';
  title: string;
  message: string;
  retryable: boolean;
}

// Our own transports describe network and timeout failures without a status code.
const TRANSPORT = /couldn't load|could not (be )?reach|cannot reach|timed out|unavailable|offline|connection/i;

const input = (title: string, message: string): Failure => ({
  kind: 'input',
  title,
  message,
  retryable: false,
});
const system = (title: string, message: string): Failure => ({
  kind: 'system',
  title,
  message,
  retryable: true,
});

export function describeFailure(
  error: unknown,
  fallback = 'The request could not be completed.',
): Failure {
  if (typeof error === 'string') return input('Check this and try again', error);
  const failure = (error ?? {}) as { message?: string; status?: number; name?: string; transient?: boolean };
  const message = failure.message || fallback;
  const status = failure.status;
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    return system('You are offline', 'Reconnect to the internet, then try again. Nothing was confirmed.');
  if (failure.name === 'RateLimitError' || status === 429) return system('Please wait a moment', message);
  if (status === 401) return input('Your session ended', 'Sign out, then sign in again to continue.');
  if (status === 403) return input('That was not allowed', message);
  if (status === 409) return input('This changed since you opened it', message);
  if (status && status >= 500) return system('The service had a problem', message);
  if (status) return input('That could not be completed', message);
  if (error instanceof TypeError)
    return system('Could not reach the service', 'Check your connection and try again.');
  if (failure.name === 'AbortError' || failure.name === 'TimeoutError')
    return system(
      'The service took too long',
      'It may be starting up. Wait up to a minute, then try again.',
    );
  if (failure.transient || TRANSPORT.test(message))
    return system('Could not reach the service', message);
  return input('That could not be completed', message);
}

/** Error state that remembers what kind of failure it was. `''` or null clears it. */
export function useFailure() {
  const [failure, setState] = useState<Failure | null>(null);
  const setFailure = useCallback((error: unknown, fallback?: string) => {
    setState(error ? describeFailure(error, fallback) : null);
  }, []);
  return [failure, setFailure] as const;
}
