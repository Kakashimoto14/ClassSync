import { Inbox } from 'lucide-react';
import { EmptyStateCard } from './EmptyStateCard';

export function EmptyState({
  title = 'No results found',
  detail = 'Adjust filters or try again.',
}: {
  title?: string;
  detail?: string;
}) {
  return (
    <div className="empty-state">
      <EmptyStateCard icon={Inbox} title={title} detail={detail} />
    </div>
  );
}
