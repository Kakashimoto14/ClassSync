import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import './workspace.css';

export interface ToastMessage {
  title: string;
  detail?: string;
}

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
  const node = (
    <div className="ws-toast-region" role="status" aria-live="polite">
      {message && (
        <div className="ws-toast" key={message.id}>
          <CheckCircle2 size={18} aria-hidden="true" />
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
