import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ workspace: {} as Record<string, unknown>, drafts: vi.fn(), periods: vi.fn() }));
vi.mock('../lib/use-schedule-workspace', () => ({ useScheduleWorkspace: () => fixture.workspace }));
vi.mock('../lib/scheduling-api', async (original) => ({
  ...(await original<typeof import('../lib/scheduling-api')>()),
  schedulingSandboxEnabled: false,
  listSchedulingDrafts: fixture.drafts,
}));
vi.mock('../lib/academic-api', async (original) => ({
  ...(await original<typeof import('../lib/academic-api')>()),
  listAcademicPeriods: fixture.periods,
}));
vi.mock('../lib/publication-api', () => ({ timetableRequest: vi.fn().mockResolvedValue({ periods: [{ id: 'p1', revision: 3 }] }) }));
vi.mock('../config/runtime-config', async (original) => ({
  ...(await original<typeof import('../config/runtime-config')>()),
  appMode: 'institutional',
}));

import { StudentHome } from './StudentHome';
import { DraftListContent } from './SavedDraftsList';
import { ScheduleStatePanel } from '../components/workspace/ScheduleStatePanel';
import { getActivePeriod, pickPeriod, setActivePeriod } from '../lib/active-period';
import { readWorkspace, rememberWorkspace } from '../lib/workspace-context';
import type { CalendarOccurrence } from '../lib/calendar-model';
import { UniversitySessionContext } from '../auth/university-session-context';
import { timetableRequest } from '../lib/publication-api';

const event = {
  id: '1', assignment_id: 'a', offering_id: 'o', date: '2026-10-30',
  starts_at: '2026-10-30T10:00:00+08:00', ends_at: '2026-10-30T11:30:00+08:00', changed: false,
  subject: { id: 's', code: 'CS101', name: 'Software Engineering' }, section: { id: 'x', name: 'Section A' },
  teacher: { id: 't', name: 'Prof. Reyes' }, room: { id: 'r', name: 'Room A', building: 'Main', floor: '2' },
} as CalendarOccurrence;

const session = (studentId = '20260001') => ({
  available: true,
  state: { status: 'authorized' as const, membership: { uid: 'u', tenant_id: 't', role: 'student' as const, membership_revision: 1, student_id: studentId } },
  refresh: vi.fn(),
  signOut: vi.fn(),
});
const home = () =>
  render(
    <MemoryRouter>
      <UniversitySessionContext.Provider value={session()}>
        <StudentHome />
      </UniversitySessionContext.Provider>
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-10-30T09:00:00+08:00'));
  fixture.workspace = {
    context: { mode: 'published', period: 'p1' }, data: { version: 'v1', status: 'published', revision: 1 },
    date: '2026-10-30', records: [event], periods: [{ id: 'p1', title: 'Term', calendar: { academic_year: '2026-2027', semester: 'first', effective_start: '2026-08-01', effective_end: '2027-01-01' } }],
    unassigned: [], loading: false, error: '', errorStatus: 0, notice: '', retry: vi.fn(), change: vi.fn(),
  };
});

