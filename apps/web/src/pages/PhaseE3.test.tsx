import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CalendarOccurrence } from '../lib/calendar-model';

const fixture = vi.hoisted(() => ({
  workspace: {} as Record<string, unknown>,
  request: vi.fn(),
  exportSchedule: vi.fn(() => 1),
}));
vi.mock('../config/runtime-config', async () => {
  const { capabilitiesFor } = await import('../config/app-mode');
  return { appMode: 'institutional', capabilities: capabilitiesFor('institutional') };
});
vi.mock('../lib/scheduling-api', () => ({ schedulingSandboxEnabled: false }));
vi.mock('../lib/use-schedule-workspace', () => ({ useScheduleWorkspace: () => fixture.workspace }));
vi.mock('../lib/use-published-room-directory', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/use-published-room-directory')>()),
  usePublishedRoomDirectory: () => ({
    rooms: [
      { id: 'a', name: 'Lab 3', building: 'North', equipment: [], classes: [] },
      { id: 'b', name: 'Room 204', building: 'South', equipment: [], classes: [] },
    ],
    loading: false,
    error: '',
    available: true,
    retry: vi.fn(),
  }),
}));
vi.mock('../lib/institutional-api', () => ({ institutionalRequest: fixture.request }));
vi.mock('../lib/calendar-ics', () => ({ exportSchedule: fixture.exportSchedule }));

import { RoleScheduleWorkspace } from './RoleScheduleWorkspace';
import { StudentHome } from './StudentHome';
import { StudentSchedule } from './StudentSchedule';
import { ConnectedRoomsPage } from './ConnectedRoomsPage';

const occurrence: CalendarOccurrence = {
  id: 'class-1',
  assignment_id: 'a',
  offering_id: 'o',
  date: '2026-10-30',
  starts_at: '2026-10-30T13:00:00+08:00',
  ends_at: '2026-10-30T14:30:00+08:00',
  changed: false,
  subject: { id: 's', code: 'CS101', name: 'Software Engineering' },
  section: { id: 'x', name: 'Section A' },
  teacher: { id: 't', name: 'Synthetic instructor' },
  room: { id: 'r', name: 'Room A', building: 'North', floor: '2' },
};

/** Answers only the media queries named, as a device of that kind would. */
function device(...matching: string[]) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: matching.includes(query) })),
  );
}
const phone = () => device('(max-width: 767px)');

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-10-30T09:00:00+08:00'));
  fixture.workspace = {
    context: { mode: 'published', period: 'term-1', identity: '', view: 'week' },
    data: {
      version: 'v1',
      status: 'published',
      sections: [],
      teachers: [{ id: 't', name: 'Synthetic instructor' }],
      calendar: { academic_year: '2026-2027', semester: 'first' },
    },
    date: '2026-10-30',
    records: [occurrence],
    periods: [{ id: 'term-1', title: 'Synthetic term' }],
    drafts: [],
    loading: false,
    error: '',
    errorStatus: 0,
    notice: '',
    connected: true,
    retry: vi.fn(),
    change: vi.fn(),
  };
});
afterEach(() => vi.unstubAllGlobals());

const show = (page: React.ReactElement, path = '/') =>
  render(<MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>);
const solid = (card: HTMLElement) =>
  [...card.querySelectorAll('.button')].filter(
    (item) => !item.classList.contains('button--secondary'),
  );

