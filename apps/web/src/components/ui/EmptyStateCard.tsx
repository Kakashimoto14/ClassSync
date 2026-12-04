import type { ReactNode } from 'react';
import { Inbox, type LucideIcon } from 'lucide-react';
import './empty-state-card.css';

/**
 * One calm empty state: an icon in a warm round badge, a one-line title, a one-line detail and an
 * optional compact action. Lives in lazy route chunks only.
 */
export function EmptyStateCard({
  icon: Icon = Inbox,
  title,
  detail,
  action,
  heading,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  detail?: ReactNode;
  action?: ReactNode;
  /** Render the title as this heading level when the card is a section of its own. */
  heading?: 'h2' | 'h3';
  className?: string;
}) {
  const Title = heading ?? 'p';
  return (
    <div className={`empty-card${className ? ` ${className}` : ''}`}>
      <span className="empty-card__badge" aria-hidden="true">
        <Icon size={22} strokeWidth={1.75} />
      </span>
      <Title className="empty-card__title">{title}</Title>
      {detail && <p className="empty-card__detail">{detail}</p>}
      {action && <div className="empty-card__action">{action}</div>}
    </div>
  );
}
