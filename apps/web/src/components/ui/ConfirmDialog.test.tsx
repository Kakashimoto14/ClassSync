import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useConfirm } from './ConfirmDialog';

function Harness({ onAnswer, tone }: { onAnswer: (value: boolean) => void; tone?: 'primary' }) {
  const [confirm, dialog] = useConfirm();
  return (
    <>
      <button
        onClick={async () =>
          onAnswer(
            await confirm({
              title: 'Delete record?',
              message: 'This removes it from the period.',
              confirmLabel: 'Delete record',
              tone,
            }),
          )
        }
      >
        Open
      </button>
      {dialog}
    </>
  );
}

it('states the impact, resolves true only on the confirming button and returns focus', async () => {
  const answer = vi.fn();
  render(<Harness onAnswer={answer} />);
  const opener = screen.getByRole('button', { name: 'Open' });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole('dialog', { name: 'Delete record?' });
  expect(within(dialog).getByText('This removes it from the period.')).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Delete record' })).toHaveClass('button--danger');
  expect(answer).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete record' }));
  await waitFor(() => expect(answer).toHaveBeenCalledWith(true));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(opener).toHaveFocus();
});

it('resolves false for Cancel, Escape and the close button', async () => {
  const answer = vi.fn();
  render(<Harness onAnswer={answer} />);
  for (const dismiss of [
    () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })),
    () => fireEvent.keyDown(document, { key: 'Escape' }),
    () => fireEvent.click(screen.getByRole('button', { name: 'Close dialog' })),
  ]) {
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    await screen.findByRole('dialog');
    dismiss();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  }
  expect(answer.mock.calls).toEqual([[false], [false], [false]]);
});

it('uses the primary button for high-impact but reversible actions', async () => {
  render(<Harness onAnswer={vi.fn()} tone="primary" />);
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  expect(await screen.findByRole('button', { name: 'Delete record' })).toHaveClass('button--primary');
});
