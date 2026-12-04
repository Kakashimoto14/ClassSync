import { render, screen } from '@testing-library/react';
import { Megaphone } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { EmptyStateCard } from './EmptyStateCard';

describe('EmptyStateCard', () => {
  it('shows a hidden icon badge, a title, a detail and an action', () => {
    const { container } = render(
      <EmptyStateCard icon={Megaphone} title="No announcements yet" detail="Notices appear here." action={<button>Refresh</button>} />,
    );
    expect(screen.getByText('No announcements yet')).toBeInTheDocument();
    expect(screen.getByText('Notices appear here.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
    expect(container.querySelector('.empty-card__badge')).toHaveAttribute('aria-hidden', 'true');
  });
  it('renders a heading only when asked', () => {
    const { rerender } = render(<EmptyStateCard title="Nothing here" />);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    rerender(<EmptyStateCard title="Nothing here" heading="h2" />);
    expect(screen.getByRole('heading', { name: 'Nothing here', level: 2 })).toBeInTheDocument();
  });
});
