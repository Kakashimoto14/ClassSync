import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { SchedulingRulesPage } from './SchedulingRulesPage';
import { PolishSummary } from './PolishSummary';

const api = vi.hoisted(() => ({
  list: vi.fn(),
  load: vi.fn(),
  save: vi.fn(),
  calendar: vi.fn(),
}));
vi.mock('../lib/academic-api', () => ({
  listAcademicPeriods: api.list,
  loadAcademicPeriod: api.load,
  saveAcademicRecord: api.save,
  saveAcademicCalendar: api.calendar,
}));

const period = { id: 'p1', title: 'Term one', revision: 3, source: 'institutional' };
const rules = {
  id: 'rules',
  kind: 'constraints',
  transition_buffer_minutes: 10,
  operating_windows: [{ day: 0, start: 420, end: 1260 }],
};
const snapshot = { period, records: [{ record: rules, revision: 2 }] };

beforeEach(() => {
  vi.clearAllMocks();
  api.list.mockResolvedValue({ periods: [period] });
  api.load.mockResolvedValue(snapshot);
  api.save.mockResolvedValue(snapshot);
  api.calendar.mockResolvedValue(snapshot);
});
const open = () =>
  render(
    <MemoryRouter initialEntries={['/admin/institutional-rules?period=p1']}>
      <SchedulingRulesPage />
    </MemoryRouter>,
  );

it('saves day-shape rules and the pattern default without touching other constraints', async () => {
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Fill commuter defaults' }));
  const longest = screen.getByLabelText('Longest day, first class to last (hours)');
  expect(longest).toHaveValue(9);
  fireEvent.change(longest, { target: { value: '10' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save rules' }));
  await waitFor(() => expect(api.save).toHaveBeenCalledOnce());
  expect(api.save).toHaveBeenCalledWith('p1', {
    expected_revision: 2,
    record: {
      ...rules,
      daily_shape: {
        min_sessions_per_active_day: 2,
        max_sessions_per_day: 4,
        max_daily_span_minutes: 600,
      },
      pattern_policy_180: 'flexible',
    },
  });
  expect(await screen.findByRole('status')).toHaveTextContent('Rules saved');
});

it('keeps the entered values and offers a reload when a save is rejected', async () => {
  api.save.mockRejectedValue(new Error('This record changed. Reload before saving.'));
  open();
  fireEvent.change(await screen.findByLabelText('Most classes on a class day'), {
    target: { value: '3' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save rules' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Reload before saving');
  expect(screen.getByLabelText('Most classes on a class day')).toHaveValue(3);
  fireEvent.click(screen.getByRole('button', { name: 'Reload saved rules' }));
  await waitFor(() => expect(api.load).toHaveBeenCalledTimes(2));
});

it('reports the before and after measures and each section-day still outside them', () => {
  const metrics = {
    orphan_section_days: 6,
    short_section_days: 6,
    over_span_section_days: 5,
    over_max_section_days: 0,
    max_span_minutes: 840,
    lectures_in_specialized_rooms: 0,
    faculty_clopenings: 2,
    idle_gap_minutes: 600,
  };
  render(
    <PolishSummary
      input={{
        period_id: 'p1',
        data_version: 'v',
        scope_description: 's',
        programs: [{ id: 'bsit', acronym: 'BSIT', name: 'IT', institute: 'ICS' }],
        sections: [{ id: 's1', program_id: 'bsit', year_level: 3, section_letter: 'A' }],
      }}
      report={{
        moves: 4,
        evaluations: 100,
        elapsed_ms: 12,
        truncated: false,
        before: metrics,
        after: { ...metrics, orphan_section_days: 0, max_span_minutes: 630 },
        unmet: [
          { section_id: 's1', day: 4, sessions: 3, span_minutes: 630, issues: ['over_span'] },
        ],
      }}
    />,
  );
  const row = screen.getByRole('row', { name: /One-class section-days/ });
  expect(within(row).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['6', '0']);
  expect(screen.getByText(/BSIT-3A · Friday: 3 classes over 10.5 h/)).toHaveTextContent(
    'day too long',
  );
});

const calendar = {
  academic_year: '2026-2027',
  semester: 'first',
  effective_start: '2026-08-10',
  effective_end: '2026-12-18',
  timezone: 'Asia/Manila',
  instructional_days: [0, 1, 2, 3, 4, 5],
  phases: [],
  exceptions: [],
  published_version: null,
};

it('previews the rule in plain English as it is built and saves it with the other rules', async () => {
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Add a rule' }));
  fireEvent.click(screen.getByLabelText('Sunday'));
  fireEvent.change(screen.getByLabelText('Subject code starts with'), { target: { value: 'nstp' } });
  expect(screen.getByText('Sunday allows NSTP subjects only.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add rule' }));
  expect(await screen.findByRole('list', { name: 'Saved institutional rules' })).toHaveTextContent(
    'Sunday allows NSTP subjects only.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save rules' }));
  await waitFor(() => expect(api.save).toHaveBeenCalledOnce());
  const sent = api.save.mock.calls[0][1].record;
  expect(sent.custom_rules).toEqual([
    {
      id: 'allow-only',
      kind: 'allow_only',
      active: true,
      days: [6],
      match: { code_prefixes: ['NSTP'] },
    },
  ]);
});

it('refuses an incomplete rule with a clear reason and adds nothing', async () => {
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Add a rule' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add rule' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose at least one day');
  expect(screen.queryByRole('list', { name: 'Saved institutional rules' })).toBeNull();
});

it('adds a preset, turns a rule off and deletes it', async () => {
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Preset: Sunday = NSTP only' }));
  const list = screen.getByRole('list', { name: 'Saved institutional rules' });
  expect(list).toHaveTextContent('Sunday allows NSTP subjects only.');
  fireEvent.click(within(list).getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Save rules' }));
  await waitFor(() => expect(api.save).toHaveBeenCalledOnce());
  expect(api.save.mock.calls[0][1].record.custom_rules[0].active).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: /Delete rule/ }));
  expect(screen.queryByRole('list', { name: 'Saved institutional rules' })).toBeNull();
});

