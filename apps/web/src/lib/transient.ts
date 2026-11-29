/** A free-tier cold start can take most of a minute, so reads wait longer than writes. */
export const READ_TIMEOUT_MS = 20_000;

/** Two backed-off retries for idempotent reads that hit a cold start or gateway restart. */
export function transientFailure(message: string) {
  return Object.assign(new Error(message), { transient: true });
}

export async function retryTransientRead<T>(
  read: () => Promise<T>,
  signal?: AbortSignal,
  delaysMs: readonly number[] = [1500, 5000],
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      const failure = error as { transient?: boolean; status?: number };
      const retryable =
        failure.transient ||
        error instanceof TypeError ||
        [502, 503, 504].includes(failure.status ?? 0);
      if (!retryable || signal?.aborted || attempt >= delaysMs.length) throw error;
      await new Promise((resolve) => window.setTimeout(resolve, delaysMs[attempt]));
      if (signal?.aborted) throw new DOMException('Request cancelled', 'AbortError');
    }
  }
}
