import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ExportIcsButton } from './ExportIcsButton';

const exportSchedule = vi.hoisted(() => vi.fn());
vi.mock('../../lib/calendar-ics', () => ({ exportSchedule }));

function row() {
  render(
    <div data-testid="row">
      <a href="/student/rooms">Find room</a>
      <ExportIcsButton records={[]} role="student" view="day" date="2026-12-09" />
    </div>,
  );
  return screen.getByTestId('row');
}

describe('ExportIcsButton', () => {
  it('reports the result in a toast, not as text inside the action row', async () => {
    exportSchedule.mockReturnValue(3);
    const actions = row();
    fireEvent.click(screen.getByRole('button', { name: 'Export .ics (day)' }));
    const status = await screen.findByText('Calendar file ready');
    expect(status.closest('.ws-toast-region')).toHaveAttribute('role', 'status');
    expect(screen.getByText(/3 classes this day/)).toBeInTheDocument();
    // The row holds the link, the button and the fixed toast region: no inline message text.
    const inline = [...actions.children].filter((node) => !node.classList.contains('ws-toast-region'));
    expect(inline.map((node) => node.tagName)).toEqual(['A', 'BUTTON']);
  });

  it('says when there is nothing to export, and when the file failed', async () => {
    exportSchedule.mockReturnValueOnce(0).mockImplementationOnce(() => {
      throw new Error('blob');
    });
    row();
    fireEvent.click(screen.getByRole('button', { name: 'Export .ics (day)' }));
    expect(await screen.findByText('No classes this day')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Export .ics (day)' }));
    expect(await screen.findByText('Calendar file not prepared')).toBeInTheDocument();
  });

  it('keeps a disabled export explained to assistive technology', () => {
    render(
      <ExportIcsButton records={[]} role="student" view="week" date="2026-12-09"
        disabledReason="Available once your schedule loads." />,
    );
    const button = screen.getByRole('button', { name: 'Export .ics (week)' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Available once your schedule loads.');
  });
});
