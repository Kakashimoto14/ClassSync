/** G3 follow-up: one AI primary, readable report tables and the live room status strip. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import scenario from '../../../../services/scheduling/scenarios/synthetic-week.json';
import { listAcademicPeriods } from '../lib/academic-api';
import * as operations from '../lib/admin-operations-api';
import * as scheduling from '../lib/scheduling-api';
import { readTimetableCalendar } from '../lib/use-schedule-workspace';
import { ConflictCenterPage } from './ConflictCenterPage';
import { ReportsPage } from './ReportsPage';

vi.mock('../lib/academic-api', () => ({ listAcademicPeriods: vi.fn() }));
vi.mock('../lib/admin-operations-api', () => ({
  loadSchedulingReport: vi.fn(),
  listRestrictions: vi.fn(),
}));
vi.mock('../lib/scheduling-api', () => ({
  schedulingSandboxEnabled: true,
  listSchedulingDrafts: vi.fn(),
  loadSchedulingDraft: vi.fn(),
  requestDraftAdvice: vi.fn(),
  saveDraftRevision: vi.fn(),
  validateWeeklySchedule: vi.fn(),
}));
vi.mock('../lib/use-schedule-workspace', async (original) => ({
  ...(await original<typeof import('../lib/use-schedule-workspace')>()),
  readTimetableCalendar: vi.fn(),
}));

const room = (id: string, room_type = 'lecture_classroom') => ({
  id,
  name: `Room ${id}`,
  building: 'Hall',
  room_type,
  operating_minutes: 600,
  restricted_minutes: 0,
  available_minutes: 600,
  booked_minutes: 0,
  utilization: 0,
});
const types = [
  'athletic_space',
  'computer_lab',
  'lecture_classroom',
  'science_lab',
  'special_activity',
];
const report = {
  period: { id: 'period', title: 'Term', revision: 4, archived_at: null },
  published: { version: 'v1', revision: 1, created_at: '2026-08-01T00:00:00Z' },
  timezone: 'Asia/Manila',
  basis: { effective_start: '2026-08-01', effective_end: '2026-12-31', instructional_dates: 100 },
  rooms: [room('a'), room('b', 'computer_lab'), room('c'), room('d')],
  buildings: [],
  room_types: types.map((name) => ({
    name,
    rooms: 1,
    available_minutes: 600,
    restricted_minutes: 0,
    booked_minutes: 60,
    utilization: 10,
  })),
  faculty: [],
  programs: [],
  institutes: [],
  sections: [
    {
      id: 's',
      label: 'BSIT 1A',
      program: 'BSIT',
      active_days: 3,
      sessions: 6,
      one_class_days: 0,
      max_sessions_per_day: 2,
      longest_span_minutes: 420,
      idle_minutes: 90,
    },
  ],
};
const at = (time: string) => `2026-09-14T${time}:00+08:00`;
const meeting = (roomId: string, start: string, end: string) => ({
  starts_at: at(start),
  ends_at: at(end),
  room: { id: roomId },
});
const restriction = (room_id: string, status = 'active') => ({
  room_id,
  status,
  starts_at: at('07:00'),
  ends_at: at('12:00'),
});

beforeEach(() => {
  vi.resetAllMocks();
  // Only the clock is faked, so waiting for the screen still works.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(at('09:00')));
  vi.mocked(listAcademicPeriods).mockResolvedValue({
    periods: [{ id: 'period', title: 'Term' }],
  } as never);
  vi.mocked(operations.loadSchedulingReport).mockResolvedValue(report as never);
  vi.mocked(operations.listRestrictions).mockResolvedValue({
    restrictions: [restriction('b'), restriction('c', 'cancelled')],
  } as never);
  vi.mocked(readTimetableCalendar).mockResolvedValue({
    status: 'published',
    occurrences: [
      meeting('a', '08:00', '10:00'),
      // A restriction outranks this class; the 13:00 one has not started.
      meeting('b', '08:00', '10:00'),
      meeting('c', '13:00', '15:00'),
    ],
  } as never);
});
afterEach(() => vi.useRealTimers());

const page = (utilization: boolean) =>
  render(
    <MemoryRouter>
      <ReportsPage utilization={utilization} />
    </MemoryRouter>,
  );
const strip = () =>
  screen.findByRole('region', { name: 'Live Campus Room Monitoring (Asia/Manila)' });

describe('Reports and Live now share one page', () => {
  it('shows Live now as a tab of Reports, starting on the old Room Utilization address', async () => {
    page(false);
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Reports', 'Live now']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('region', { name: 'Live Campus Room Monitoring (Asia/Manila)' })).not.toBeInTheDocument();
    fireEvent.click(tabs[1]);
    expect(await strip()).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Live now' })).toHaveAttribute('aria-selected', 'true');
  });

  it('opens on Live now when reached through the Room Utilization address', async () => {
    page(true);
    expect(await strip()).toBeInTheDocument();
    expect(await screen.findByRole('tab', { name: 'Live now' })).toHaveAttribute('aria-selected', 'true');
  });

  it('writes large figures with thousands separators', async () => {
    vi.mocked(operations.loadSchedulingReport).mockResolvedValue({
      ...report,
      rooms: Array.from({ length: 1234 }, (_, index) => ({ ...(report.rooms as Record<string, unknown>[])[0], id: `r${index}`, name: `R${index}`, booked_minutes: 60 })),
    } as never);
    page(false);
    expect(await screen.findByText('1,234')).toBeInTheDocument();
  });
});

describe('live room status on Room Utilization', () => {
  it('counts each schedulable room once for the current Manila moment', async () => {
    page(true);
    const region = await strip();
    const count = async (label: string) =>
      (await within(region).findByText(label)).nextElementSibling;

    expect(await count('Occupied')).toHaveTextContent('1');
    expect(await count('Available')).toHaveTextContent('2');
    expect(await count('Restricted')).toHaveTextContent('1');
    expect(region).toHaveTextContent('As of Mon 9:00 AM');
    expect(region).toHaveTextContent('no room is physically sensed');
    expect(readTimetableCalendar).toHaveBeenCalledWith(
      'administrator',
      'period',
      expect.stringContaining('start=2026-09-14&end=2026-09-14'),
      expect.anything(),
    );
  });

  it.each([
    ['without a publication', { published: null }, 'once this period’s timetable is published'],
    [
      'outside the term',
      {
        basis: { effective_start: '2027-01-01', effective_end: '2027-05-01', instructional_dates: 1 },
      },
      'outside this period’s term dates',
    ],
  ])('shows no counts %s', async (_name, change, message) => {
    vi.mocked(operations.loadSchedulingReport).mockResolvedValue({
      ...report,
      ...change,
    } as never);
    page(true);
    const region = await strip();

    expect(region).toHaveTextContent(message);
    expect(within(region).queryByText('Available')).not.toBeInTheDocument();
    expect(readTimetableCalendar).not.toHaveBeenCalled();
  });

  it('never shows rooms as available when restrictions could not be read', async () => {
    vi.mocked(operations.listRestrictions).mockRejectedValue(new Error('Restrictions are down'));
    page(true);
    const region = await strip();

    expect(await within(region).findByRole('alert')).toHaveTextContent('Restrictions are down');
    expect(within(region).queryByText('Available')).not.toBeInTheDocument();
  });

  it('is not part of Reports', async () => {
    page(false);
    await screen.findByRole('heading', { name: 'Room utilization' });

    expect(
      screen.queryByRole('region', { name: /Live Campus Room Monitoring/ }),
    ).not.toBeInTheDocument();
    expect(readTimetableCalendar).not.toHaveBeenCalled();
  });
});

describe('report tables', () => {
  it('names room types in words', async () => {
    page(false);
    const table = await screen.findByRole('table', { name: 'Utilization by room type' });

    for (const label of [
      'Athletic Space',
      'Computer Lab',
      'Lecture Classroom',
      'Science Lab',
      'Special Activity',
    ])
      expect(within(table).getByText(label)).toBeInTheDocument();
    expect(table.textContent).not.toMatch(/[a-z]_[a-z]/);
    expect(screen.getByRole('table', { name: 'Room utilization' })).toHaveTextContent(
      'Computer Lab',
    );
  });

  it('keeps the wide Section daily shape table inside its own scroll region', async () => {
    page(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Programs and sections' }));
    const table = await screen.findByRole('table', { name: 'Section daily shape' });

    expect(table).toHaveClass('table--dense');
    expect(screen.getByRole('region', { name: 'Section daily shape table' })).toContainElement(table);
    const css = readFileSync(resolve(__dirname, 'admin-operations.css'), 'utf8').replace(/\r/g, '');
    expect(css).toMatch(/\.table--dense th \{\s*white-space: normal;/);
  });
});

it('leaves the check as the Conflict Center’s only solid button', async () => {
  const summary = { id: 'draft-1', title: 'Draft' };
  vi.mocked(scheduling.listSchedulingDrafts).mockResolvedValue({ drafts: [summary] } as never);
  vi.mocked(scheduling.loadSchedulingDraft).mockResolvedValue({
    ...summary,
    input_snapshot: scenario,
    generation_result: { assignments: [], coverage: [], solver_status: 'feasible' },
  } as never);
  render(
    <MemoryRouter>
      <ConflictCenterPage />
    </MemoryRouter>,
  );
  const check = await screen.findByRole('button', { name: /Check (for conflicts|again)/ });

  expect(screen.getByRole('button', { name: 'Reload draft' })).toHaveClass('button--secondary');
  expect(check).toHaveClass('button--primary');
  expect(document.querySelectorAll('.button--primary')).toHaveLength(1);
  // The commands share one row and go straight to the draft's Gemini Insights tab.
  const controls = document.querySelector('.conflict-controls')!;
  expect(controls).toContainElement(check);
  expect(await within(controls as HTMLElement).findByRole('link', { name: 'Gemini Insights' })).toHaveAttribute(
    'href',
    '/admin/schedule-manager/drafts/draft-1?source=academic&tab=insights',
  );
});
