import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { AlertBanner } from '../components/ui/AlertBanner';
import { Button } from '../components/ui/Button';
import { ClassSyncInlineSpinner } from '../components/loading/ClassSyncLoading';

declare global {
  interface Window {
    turnstile?: {
      render: (target: HTMLElement, options: Record<string, unknown>) => string;
      remove: (widgetId: string) => void;
      reset?: (widgetId: string) => void;
    };
  }
}

const TEST_SITE_KEY = '1x00000000000000000000AA';
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const LOAD_TIMEOUT_MS = 15_000;
/** A widget that renders but never answers (mobile Brave, blocked frames) must not spin forever. */
const SOLVE_TIMEOUT_MS = 25_000;

/** One script tag however many widgets mount; a failed tag is removed so Retry loads it again. */
function loadScript(onLoad: () => void, onError: () => void) {
  let script = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_URL}"]`);
  if (!script) {
    script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
  }
  const tag = script;
  const failed = () => {
    tag.remove();
    onError();
  };
  tag.addEventListener('load', onLoad);
  tag.addEventListener('error', failed);
  return () => {
    tag.removeEventListener('load', onLoad);
    tag.removeEventListener('error', failed);
  };
}

export interface TurnstileWidgetHandle {
  reset: () => void;
}

export const TurnstileWidget = forwardRef<
  TurnstileWidgetHandle,
  { onToken: (token: string) => void }
>(function TurnstileWidget({ onToken }, ref) {
  const target = useRef<HTMLDivElement>(null);
  const onTokenRef = useRef(onToken);
  const widgetIdRef = useRef<string | undefined>(undefined);
  const [status, setStatus] = useState('Loading human verification…');
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [configured, setConfigured] = useState(true);
  onTokenRef.current = onToken;
  useImperativeHandle(ref, () => ({
    reset() {
      const widgetId = widgetIdRef.current;
      if (widgetId && window.turnstile?.reset) window.turnstile.reset(widgetId);
      onTokenRef.current('');
      setFailure('');
      setStatus('Complete the check to continue.');
    },
  }), []);

  useEffect(() => {
    if (import.meta.env.MODE === 'test') {
      onTokenRef.current('test-token');
      setStatus('Test verification ready');
      return;
    }
    const explicitKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
    if (!import.meta.env.DEV && !explicitKey) {
      onTokenRef.current('');
      setConfigured(false);
      return;
    }
    const siteKey = explicitKey || TEST_SITE_KEY;
    let widgetId: string | undefined;
    let cancelled = false;
    let timer: number | undefined;
    let solveTimer: number | undefined;
    let detach: (() => void) | undefined;
    const fail = (message: string) => {
      if (cancelled) return;
      window.clearTimeout(timer);
      window.clearTimeout(solveTimer);
      // Drop the stuck widget so its "Verifying…" frame does not sit beside the retry prompt.
      if (widgetId && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          /* already gone */
        }
      }
      widgetId = undefined;
      widgetIdRef.current = undefined;
      onTokenRef.current('');
      setStatus('');
      setFailure(message);
    };
    const mount = () => {
      if (cancelled || widgetId || !target.current || !window.turnstile) return;
      window.clearTimeout(timer);
      widgetId = window.turnstile.render(target.current, {
        sitekey: siteKey,
        callback: (token: string) => {
          window.clearTimeout(solveTimer);
          onTokenRef.current(token);
          setFailure('');
          setStatus('');
        },
        // A visible challenge needs the person, so the stall timer must not cut it short.
        'before-interactive-callback': () => window.clearTimeout(solveTimer),
        'timeout-callback': () => fail('Human verification timed out.'),
        'unsupported-callback': () => {
          fail('This browser could not run the human verification check.');
        },
        'expired-callback': () => {
          onTokenRef.current('');
          setStatus('Verification expired. Complete the check again.');
        },
        'error-callback': (code?: string) => {
          fail(`Human verification failed${code ? ` (error ${code})` : ''}.`);
          return true;
        },
        theme: 'light',
        // The normal widget is 300px wide and would overflow the card below 360px (400% zoom).
        size: window.innerWidth < 360 ? 'compact' : 'normal',
      });
      widgetIdRef.current = widgetId;
      setStatus('Complete the check to continue.');
      solveTimer = window.setTimeout(
        () => fail('Human verification is taking too long.'),
        SOLVE_TIMEOUT_MS,
      );
    };
    setFailure('');
    if (window.turnstile) mount();
    else {
      setStatus('Loading human verification…');
      timer = window.setTimeout(
        () => fail('Human verification took too long to load.'),
        LOAD_TIMEOUT_MS,
      );
      detach = loadScript(mount, () => fail('Human verification could not load.'));
    }
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearTimeout(solveTimer);
      detach?.();
      if (widgetId && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          /* the widget frame is already gone */
        }
      }
      if (widgetIdRef.current === widgetId) widgetIdRef.current = undefined;
    };
  }, [attempt]);
  return (
    <div
      className={`turnstile-field${configured ? '' : ' turnstile-field--unavailable'}`}
      role="group"
      aria-label="Human verification"
    >
      <div ref={target} className="turnstile-field__widget" />
      {configured && status && (
        <span className="entrance-hint" role="status">
          {status.startsWith('Loading') && <ClassSyncInlineSpinner />}
          {status}
        </span>
      )}
      {failure && (
        <AlertBanner
          action={
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (!window.turnstile)
                  document.querySelector(`script[src="${SCRIPT_URL}"]`)?.remove();
                setAttempt((value) => value + 1);
              }}
            >
              Retry verification
            </Button>
          }
        >
          {failure} Check your connection, then retry.
        </AlertBanner>
      )}
    </div>
  );
});
