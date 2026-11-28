import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TurnstileWidget } from './TurnstileWidget';

let options: Record<string, unknown> | undefined;
const renderWidget = vi.fn();
const remove = vi.fn();

beforeEach(() => {
  vi.stubEnv('MODE', 'production');
  vi.stubEnv('DEV', false);
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'local-test-site-key');
  renderWidget.mockImplementation((_target, next) => {
    options = next;
    return `widget-${renderWidget.mock.calls.length}`;
  });
  window.turnstile = { render: renderWidget, remove, reset: vi.fn() };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  delete window.turnstile;
  document.head.querySelectorAll('script').forEach((script) => script.remove());
});

it('shows the error code and re-renders the widget from one Retry click', () => {
  const onToken = vi.fn();
  render(<TurnstileWidget onToken={onToken} />);
  act(() => void (options?.['error-callback'] as (code: string) => unknown)('300010'));
  expect(screen.getByRole('alert')).toHaveTextContent('300010');
  expect(onToken).toHaveBeenLastCalledWith('');
  fireEvent.click(screen.getByRole('button', { name: 'Retry verification' }));
  expect(remove).toHaveBeenCalledWith('widget-1');
  expect(renderWidget).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('offers Retry when the check never loads', () => {
  vi.useFakeTimers();
  delete window.turnstile;
  render(<TurnstileWidget onToken={vi.fn()} />);
  act(() => {
    vi.advanceTimersByTime(15_000);
  });
  expect(screen.getByRole('alert')).toHaveTextContent('took too long');
  expect(screen.getByRole('button', { name: 'Retry verification' })).toBeInTheDocument();
});

it('loads the script again when Retry follows a hung load', () => {
  vi.useFakeTimers();
  delete window.turnstile;
  render(<TurnstileWidget onToken={vi.fn()} />);
  const first = document.head.querySelector('script[src*="turnstile"]');
  act(() => {
    vi.advanceTimersByTime(15_000);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Retry verification' }));
  const second = document.head.querySelector('script[src*="turnstile"]');
  expect(second).not.toBeNull();
  expect(second).not.toBe(first);
});

it('injects only one script for several widgets', () => {
  delete window.turnstile;
  render(
    <>
      <TurnstileWidget onToken={vi.fn()} />
      <TurnstileWidget onToken={vi.fn()} />
    </>,
  );
  expect(document.head.querySelectorAll('script[src*="turnstile"]')).toHaveLength(1);
});
