import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TurnstileWidget } from './TurnstileWidget';

let options: Record<string, unknown> = {};
const renderWidget = vi.fn();
const remove = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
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
});

it('stops spinning when a rendered widget never answers, and offers Retry', () => {
  const onToken = vi.fn();
  render(<TurnstileWidget onToken={onToken} />);
  act(() => void vi.advanceTimersByTime(26_000));
  expect(screen.getByRole('alert')).toHaveTextContent('taking too long');
  expect(remove).toHaveBeenCalledWith('widget-1');
  expect(onToken).toHaveBeenLastCalledWith('');
  fireEvent.click(screen.getByRole('button', { name: 'Retry verification' }));
  expect(renderWidget).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('does not time out once the widget has produced a token', () => {
  const onToken = vi.fn();
  render(<TurnstileWidget onToken={onToken} />);
  act(() => (options.callback as (token: string) => void)('solved'));
  act(() => void vi.advanceTimersByTime(60_000));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(onToken).toHaveBeenLastCalledWith('solved');
});

it('leaves a visible challenge to the person instead of timing it out', () => {
  render(<TurnstileWidget onToken={vi.fn()} />);
  act(() => void (options['before-interactive-callback'] as () => void)());
  act(() => void vi.advanceTimersByTime(60_000));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it.each(['timeout-callback', 'unsupported-callback'])('recovers from %s', (name) => {
  render(<TurnstileWidget onToken={vi.fn()} />);
  act(() => void (options[name] as () => void)());
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry verification' })).toBeInTheDocument();
});

it('removes the widget on unmount exactly once and tolerates a missing frame', () => {
  remove.mockImplementationOnce(() => {
    throw new Error('frame gone');
  });
  const { unmount } = render(<TurnstileWidget onToken={vi.fn()} />);
  expect(() => unmount()).not.toThrow();
  expect(remove).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledWith('widget-1');
});
