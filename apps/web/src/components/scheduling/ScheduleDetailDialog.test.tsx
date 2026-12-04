import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { ScheduleDetailDialog } from './ScheduleDetailDialog';

function Harness({ onClose = vi.fn() }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open class</button>
      {open && (
        <ScheduleDetailDialog
          title="Data Structures"
          code="IT214"
          status="Published"
          day="Wednesday"
          time="11:30 AM – 1:00 PM"
          facts={[
            { label: 'Room', value: 'PRRC 302' },
            { label: 'Duration', value: '90 minutes', numeric: true },
          ]}
          notes={<p>Schedule changed.</p>}
          primary={<button className="button">Edit assignment</button>}
          secondary={<button className="button button--secondary">Room details</button>}
          onClose={() => {
            onClose();
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

it('shows the class, 12-hour time and facts, with the one solid action last', () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: 'Open class' }));
  const dialog = screen.getByRole('dialog', { name: 'Data Structures' });
  expect(dialog).toHaveAttribute('aria-modal', 'true');
  expect(dialog).toHaveClass('sheet');
  expect(dialog).toHaveTextContent('IT214');
  expect(dialog).toHaveTextContent('Wednesday');
  expect(dialog).toHaveTextContent('11:30 AM – 1:00 PM');
  expect(within(dialog).getByText('PRRC 302')).toBeInTheDocument();
  // Close, then the quiet action, then the single primary action.
  const footer = dialog.querySelector('.schedule-detail__footer') as HTMLElement;
  expect(within(footer).getAllByRole('button').map((b) => b.textContent)).toEqual([
    'Close',
    'Room details',
    'Edit assignment',
  ]);
  // The body scrolls on its own; the footer is a sibling, not inside the scrolling region.
  expect(dialog.querySelector('.schedule-detail__body')?.contains(footer)).toBe(false);
});

it('closes with Escape, the Close button, the close icon and a tap outside, and returns focus', () => {
  const onClose = vi.fn();
  render(<Harness onClose={onClose} />);
  const opener = screen.getByRole('button', { name: 'Open class' });
  const open = () => {
    opener.focus();
    fireEvent.click(opener);
  };
  open();
  expect(screen.getByRole('button', { name: 'Close dialog' })).toHaveFocus();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(opener).toHaveFocus();

  open();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
  open();
  fireEvent.mouseDown(document.querySelector('.schedule-detail-overlay') as HTMLElement);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(onClose).toHaveBeenCalledTimes(4);
});

it('keeps keyboard focus inside the dialog and the page behind it inert', () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: 'Open class' }));
  const dialog = screen.getByRole('dialog');
  const buttons = within(dialog).getAllByRole('button');
  buttons.at(-1)!.focus();
  fireEvent.keyDown(document, { key: 'Tab' });
  expect(screen.getByRole('button', { name: 'Close dialog' })).toHaveFocus();
  expect(document.body.style.overflow).toBe('hidden');
  expect(document.getElementById('root') ?? document.body.firstElementChild).toHaveAttribute(
    'inert',
  );
});
