import type { ReactNode } from 'react';
import { DialogSurface } from '../ui/DialogSurface';
import { Button } from '../ui/Button';
import './workspace.css';

/**
 * Right-side inspector for editing or resolving without leaving the page: the list behind it
 * keeps its scroll position and filters. Escape, the backdrop, the close icon and Cancel all
 * leave without changes. The footer is the one place for the single solid action.
 */
export function SlideOverDrawer({
  title,
  eyebrow,
  onClose,
  cancelLabel = 'Cancel',
  primary,
  back,
  busy = false,
  wide = false,
  children,
}: {
  title: string;
  /** Short context above the title, for example "Room conflict". */
  eyebrow?: ReactNode;
  onClose: () => void;
  cancelLabel?: string;
  /** The one solid action, always last (bottom-right). Omit for read-only inspection. */
  primary?: ReactNode;
  /** A step-back action kept on the left with Cancel, for a multi-step form. */
  back?: ReactNode;
  busy?: boolean;
  /** A longer form (a record editor) gets a 640px panel instead of 480px. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <DialogSurface variant="drawer" title={title} onClose={onClose} className={wide ? 'slide-over-overlay slide-over-overlay--wide' : 'slide-over-overlay'}>
      <div className="slide-over" aria-busy={busy}>
        <div className="slide-over__body">
          {eyebrow && <p className="slide-over__eyebrow">{eyebrow}</p>}
          {children}
        </div>
        <footer className="slide-over__footer">
          {back ? (
            <div className="slide-over__footer-start">
              <Button type="button" variant="secondary" onClick={onClose}>
                {cancelLabel}
              </Button>
              {back}
            </div>
          ) : (
            <Button type="button" variant="secondary" onClick={onClose}>
              {cancelLabel}
            </Button>
          )}
          {primary}
        </footer>
      </div>
    </DialogSurface>
  );
}
