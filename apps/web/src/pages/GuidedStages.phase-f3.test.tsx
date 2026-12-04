/** Phase F3: the Admin 0–7 guided scheduling stages. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AcademicManagementPage } from './AcademicManagementPage';
import * as api from '../lib/academic-api';
import type { AcademicReadiness, AcademicSnapshot } from '../lib/academic-api';

const server = vi.hoisted(() => ({ drafts: vi.fn(), timetable: vi.fn() }));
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
}));
vi.mock('../lib/publication-api', () => ({ timetableRequest: server.timetable }));

const STAGES = [
  'Academic year and term',
  'Campus and rooms',
  'Academic catalog',
  'Offerings and enrollments',
  'Rules and constraints',
  'Generate and AI review',
  'Review and publish',
  'Live operations',
];
const calendar = {
  academic_year: '2026-2027',
  semester: 'first' as const,
  effective_start: '2026-08-03',
  effective_end: '2026-12-18',
  timezone: 'Asia/Manila',
  instructional_days: [0, 1, 2, 3, 4],
  phases: [],
  exceptions: [],
  published_version: null,
};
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
function snapshot(withCalendar = true): AcademicSnapshot {
  return {
    period: { ...period, ...(withCalendar ? { calendar } : {}) },
    records: [
      envelope({
        kind: 'programs',
        id: 'program-a',
        acronym: 'BSIT',
        name: 'Information Technology',
        institute: 'ICS',
        section_policy: 'degree',
      }),
      envelope({
        kind: 'offerings',
        id: 'offering-a',
        subject_id: 'subject-a',
        section_id: 'section-a',
        teacher_ids: [],
        room_ids: [],
      }),
    ],
  } as unknown as AcademicSnapshot;
}
function readiness(blocked: boolean): AcademicReadiness {
  return {
    period,
    ready: !blocked,
    issues: blocked
      ? [
          {
            code: 'missing_faculty',
            message: 'Assign an instructor to IT 101 · BSIT1A.',
            record_id: 'offering-a',
            severity: 'blocking',
          },
        ]
      : [],
    programs: 1,
    subjects: 1,
    sections: 1,
    faculty: 1,
    offerings: 1,
    eligible_resources: 1,
    inputs: null,
  } as AcademicReadiness;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.listAcademicPeriods).mockResolvedValue({ periods: [period] });
  vi.mocked(api.loadAcademicPeriod).mockResolvedValue(snapshot());
  vi.mocked(api.checkAcademicReadiness).mockResolvedValue(readiness(true));
  server.drafts.mockResolvedValue({ drafts: [], has_more: false, limit: 25, offset: 0 });
  server.timetable.mockResolvedValue({ versions: [] });
});

function open(path = '/admin/dashboard?period=period-a', kind?: 'offerings') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AcademicManagementPage {...(kind ? { initialKind: kind } : {})} />
    </MemoryRouter>,
  );
}
async function stages() {
  const list = await screen.findByRole('list', { name: 'Guided scheduling stages' });
  // Stages stay neutral ("Checking…") until readiness, drafts and publication have answered.
  await waitFor(() => expect(within(list).queryByText('Checking…')).not.toBeInTheDocument());
  return [...list.children] as HTMLElement[];
}
const stage = async (number: number) => within((await stages())[number]);

describe('guided stage rail', () => {
  it('shows a neutral checking state, never a false count or Locked, until the facts arrive', async () => {
    server.drafts.mockReturnValue(new Promise(() => {}));
    open();
    const list = await screen.findByRole('list', { name: 'Guided scheduling stages' });
    expect(within(list).getAllByText('Checking…')).toHaveLength(8);
    expect(within(list).queryByText(/Locked|Needs attention|Done/)).not.toBeInTheDocument();
    expect(screen.getByText('Checking setup…')).toBeInTheDocument();
    expect(screen.queryByText(/of 8 stages done/)).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar', { name: 'Setup progress' })).not.toBeInTheDocument();
  });

  it('lists stages 0 to 7 in order with a state for each', async () => {
    open();
    const items = await stages();

    expect(items).toHaveLength(8);
    items.forEach((item, number) => {
      expect(item).toHaveTextContent(`Stage ${number}`);
      expect(within(item).getByRole('heading', { name: STAGES[number] })).toBeInTheDocument();
      expect(item).toHaveTextContent(/Done|Needs attention|Locked/);
    });
    expect(screen.queryByText('Six setup steps')).not.toBeInTheDocument();
  });

  it('shows the term calendar open in Stage 0 when it is missing', async () => {
    vi.mocked(api.loadAcademicPeriod).mockResolvedValue(snapshot(false));
    open();
    const term = await stage(0);

    expect(term.getByText('Needs attention')).toBeInTheDocument();
    const save = term.getByRole('button', { name: 'Save academic calendar' });
    // Nothing has to be expanded to reach it.
    expect(save.closest('details')).toBeNull();
    expect((await stage(5)).getByText('Locked')).toBeInTheDocument();
  });

  it('links a blocked stage to the exact missing record and disables generation', async () => {
    open();
    const generate = await stage(5);

    const offerings = await stage(3);
    const fix = await offerings.findByRole('link', { name: /Assign an instructor to IT 101/ });
    expect(fix).toHaveAttribute('href', '/admin/offerings?period=period-a&record=offering-a');
    expect(offerings.getByText('Needs attention')).toBeInTheDocument();
    // Stage 5 summarises in one line instead of repeating the earlier stages' items.
    expect(generate.queryByRole('link', { name: /Assign an instructor/ })).not.toBeInTheDocument();
    expect(generate.getByRole('button', { name: 'Generate schedule' })).toBeDisabled();
    expect(generate.getByRole('button', { name: 'Generate schedule' })).toHaveAccessibleDescription(
      'Complete the remaining items in Stages 1–4 to unlock generation.',
    );
  });

  it('opens generation once the server says the period is ready', async () => {
    vi.mocked(api.checkAcademicReadiness).mockResolvedValue(readiness(false));
    open();

    const link = await (await stage(5)).findByRole('link', { name: 'Generate schedule' });
    expect(link).toHaveAttribute('href', '/admin/ai-scheduling?period=period-a');
    expect((await stage(6)).getByText('Locked')).toBeInTheDocument();
  });

  it('links Review and publish to the latest draft and opens live operations once published', async () => {
    vi.mocked(api.checkAcademicReadiness).mockResolvedValue(readiness(false));
    server.drafts.mockResolvedValue({
      drafts: [
        { id: 'other-draft', period_id: 'period-b', created_at: '2026-10-20T00:00:00Z' },
        { id: 'draft-a', period_id: 'period-a', created_at: '2026-10-19T00:00:00Z' },
      ],
    });
    server.timetable.mockResolvedValue({
      versions: [{ id: 'v1', draft_id: 'draft-a', revision: 3 }],
    });
    open();

    const review = await stage(6);
    expect(
      await review.findByRole('link', { name: 'Review and publish latest draft' }),
    ).toHaveAttribute(
      'href',
      '/admin/schedule-manager/drafts/draft-a?source=academic#publication',
    );
    const live = await stage(7);
    await waitFor(() => expect(live.getByText('Done')).toBeInTheDocument());
    const links: Record<string, string> = {
      'Room change requests': '/admin/requests',
      'Room issue triage': '/admin/requests?tab=issues',
      'Schedule revisions': '/admin/schedule-manager/drafts?source=academic',
      Announcements: '/admin/announcements',
      Reports: '/admin/reports',
      'Audit logs': '/admin/audit-logs',
    };
    for (const [name, href] of Object.entries(links))
      expect(live.getByRole('link', { name })).toHaveAttribute('href', href);
  });

  it('says when readiness could not be checked and offers another try', async () => {
    vi.mocked(api.checkAcademicReadiness).mockRejectedValue(new Error('Service unavailable'));
    open();
    const generate = await stage(5);

    expect(await generate.findByText(/Readiness could not be checked/)).toBeInTheDocument();
    vi.mocked(api.checkAcademicReadiness).mockResolvedValue(readiness(false));
    fireEvent.click(generate.getByRole('button', { name: 'Check again' }));
    expect(await generate.findByRole('link', { name: 'Generate schedule' })).toBeInTheDocument();
  });
});

describe('exact-record links and required badges', () => {
  it('opens the linked record in its editor with a count of what is still required', async () => {
    open('/admin/offerings?period=period-a&record=offering-a', 'offerings');

    expect(await screen.findByRole('form', { name: /offerings record/ })).toBeInTheDocument();
    const required = screen.getByRole('group', { name: 'Required before scheduling' });
    expect(required).toHaveTextContent('3 required');
    expect(required).toHaveTextContent('Assigned faculty');
    expect(required).toHaveTextContent('Eligible rooms');
    expect(required).toHaveTextContent('Approved offering check');
  });
});
