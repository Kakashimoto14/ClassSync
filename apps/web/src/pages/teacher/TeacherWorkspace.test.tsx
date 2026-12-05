import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarOccurrence } from '../../lib/calendar-model';

const fixture = vi.hoisted(() => ({ workspace: {} as Record<string, unknown>, request: vi.fn() }));
vi.mock('../../config/runtime-config', async () => {
  const { capabilitiesFor } = await import('../../config/app-mode');
  return { appMode: 'institutional', capabilities: capabilitiesFor('institutional') };
});
vi.mock('../../lib/scheduling-api', () => ({ schedulingSandboxEnabled: false }));
vi.mock('../../lib/use-schedule-workspace', () => ({ useScheduleWorkspace: () => fixture.workspace }));
vi.mock('../../lib/institutional-api', () => ({ institutionalRequest: fixture.request }));
vi.mock('../../lib/use-published-room-directory', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/use-published-room-directory')>()),
  usePublishedRoomDirectory: () => ({
    rooms: [{ id: 'a', name: 'PRRC 304', building: 'PRRC', floor: 'Floor 3', room_type: 'lecture_classroom', capacity: 40, equipment: ['Projector'], location: null }],
    loading: false,
    error: '',
    available: true,
    retry: vi.fn(),
  }),
}));

import { TeacherHome } from './TeacherHome';
import { TeacherSchedule } from './TeacherSchedule';
import { TeacherRoomsPage } from './TeacherRoomsPage';
import { TeacherIssueReportPage } from '../TeacherIssueReportPage';
import { mobileNavigationForRole, navigationForRole } from '../../routes/route-config';

const item = (
  id: string,
  date: string,
  from: string,
  to: string,
  code: string,
  section: string,
  room = 'PRRC 304',
): CalendarOccurrence => ({
  id,
  assignment_id: id,
  offering_id: id,
  date,
  starts_at: `${date}T${from}:00+08:00`,
  ends_at: `${date}T${to}:00+08:00`,
  changed: false,
  subject: { id: code, code, name: code === 'ITINFOM' ? 'Information Management' : 'Gender and Society' },
  section: { id: section, name: section },
  teacher: { id: 't', name: 'Prof. Reyes' },
  room: { id: room, name: room, building: 'PRRC', floor: 'Floor 3' },
});
const records = [
  item('a', '2026-12-07', '07:00', '10:00', 'ITINFOM', 'BSIT 3A'),
  item('b', '2026-12-07', '13:00', '14:30', 'GENSOC', 'BSIT 1B', 'PRRC 302'),
  item('c', '2026-12-09', '07:00', '10:00', 'ITINFOM', 'BSIT 3B'),
];
const workspace = (over: Record<string, unknown> = {}) => ({
  context: { mode: 'published', period: 'term-1', identity: '', view: 'week' },
  data: { version: 'v1', status: 'published', sections: [], teachers: [{ id: 't', name: 'Prof. Reyes' }], calendar: { academic_year: '2026-2027', semester: 'first' }, occurrences: records },
  date: '2026-12-07',
  records,
  periods: [{ id: 'term-1', title: 'AY 2026-2027 — Draft' }],
  drafts: [],
  loading: false,
  error: '',
  errorStatus: 0,
  status: 'ready',
  notice: '',
  connected: true,
  retry: vi.fn(),
  change: vi.fn(),
  ...over,
});
const show = (page: React.ReactElement, path = '/') =>
  render(<MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>);
const clockAt = (iso: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.parse(iso));
};

beforeEach(() => {
  vi.clearAllMocks();
  fixture.workspace = workspace();
  fixture.request.mockImplementation(async (path: string) =>
    path.includes('issues')
      ? { issues: [{ id: 'i1', room_id: 'cdm-prrc-103', category: 'equipment', description: 'x', status: 'open', created_at: '2026-12-01T08:00:00+08:00', updated_at: '2026-12-01T08:00:00+08:00', resolution_note: null }] }
      : {
          requests: [
            {
              id: 'r1', status: 'pending', reason: 'Lab needed', decision_note: null, period_id: 'term-1',
              updated_at: '2026-12-02 08:00:00+08:00',
              context: { class: records[0], proposed_room: { id: 'x', name: 'PRRC 308' } },
            },
          ],
        },
  );
});
afterEach(() => vi.useRealTimers());

