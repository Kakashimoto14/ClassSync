import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StudentHome } from './StudentHome';
import { StudentSchedule } from './StudentSchedule';
import { RoleScheduleWorkspace } from './RoleScheduleWorkspace';
import { studentTimetableRequest } from '../lib/student-timetable-api';
import { institutionalRequest } from '../lib/institutional-api';

vi.mock('../config/runtime-config', async () => {
  const { capabilitiesFor } = await import('../config/app-mode');
  return { appMode: 'institutional', capabilities: capabilitiesFor('institutional') };
});
vi.mock('../lib/student-timetable-api', () => ({ studentTimetableRequest: vi.fn() }));
vi.mock('../lib/institutional-api', () => ({ institutionalRequest: vi.fn() }));
vi.mock('../lib/calendar-model', async (original) => ({
  ...(await original<typeof import('../lib/calendar-model')>()),
  manilaToday: () => '2026-11-02',
}));

const request = vi.mocked(studentTimetableRequest);
const occurrence = {
  id: 'class-1',
  date: '2026-11-02',
  starts_at: '2099-11-02T09:00:00+08:00',
  ends_at: '2099-11-02T10:00:00+08:00',
  subject: { id: 's', code: 'SYN 101', name: 'Invented Systems' },
  room: { id: 'r', name: 'Invented Room', building: 'Invented Hall', floor: null },
  teacher: { id: 't', name: 'Invented Teacher' },
  section: { id: 'sec', name: 'Invented 3A' },
  changed: false,
};
const calendar = {
  status: 'published',
  version: 'v1',
  occurrences: [occurrence],
  sections: [],
  teachers: [],
};
const periods = (...ids: string[]) => ({ periods: ids.map((id) => ({ id, title: `Term ${id}` })) });
const answer = (...ids: string[]) =>
  request.mockImplementation(async (path) =>
    (path === 'periods' ? periods(...(ids.length ? ids : ['p'])) : calendar) as never,
  );

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function app(client: QueryClient, page: ReactNode) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>{page}</MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('cached navigation', () => {
  it.each([
    ['Student Home', <StudentHome key="home" />],
    ['Student Schedule', <StudentSchedule key="schedule" />],
  ])('re-renders %s from cache with no skeleton after switching away', async (_name, page) => {
    answer();
    const client = new QueryClient();
    const first = render(app(client, page));
    expect((await screen.findAllByText('Invented Systems')).length).toBeGreaterThan(0);
    first.unmount();
    // The service stays silent, so anything on screen can only come from the cache.
    request.mockImplementation(() => new Promise(() => {}));
    render(app(client, page));
    expect(screen.getAllByText('Invented Systems').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Loading your/)).not.toBeInTheDocument();
    expect(screen.queryByText('No timetable is published for this term yet')).not.toBeInTheDocument();
  });
});

describe('loading states', () => {
  it.each([
    ['Student Home', <StudentHome key="home" />],
    ['Student Schedule', <StudentSchedule key="schedule" />],
  ])('%s never claims an empty schedule before both reads settle', async (_name, page) => {
    const list = deferred<unknown>();
    const week = deferred<unknown>();
    request.mockImplementation(
      (path) => (path === 'periods' ? list.promise : week.promise) as Promise<never>,
    );
    const seen: boolean[] = [];
    const observer = new MutationObserver(() =>
      seen.push(!!document.body.textContent?.includes('No timetable is published for this term yet')),
    );
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    render(app(new QueryClient(), page));
    expect(screen.queryByText('No timetable is published for this term yet')).not.toBeInTheDocument();
    expect(screen.queryByText(/\b0 class/)).not.toBeInTheDocument();
    await act(async () => list.resolve(periods('p')));
    expect(screen.queryByText('No timetable is published for this term yet')).not.toBeInTheDocument();
    expect(screen.queryByText(/\b0 class/)).not.toBeInTheDocument();
    await act(async () => week.resolve(calendar));
    expect((await screen.findAllByText('Invented Systems')).length).toBeGreaterThan(0);
    observer.disconnect();
    expect(seen).not.toContain(true);
  });

  it('shows the empty state once the term list settles with nothing', async () => {
    request.mockResolvedValue({ periods: [] } as never);
    render(app(new QueryClient(), <StudentHome />));
    expect(await screen.findByText('No timetable is published for this term yet')).toBeInTheDocument();
  });

  it('announces a waking server only when the health probe says it is asleep, then reports the failure', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })));
    const list = deferred<unknown>();
    request.mockImplementation(() => list.promise as Promise<never>);
    render(app(new QueryClient(), <StudentHome />));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(screen.queryByText(/Waking campus server/)).not.toBeInTheDocument();
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    // The probe imports the session driver, which settles in real time even under fake timers.
    await vi.waitFor(() => expect(screen.getByText(/Waking campus server…/)).toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await act(async () => {
      list.reject(new Error('The timetable request timed out. Please retry.'));
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('We couldn’t load your timetable');
    expect(screen.queryByText(/Waking campus server/)).not.toBeInTheDocument();
  });

  it('shows a quiet inline note, never the waking banner, when the server answers fast but data is slow', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('ok', { status: 200 })));
    request.mockImplementation(() => deferred<unknown>().promise as Promise<never>);
    render(app(new QueryClient(), <StudentHome />));
    await act(async () => vi.advanceTimersByTimeAsync(9000));
    expect(screen.queryByText(/Waking campus server/)).not.toBeInTheDocument();
  });

  it('keeps the timetable on screen when a background refresh fails, and drops it on denial', async () => {
    answer();
    const client = new QueryClient();
    render(app(client, <StudentHome />));
    expect((await screen.findAllByText('Invented Systems')).length).toBeGreaterThan(0);
    request.mockRejectedValue(Object.assign(new Error('Gateway restarting'), { status: 503 }));
    await act(async () => client.refetchQueries());
    expect(screen.getAllByText('Invented Systems').length).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    request.mockRejectedValue(Object.assign(new Error('Access revoked'), { status: 403 }));
    await act(async () => client.refetchQueries());
    expect(await screen.findByRole('alert')).toHaveTextContent('Your schedule is not accessible');
    expect(screen.queryByText('Invented Systems')).not.toBeInTheDocument();
  });
});