describe('Up Next hero', () => {
  it('gives a Teacher one solid action and prefilled follow-ups', () => {
    show(<RoleScheduleWorkspace role="teacher" dashboard />);
    const card = screen.getByRole('article', { name: 'Next teaching assignment' });
    expect(card).toHaveTextContent('1:00 PM–2:30 PM');
    expect(card).toHaveTextContent('Room A');
    expect(card).toHaveTextContent('Section A');
    expect(solid(card).map((item) => item.textContent)).toEqual(['Request room change']);
    expect(within(card).getByRole('link', { name: 'Report room issue' })).toHaveAttribute(
      'href',
      '/teacher/report-issue?period=term-1&date=2026-10-30&occurrence=class-1',
    );
  });

  it('offers no prefilled follow-ups outside the published university timetable', () => {
    fixture.workspace.context = { mode: 'review', period: 'term-1', identity: '' };
    show(<RoleScheduleWorkspace role="teacher" dashboard />);
    expect(screen.queryByRole('link', { name: 'Request room change' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Report room issue' })).not.toBeInTheDocument();
  });

  it('puts Find room and Export .ics on the Student card', async () => {
    show(<StudentHome />);
    const card = screen.getByRole('article', { name: 'Next class' });
    expect(solid(card).map((item) => item.textContent)).toEqual(['Find room']);
    fireEvent.click(within(card).getByRole('button', { name: 'Export .ics (day)' }));
    await waitFor(() => expect(fixture.exportSchedule).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(within(card).getByRole('button', { name: 'Export .ics (week)' })).toBeInTheDocument();
  });

  it('keeps export available when no class is upcoming', () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-30T09:00:00+08:00'));
    show(<StudentHome />);
    const card = screen.getByRole('article', { name: 'Next class' });
    expect(card).toHaveTextContent("You're all caught up.");
    expect(within(card).queryByRole('link', { name: 'Find room' })).not.toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Export .ics (day)' })).toBeInTheDocument();
  });
});

describe('week matrix and agenda', () => {
  const agendaPressed = () =>
    expect(screen.getByRole('button', { name: 'Agenda list' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

  it('opens the Teacher schedule on the agenda at phone width, with export', async () => {
    phone();
    show(<RoleScheduleWorkspace role="teacher" />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    agendaPressed();
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Export .ics (week)' }));
    await waitFor(() =>
      expect(fixture.exportSchedule).toHaveBeenCalledWith(
        [occurrence],
        'teacher',
        'week',
        '2026-10-30',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Week grid' }));
    expect(screen.getByRole('grid', { name: 'Teaching week timetable' })).toBeInTheDocument();
  });

  it('shows a desktop Teacher the matrix without Administrator filters', () => {
    show(<RoleScheduleWorkspace role="teacher" />);
    expect(screen.getByRole('grid', { name: 'Teaching week timetable' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Program')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /institute/i })).not.toBeInTheDocument();
  });

  it('keeps Student Home on Today, then shows the week as an agenda on a phone', () => {
    phone();
    show(<StudentHome />);
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    agendaPressed();
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Week grid' }));
    const grid = screen.getByRole('grid', { name: 'Your week timetable' });
    expect(within(grid).getByRole('rowheader')).toHaveTextContent('1:00 PM');
  });

  it('uses the same matrix on desktop and agenda on phones in My Schedule', () => {
    const view = show(<StudentSchedule />, '/student/schedule?date=2026-10-30');
    expect(screen.getByRole('grid', { name: 'Weekly schedule' })).toBeInTheDocument();
    view.unmount();
    phone();
    show(<StudentSchedule />, '/student/schedule?date=2026-10-30');
    agendaPressed();
  });

  it('hides the duplicate day list from phones in week view only', () => {
    const css = readFileSync(resolve(__dirname, 'student-schedule.css'), 'utf8');
    expect(css).toMatch(
      /max-width: 767px\)[\s\S]*\.student-schedule\.is-week > :is\(\.student-week-strip, \.student-calendar-agenda\)/,
    );
  });
});

describe('room discovery', () => {
  it('filters the directory and the slot results with one set of building chips', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-10-30T09:10:00+08:00'));
    fixture.request.mockResolvedValue({
      restrictions_checked: true,
      rooms: [
        { id: 'a', name: 'Lab 3', building: 'North', floor: null, occupancy: 'free' },
        { id: 'b', name: 'Room 204', building: 'South', floor: null, occupancy: 'occupied' },
        { id: 'c', name: 'AVR', building: 'South', floor: null, occupancy: 'restricted' },
      ],
    });
    show(<ConnectedRoomsPage role="teacher" />);
    expect(await screen.findByRole('combobox', { name: 'Building' })).toBeInTheDocument();
    expect(screen.getAllByRole('combobox', { name: 'Building' })).toHaveLength(1);
    // "Free right now" runs on its own: the rooms come back marked.
    expect(await screen.findByText('Available')).toBeInTheDocument();
    expect(screen.getByText('Occupied')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Request Lab 3 for a class' })).toHaveAttribute(
      'href',
      expect.stringContaining('room=a'),
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Building' }), { target: { value: 'South' } });
    expect(screen.queryByRole('heading', { name: 'Lab 3' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Room 204' })).toBeInTheDocument();
    expect(screen.queryByText('Available')).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe('Student stylesheets', () => {
  it.each([
    '../claude-student.css',
    'student-home.css',
    'student-schedule.css',
    'student-rooms.css',
    'registration-scanner.css',
    'teacher-workspace.css',
    'account-profile.css',
    '../components/scheduling/up-next-hero.css',
    '../components/scheduling/alerts-feed.css',
    '../components/rooms/rooms.css',
  ])('%s uses tokens with no literal colours or overrides', (path) => {
    const css = readFileSync(resolve(__dirname, path), 'utf8');
    expect(css).not.toContain('!important');
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i);
  });

  it('keeps Student styles out of the entry', () => {
    expect(readFileSync(resolve(__dirname, '../main.tsx'), 'utf8')).not.toContain('student');
  });
});
