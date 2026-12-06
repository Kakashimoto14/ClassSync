import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';

/**
 * Dispatched by form validation on every collapsed host around a field it must show
 * (a disclosure panel, a wizard step). Hosts open synchronously so the field can take focus.
 * `lib/field-errors.ts` dispatches the same event name.
 */
export const REVEAL_EVENT = 'classsync:reveal';

/** Opens every reveal host around `node`, innermost first, before focus moves to it. */
export function revealHosts(node: Element) {
  for (let host = node.closest('[data-reveal-host]'); host; host = host.parentElement?.closest('[data-reveal-host]') ?? null)
    host.dispatchEvent(new CustomEvent(REVEAL_EVENT));
}

/** Calls `open` (rendered synchronously) when validation needs to show something inside `ref`. */
export function useRevealHost(ref: RefObject<HTMLElement | null>, open: () => void) {
  const latest = useRef(open);
  useLayoutEffect(() => {
    latest.current = open;
  });
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const handle = () => flushSync(() => latest.current());
    node.addEventListener(REVEAL_EVENT, handle);
    return () => node.removeEventListener(REVEAL_EVENT, handle);
  }, [ref]);
}