describe('schedule controls', () => {
  it('has no hidden options or duplicate view picker, and Export is always visible', async () => {
    const list = deferred<unknown>();
    request.mockImplementation(
      (path) => (path === 'periods' ? list.promise : Promise.resolve(calendar)) as Promise<never>,
    );
    render(app(new QueryClient(), <StudentSchedule />));
    const exportButton = screen.getByRole('button', { name: 'Export .ics (week)' });
    expect(exportButton).toBeDisabled();
    expect(exportButton).toHaveAccessibleDescription('Available once your schedule loads.');
    expect(screen.queryByText('Schedule options')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Calendar view')).not.toBeInTheDocument();
    await act(async () => list.resolve(periods('p')));
    expect((await screen.findAllByText('Invented Systems')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Export .ics (week)' })).toBeEnabled();
    // One term: nothing to choose.
    expect(screen.queryByLabelText('Academic period')).not.toBeInTheDocument();
    const views = screen.getByRole('group', { name: 'Calendar views' });
    fireEvent.click(within(views).getByRole('button', { name: 'Day' }));
    expect(screen.getByRole('button', { name: 'Export .ics (day)' })).toBeInTheDocument();
  });

  it('shows a labelled term picker in the open when there is more than one term', async () => {
    answer('p', 'q');
    render(app(new QueryClient(), <StudentSchedule />));
    const picker = await screen.findByLabelText('Academic period');
    expect(picker.closest('details')).toBeNull();
    fireEvent.change(picker, { target: { value: 'q' } });
    expect((await screen.findAllByText('Invented Systems')).length).toBeGreaterThan(0);
    expect(request.mock.calls.some(([path]) => path.startsWith('calendar/q?'))).toBe(true);
  });
});

it('re-renders the Teacher dashboard from cache with no skeleton after switching away', async () => {
  const teacher = vi.mocked(institutionalRequest);
  teacher.mockImplementation(async (path) =>
    (path.endsWith('/periods') ? periods('p') : calendar) as never,
  );
  const client = new QueryClient();
  const page = <RoleScheduleWorkspace role="teacher" dashboard />;
  const first = render(app(client, page));
  expect(await screen.findByLabelText('Next teaching assignment')).toBeInTheDocument();
  first.unmount();
  teacher.mockImplementation(() => new Promise(() => {}));
  render(app(client, page));
  expect(screen.getByLabelText('Next teaching assignment')).toHaveTextContent('Invented Systems');
  expect(screen.queryByText('Loading your timetable')).not.toBeInTheDocument();
});

it('puts Add late student in the Administrator header beside Review drafts and Generate timetable', async () => {
  vi.mocked(institutionalRequest).mockImplementation(async (path) =>
    (path.endsWith('/periods') ? periods('p') : { ...calendar, revision: 2 }) as never,
  );
  render(app(new QueryClient(), <RoleScheduleWorkspace role="administrator" />));
  const header = await screen.findByRole('navigation', { name: 'Schedule management' });
  expect(await within(header).findByRole('button', { name: 'Add late student' })).toBeInTheDocument();
  expect(within(header).getByRole('link', { name: 'Review drafts' })).toBeInTheDocument();
  expect(within(header).getByRole('link', { name: 'Generate timetable' })).toBeInTheDocument();
  // The old stand-alone action row is gone.
  expect(document.querySelector('.published-admin-actions')).toBeNull();
});
