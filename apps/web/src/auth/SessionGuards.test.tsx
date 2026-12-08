import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SessionGuards from './SessionGuards';
import { idleTimeoutMs, WARNING_MS } from './idle-timeout';
import { SIGN_OUT_SIGNAL } from '../lib/query-persist';

const fixture = vi.hoisted(() => ({
  signOut: vi.fn(),
  sync: vi.fn(() => Promise.resolve({ status: 'unchanged' })),
  role: 'teacher' as 'teacher' | 'student',
  uid: 'uid-1',
}));
vi.mock('./university-session-context', () => ({
  useUniversitySession: () => ({
    state: { status: 'authorized', membership: { uid: fixture.uid, role: fixture.role } },
    signOut: fixture.signOut,
  }),
}));
vi.mock('./account-profile-actions', () => ({ syncAccountEmail: fixture.sync }));

const TIMEOUT = idleTimeoutMs();
const storageEvent = (key: string, newValue: string) =>
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  });

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  localStorage.clear();
  fixture.signOut.mockClear();
  fixture.role = 'teacher';
});
afterEach(() => {
  vi.useRealTimers();
});

describe('idle timeout setting', () => {
  it('uses 5 to 240 minutes from the environment and falls back to 30', () => {
    expect(idleTimeoutMs('20')).toBe(20 * 60_000);
    expect(idleTimeoutMs('4')).toBe(30 * 60_000);
    expect(idleTimeoutMs('241')).toBe(30 * 60_000);
    expect(idleTimeoutMs('soon')).toBe(30 * 60_000);
    expect(idleTimeoutMs(undefined)).toBe(30 * 60_000);
  });
});

describe('SessionGuards', () => {
  it('warns two minutes before the timeout and stays signed in on request', async () => {
    render(<SessionGuards />);
    await act(() => vi.advanceTimersByTimeAsync(TIMEOUT - WARNING_MS - 2000));
    expect(screen.queryByRole('alertdialog')).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(3000));
    const dialog = screen.getByRole('alertdialog', { name: 'Still there?' });
    const stay = screen.getByRole('button', { name: 'Stay signed in' });
    expect(stay).toHaveFocus();
    expect(dialog.textContent).toMatch(/1:5\d/);

    // Moving the mouse is not an answer; only the button is.
    fireEvent.pointerDown(window);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(stay);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(Number(localStorage.getItem('classsync.idle.activity'))).toBe(Date.now());

    await act(() => vi.advanceTimersByTimeAsync(TIMEOUT - WARNING_MS - 2000));
    expect(fixture.signOut).not.toHaveBeenCalled();
  });

  it('activity before the warning resets the clock', async () => {
    render(<SessionGuards />);
    await act(() => vi.advanceTimersByTimeAsync(TIMEOUT - WARNING_MS - 5000));
    fireEvent.keyDown(window, { key: 'a' });
    await act(() => vi.advanceTimersByTimeAsync(TIMEOUT - WARNING_MS - 5000));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(fixture.signOut).not.toHaveBeenCalled();
  });

  it('Escape keeps the session', async () => {
    render(<SessionGuards />);
    await act(() => vi.advanceTimersByTimeAsync(TIMEOUT - WARNING_MS + 1000));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('signs out at the timeout, tells other tabs and leaves the sign-in reason', async () => {
    render(<SessionGuards />);
    await act(() => vi.advanceTimersByTimeAsync(TIMEOUT + 1000));
    expect(fixture.signOut).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('classsync.after-signout')).toBe('idle');
    expect(localStorage.getItem(SIGN_OUT_SIGNAL)).toMatch(/^idle:\d+$/);
  });

  it('"Sign out now" signs out without an inactivity reason', async () => {
    render(<SessionGuards />);
    await act(() => vi.advanceTimersByTimeAsync(TIMEOUT - WARNING_MS + 1000));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out now' }));
    expect(fixture.signOut).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('classsync.after-signout')).toBeNull();
  });

  it('another tab’s activity dismisses the warning', async () => {
    render(<SessionGuards />);
    await act(() => vi.advanceTimersByTimeAsync(TIMEOUT - WARNING_MS + 1000));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    storageEvent('classsync.idle.activity', String(Date.now()));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('another tab’s sign-out signs this tab out too', () => {
    render(<SessionGuards />);
    storageEvent(SIGN_OUT_SIGNAL, `idle:${Date.now()}`);
    expect(fixture.signOut).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('classsync.after-signout')).toBe('idle');

    storageEvent(SIGN_OUT_SIGNAL, `manual:${Date.now()}`);
    expect(fixture.signOut).toHaveBeenCalledTimes(1);
  });

  it('copies a Student’s verified email to the roster once per session', async () => {
    fixture.role = 'student';
    fixture.uid = 'uid-student';
    const first = render(<SessionGuards />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    first.unmount();
    render(<SessionGuards />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(fixture.sync).toHaveBeenCalledTimes(1);
    expect(fixture.sync).toHaveBeenCalledWith('uid-student');
  });
});
