import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CalendarOccurrence } from '../../lib/calendar-model';
import { ReminderAlertsToggle, ReminderBanner, UpcomingRemindersCard } from './ClassReminders';

const workspace = vi.hoisted(() => ({ records: [] as unknown[] }));
vi.mock('../../lib/use-schedule-workspace', () => ({
  useScheduleWorkspace: () => ({
    records: workspace.records,
    data: { status: 'published', version: 'v1' },
    loading: false,
    error: '',
    context: { mode: 'published', period: 'p1' },
  }),
}));
vi.mock('./ClassSessionDetails', () => ({
  ClassSessionDetails: ({ session }: { session: { subject: { name: string } } }) => (
    <div role="dialog" aria-label={session.subject.name} />
  ),
}));

const NOW = Date.parse('2026-03-02T08:00:00+08:00');
const item = (id: string, start: string, end: string): CalendarOccurrence => ({
  id,
  assignment_id: id,
  offering_id: id,
  date: start.slice(0, 10),
  starts_at: start,
  ends_at: end,
  changed: false,
  subject: { id, code: 'HCI', name: 'Human Computer Interaction' },
  section: { id: 's', name: 'BSIT 3A' },
  teacher: { id: 't', name: 'Prof. Reyes' },
  room: { id: 'r', name: 'PRRC 308', building: 'PRRC', floor: 'Floor 3' },
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(NOW);
  sessionStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('shows a quiet banner when a class starts within 30 minutes', () => {
  workspace.records = [item('a', '2026-03-02T08:18:00+08:00', '2026-03-02T09:00:00+08:00')];
  render(<ReminderBanner role="student" />);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Next class in 18 min · Human Computer Interaction · PRRC 308',
  );
});

it('shows no banner when the next class is further away', () => {
  workspace.records = [item('a', '2026-03-02T13:00:00+08:00', '2026-03-02T14:00:00+08:00')];
  render(<ReminderBanner role="student" />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('lists upcoming classes and opens the class detail on click', () => {
  workspace.records = [item('a', '2026-03-03T07:00:00+08:00', '2026-03-03T08:00:00+08:00')];
  render(
    <MemoryRouter>
      <UpcomingRemindersCard role="teacher" />
    </MemoryRouter>,
  );
  expect(screen.getByText('Tomorrow · 7:00 AM')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Human Computer Interaction/ }));
  expect(screen.getByRole('dialog', { name: 'Human Computer Interaction' })).toBeInTheDocument();
});

it('shows an icon empty state when nothing is left', () => {
  workspace.records = [];
  render(
    <MemoryRouter>
      <UpcomingRemindersCard role="student" />
    </MemoryRouter>,
  );
  expect(screen.getByText('Nothing left today or tomorrow')).toBeInTheDocument();
});

it('explains calmly when browser alerts are unsupported or blocked', () => {
  workspace.records = [];
  vi.stubGlobal('Notification', undefined);
  const { unmount } = render(<ReminderAlertsToggle role="student" />);
  expect(screen.getByRole('switch')).toBeDisabled();
  expect(screen.getByText(/does not support alerts/)).toBeInTheDocument();
  unmount();
  vi.stubGlobal('Notification', { permission: 'denied' });
  render(<ReminderAlertsToggle role="student" />);
  expect(screen.getByRole('switch')).toBeDisabled();
  expect(screen.getByText(/blocked for this site/)).toBeInTheDocument();
});

it('turns Teacher reminders on and off with an accessible pill switch', async () => {
  workspace.records = [];
  vi.stubGlobal('Notification', { permission: 'granted', requestPermission: vi.fn() });
  render(<ReminderAlertsToggle role="teacher" />);
  const toggle = screen.getByRole('switch', { name: 'Class reminder alerts (15 min before)' });
  expect(toggle.tagName).toBe('BUTTON');
  expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(screen.getByText('In-browser alert while ClassSync is open.')).toBeInTheDocument();
  fireEvent.click(toggle);
  await vi.waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-checked', 'false');
});

it('shows a countdown pill and a clean room badge on Teacher upcoming classes', () => {
  workspace.records = [item('a', '2026-03-02T08:20:00+08:00', '2026-03-02T09:00:00+08:00')];
  render(
    <MemoryRouter>
      <UpcomingRemindersCard role="teacher" />
    </MemoryRouter>,
  );
  expect(screen.getByText('In 20 min')).toBeInTheDocument();
  expect(screen.getByText('PRRC 308 · Floor 3')).toBeInTheDocument();
});
