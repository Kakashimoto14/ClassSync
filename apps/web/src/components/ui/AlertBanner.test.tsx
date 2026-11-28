import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AlertBanner, FailureBanner, FieldError } from './AlertBanner';

it('announces errors assertively, takes focus and scrolls itself into view', () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  render(<AlertBanner title="Not saved" focus="a">Check the room.</AlertBanner>);
  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent('Not saved');
  expect(alert).toHaveTextContent('Check the room.');
  expect(alert).toHaveFocus();
  expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
});

it('uses a polite status for success and does not steal focus', () => {
  render(<AlertBanner tone="success">Saved.</AlertBanner>);
  expect(screen.getByRole('status')).toHaveTextContent('Saved.');
  expect(screen.getByRole('status')).not.toHaveFocus();
});

it('offers Retry only for retryable failures', () => {
  const retry = vi.fn();
  const view = render(
    <FailureBanner failure={{ kind: 'system', title: 'T', message: 'M', retryable: true }} onRetry={retry} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(retry).toHaveBeenCalledOnce();
  view.rerender(
    <FailureBanner failure={{ kind: 'input', title: 'T', message: 'M', retryable: false }} onRetry={retry} />,
  );
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  view.rerender(<FailureBanner failure={null} />);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('renders a field error with its id and nothing when empty', () => {
  const view = render(<FieldError id="a">Required.</FieldError>);
  expect(document.getElementById('a')).toHaveTextContent('Required.');
  view.rerender(<FieldError id="a">{''}</FieldError>);
  expect(document.getElementById('a')).toBeNull();
});
