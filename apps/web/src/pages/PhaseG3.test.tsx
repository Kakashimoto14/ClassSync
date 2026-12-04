/** Pass G3: field validation, collapsed provenance, Turnstile alert and the AI spotlight. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import scenario from '../../../../services/scheduling/scenarios/synthetic-week.json';
import type { Assignment, GenerationInput } from '../../../../packages/shared-types/src/scheduling';
import * as academic from '../lib/academic-api';
import * as scheduling from '../lib/scheduling-api';
import { UniversitySessionContext } from '../auth/university-session-context';
import { AcademicRecordEditor } from './AcademicRecordEditor';
import { DraftAiReview } from './DraftAiReview';
import { InstitutionalEntrance } from './InstitutionalEntrance';

vi.mock('../lib/academic-api', () => ({
  saveAcademicRecord: vi.fn(),
  loadCurriculumCatalog: vi.fn(),
}));
vi.mock('../lib/scheduling-api', () => ({
  requestDraftAdvice: vi.fn(),
  saveDraftRevision: vi.fn(),
}));
const turnstile = vi.hoisted(() => ({ pass: (() => {}) as (token: string) => void }));
vi.mock('../auth/TurnstileWidget', async () => {
  const React = await import('react');
  return {
    TurnstileWidget: React.forwardRef(function TestTurnstile({
      onToken,
    }: {
      onToken: (token: string) => void;
    }) {
      turnstile.pass = onToken;
      return <div aria-label="Human verification" />;
    }),
  };
});

const section = {
  id: 'sec-1',
  kind: 'sections',
  period_id: 'p',
  program_id: 'bsit',
  year_level: 3,
  section_letter: 'A',
  curriculum_version_id: 'v24',
  entry_cohort_year: 2024,
  population: null,
  population_verified: true,
  verification_reference: 'Registrar memo',
  active: true,
};
const snapshot = {
  period: { id: 'p', title: 'Term', revision: 1 },
  records: [
    {
      revision: 1,
      record: {
        id: 'bsit',
        kind: 'programs',
        acronym: 'BSIT',
        name: 'Information Technology',
        institute: 'ICS',
        section_policy: 'degree',
      },
    },
    { revision: 1, record: section },
  ],
} as unknown as academic.AcademicSnapshot;
const scrolled = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  Element.prototype.scrollIntoView = scrolled;
  vi.mocked(academic.loadCurriculumCatalog).mockResolvedValue({
    status: 'unreviewed',
    program_ids: { BSIT: 'bsit' },
    courses: [],
    versions: [
      {
        id: 'v24',
        institute: 'ICS',
        program: 'BSIT',
        entry_cohort: '2024',
        source_pdf: '24_BSIT.pdf',
        printed_curriculum_ay: '2023-2024',
        source_sha256: 'hash24',
        source_archive_member: '24/ICS/24_BSIT.pdf',
      },
    ],
  });
});

const editor = (record: object = section) =>
  render(
    <AcademicRecordEditor
      kind="sections"
      snapshot={snapshot}
      existing={{ revision: 1, record } as never}
      onSaved={vi.fn()}
      onCancel={vi.fn()}
      onReload={vi.fn()}
    />,
  );
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save Record' }));

describe('record form validation', () => {
  it('opens, marks, scrolls to and focuses a missing field, then clears it when filled', async () => {
    editor();
    const population = screen.getByRole('spinbutton', { name: /Student population/ });
    const disclosure = population.closest('details')!;
    expect(disclosure.open).toBe(false);

    save();

    expect(academic.saveAcademicRecord).not.toHaveBeenCalled();
    expect(disclosure.open).toBe(true);
    expect(population).toHaveAttribute('aria-invalid', 'true');
    expect(population).toHaveAccessibleDescription('This field is required.');
    expect(population).toHaveFocus();
    expect(scrolled).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });

    fireEvent.change(population, { target: { value: '40' } });
    await waitFor(() => expect(population).not.toHaveAttribute('aria-invalid'));
    expect(screen.queryByText('This field is required.')).not.toBeInTheDocument();
  });

  it('puts a rejected save on its field instead of offering a reload', async () => {
    vi.mocked(academic.saveAcademicRecord).mockRejectedValue(
      Object.assign(new Error('The request could not be completed.'), {
        status: 422,
        fields: [{ field: 'record.sections.capacity', message: 'Input should be at most 500' }],
      }),
    );
    editor({ ...section, population: 40 });
    save();

    const capacity = screen.getByRole('spinbutton', { name: /Section capacity/ });
    await waitFor(() => expect(capacity).toHaveFocus());
    expect(capacity).toHaveAccessibleDescription('Input should be at most 500');
    expect(screen.queryByText('That could not be completed')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reload saved records' })).not.toBeInTheDocument();
  });

  it('maps a stated service rule to its field', async () => {
    vi.mocked(academic.saveAcademicRecord).mockRejectedValue(
      Object.assign(new Error('Year level is outside this program’s configured policy.'), {
        status: 422,
      }),
    );
    editor({ ...section, population: 40 });
    save();

    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: /Year level/ })).toHaveAttribute(
        'aria-invalid',
        'true',
      ),
    );
  });

  it('keeps curriculum provenance collapsed until asked for', async () => {
    editor();
    const summary = await screen.findByText('Curriculum provenance details');
    const details = summary.closest('details')!;

    expect(details.open).toBe(false);
    expect(details).toHaveTextContent('SHA-256: hash24');
    expect(details).toHaveTextContent('Entry cohort: 2024');
  });
});

it('clears the "complete the check" alert as soon as Turnstile succeeds', () => {
  render(
    <UniversitySessionContext.Provider
      value={{ available: true, state: { status: 'signed-out' }, refresh: vi.fn(), signOut: vi.fn() }}
    >
      <MemoryRouter initialEntries={['/auth/login']}>
        <InstitutionalEntrance />
      </MemoryRouter>
    </UniversitySessionContext.Provider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Complete the check');

  act(() => turnstile.pass('token'));

  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

const input = scenario as GenerationInput;
const first = input.offerings![0];
const assignment: Assignment = {
  id: 'a-1',
  offering_id: first.id,
  day: 0,
  start: 480,
  end: 660,
  room_id: input.rooms![0].id,
  teacher_id: input.teachers![0].id,
  section_id: first.section_id,
  subject_id: first.subject_id,
};
const draft = {
  id: 'draft-1',
  title: 'Draft',
  input_snapshot: input,
  generation_result: { assignments: [assignment] },
} as unknown as scheduling.DraftDetail;
const analysis = (source: 'gemini' | 'deterministic', conflicts: boolean) => ({
  available: true,
  message: '',
  ai: { source, model: source === 'gemini' ? 'gemini-test' : null, latency_ms: 900 },
  metrics: {
    sessions: 1,
    hard_conflicts: conflicts ? 1 : 0,
    room_utilization_percent: 40,
    faculty_load_min_hours: 3,
    faculty_load_max_hours: 9,
    section_gap_minutes: 60,
  },
  findings: [
    ...(conflicts
      ? [
          {
            id: 'conflict-1',
            kind: 'conflict',
            title: '1 × room overlap',
            detail: '1 sessions affected.',
            assignment_id: 'a-1',
          },
        ]
      : []),
    { id: 'room-1', kind: 'room', title: 'Room is 90% booked', detail: 'Busy.' },
    { id: 'faculty-1', kind: 'faculty', title: 'An instructor teaches 9 h', detail: 'Load.' },
  ],
});
const advice = (source: 'gemini' | 'deterministic') => ({
  available: true,
  message: 'Validated.',
  ai: { source },
  suggestions: [{ assignment: { ...assignment, day: 2 }, reason: 'Frees the room.' }],
});

function review(focus?: 'conflicts', state?: object) {
  render(
    <MemoryRouter initialEntries={[{ pathname: '/draft', state }]}>
      <Routes>
        <Route path="*" element={<DraftAiReview draft={draft} focus={focus} />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('Gemini AI spotlight', () => {
  it('names the hybrid engine and groups insights into cards', async () => {
    vi.mocked(scheduling.requestDraftAdvice).mockResolvedValue(
      analysis('gemini', false) as never,
    );
    review();
    expect(
      screen.getByRole('heading', { name: 'Gemini AI Schedule Intelligence' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Every move is checked by the deterministic validator')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Run Gemini AI Campus Analysis' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      `campus summary of ${input.offerings!.length} offerings`,
    );

    const hotspots = await screen.findByRole('article', { name: 'Conflict Hotspots' });
    expect(hotspots).toHaveTextContent('No hard conflicts found by the validator.');
    expect(screen.getByRole('article', { name: 'Room Utilization Balance' })).toHaveTextContent(
      '40% of room hours used',
    );
    expect(screen.getByRole('article', { name: 'Faculty Workload Insights' })).toHaveTextContent(
      '3–9 h per week',
    );
  });

  it('goes from a conflict to a verified before-and-after AI card', async () => {
    vi.mocked(scheduling.requestDraftAdvice).mockImplementation((async (
      _id: string,
      kind: string,
    ) => (kind === 'health' ? analysis('gemini', true) : advice('gemini'))) as never);
    review('conflicts');
    fireEvent.click(screen.getByRole('button', { name: 'Get AI Conflict Fixes' }));

    const card = await screen.findByRole('article', { name: 'Validated move 1' });
    expect(card).toHaveTextContent('Fixes 1 × room overlap');
    expect(card).toHaveTextContent('Before: ');
    expect(card).toHaveTextContent('After: ');
    expect(card).toHaveTextContent('Why this helps');
    expect(card).toHaveTextContent('Verified · 0 conflicts');
    expect(card).not.toHaveTextContent('Deterministically');
    expect(within(card).getByRole('button', { name: 'Apply AI Suggestion' })).toBeEnabled();
  });

  it('says so when there is no conflict, and never labels a fallback move as AI', async () => {
    vi.mocked(scheduling.requestDraftAdvice).mockResolvedValue(
      analysis('deterministic', false) as never,
    );
    review('conflicts');
    fireEvent.click(screen.getByRole('button', { name: 'Get AI Conflict Fixes' }));
    expect(await screen.findByText(/no hard conflicts to fix/)).toBeInTheDocument();
    expect(scheduling.requestDraftAdvice).toHaveBeenCalledOnce();

    vi.mocked(scheduling.requestDraftAdvice).mockResolvedValue(advice('deterministic') as never);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a class to move' }), {
      target: { value: first.subject_name },
    });
    fireEvent.click(
      within(screen.getByRole('list', { name: 'Matching classes' })).getAllByRole('button')[0],
    );
    fireEvent.click(screen.getByRole('button', { name: 'Suggest validated moves' }));
    const card = await screen.findByRole('article', { name: 'Validated move 1' });
    expect(card).toHaveTextContent('Why this helps');
    expect(card).not.toHaveTextContent('AI rationale');
    expect(within(card).queryByRole('button', { name: 'Apply AI Suggestion' })).toBeNull();
    expect(within(card).getByRole('button', { name: 'Apply validated move' })).toBeEnabled();
  });

  it('starts one analysis when "Run" was pressed on another page', async () => {
    vi.mocked(scheduling.requestDraftAdvice).mockResolvedValue(
      analysis('gemini', false) as never,
    );
    review(undefined, { runAi: true });

    await screen.findByRole('region', { name: 'Whole-draft analysis' });
    expect(scheduling.requestDraftAdvice).toHaveBeenCalledOnce();
  });
});
