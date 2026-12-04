/** UI Polish Pass G2: Admin setup fixes and workspace markup changes. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AcademicManagementPage } from './AcademicManagementPage';
import { AnnouncementsPage } from './AnnouncementsPage';
import { IndependentValidation } from './TimetableValidation';
import * as api from '../lib/academic-api';
import type { AcademicReadiness, AcademicSnapshot } from '../lib/academic-api';
import type { ReadinessIssue } from '../../../../packages/shared-types/src/scheduling';
import { buildStages } from '../lib/guided-stages';

const server = vi.hoisted(() => ({ drafts: vi.fn(), timetable: vi.fn(), institutional: vi.fn() }));
vi.mock('../lib/academic-api', () => ({
  loadCurriculumCatalog: vi.fn().mockResolvedValue({ versions: [], courses: [], program_ids: {} }),
  listAcademicPeriods: vi.fn(),
  createAcademicPeriod: vi.fn(),
  loadAcademicPeriod: vi.fn(),
  saveAcademicRecord: vi.fn(),
  checkAcademicReadiness: vi.fn(),
}));
vi.mock('../lib/scheduling-api', () => ({
  schedulingSandboxEnabled: true,
  listSchedulingDrafts: server.drafts,
  validateWeeklySchedule: vi.fn(),
}));
vi.mock('../lib/publication-api', () => ({ timetableRequest: server.timetable }));
vi.mock('../lib/institutional-api', () => ({ institutionalRequest: server.institutional }));

const period = {
  id: 'period-a',
  title: 'Entered term',
  revision: 2,
  created_at: '2026-10-18T00:00:00+00:00',
  source: 'development-entered' as const,
};
const envelope = (record: Record<string, unknown>) => ({
  record: { period_id: 'period-a', active: true, ...record },
  revision: 1,
  updated_at: period.created_at,
  updated_by: 'admin',
});
const program = (id: string, active: boolean) =>
  envelope({
    kind: 'programs',
    id,
    acronym: id.toUpperCase(),
    name: `Program ${id}`,
    institute: 'ICS',
    section_policy: 'degree',
    active,
  });
const snapshot = {
  period,
  records: [
    program('one', false),
    program('two', false),
    program('three', true),
    envelope({ kind: 'offerings', id: 'offering-a', active: false }),
  ],
} as unknown as AcademicSnapshot;
const issue = (code: string, message: string): ReadinessIssue => ({
  code,
  message,
  severity: 'blocking',
});
const readiness = (issues: ReadinessIssue[]) =>
  ({
    period,
    ready: !issues.length,
    issues,
    programs: 1,
    subjects: 0,
    sections: 0,
    faculty: 0,
    offerings: 0,
    eligible_resources: 0,
    inputs: null,
  }) as AcademicReadiness;
const stagesFor = (
  issues: ReadinessIssue[],
  publication: { draft_id: string; revision: number } | null | undefined = null,
) => buildStages({ snapshot, readiness: readiness(issues), drafts: [], publication });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.listAcademicPeriods).mockResolvedValue({ periods: [period] });
  vi.mocked(api.loadAcademicPeriod).mockResolvedValue(snapshot);
  vi.mocked(api.saveAcademicRecord).mockResolvedValue(snapshot);
  vi.mocked(api.checkAcademicReadiness).mockResolvedValue(readiness([]));
  server.drafts.mockResolvedValue({ drafts: [], has_more: false, limit: 25, offset: 0 });
  server.timetable.mockResolvedValue({ versions: [] });
});

const open = () =>
  render(
    <MemoryRouter initialEntries={['/admin/academic?period=period-a']}>
      <AcademicManagementPage />
    </MemoryRouter>,
  );

describe('Stage 2 counts', () => {
  it('counts every saved record, as Quick record editing does, and names inactive ones', async () => {
    open();
    const stages = await screen.findByRole('list', { name: 'Guided scheduling stages' });

    expect(
      within(stages).getByText('3 programs (2 inactive) · 0 subjects · 0 sections · 0 faculty'),
    ).toBeInTheDocument();
    expect(within(stages).getByText('1 offering (1 inactive) · 0 enrolled students')).toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: 'Academic setup sections' })).getByRole('link', { name: /Programs 3/ }),
    ).toBeInTheDocument();
  });
});

describe('Create academic period', () => {
  it('stays in a closed dialog while a period is selected', async () => {
    open();
    await screen.findByRole('heading', { name: 'Set up Entered term' });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create Period' })).not.toBeInTheDocument();
    const trigger = screen.getByRole('button', { name: 'New academic period' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger).toHaveClass('button--secondary');
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Create academic period' });
    expect(within(dialog).getByRole('checkbox')).toHaveAccessibleDescription(
      'Adds program and room names only; availability, capacity and curriculum stay unconfirmed.',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps a failure inside the dialog and closes only after a confirmed save', async () => {
    vi.mocked(api.createAcademicPeriod)
      .mockRejectedValueOnce(new Error('Title already used.'))
      .mockResolvedValueOnce(snapshot);
    open();
    await screen.findByRole('heading', { name: 'Set up Entered term' });
    fireEvent.click(screen.getByRole('button', { name: 'New academic period' }));
    const dialog = screen.getByRole('dialog');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Period' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Title already used.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Period' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('save confirmation', () => {
  it('is an inline notice that is empty until something is saved', async () => {
    const view = open();
    await screen.findByRole('heading', { name: 'Set up Entered term' });
    const notice = view.container.querySelector('.save-notice')!;

    expect(notice).toHaveClass('save-notice--empty');
    expect(notice).toHaveAttribute('role', 'status');
    expect(notice).toBeEmptyDOMElement();
  });
});

describe('Stage 5 summary', () => {
  const later = issue('solver_scope', 'A generation-only problem.');
  const rooms = issue('room_availability_unverified', 'Verify a room.');
  const calendar = issue('missing_academic_calendar', 'Save the calendar.');

  it('points at Stages 1–4 instead of repeating their items', () => {
    const five = stagesFor([rooms])[5];
    expect(five.summary).toBe('Complete the remaining items in Stages 1–4 to unlock generation.');
    expect(five.blockers).toHaveLength(0);
    expect(five.action?.reason).toBeUndefined();
  });

  it('includes Stage 0 when the term calendar is outstanding', () => {
    expect(stagesFor([calendar])[5].summary).toContain('Stages 0–4');
  });

  it('still lists a problem that no earlier stage shows', () => {
    const five = stagesFor([later])[5];
    expect(five.summary).toBe('1 item must be fixed first');
    expect(five.blockers.map((item) => item.label)).toEqual([later.message]);
  });
});

describe('Stage 7', () => {
  const names = [
    'Room change requests',
    'Room issue triage',
    'Schedule revisions',
    'Announcements',
    'Reports',
    'Audit logs',
  ];

  it('shows inert links until the first timetable is published', async () => {
    open();
    const stages = await screen.findByRole('list', { name: 'Guided scheduling stages' });
    const live = within(stages.children[7] as HTMLElement);

    await live.findByRole('link', { name: names[0] });
    for (const name of names) {
      const link = live.getByRole('link', { name });
      expect(link).toHaveAttribute('aria-disabled', 'true');
      expect(link).not.toHaveAttribute('href');
    }
    expect(await live.findByText('Begins after the first publication')).toBeInTheDocument();
  });

  it('unlocks them once a version exists', () => {
    expect(stagesFor([], { draft_id: 'draft-a', revision: 1 })[7].linksDisabled).toBe(false);
    expect(stagesFor([])[7].linksDisabled).toBe(true);
  });
});

describe('workspace markup', () => {
  it('shows short announcement actions that keep the title in their accessible name', async () => {
    server.institutional.mockResolvedValue({
      announcements: [
        {
          id: 'notice-a',
          title: 'Synthetic notice',
          body: 'Body',
          audience: ['teacher'],
          revision: 1,
          updated_at: '2026-11-05T00:00:00Z',
        },
      ],
    });
    render(<AnnouncementsPage role="administrator" />);

    for (const verb of ['Edit', 'Archive']) {
      const button = await screen.findByRole('button', { name: `${verb} Synthetic notice` });
      expect(button.querySelector('.visually-hidden')).toHaveTextContent('Synthetic notice');
    }
    expect(screen.getByRole('button', { name: 'Archive Synthetic notice' })).toHaveClass(
      'quiet-danger',
    );
  });

  // Pass G3: the Conflict Center's one solid action is the AI one, so this check is outlined.
  it('keeps the Conflict Center check outlined under an h2', () => {
    const input = {} as Parameters<typeof IndependentValidation>[0]['input'];
    const view = render(<IndependentValidation input={input} assignments={[]} standalone />);
    expect(screen.getByRole('heading', { level: 2, name: 'Independent conflict check' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Validate timetable' })).toHaveClass('button--secondary');
    view.rerender(<IndependentValidation input={input} assignments={[]} />);
    expect(screen.getByRole('heading', { level: 3 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Validate timetable' })).toHaveClass('button--secondary');
  });
});
