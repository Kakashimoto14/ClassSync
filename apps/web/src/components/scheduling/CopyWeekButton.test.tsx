import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CopyWeekButton } from './CopyWeekButton';

const weekText = vi.hoisted(() => vi.fn());
vi.mock('../../lib/schedule-text', () => ({ weekText }));

describe('CopyWeekButton', () => {
  it('copies the week as text and confirms in a toast', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    weekText.mockReturnValue({ text: 'My classes', count: 2 });
    render(<CopyWeekButton records={[]} date="2026-12-09" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy week' }));
    expect(await screen.findByText('Week copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('My classes');
  });

  it('says so when the clipboard is blocked', async () => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn(() => Promise.reject(new Error('no'))) } });
    weekText.mockReturnValue({ text: 'My classes', count: 2 });
    render(<CopyWeekButton records={[]} date="2026-12-09" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy week' }));
    expect(await screen.findByText('Not copied')).toBeInTheDocument();
  });

  it('is disabled with its reason until the schedule loads', () => {
    render(<CopyWeekButton records={[]} date="2026-12-09" disabledReason="Available once your schedule loads." />);
    expect(screen.getByRole('button', { name: 'Copy week' })).toBeDisabled();
  });
});
