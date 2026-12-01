import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CopyValue, EmailLink } from './CopyValue';

afterEach(() => vi.restoreAllMocks());

it('renders a safe mailto link beside a copy control', () => {
  render(<EmailLink address="registrar@cdm.example.edu.ph" />);
  const link = screen.getByRole('link', { name: 'registrar@cdm.example.edu.ph' });
  expect(link).toHaveAttribute('href', 'mailto:registrar@cdm.example.edu.ph');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.getByRole('button', { name: 'Copy email address' })).toBeInTheDocument();
});

it('encodes plus addressing and never links a value that is not an email address', () => {
  const { rerender } = render(<EmailLink address="a+b@school.edu" />);
  expect(screen.getByRole('link')).toHaveAttribute('href', 'mailto:a%2Bb@school.edu');
  rerender(<EmailLink address={'x@y.z?bcc=attacker@evil.test'} />);
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  rerender(<EmailLink address="a@b.co?subject=hello" />);
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  rerender(<EmailLink address="javascript:alert(1)" />);
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  rerender(<EmailLink address="not provided" />);
  expect(screen.getByText('not provided')).toBeInTheDocument();
});

it('can omit the copy control in dense tables', () => {
  render(<EmailLink address="a@b.co" copy={false} />);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('copies, confirms instantly in a live region, then returns to idle', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  render(<CopyValue value="a@b.co" label="email address" />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy email address' }));
  expect(writeText).toHaveBeenCalledWith('a@b.co');
  expect(await screen.findByText('email address copied')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Copy email address' })).toHaveAttribute('data-state', 'copied');
  await waitFor(
    () => expect(screen.getByRole('button', { name: 'Copy email address' })).toHaveAttribute('data-state', 'idle'),
    { timeout: 3000 },
  );
});

it('says so plainly when the browser refuses the copy', async () => {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    configurable: true,
  });
  render(<CopyValue value="a@b.co" label="email address" />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy email address' }));
  expect(await screen.findByText('Could not copy email address')).toBeInTheDocument();
});
