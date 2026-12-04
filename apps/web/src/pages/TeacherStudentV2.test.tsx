import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ request: vi.fn(), notices: vi.fn() }));
vi.mock('../config/runtime-config', async (original) => ({
  ...(await original<typeof import('../config/runtime-config')>()),
  appMode: 'institutional',
}));
vi.mock('../lib/institutional-api', () => ({ institutionalRequest: fixture.request }));
vi.mock('../lib/facility-issues', async (original) => ({
  ...(await original<typeof import('../lib/facility-issues')>()),
  announcementsQuery: () => ({ queryKey: ['notices-test'], queryFn: fixture.notices }),
}));

import { AlertsFeed } from '../components/scheduling/AlertsFeed';
import { ClassSessionDetails } from '../components/scheduling/ClassSessionDetails';
import { TeacherRequestsPanel } from './TeacherRequestsPanel';
import { navigationForRole, mobileNavigationForRole } from '../routes/route-config';
import type { CalendarOccurrence } from '../lib/calendar-model';

const session = {
  id: 'occ-1',
  date: '2026-12-08',
  starts_at: '2026-12-08T10:00:00+08:00',
  ends_at: '2026-12-08T11:30:00+08:00',
  subject: { code: 'IT214', name: 'Data Structures' },
  section: { name: 'BSIT 3A' },
  room: { id: 'r1', name: 'NB-204', building: 'New Building', floor: '2' },
  teacher: { id: 't1', name: 'Prof. Reyes', email: 'reyes@example.edu' },
  changed: true,
} as unknown as CalendarOccurrence;

const request = (id: string, status: string) => ({
  id,
  period_id: 'p1',
  status,
  revision: 1,
  reason: 'Projector is broken',
  decision_note: status === 'rejected' ? 'No room is free.' : null,
  context: {
    class: { id: 'c', date: '2026-12-08', subject: { code: 'IT214', name: 'Data Structures' }, section: { name: 'BSIT 3A' }, room: { name: 'NB-204' } },
    proposed_room: { id: 'x', name: 'NB-301' },
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  fixture.notices.mockResolvedValue([
    { id: 'n1', title: 'Enrollment extended', body: 'Until Friday.', updated_at: '2026-12-01T00:00:00Z' },
  ]);
});

describe('Class session dialog', () => {
  const show = (role: 'teacher' | 'student', extra = {}) =>
    render(
      <MemoryRouter>
        <ClassSessionDetails session={session} role={role} sample={false} published period="p1" onClose={vi.fn()} {...extra} />
      </MemoryRouter>,
    );

  it('opens a detail dialog where a teacher can start a prefilled change in one click', () => {
    show('teacher');
    const drawer = within(screen.getByRole('dialog', { name: 'Data Structures' }));
    expect(drawer.getByRole('link', { name: 'Request room change' })).toHaveAttribute('href', expect.stringContaining('period=p1'));
    expect(drawer.getByRole('link', { name: 'Report room issue' })).toBeInTheDocument();
    // One solid action only.
    expect(document.querySelectorAll('.sheet .button:not(.button--secondary):not(.button--ghost)')).toHaveLength(1);
  });

  it('gives a student the room as the one action, plus instructor contact when it is known', () => {
    show('student');
    const drawer = within(screen.getByRole('dialog', { name: 'Data Structures' }));
    expect(drawer.getByRole('link', { name: 'Open Room Details' })).toBeInTheDocument();
    expect(drawer.queryByRole('link', { name: 'Request room change' })).not.toBeInTheDocument();
    expect(drawer.getByText('Schedule changed · Check the time and location above.')).toBeInTheDocument();
  });

  it('closes with Escape and the Close button', () => {
    const onClose = vi.fn();
    show('student', { onClose });
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('Teacher requests panel', () => {
  const panel = () =>
    render(
      <MemoryRouter>
        <TeacherRequestsPanel today={2} weekMinutes={750} period="p1" />
      </MemoryRouter>,
    );

  it('shows three figures, the pending queue with decisions, and an inspect drawer', async () => {
    fixture.request.mockResolvedValue({ requests: [request('a', 'pending'), request('b', 'rejected')] });
    panel();
    const strip = await screen.findByRole('list', { name: 'Your teaching summary' });
    expect(within(strip).getAllByRole('listitem')).toHaveLength(3);
    expect(strip).toHaveTextContent('12.5');
    await waitFor(() => expect(strip).toHaveTextContent('Pending requests1'));
    const queue = screen.getByRole('list', { name: 'Pending requests and recent decisions' });
    expect(within(queue).getByText('Awaiting review')).toBeInTheDocument();
    expect(within(queue).getByText('Not approved')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Inspect request for IT214/ })[1]);
    const drawer = within(screen.getByRole('dialog'));
    expect(drawer.getByText('No room is free.')).toBeInTheDocument();
    expect(drawer.getByRole('link', { name: 'Open full request' })).toHaveAttribute('href', '/teacher/change-requests/detail?id=b');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says what to do next when there are no requests', async () => {
    fixture.request.mockResolvedValue({ requests: [] });
    panel();
    expect(await screen.findByText('No requests yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pick a class to change' })).toHaveAttribute('href', '/teacher/schedule');
  });

  it('keeps a failed load recoverable without hiding the figures', async () => {
    fixture.request.mockRejectedValueOnce(Object.assign(new Error('Service unavailable'), { status: 503 })).mockResolvedValue({ requests: [] });
    panel();
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your requests");
    expect(screen.getByRole('list', { name: 'Your teaching summary' })).toBeInTheDocument();
  });
});

describe('Alerts feed unread tracking', () => {
  const feed = () =>
    render(
      <MemoryRouter>
        <AlertsFeed role="student" changes={[session]} scheduleReady action={() => <button>Review class</button>} />
      </MemoryRouter>,
    );

  it('marks unread entries with a text pill, filters them, and marks one or all read', async () => {
    feed();
    await screen.findByText('Enrollment extended');
    expect(screen.getAllByText('New')).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark this alert read' })[0]);
    expect(screen.getAllByText('New')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /^Unread/ }));
    expect(screen.getByRole('button', { name: 'Remove filter Show: Unread only' })).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    expect(screen.getByText(/all caught up/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.queryByText('New')).not.toBeInTheDocument();
  });

  it('remembers what was read on this device', async () => {
    const first = feed();
    await screen.findByText('Enrollment extended');
    fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    first.unmount();
    feed();
    await screen.findByText('Enrollment extended');
    expect(screen.queryByText('New')).not.toBeInTheDocument();
  });
});

describe('Sidebar audit', () => {
  it.each(['administrator', 'teacher', 'student'] as const)(
    'keeps every %s group at five items or fewer and opens with the frequent routes',
    (role) => {
      for (const group of navigationForRole(role)) expect(group.items.length, group.title).toBeLessThanOrEqual(5);
      const first = mobileNavigationForRole(role).map((route) => route.navigationLabel);
      expect(first[0]).toMatch(/Dashboard|Home/);
      // Teachers also get Alerts as a fifth tab.
      expect(first).toHaveLength(role === 'teacher' ? 5 : 4);
    },
  );
  it('leads the Administrator with generation and conflicts, the Teacher with schedule and rooms', () => {
    expect(mobileNavigationForRole('administrator').map((r) => r.navigationLabel).slice(0, 3)).toEqual(['Dashboard', 'Schedule Generation', 'Conflicts']);
    expect(mobileNavigationForRole('teacher').map((r) => r.navigationLabel).slice(0, 3)).toEqual(['Dashboard', 'My Schedule', 'Rooms']);
  });
});
