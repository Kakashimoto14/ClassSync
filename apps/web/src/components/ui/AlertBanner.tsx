import { AlertTriangle, CircleCheck, CircleAlert, Info } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import type { Failure } from '../../lib/failure';
import { Button } from './Button';
import './alert-banner.css';

const icons = { danger: CircleAlert, warning: AlertTriangle, success: CircleCheck, info: Info };

/**
 * Bordered, icon-led feedback. Put it directly beside the control that caused it.
 * `focus` is any value that changes per failure: the banner then takes focus and scrolls into view.
 */
export function AlertBanner({
  tone = 'danger',
  title,
  children,
  action,
  focus,
}: {
  tone?: keyof typeof icons;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  focus?: unknown;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView?.({ block: 'nearest' });
  }, [focus]);
  const Icon = icons[tone];
  return (
    <div
      ref={box}
      className={`alert-banner alert--${tone}`}
      role={tone === 'danger' ? 'alert' : 'status'}
      tabIndex={focus ? -1 : undefined}
    >
      <Icon size={18} aria-hidden="true" />
      <div className="alert-banner__body">
        {title && <strong>{title}</strong>}
        <span>{children}</span>
        {action && <div className="alert-banner__action">{action}</div>}
      </div>
    </div>
  );
}

/** One failure from `describeFailure`; renders nothing when there is none. */
export function FailureBanner({
  failure,
  message,
  onRetry,
  retryLabel = 'Retry',
  focus = true,
  children,
}: {
  failure: Failure | null;
  /** Overrides the failure message, for callers that relabel record ids. */
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
  focus?: boolean;
  children?: ReactNode;
}) {
  if (!failure) return null;
  return (
    <AlertBanner
      tone="danger"
      title={failure.title}
      focus={focus ? failure : undefined}
      action={
        onRetry && failure.retryable ? (
          <Button type="button" variant="secondary" onClick={onRetry}>
            {retryLabel}
          </Button>
        ) : undefined
      }
    >
      {message ?? failure.message}
      {children}
    </AlertBanner>
  );
}

/** Inline message under one field. Pair with aria-invalid and aria-describedby={id}. */
export function FieldError({ id, children }: { id: string; children?: string }) {
  if (!children) return null;
  return (
    <p id={id} className="field-error">
      <CircleAlert size={14} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
