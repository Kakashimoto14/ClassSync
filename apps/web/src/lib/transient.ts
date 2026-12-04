/** A free-tier cold start can take most of a minute, so reads wait longer than writes. */
export const READ_TIMEOUT_MS = 20_000;

/** Two backed-off retries for idempotent reads that hit a cold start or gateway restart. */
export function transientFailure(message: string) {
  return Object.assign(new Error(message), { transient: true });
}

/** Only a 503 is answered before the service has done any work, so it is safe to repeat a POST. */
export const serviceUnavailable = (error: unknown) =>
  (error as { status?: number } | null)?.status === 503;

export async function retryTransientRead<T>(
  read: () => Promise<T>,
  signal?: AbortSignal,
  delaysMs: readonly number[] = [1500, 5000],
  /** Replaces the default notion of "transient" (a cold start, a dropped connection, 502-504). */
  accept?: (error: unknown) => boolean,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      const failure = error as { transient?: boolean; status?: number };
      const retryable = accept
        ? accept(error)
        : failure.transient ||
          error instanceof TypeError ||
          [502, 503, 504].includes(failure.status ?? 0);
      if (!retryable || signal?.aborted || attempt >= delaysMs.length) throw error;
      await new Promise((resolve) => window.setTimeout(resolve, delaysMs[attempt]));
      if (signal?.aborted) throw new DOMException('Request cancelled', 'AbortError');
    }
  }
}