it('warns when a rule day has no teaching window and adds Sunday in one explicit click', async () => {
  api.load.mockResolvedValue({ period: { ...period, calendar }, records: snapshot.records });
  api.save.mockResolvedValue({ period: { ...period, calendar }, records: snapshot.records });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Preset: Sunday = NSTP only' }));
  expect(screen.getByText('Sunday has no teaching window')).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Add Sunday teaching window (7:00 AM–5:00 PM)' }),
  );
  await waitFor(() => expect(api.calendar).toHaveBeenCalledOnce());
  // Only the saved teaching hours change; the unsaved preset rule is not written yet.
  const record = api.save.mock.calls[0][1].record;
  expect(record.operating_windows).toEqual([
    { day: 0, start: 420, end: 1260 },
    { day: 6, start: 420, end: 1020 },
  ]);
  expect(record.operating_windows_verified).toBe(false);
  expect(record.custom_rules).toBeUndefined();
  expect(api.calendar.mock.calls[0][1].calendar.instructional_days).toEqual([0, 1, 2, 3, 4, 5, 6]);
  expect(await screen.findByText(/Sunday added as an instructional day/)).toBeInTheDocument();
});

it('says so when the Sunday window saved but the calendar did not', async () => {
  api.load.mockResolvedValue({ period: { ...period, calendar }, records: snapshot.records });
  api.save.mockResolvedValue({ period: { ...period, calendar }, records: snapshot.records });
  api.calendar.mockRejectedValue(new Error('Calendar is locked'));
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Preset: Sunday = NSTP only' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Add Sunday teaching window (7:00 AM–5:00 PM)' }),
  );
  expect(await screen.findByText(/could not be added as an instructional day: Calendar is locked/)).toBeInTheDocument();
});

it('starts on the active period instead of asking for one, and offers no blank choice', async () => {
  const second = { id: 'p2', title: 'Term two', revision: 1, source: 'institutional' };
  api.list.mockResolvedValue({ periods: [period, second] });
  api.load.mockImplementation(async (id: string) => ({ ...snapshot, period: id === 'p2' ? second : period }));
  sessionStorage.setItem('classsync.active-period', 'p2');
  render(
    <MemoryRouter initialEntries={['/admin/academic/rules']}>
      <SchedulingRulesPage />
    </MemoryRouter>,
  );
  const picker = await screen.findByRole('combobox', { name: 'Academic period' });
  await waitFor(() => expect(picker).toHaveValue('p2'));
  expect(within(picker).queryByRole('option', { name: 'Choose a period' })).not.toBeInTheDocument();
  expect(api.load).toHaveBeenCalledWith('p2');
  expect(screen.getByRole('heading', { name: 'Rules & Constraints', level: 1 })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Overview & Stages' })).toHaveAttribute('href', expect.stringContaining('/admin/academic'));
  sessionStorage.removeItem('classsync.active-period');
});
