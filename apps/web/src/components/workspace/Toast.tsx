import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import './workspace.css';

export interface ToastMessage {
  title: string;
  detail?: string;
  /** `success` (default) confirms a change; `info` reports a result; `error` a failure. */
  tone?: 'success' | 'info' | 'error';
}

const ICONS = { success: CheckCircle2, info: Info, error: AlertTriangle };

/**
 * Confirmation after a change: `const [toast, toaster] = useToast()`, call `toast({ title })`
 * and render `{toaster}` once. It is a polite status region, it clears itself after a few
 * seconds and it can always be dismissed; nothing depends on it being read in time.
 */
export function useToast(duration = 6000): [(message: ToastMessage) => void, ReactNode] {
  const [message, setMessage] = useState<(ToastMessage & { id: number }) | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const dismiss = useCallback(() => setMessage(null), []);
  const toast = useCallback(
    (next: ToastMessage) => {
      window.clearTimeout(timer.current);
      setMessage({ ...next, id: Date.now() });
      timer.current = window.setTimeout(dismiss, duration);
    },
    [dismiss, duration],
  );
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const Icon = ICONS[message?.tone ?? 'success'];
  const node = (
    // The live region is always mounted so a new message is announced; it takes the status
    // role only while it holds one, so an idle page has no empty status landmarks.
    <div
      className="ws-toast-region"
      role={message ? 'status' : undefined}
      aria-live="polite"
      aria-atomic="true"
    >
      {message && (
        <div className="ws-toast" data-tone={message.tone ?? 'success'} key={message.id}>
          <Icon size={18} aria-hidden="true" />
          <div>
            <strong>{message.title}</strong>
            {message.detail && <p>{message.detail}</p>}
          </div>
          <button type="button" className="ws-toast__close" onClick={dismiss} aria-label="Dismiss message">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
  return [toast, node];
}
