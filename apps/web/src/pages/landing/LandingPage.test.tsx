import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BENTO_MS } from './FeatureBento';
import { LandingPage } from './LandingPage';
import { ANALYSIS_MS } from './RolePreview';
import { ROTATE_MS } from './RotatingHeadline';

function reducedMotion(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: matches && query.includes('reduced-motion'),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

function show() {
  const view = render(
    <MemoryRouter>
      <LandingPage />
    </MemoryRouter>,
  );
  return { ...view, page: view.container.querySelector('.lp')! };
}

const tabPanel = () => within(screen.getByRole('tabpanel'));

beforeEach(() => {
  localStorage.clear();
  reducedMotion(false);
});
afterEach(() => vi.useRealTimers());

it('offers sign-in and student registration in one step, with three section links', () => {
  show();
  expect(
    screen.getByRole('heading', {
      level: 1,
      name: 'Zero schedule clashes, double-booked rooms, double-booked teachers or overlapping sections. Clearer campus days.',
    }),
  ).toBeInTheDocument();
  for (const name of ['Sign in', 'Open Workspace →', 'Sign in to ClassSync →', 'Open your workspace →'])
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/auth/login');
  expect(screen.getByRole('link', { name: 'Create your account' })).toHaveAttribute(
    'href',
    '/auth/signup',
  );
  const links = within(screen.getByRole('navigation', { name: 'Page sections' })).getAllByRole('link');
  expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
    ['Overview', '#overview'],
    ['Roles', '#roles'],
    ['How it works', '#how-it-works'],
  ]);
  expect(screen.getByText('Interactive preview — no sign-in required')).toBeInTheDocument();
  expect(document.querySelectorAll('.lp-faq details')).toHaveLength(4);
});

it('resolves the sample conflict, can reset it, and makes no request', () => {
  vi.useFakeTimers();
  const fetcher = vi.spyOn(globalThis, 'fetch');
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Resolve with AI Advisor' }));
  expect(tabPanel().getByRole('status')).toHaveTextContent('Analyzing room capacities…');
  expect(screen.getByRole('button', { name: 'Analyzing…' })).toHaveAttribute('aria-disabled', 'true');
  act(() => vi.advanceTimersByTime(ANALYSIS_MS));
  expect(tabPanel().getByRole('status')).toHaveTextContent('Reassigned to MB-204 • 0 conflicts');
  fireEvent.click(screen.getByRole('button', { name: 'Reset sample' }));
  expect(tabPanel().getByText('1 conflict')).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
  fetcher.mockRestore();
});

it('switches role previews by click and arrow keys and keeps each sample as it was left', () => {
  show();
  const teacher = screen.getByRole('tab', { name: 'Teacher' });
  fireEvent.click(teacher);
  fireEvent.click(tabPanel().getByRole('button', { name: 'Submit Room Change Request' }));
  expect(tabPanel().getByRole('status')).toHaveTextContent('Sample request submitted');

  fireEvent.keyDown(teacher, { key: 'ArrowRight' });
  const student = screen.getByRole('tab', { name: 'Student' });
  expect(student).toHaveAttribute('aria-selected', 'true');
  expect(student).toHaveFocus();
  expect(tabPanel().getByRole('status')).toHaveTextContent('3 of 4 rooms available');
  fireEvent.click(tabPanel().getByRole('button', { name: 'Science' }));
  expect(tabPanel().getByRole('status')).toHaveTextContent('1 of 2 rooms available');

  fireEvent.keyDown(student, { key: 'ArrowLeft' });
  fireEvent.click(tabPanel().getByRole('button', { name: 'Undo sample request' }));
  expect(tabPanel().getByRole('status')).toHaveTextContent('Need a different room');
});

it('pauses motion, remembers the choice, and can resume', () => {
  const { page, unmount } = show();
  const toggle = screen.getByRole('button', { name: 'Pause motion' });
  expect(page).toHaveAttribute('data-motion', 'running');
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(page).toHaveAttribute('data-motion', 'paused');
  unmount();

  const again = show();
  expect(again.page).toHaveAttribute('data-motion', 'paused');
  fireEvent.click(screen.getByRole('button', { name: 'Pause motion' }));
  expect(again.page).toHaveAttribute('data-motion', 'running');
});

it('honours the reduced-motion setting without offering a toggle that does nothing', () => {
  reducedMotion(true);
  const { page } = show();
  expect(page).toHaveAttribute('data-motion', 'paused');
  expect(screen.queryByRole('button', { name: 'Pause motion' })).not.toBeInTheDocument();
  expect(screen.getByText('Motion off · system setting')).toBeInTheDocument();
});

it('describes the installed app truthfully: schedules are not available offline', () => {
  const { page } = show();
  expect(page).toHaveTextContent('Schedules need a connection and are not stored on the device.');
  fireEvent.click(screen.getByRole('button', { name: 'Simulate going offline' }));
  expect(page).toHaveTextContent('A clear “You are offline” page asks you to reconnect.');
  expect(page).not.toHaveTextContent(/offline ready|cached schedule/i);
});

const word = () => [...document.querySelectorAll('.lp-rotator__word')].at(-1)?.textContent;

it('rotates the problem in the headline, and holds it while motion is paused', () => {
  vi.useFakeTimers();
  show();
  expect(word()).toBe('schedule clashes.');
  expect(document.querySelector('.lp-rotator')).toHaveAttribute('aria-live', 'off');
  act(() => vi.advanceTimersByTime(ROTATE_MS));
  expect(word()).toBe('double-booked rooms.');
  fireEvent.click(screen.getByRole('button', { name: 'Pause motion' }));
  act(() => vi.advanceTimersByTime(ROTATE_MS * 3));
  expect(word()).toBe('double-booked rooms.');
});

it('keeps the first headline phrase and the settled card for reduced motion', () => {
  vi.useFakeTimers();
  reducedMotion(true);
  const { page } = show();
  act(() => vi.advanceTimersByTime(ROTATE_MS * 3));
  expect(word()).toBe('schedule clashes.');
  expect(page).toHaveTextContent('Each class has its own room');
});

it('shows the clash card moving only while motion runs', () => {
  vi.useFakeTimers();
  const { page } = show();
  expect(page).toHaveTextContent('Same room, same time');
  act(() => vi.advanceTimersByTime(BENTO_MS));
  expect(page).toHaveTextContent('Each class has its own room');
  expect(page.querySelectorAll('.lp-matrix__cell .lp-chipclass')).toHaveLength(3);
});

it('never leaves the three steps transparent, even before a scroll observer reports them', () => {
  // An observer that never fires: the worst case for a fast scroll or a full-page capture.
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  try {
    show();
    const steps = [...document.querySelectorAll<HTMLElement>('.lp-steps li')];
    expect(steps).toHaveLength(3);
    for (const step of steps) expect(step.style.opacity).not.toBe('0');
    expect(document.querySelector('.lp-journey__track')).toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
});