describe('Shared Active Academic Period', () => {
  it('remembers the last term chosen, ignoring blanks, and offers it only when it is listed', () => {
    expect(getActivePeriod()).toBe('');
    setActivePeriod('p2');
    setActivePeriod('   ');
    expect(getActivePeriod()).toBe('p2');
    expect(sessionStorage.getItem('classsync.active-period')).toBe('p2');
    expect(pickPeriod(['p1', 'p2'], '', 'p1')).toBe('p2');
    // A term this role is not offered is never forced on it.
    expect(pickPeriod(['p1'], '', 'p1')).toBe('p1');
    expect(pickPeriod(['p1', 'p3'], 'p3', 'p1')).toBe('p3');
  });

  it('carries a term chosen on one screen into every workspace that reads its context', () => {
    rememberWorkspace('administrator', { ...readWorkspace('administrator'), period: 'p9' });
    expect(readWorkspace('administrator').period).toBe('p9');
    expect(readWorkspace('teacher').period).toBe('p9');
    expect(readWorkspace('student').period).toBe('p9');
    setActivePeriod('p10');
    expect(readWorkspace('administrator').period).toBe('p10');
  });

  it('starts Saved Drafts on the active term, shows it as a chip, and Clear all shows every draft', async () => {
    setActivePeriod('p2');
    fixture.periods.mockResolvedValue({ periods: [{ id: 'p1', title: 'One', revision: 1, source: 'x', created_at: '', calendar: { academic_year: '2026-2027', semester: 'first', effective_start: '', effective_end: '' } }, { id: 'p2', title: 'Two', revision: 1, source: 'x', created_at: '', calendar: { academic_year: '2026-2027', semester: 'second', effective_start: '', effective_end: '' } }] });
    const draft = (id: string, period: string, validated: boolean) => ({
      id, title: `Draft ${id}`, period_id: period, created_at: '2026-11-20T00:00:00Z', session_count: 5,
      offerings_scheduled: 4, offerings_requested: 4, required_minutes: 100, allocated_minutes: 100,
      source: 'development-entered', validated, hard_conflict_count: validated ? 0 : undefined,
    });
    fixture.drafts.mockResolvedValue({ drafts: [draft('a', 'p1', true), draft('b', 'p2', false)], has_more: false, limit: 25, offset: 0 });
    render(<MemoryRouter><DraftListContent source="academic" onSource={vi.fn()} /></MemoryRouter>);
    const table = await screen.findByRole('table', { name: 'Saved scheduling drafts' });
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(within(table).getByText('Draft b')).toBeInTheDocument();
    expect(within(table).getByText('Not validated')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Remove filter Period/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(within(screen.getByRole('table', { name: 'Saved scheduling drafts' })).getAllByRole('row')).toHaveLength(3);
    // Inspect opens a drawer, and nothing is deleted or published from the list.
    fireEvent.click(screen.getByRole('button', { name: 'Inspect: Draft a' }));
    const drawer = within(screen.getByRole('dialog', { name: 'Draft a' }));
    expect(drawer.getByRole('link', { name: 'Open draft to review and publish' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete|Publish/ })).not.toBeInTheDocument();
  });

  it('marks only the draft behind the published timetable as Live, and cleans stacked revision marks', async () => {
    setActivePeriod('p1');
    fixture.periods.mockResolvedValue({ periods: [{ id: 'p1', title: 'One', revision: 2, source: 'x', created_at: '', calendar: { academic_year: '2026-2027', semester: 'first', effective_start: '', effective_end: '' } }] });
    const draft = (id: string, title: string) => ({
      id, title, period_id: 'p1', created_at: '2026-11-20T00:00:00Z', session_count: 5,
      offerings_scheduled: 4, offerings_requested: 4, required_minutes: 100, allocated_minutes: 100,
      source: 'development-entered', validated: true, hard_conflict_count: 0,
    });
    fixture.drafts.mockResolvedValue({
      drafts: [draft('d3', 'Review draft · revised · revised'), draft('d2', 'Review draft · revised'), draft('d1', 'Review draft')],
      has_more: false, limit: 25, offset: 0,
    });
    vi.mocked(timetableRequest).mockImplementation(async (path: string) =>
      (path.startsWith('history/') ? { versions: [{ draft_id: 'd2', revision: 2 }] } : { periods: [{ id: 'p1', revision: 2 }] }) as never,
    );
    render(<MemoryRouter><DraftListContent source="academic" onSource={vi.fn()} /></MemoryRouter>);
    const table = await screen.findByRole('table', { name: 'Saved scheduling drafts' });
    expect(await within(table).findAllByText('Live · Rev 2')).toHaveLength(1);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(within(rows[1]).getByText('Live · Rev 2')).toBeInTheDocument();
    expect(within(rows[0]).queryByText(/Live/)).not.toBeInTheDocument();
    expect(within(rows[0]).getByText('Review draft · v3')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Review draft · v2')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Review draft')).toBeInTheDocument();
    expect(screen.queryByText(/Term published/)).not.toBeInTheDocument();
  });

  it('gives a first-time admin one clear way to start and no competing header button', async () => {
    fixture.periods.mockResolvedValue({ periods: [] });
    fixture.drafts.mockResolvedValue({ drafts: [], has_more: false, limit: 25, offset: 0 });
    render(<MemoryRouter><DraftListContent source="academic" onSource={vi.fn()} /></MemoryRouter>);
    expect(await screen.findByText('No saved drafts yet')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Generate weekly schedule/i })).toHaveLength(1);
  });
});

