import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import './workspace.css';

export interface SelectOption {
  value: string;
  label: string;
  /** A second line that helps recognition: a section's program, a room's building. */
  hint?: string;
  disabled?: boolean;
}

interface Props {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  /** Shown on the trigger while no option is chosen. */
  placeholder?: string;
  /** The label is visually hidden unless a form wants it shown. */
  showLabel?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
  /** Id of a message that explains the field, such as its validation error. */
  describedBy?: string;
  invalid?: boolean;
}

const GAP = 6;
const MAX_MENU = 320;

/**
 * Accessible select-only combobox: a trigger that names the current choice and a floating
 * listbox. Arrow, Home, End, type-ahead, Enter and Space choose; Escape closes only the menu
 * (so it never closes a drawer around it). The menu is fixed to the viewport and flips upward
 * when there is no room below, so a drawer or table can never clip it.
 */
export function WorkspaceSelect({
  label,
  value,
  options,
  onChange,
  placeholder = 'Choose…',
  showLabel = false,
  disabled = false,
  id,
  className = '',
  describedBy,
  invalid = false,
}: Props) {
  const base = useId();
  const triggerId = id ?? `${base}-trigger`;
  const listId = `${base}-list`;
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [place, setPlace] = useState<{ top?: number; bottom?: number; left: number; width: number; max: number }>();
  const chosen = options.find((option) => option.value === value);
  const enabled = options.map((option, index) => (option.disabled ? -1 : index)).filter((i) => i >= 0);

  const reposition = useCallback(() => {
    const box = trigger.current?.getBoundingClientRect();
    if (!box) return;
    const below = window.innerHeight - box.bottom - GAP - 8;
    const above = box.top - GAP - 8;
    const flip = below < 180 && above > below;
    const max = Math.max(120, Math.min(MAX_MENU, flip ? above : below));
    const width = Math.max(box.width, 200);
    const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8));
    setPlace(
      flip
        ? { bottom: window.innerHeight - box.top + GAP, left, width, max }
        : { top: box.bottom + GAP, left, width, max },
    );
  }, []);

  useLayoutEffect(() => {
    if (open) reposition();
  }, [open, reposition]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, reposition]);

  useEffect(() => {
    if (open && active >= 0)
      menu.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  function show() {
    if (disabled) return;
    const start = options.findIndex((option) => option.value === value && !option.disabled);
    setActive(start >= 0 ? start : (enabled[0] ?? -1));
    setOpen(true);
  }
  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled) return;
    setOpen(false);
    trigger.current?.focus();
    if (option.value !== value) onChange(option.value);
  }
  function move(step: 1 | -1 | 'first' | 'last') {
    if (!enabled.length) return;
    if (step === 'first') return setActive(enabled[0]);
    if (step === 'last') return setActive(enabled[enabled.length - 1]);
    const at = enabled.indexOf(active);
    setActive(enabled[(at + step + enabled.length) % enabled.length] ?? enabled[0]);
  }
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const { key } = event;
    if (key === 'Escape' && open) {
      // Close the menu only: an enclosing drawer or dialog keeps its own Escape.
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      setOpen(false);
      return;
    }
    if (key === 'Tab') return setOpen(false);
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(key)) event.preventDefault();
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) show();
      return;
    }
    if (key === 'ArrowDown') move(1);
    else if (key === 'ArrowUp') move(-1);
    else if (key === 'Home') move('first');
    else if (key === 'End') move('last');
    else if (key === 'Enter' || key === ' ') choose(active);
    else if (key.length === 1 && !event.ctrlKey && !event.metaKey) {
      const now = Date.now();
      typed.current.text = (now - typed.current.at > 700 ? '' : typed.current.text) + key.toLowerCase();
      typed.current.at = now;
      const found = options.findIndex(
        (option, index) => !option.disabled && enabled.includes(index) && option.label.toLowerCase().startsWith(typed.current.text),
      );
      if (found >= 0) setActive(found);
    }
  }

  return (
    <div className={`ws-select ${className}`.trim()}>
      <span id={`${base}-label`} className={showLabel ? 'ws-select__label' : 'visually-hidden'}>
        {label}
      </span>
      <button
        ref={trigger}
        id={triggerId}
        type="button"
        role="combobox"
        className="ws-select__trigger"
        aria-labelledby={`${base}-label ${triggerId}`}
        aria-haspopup="listbox"
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${base}-opt-${active}` : undefined}
        disabled={disabled}
        data-empty={chosen ? undefined : 'true'}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
      >
        <span className="ws-select__value">{chosen ? chosen.label : placeholder}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            className="ws-select__menu"
            style={place && { top: place.top, bottom: place.bottom, left: place.left, width: place.width, maxHeight: place.max }}
            // Keeps focus on the trigger so the screen reader keeps following aria-activedescendant.
            onMouseDown={(event) => event.preventDefault()}
          >
            <div id={listId} role="listbox" aria-labelledby={`${base}-label`}>
              {options.length === 0 && <p className="ws-select__empty">Nothing to choose from yet.</p>}
              {options.map((option, index) => (
                <div
                  key={option.value}
                  id={`${base}-opt-${index}`}
                  role="option"
                  data-index={index}
                  aria-selected={option.value === value}
                  aria-disabled={option.disabled || undefined}
                  className={'ws-select__option' + (index === active ? ' is-active' : '')}
                  onMouseMove={() => !option.disabled && setActive(index)}
                  onClick={() => choose(index)}
                >
                  <span className="ws-select__option-text">
                    <span>{option.label}</span>
                    {option.hint && <small>{option.hint}</small>}
                  </span>
                  {option.value === value && <Check size={16} aria-hidden="true" />}
                </div>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
