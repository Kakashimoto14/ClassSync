import { useSyncExternalStore } from 'react';

/**
 * The one Active Academic Period for this browser session. Choosing a term on any screen
 * records it here, and every screen that offers a term starts from it, so Dashboard,
 * Schedule Generation, Saved Drafts, Published Timetables, Conflicts, Academic Setup, Rooms
 * and Reports agree. It is a convenience, never an authorization: each screen still loads
 * only the terms the server lists for the signed-in role and falls back if this one is absent.
 */
const KEY = 'classsync.active-period';
const listeners = new Set<() => void>();
let memory = '';

export function getActivePeriod(): string {
  try {
    return sessionStorage.getItem(KEY) ?? '';
  } catch {
    return memory;
  }
}

export function setActivePeriod(id: string) {
  const next = id.trim();
  if (!next || next === getActivePeriod()) return;
  memory = next;
  try {
    sessionStorage.setItem(KEY, next);
  } catch {
    // Storage can be blocked; the choice then lasts for this page view.
  }
  listeners.forEach((notify) => notify());
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

/** The active period, re-rendering when any screen changes it. */
export function useActivePeriod() {
  return useSyncExternalStore(subscribe, getActivePeriod, () => '');
}

/** `preferred` when it is offered, else the active period when offered, else `fallback`. */
export function pickPeriod(offered: string[], preferred = '', fallback = ''): string {
  const active = getActivePeriod();
  return [preferred, active].find((id) => id && offered.includes(id)) ?? fallback;
}