describe('Teacher dashboard', () => {
  it('opens with the three KPIs and a teaching spotlight with a clean room badge', async () => {
    clockAt('2026-12-07T08:00:00+08:00');
    show(<TeacherHome />);
    const kpis = within(screen.getByRole('list', { name: 'Your teaching summary' }));
    expect(kpis.getAllByRole('listitem')).toHaveLength(3);
    expect(kpis.getByText('Classes today').closest('li')).toHaveTextContent('2');
    expect(kpis.getByText('Weekly load').closest('li')).toHaveTextContent('7.5 hrs');
    expect(kpis.getByText('Weekly load').closest('li')).toHaveTextContent('3 sessions · 3 sections');
    expect(await kpis.findByText('1 request · 1 issue')).toBeInTheDocument();
    const spotlight = screen.getByRole('article');
    expect(spotlight).toHaveTextContent('In progress');
    expect(spotlight).toHaveTextContent('7:00 AM–10:00 AM');
    expect(spotlight).toHaveTextContent('ITINFOM');
    expect(spotlight).toHaveTextContent('BSIT 3A');
    expect(spotlight).toHaveTextContent('PRRC 304 · Floor 3');
    expect(spotlight).not.toHaveTextContent('PRRC 304 PRRC');
    // One solid Soft Rouge action; the rest are quiet.
    const solid = [...spotlight.querySelectorAll('.button')].filter((node) => !node.classList.contains('button--secondary'));
    expect(solid).toHaveLength(1);
    expect(solid[0]).toHaveTextContent('Request room change');
    expect(within(spotlight).getByRole('link', { name: 'Report issue' })).toBeInTheDocument();
    expect(within(spotlight).getByRole('link', { name: 'Room details' })).toBeInTheDocument();
    expect(within(spotlight).getByRole('link', { name: 'View schedule' })).toBeInTheDocument();
  });

  it('lists the teaching load by subject with export and print shortcuts', async () => {
    clockAt('2026-12-07T08:00:00+08:00');
    show(<TeacherHome />);
    const load = screen.getByRole('region', { name: 'My teaching load' });
    expect(load).toHaveTextContent('Information Management');
    expect(load).toHaveTextContent('BSIT 3A, 3B');
    expect(within(load).getByRole('button', { name: 'Export .ics (week)' })).toBeInTheDocument();
    expect(within(load).getByRole('button', { name: 'Print load' })).toBeInTheDocument();
  });

  it('shows an empty state and the next teaching day once classes are over', () => {
    clockAt('2026-12-07T16:00:00+08:00');
    show(<TeacherHome />);
    expect(screen.getByText('No more classes today')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Coming up next/ })).toHaveTextContent('Wed');
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });

  it('keeps today’s full timeline and highlights the ongoing class', () => {
    clockAt('2026-12-07T08:00:00+08:00');
    show(<TeacherHome />);
    const timeline = screen.getByRole('region', { name: /teaching timeline/i });
    const rows = within(timeline).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveAttribute('data-state', 'now');
    expect(rows[0]).toHaveTextContent('Now');
  });

  it('previews the next teaching day on a free day instead of an empty box', () => {
    clockAt('2026-12-08T09:00:00+08:00');
    fixture.workspace = workspace({ date: '2026-12-08' });
    show(<TeacherHome />);
    const timeline = screen.getByRole('region', { name: /Next teaching day/ });
    expect(within(timeline).getByRole('heading', { level: 2 })).toHaveTextContent('Wed');
    expect(within(timeline).getByText('No classes today')).toBeInTheDocument();
    expect(within(timeline).getByRole('button', { name: /Information Management/ })).toBeInTheDocument();
  });

  it('opens the class detail from the timeline', () => {
    clockAt('2026-12-07T08:00:00+08:00');
    show(<TeacherHome />);
    fireEvent.click(within(screen.getByRole('region', { name: /teaching timeline/i })).getByRole('button', { name: /Gender and Society/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('Teacher schedule', () => {
  it('summarises the load and keeps the toolbar to navigation, range and filters', () => {
    clockAt('2026-12-07T08:00:00+08:00');
    show(<TeacherSchedule />);
    expect(screen.getByRole('heading', { level: 1, name: 'My teaching schedule' })).toBeInTheDocument();
    expect(screen.getByText('7.5 hrs/wk · 3 sections')).toBeInTheDocument();
    expect(screen.getByText('Dec 7 – Dec 13')).toBeInTheDocument();
    for (const name of ['Day', 'Week', 'Month', 'Grid', 'Agenda', 'Today', 'Print load', 'Export .ics'])
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Section'), { target: { value: 'BSIT 3A' } });
    expect(screen.getByRole('button', { name: /Filters/ })).toHaveTextContent('1');
    expect(screen.getByRole('grid', { name: 'Teaching week timetable' })).toBeInTheDocument();
  });

  it('shows 12-hour times and opens the class detail with the two follow-ups', () => {
    clockAt('2026-12-07T08:00:00+08:00');
    show(<TeacherSchedule />);
    fireEvent.click(screen.getByRole('button', { name: 'Agenda' }));
    fireEvent.click(screen.getAllByRole('button', { name: /Information Management/ })[0]);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('link', { name: 'Request room change' })).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Report room issue' })).toBeInTheDocument();
    expect(dialog).toHaveTextContent('7:00 AM');
  });

  it('switches to a month calendar', () => {
    clockAt('2026-12-07T08:00:00+08:00');
    (fixture.workspace as { context: { view: string } }).context.view = 'month';
    show(<TeacherSchedule />);
    expect(screen.getByRole('group', { name: 'December 2026 calendar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Mon, Dec 7, 2 classes/ })).toBeInTheDocument();
  });
});

describe('Teacher rooms', () => {
  it('never shows the Draft stage in the period picker', () => {
    clockAt('2026-12-07T22:00:00+08:00');
    show(<TeacherRoomsPage />);
    expect(screen.queryByText(/Draft/)).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'AY 2026-2027' })).toBeInTheDocument();
  });

  it('offers quick presets, type chips, a compact summary and a custom slot on demand', async () => {
    clockAt('2026-12-07T22:00:00+08:00');
    fixture.request.mockResolvedValue({
      restrictions_checked: true,
      rooms: [{ id: 'a', name: 'PRRC 304', building: 'PRRC', floor: 'Floor 3', occupancy: 'free' }],
    });
    show(<TeacherRoomsPage />);
    for (const name of ['Free right now', 'Next 90 min', 'Tomorrow morning', 'All', 'Lecture', 'Computer Lab', 'Science Lab', 'Athletic'])
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    // After class hours the page checks tomorrow morning instead of showing blank counts.
    const summary = screen.getByRole('list', { name: 'Room summary' });
    expect(await within(summary).findByText(/available/)).toBeInTheDocument();
    expect(summary).toHaveTextContent('1 schedulable rooms');
    expect(summary).not.toHaveTextContent('—');
    expect(summary).not.toHaveTextContent('CdM inventory');
    expect(fixture.request).toHaveBeenCalledWith(
      expect.stringContaining('slot?date=2026-12-08&start=480&end=720'),
      expect.objectContaining({ role: 'teacher' }),
    );
    expect(screen.queryByRole('button', { name: 'Check availability' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Custom time' }));
    expect(screen.getByRole('button', { name: 'Check availability' })).toBeInTheDocument();
  });

  it('puts the building filter behind a Filters button with an active count', async () => {
    clockAt('2026-12-07T09:10:00+08:00');
    fixture.request.mockResolvedValue({ restrictions_checked: true, rooms: [] });
    show(<TeacherRoomsPage />, '/teacher/find-room?building=PRRC');
    const toggle = screen.getByRole('button', { name: /Filters/ });
    expect(toggle).toHaveTextContent('1');
    fireEvent.click(toggle);
    const sheet = screen.getByRole('dialog', { name: 'Room filters' });
    expect(within(sheet).getByLabelText('Building')).toHaveValue('PRRC');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Clear all' }));
    expect(within(sheet).getByLabelText('Building')).toHaveValue('');
  });

  it('marks rooms from a quick check and offers a prefilled request', async () => {
    clockAt('2026-12-07T09:10:00+08:00');
    fixture.request.mockResolvedValue({
      restrictions_checked: true,
      rooms: [{ id: 'a', name: 'PRRC 304', building: 'PRRC', floor: 'Floor 3', occupancy: 'free' }],
    });
    show(<TeacherRoomsPage />);
    expect(await screen.findByText('Available')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Request PRRC 304 for a class' })).toHaveAttribute('href', expect.stringContaining('room=a'));
    expect(fixture.request).toHaveBeenCalledWith(
      expect.stringContaining('timetables/rooms/term-1/slot?date=2026-12-07&start=540&end=570'),
      expect.objectContaining({ role: 'teacher' }),
    );
  });
});

describe('Report an issue', () => {
  it('uses icon category chips, quick templates and a calm info pill', async () => {
    fixture.workspace = workspace({ context: { period: 'term-1', mode: 'published' } });
    fixture.request.mockResolvedValue({ issues: [] });
    show(<TeacherIssueReportPage />);
    const group = screen.getByRole('radiogroup', { name: 'Issue type' });
    expect(within(group).getAllByRole('radio').map((node) => node.textContent)).toEqual([
      'Equipment', 'Electrical', 'Furniture', 'Cleanliness', 'Safety', 'Other',
    ]);
    fireEvent.click(within(group).getByRole('radio', { name: 'Safety' }));
    expect(within(group).getByRole('radio', { name: 'Safety' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Air conditioning issue' }));
    fireEvent.change(screen.getByLabelText('Describe the issue'), { target: { value: 'Also noisy.' } });
    expect(screen.getByLabelText('Describe the issue')).toHaveValue('Also noisy.');
    fireEvent.click(screen.getByRole('button', { name: 'Missing chairs / desks' }));
    expect(screen.getByLabelText('Describe the issue')).toHaveValue('Also noisy. Chairs or desks are missing from the room.');
    expect(within(group).getByRole('radio', { name: 'Furniture' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Sent to Campus Admin · Does not alter your published schedule')).toBeInTheDocument();
    expect(await screen.findByText('You have not reported any issues')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'New Report' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'My Reports (0)' })).toBeInTheDocument();
  });
});

describe('Teacher navigation', () => {
  it('shows five mobile tabs and no one-item accordion in the sidebar', () => {
    expect(mobileNavigationForRole('teacher').map((route) => route.mobileLabel)).toEqual([
      'Home', 'Schedule', 'Rooms', 'Requests', 'Alerts',
    ]);
    expect(navigationForRole('teacher').map((group) => [group.title, group.items.map((r) => r.navigationLabel)])).toEqual([
      ['Workspace', ['Dashboard', 'My Schedule', 'Rooms']],
      ['Operations', ['Change Requests', 'Report Issue']],
      ['Communication', ['Alerts & Reminders', 'Announcements']],
    ]);
  });
});
