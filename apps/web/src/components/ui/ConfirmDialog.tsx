import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Modal } from './Modal';
import { Button } from './Button';
import './confirm-dialog.css';

export interface ConfirmOptions {
  title: string;
  /** Plain-language consequence, shown before the buttons. */
  message: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** "danger" for deletes and overrides; "primary" for high-impact but reversible actions. */
  tone?: 'danger' | 'primary';
}

/**
 * Replaces the browser's native confirm box with an in-page dialog that states the impact,
 * keeps focus inside, closes on Escape and returns focus to the control that opened it.
 * `const [confirm, confirmDialog] = useConfirm()` then `if (!(await confirm({...}))) return;`
 * and render `{confirmDialog}` once in the page.
 */
export function useConfirm(): [(options: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const settle = useRef<((answer: boolean) => void) | null>(null);

  const confirm = useCallback(
    (next: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        // A second request while one is open cancels the first rather than stacking dialogs.
        settle.current?.(false);
        settle.current = resolve;
        setOptions(next);
      }),
    [],
  );

  const answer = (value: boolean) => {
    settle.current?.(value);
    settle.current = null;
    setOptions(null);
  };

  const dialog = options && (
    <Modal title={options.title} onClose={() => answer(false)}>
      <div className="confirm-dialog">
        <p className="confirm-dialog__message">{options.message}</p>
        <div className="confirm-dialog__actions">
          <Button type="button" variant="secondary" onClick={() => answer(false)}>
            {options.cancelLabel ?? 'Cancel'}
          </Button>
          <Button
            type="button"
            variant={options.tone === 'primary' ? 'primary' : 'danger'}
            onClick={() => answer(true)}
          >
            {options.confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );

  return [confirm, dialog];
}
