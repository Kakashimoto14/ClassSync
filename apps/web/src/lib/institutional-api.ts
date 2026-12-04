import { appMode } from '../config/runtime-config';
import { env } from './env';
import { firebaseApp } from './firebase';
import {
  READ_TIMEOUT_MS,
  retryTransientRead,
  serviceUnavailable,
  transientFailure,
} from './transient';
import type { UserRole } from '../types/ui';

interface RequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  role?: UserRole;
  timeout?: number;
  /** Backoff before each repeated read; a long timeout should allow fewer repeats. */
  retryDelays?: readonly number[];
  /** A read-only POST (advice) may repeat after a 503, which is answered before any work is done. */
  retryUnavailable?: boolean;
}

// Identical reads that are in flight share one network call, and a confirmed read is reused for
// a few seconds. Both are keyed by the signed-in user and the selected role, and both are dropped
// by any write from this browser and by sign-out, so an edit is never hidden behind a stale copy.
const READ_MEMO_MS = 10_000;
const inFlight = new Map<string, Promise<unknown>>();
const memo = new Map<string, { at: number; value: unknown }>();
let knownUid = '';
let writes = 0;

/** Forget shared and remembered reads (sign-out, a write, or a different account). */
export function clearReadCache(forgetUser = false) {
  inFlight.clear();
  memo.clear();
  writes++;
  if (forgetUser) knownUid = '';
}

/** Only reads are retried: a repeated mutation could be applied twice. */
export function institutionalRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const read = (options.method ?? 'GET') === 'GET';
  // A read tied to a caller's AbortSignal is never shared: one caller must not cancel another's.
  const shared = read && !options.signal;
  const key = `${knownUid}|${options.role ?? ''}|${path}`;
  if (shared) {
    const kept = memo.get(key);
    if (kept && Date.now() - kept.at < READ_MEMO_MS) return Promise.resolve(kept.value as T);
    const pending = inFlight.get(key);
    if (pending) return pending as Promise<T>;
  }
  const generation = writes;
  const request = read
    ? retryTransientRead(() => send<T>(path, options), options.signal, options.retryDelays)
    : options.retryUnavailable
      ? retryTransientRead(
          () => send<T>(path, options),
          options.signal,
          options.retryDelays,
          serviceUnavailable,
        )
      : send<T>(path, options);
  if (!read) {
    // Cleared now and again once the write settles, whatever its outcome.
    clearReadCache();
    const settled = () => clearReadCache();
    void request.then(settled, settled);
  }
  // fetch rejects with TypeError when the network drops; say what that means for the user.
  const result = request.catch((error: unknown) => {
    if (!(error instanceof TypeError)) throw error;
    throw new Error(
      read
        ? "Couldn't load from the university service. Check your connection, then retry."
        : 'The university service could not be reached. No change was confirmed.',
    );
  });
  if (shared) {
    inFlight.set(key, result);
    const done = () => {
      if (inFlight.get(key) === result) inFlight.delete(key);
    };
    result.then((value) => {
      done();
      // A write that began while this read was in flight may have changed the answer.
      if (generation === writes)
        memo.set(`${knownUid}|${options.role ?? ''}|${path}`, { at: Date.now(), value });
    }, done);
  }
  return result;
}

/** Same-origin transport only; every service independently checks current membership. */
async function send<T>(path: string, options: RequestOptions): Promise<T> {
  if (
    appMode !== 'institutional' ||
    !/^(academic|scheduling|timetables|community)\//.test(path) ||
    path.includes('..') ||
    path.includes('\\') ||
    path.includes('#') ||
    /(^|\/)sandbox(\/|$)/.test(path)
  )
    throw Object.assign(new Error('University service access required.'), { status: 403 });
  const base = new URL(env.apiBaseUrl, window.location.origin);
  if (
    base.origin !== window.location.origin ||
    base.search ||
    base.hash ||
    base.username ||
    base.password
  )
    throw new Error('Use the configured same-origin Gateway for university services.');
  if (options.signal?.aborted) throw new DOMException('Request cancelled', 'AbortError');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  options.signal?.addEventListener('abort', cancel, { once: true });
  const timer = window.setTimeout(
    cancel,
    options.timeout ?? ((options.method ?? 'GET') === 'GET' ? READ_TIMEOUT_MS : 10000),
  );
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener(
      'abort',
      () => reject(new DOMException('Request cancelled', 'AbortError')),
      { once: true },
    );
  });
  let sent = false;
  try {
    const { getAuth } = await Promise.race([import('firebase/auth'), aborted]);
    const user = firebaseApp ? getAuth(firebaseApp).currentUser : null;
    if (!user)
      throw Object.assign(new Error('Sign in to access university services.'), { status: 401 });
    if (user.uid !== knownUid) {
      // First request of a session, or another account in this tab: share nothing across them.
      const switched = knownUid !== '';
      knownUid = user.uid;
      if (switched) clearReadCache();
    }
    const token = await Promise.race([user.getIdToken(), aborted]);
    if (getAuth(firebaseApp!).currentUser !== user || controller.signal.aborted)
      throw new DOMException('Request cancelled', 'AbortError');
    sent = true;
    const response = await fetch(`${base.href.replace(/\/$/, '')}/${path}`, {
      method: options.method ?? 'GET',
      signal: controller.signal,
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.role ? { 'X-ClassSync-Role': options.role } : {}),
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    if (!response.headers.get('content-type')?.includes('application/json'))
      throw Object.assign(
        new Error(
          (options.method ?? 'GET') === 'GET'
            ? "Couldn't load from the university service. Please retry."
            : 'The university service is unavailable. No change was confirmed.',
        ),
        { status: response.status },
      );
    const payload = await Promise.race([response.json(), aborted]);
    if (getAuth(firebaseApp!).currentUser !== user)
      throw Object.assign(new Error('Session changed.'), { status: 401 });
    if (!response.ok) {
      const detail = payload.error?.message ?? payload.detail?.error?.message ?? payload.detail;
      const fields =
        payload.error?.fields ??
        (Array.isArray(detail)
          ? detail.map((item: { loc?: unknown[]; msg?: string }) => ({
              field: item.loc?.join('.') ?? '',
              message: item.msg ?? 'Invalid value',
            }))
          : undefined);
      const message =
        typeof detail === 'string'
          ? detail
          : Array.isArray(detail)
            ? detail.map((item: { msg?: string }) => item.msg ?? 'Invalid value').join('; ')
            : 'Your request could not be completed. Check your access and inputs, then retry.';
      throw Object.assign(new Error(message), {
        status: response.status,
        serverCode: payload.error?.code ?? payload.detail?.error?.code,
        fields,
      });
    }
    return payload.data as T;
  } catch (error) {
    if (options.signal?.aborted) throw new DOMException('Request cancelled', 'AbortError');
    if (controller.signal.aborted) {
      const message =
        (options.method ?? 'GET') === 'GET'
          ? "Couldn't load: the university request timed out. Please retry."
          : 'The university request timed out. No change was confirmed. Refresh before retrying.';
      // A stalled sign-in token is not a service cold start; only retry a sent request.
      throw sent ? transientFailure(message) : new Error(message);
    }
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', cancel);
  }
}