describe('Student Home layout and states', () => {
  it('puts the next class card first, with no repeated figures strip', () => {
    home();
    const hero = screen.getByText('Next class').closest('article')!;
    const today = screen.getByRole('heading', { name: "Today's classes" });
    expect(hero.compareDocumentPosition(today) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector('.ws-metrics')).toBeNull();
    // The time and room appear once on the screen's primary column, not again in a tile.
    expect(screen.queryByText('Next room')).not.toBeInTheDocument();
    expect(screen.queryByText(/AM ·\s*$/)).not.toBeInTheDocument();
    expect(hero.closest('.student-home-grid')).toBeNull();
  });

  it('says no timetable is published, showing the student number and the term checked', () => {
    fixture.workspace.data = null;
    fixture.workspace.records = [];
    home();
    expect(screen.getByRole('heading', { name: 'No timetable is published for this term yet' })).toBeInTheDocument();
    expect(screen.getByText('20260001')).toBeInTheDocument();
    expect(screen.getByText(/AY 2026-2027 · 1st Semester/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse rooms' })).toBeInTheDocument();
  });

  it('tells a student who is missing from a published term apart from an unpublished term', () => {
    fixture.workspace.data = null;
    fixture.workspace.records = [];
    fixture.workspace.periods = [];
    fixture.workspace.unassigned = [{ id: 'p1', academic_year: '2026-2027', semester: 'first' }];
    home();
    expect(screen.getByRole('heading', { name: 'You’re not on a published timetable yet' })).toBeInTheDocument();
    expect(screen.getByText(/does not include your student number/)).toBeInTheDocument();
    expect(screen.getByText(/Registrar’s office/)).toBeInTheDocument();
  });

  it.each([[401, 'Your schedule is not accessible'], [403, 'Your schedule is not accessible'], [503, 'We couldn’t load your timetable'], [0, 'We couldn’t load your timetable']])(
    'shows HTTP %s as an error with Retry, never as an empty schedule',
    (status, title) => {
      fixture.workspace.data = null;
      fixture.workspace.error = 'The timetable service is unavailable.';
      fixture.workspace.errorStatus = status;
      home();
      expect(screen.getByRole('alert')).toHaveTextContent(title);
      expect(screen.queryByText(/No timetable is published/)).not.toBeInTheDocument();
      expect(screen.getByText(status ? `Status ${status}` : 'No response from the service')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(fixture.workspace.retry).toHaveBeenCalledOnce();
    },
  );
});

describe('ScheduleStatePanel', () => {
  it('names an offline failure honestly', () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    render(<ScheduleStatePanel state={{ kind: 'error', status: 0, message: 'x' }} onRetry={vi.fn()} />);
    expect(screen.getByText('Nothing was lost. Reconnect and try again.')).toBeInTheDocument();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  });
  it('keeps its text inside a bounded card', async () => {
    render(<ScheduleStatePanel state={{ kind: 'unpublished' }} term="AY 2026-2027" onRetry={vi.fn()} />);
    await waitFor(() => expect(document.querySelector('.schedule-state')).not.toBeNull());
    const css = (await import('node:fs')).readFileSync(`${process.cwd()}/src/components/workspace/workspace.css`, 'utf8').replaceAll(String.fromCharCode(13), '');
    expect(css).toMatch(/\.schedule-state \{[^}]*box-sizing: border-box;[^}]*max-width: 560px;/);
    expect(css).toMatch(/\.schedule-state p \{[^}]*max-width: 46ch;[^}]*overflow-wrap: break-word/);
  });
});
