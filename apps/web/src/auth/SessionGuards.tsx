/**
 * Signed-in safeguards, loaded lazily once a university session is authorized:
 * - an inactivity timeout with a two-minute warning, shared by every tab of this browser;
 * - signing out in one tab signs out the others;
 * - a Student's verified sign-in email is copied to their roster record once per session.
 *
 * Only timestamps and a reason travel through localStorage; nothing about the person or the
 * schedule does.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useUniversitySession } from './university-session-context';
import { SIGN_OUT_SIGNAL } from '../lib/query-persist';
import { idleTimeoutMs, WARNING_MS } from './idle-timeout';
import './session-guards.css';

const ACTIVITY_KEY = 'classsync.idle.activity';
const AFTER_SIGN_OUT = 'classsync.after-signout';
const SHARE_EVERY_MS = 15_000;
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

const synced = new Set<string>();

export default function SessionGuards() {
  const university = useUniversitySession();
  const membership = university.state.status === 'authorized' ? university.state.membership : null;
  const timeout = idleTimeoutMs();
  const last = useRef(Date.now());
  const shared = useRef(0);
  const [remaining, setRemaining] = useState<number | null>(null);
  const warning = remaining !== null;
  const warningRef = useRef(false);
  warningRef.current = warning;
  const ended = useRef(false);

  const signOut = useCallback(
    (reason: 'idle' | 'manual' | 'other-tab') => {
      if (ended.current) return;
      ended.current = true;
      try {
        if (reason === 'idle') {
          // Read once by the sign-in page, which then explains why.
          sessionStorage.setItem(AFTER_SIGN_OUT, 'idle');
          localStorage.setItem(SIGN_OUT_SIGNAL, `idle:${Date.now()}`);
        }
      } catch {
        // Storage can be blocked; signing out still happens.
      }
      university.signOut();
    },
    [university],
  );

  const stay = useCallback(() => {
    last.current = Date.now();
    shared.current = 0;
    setRemaining(null);
    try {
      localStorage.setItem(ACTIVITY_KEY, String(last.current));
    } catch {
      // This tab still counts its own activity.
    }
  }, []);

  // Local activity resets the clock, except while the warning asks for an explicit answer.
  useEffect(() => {
    const active = () => {
      if (warningRef.current) return;
      const now = Date.now();
      last.current = now;
      if (now - shared.current >= SHARE_EVERY_MS) {
        shared.current = now;
        try {
          localStorage.setItem(ACTIVITY_KEY, String(now));
        } catch {
          // Other tabs then rely on their own activity.
        }
      }
    };
    for (const type of ACTIVITY_EVENTS) window.addEventListener(type, active, { passive: true });
    return () => {
      for (const type of ACTIVITY_EVENTS) window.removeEventListener(type, active);
    };
  }, []);

  // Other tabs: their activity keeps this one alive, and their sign-out ends this one.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === ACTIVITY_KEY && event.newValue) {
        const at = Number(event.newValue);
        if (Number.isFinite(at) && at > last.current) {
          last.current = at;
          setRemaining(null);
        }
      }
      if (event.key === SIGN_OUT_SIGNAL && event.newValue) {
        if (event.newValue.startsWith('idle:')) {
          try {
            sessionStorage.setItem(AFTER_SIGN_OUT, 'idle');
          } catch {
            // The sign-in page then shows no reason.
          }
        }
        signOut('other-tab');
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [signOut]);

  // Timestamps, not a countdown: a throttled background tab still ends on time when it wakes.
  useEffect(() => {
    const tick = () => {
      const left = last.current + timeout - Date.now();
      if (left <= 0) signOut('idle');
      else if (left <= WARNING_MS) setRemaining(left);
      else if (warningRef.current) setRemaining(null);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [signOut, timeout]);

  // A verified email change reaches the roster, so student-number sign-in keeps working.
  const uid = membership?.uid;
  const student = membership?.role === 'student';
  useEffect(() => {
    if (!uid || !student || synced.has(uid)) return;
    synced.add(uid);
    void import('./account-profile-actions')
      .then((actions) => actions.syncAccountEmail(uid))
      .catch(() => synced.delete(uid));
  }, [uid, student]);

  if (!warning) return null;
  return createPortal(
    <IdleWarning remaining={remaining} onStay={stay} onSignOut={() => signOut('manual')} />,
    document.body,
  );
}

function IdleWarning({
  remaining,
  onStay,
  onSignOut,
}: {
  remaining: number;
  onStay: () => void;
  onSignOut: () => void;
}) {
  const stayButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const background = [...document.body.children].filter((node) => !node.contains(dialog.current));
    const wasInert = background.map((node) => node.hasAttribute('inert'));
    background.forEach((node) => node.setAttribute('inert', ''));
    stayButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onStay();
      }
      if (event.key !== 'Tab') return;
      const items = [...(dialog.current?.querySelectorAll<HTMLElement>('button') ?? [])];
      const first = items[0];
      const lastItem = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        lastItem?.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      background.forEach((node, index) => {
        if (!wasInert[index]) node.removeAttribute('inert');
      });
      if (previous?.isConnected) previous.focus();
    };
  }, [onStay]);
  return (
    <div className="idle-warning-backdrop">
      <div
        ref={dialog}
        className="idle-warning"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="idle-warning-title"
        aria-describedby="idle-warning-detail"
      >
        <h2 id="idle-warning-title">Still there?</h2>
        <p id="idle-warning-detail">
          For your privacy, ClassSync signs you out after a period of inactivity. You will be signed
          out in about 2 minutes.
        </p>
        <p className="idle-warning__clock" aria-hidden="true" data-numeric="">
          {clock(remaining)}
        </p>
        <div className="idle-warning__actions">
          <button ref={stayButton} type="button" className="button button--primary" onClick={onStay}>
            Stay signed in
          </button>
          <button type="button" className="button button--secondary" onClick={onSignOut}>
            Sign out now
          </button>
        </div>
      </div>
    </div>
  );
}
