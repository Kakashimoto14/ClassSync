import { useContext, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { AlertCircle } from 'lucide-react';
import { Button } from '../ui/Button';
import { NestedPageHeading } from '../layout/page-heading-context';
import './workspace.css';

/**
 * One page header for every Administrator screen: display-face title, one line of context and
 * the page's actions on the right, with the single solid action last. When a route already
 * supplies the page's h1, this renders an h2 so a page never has two.
 */
export function WorkspaceHeader({
  title,
  description,
  actions,
  titleId,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  titleId?: string;
}) {
  const Heading = useContext(NestedPageHeading) ? 'h2' : 'h1';
  return (
    <header className="ws-header">
      <div className="ws-header__copy">
        <Heading id={titleId}>{title}</Heading>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="ws-header__actions">{actions}</div>}
    </header>
  );
}

/** What belongs here and the exact next step, instead of a blank area. */
export function EmptyPanel({
  icon: Icon,
  title,
  children,
  actions,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="ws-empty">
      <Icon size={28} aria-hidden="true" />
      <h3>{title}</h3>
      <p>{children}</p>
      {actions && <div className="ws-empty__actions">{actions}</div>}
    </div>
  );
}

/** A plain-language failure with its suggested fix and a one-click retry. */
export function ErrorPanel({
  title,
  message,
  fix,
  onRetry,
}: {
  title: string;
  message: string;
  /** What the administrator can do about it, in a short sentence. */
  fix?: string;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="ws-error">
      <h2>
        <AlertCircle size={16} aria-hidden="true" /> {title}
      </h2>
      <p>{message}</p>
      {fix && <p>{fix}</p>}
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
