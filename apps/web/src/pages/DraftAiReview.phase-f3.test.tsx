/** Phase F3: the AI panel proves whether Gemini ran and applies only validated moves. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import scenario from '../../../../services/scheduling/scenarios/synthetic-week.json';
import * as api from '../lib/scheduling-api';
import type { Assignment, GenerationInput } from '../../../../packages/shared-types/src/scheduling';
import { DraftAiReview } from './DraftAiReview';

vi.mock('../lib/scheduling-api', () => ({
  requestDraftAdvice: vi.fn(),
  saveDraftRevision: vi.fn(),
}));

const input = scenario as GenerationInput;
const rooms = input.rooms!;
const offerings = input.offerings!;
const teacher = input.teachers![0];
const assignments: Assignment[] = Array.from({ length: 250 }, (_, index) => {
  const offering = offerings[index % offerings.length];
  return {
    id: `assignment-${index}`,
    offering_id: offering.id,
    day: index % 6,
    start: 480 + 30 * (index % 4),
    end: 660 + 30 * (index % 4),
    room_id: rooms[0].id,
    teacher_id: teacher.id,
    section_id: offering.section_id,
    subject_id: offering.subject_id,
  };
});
const draft = {
  id: 'draft-1',
  title: 'First term — Draft',
  input_snapshot: input,
  generation_result: { assignments },
} as unknown as api.DraftDetail;

const gemini = { source: 'gemini', model: 'gemini-3.5-flash-lite', latency_ms: 1240 };
const health = {
  available: true,
  message: 'Gemini notes are advisory; verify each change before saving.',
  ai: gemini,
  metrics: {
    sessions: 250,
    hard_conflicts: 0,
    room_utilization_percent: 71,
    faculty_load_min_hours: 6,
    faculty_load_max_hours: 24,
    section_gap_minutes: 1320,
  },
  findings: [
    {
      id: 'gap-1',
      kind: 'gap',
      title: 'BSIT-1A waits 180 min on Monday',
      detail: '2 classes from 07:00 to 16:00.',
      assignment_id: 'assignment-7',
      rationale: 'Pull the afternoon class earlier.',
    },
  ],
};
const move = { ...assignments[7], room_id: rooms[1].id, day: 2, start: 600, end: 780 };
const conflict = {
  available: true,
  message: 'Ranked by Gemini. Each move already passed deterministic validation.',
  ai: gemini,
  suggestions: [{ assignment: move, reason: 'Closes the long gap.' }],
};

beforeEach(() => vi.clearAllMocks());

function Location() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}
function open() {
  render(
    <MemoryRouter initialEntries={['/admin/schedule-manager/drafts/draft-1']}>
      <Routes>
        <Route path="*" element={<DraftAiReview draft={draft} />} />
      </Routes>
      <Location />
    </MemoryRouter>,
  );
}

it('offers a searchable class picker instead of listing every session', () => {
  open();

  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  expect(screen.queryAllByRole('option')).toHaveLength(0);
  const search = screen.getByRole('searchbox', { name: 'Find a class to move' });
  fireEvent.change(search, { target: { value: offerings[0].subject_name } });
  const matches = within(screen.getByRole('list', { name: 'Matching classes' })).getAllByRole(
    'button',
  );
  expect(matches.length).toBeGreaterThan(0);
  expect(matches.length).toBeLessThanOrEqual(8);
  expect(screen.getByRole('button', { name: 'Suggest validated moves' })).toBeDisabled();
  fireEvent.click(matches[0]);
  expect(matches[0]).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Suggest validated moves' })).toBeEnabled();
});

it('leads with a plain headline, one source chip, the model, metrics and the rationale', async () => {
  vi.mocked(api.requestDraftAdvice).mockResolvedValue(health as never);
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Run Gemini AI Campus Analysis' }));

  const result = await screen.findByRole('region', { name: 'Whole-draft analysis' });
  expect(within(result).getByRole('heading', { name: '1 quick improvement found' })).toBeVisible();
  // The source is named once, in the header; the block only keeps the evidence.
  expect(screen.getAllByText('Live Gemini + Validator')).toHaveLength(1);
  expect(screen.queryByText('AI-Analyzed')).not.toBeInTheDocument();
  expect(result).toHaveTextContent('gemini-3.5-flash-lite · 1.2 s');
  expect(result).toHaveTextContent('Room use 71%');
  expect(result).toHaveTextContent('Faculty load 6–24 h');
  expect(result).toHaveTextContent('Pull the afternoon class earlier.');
  expect(api.requestDraftAdvice).toHaveBeenCalledWith('draft-1', 'health', undefined);
});

it.each([
  ['not_configured', 'Gemini is not configured'],
  ['provider_timeout', 'Gemini did not answer in time'],
  ['provider_http_429', 'Gemini is rate limited'],
  ['invalid_response', 'did not match the validated options'],
])('labels a %s fallback honestly', async (reason, text) => {
  vi.mocked(api.requestDraftAdvice).mockResolvedValue({
    ...health,
    available: false,
    ai: { source: 'deterministic', model: null, latency_ms: null, reason_code: reason },
    findings: [{ ...health.findings[0], rationale: null }],
  } as never);
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Run Gemini AI Campus Analysis' }));

  const result = await screen.findByRole('region', { name: 'Whole-draft analysis' });
  // One chip in the header, and one sentence saying why and how to try again.
  expect(screen.getAllByText('Deterministic Fallback')).toHaveLength(1);
  expect(screen.queryByText('AI-Analyzed')).not.toBeInTheDocument();
  expect(result).toHaveTextContent(text);
  expect(result).toHaveTextContent('The built-in checks answered instead.');
  expect(result).not.toHaveTextContent('gemini-3.5-flash-lite');
});

it('shows a before and after card and applies it as a new draft without reloading', async () => {
  vi.mocked(api.requestDraftAdvice).mockImplementation((async (_id: string, kind: string) =>
    kind === 'health' ? health : conflict) as unknown as typeof api.requestDraftAdvice);
  vi.mocked(api.saveDraftRevision).mockResolvedValue({ id: 'draft-2' } as never);
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Run Gemini AI Campus Analysis' }));
  // A finding leads straight to the validated moves for its class.
  fireEvent.click(await screen.findByRole('button', { name: /^Find a better slot/ }));

  const card = await screen.findByRole('article', { name: 'Validated move 1' });
  expect(api.requestDraftAdvice).toHaveBeenLastCalledWith('draft-1', 'conflict', {
    assignment_id: 'assignment-7',
    addresses: 'gap',
  });
  // Time and room are one before → after pill, in 12-hour time.
  expect(card).toHaveTextContent(`Before: Tue 9:30 AM · ${rooms[0].name}`);
  expect(card).toHaveTextContent(`After: Wed 10:00 AM · ${rooms[1].name}`);
  expect(card).toHaveTextContent('Why this helps');
  expect(card).toHaveTextContent('Closes the long gap.');
  expect(card).toHaveTextContent('Verified · 0 conflicts');
  expect(card).not.toHaveTextContent('Deterministically');
  expect(screen.getAllByText('Ranked by Gemini')).toHaveLength(1);
  fireEvent.click(within(card).getByRole('button', { name: 'Apply AI Suggestion' }));

  await waitFor(() =>
    expect(screen.getByTestId('location')).toHaveTextContent(
      '/admin/schedule-manager/drafts/draft-2?source=academic',
    ),
  );
  const [, body] = vi.mocked(api.saveDraftRevision).mock.calls[0];
  expect(body.assignments).toHaveLength(250);
  expect(body.assignments.find((item) => item.id === 'assignment-7')).toEqual(move);
});

const progress = () => document.querySelector('.ai-scan') as HTMLElement;

it('shows progress while Gemini works and starts a fresh attempt on every click', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    let release: (value: unknown) => void = () => {};
    vi.mocked(api.requestDraftAdvice).mockImplementation(
      () => new Promise((resolve) => (release = resolve)) as never,
    );
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Run Gemini AI Campus Analysis' }));
    expect(progress()).toHaveTextContent('Asking Gemini to review the campus summary');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9000);
    });
    expect(progress()).toHaveTextContent('Still working.');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(17000);
    });
    expect(progress()).toHaveTextContent('the built-in checks take over');
    await act(async () => release(health));
    await screen.findByRole('region', { name: 'Whole-draft analysis' });

    // A second click clears the old answer and asks again; nothing is remembered.
    fireEvent.click(screen.getByRole('button', { name: 'Run Gemini AI Campus Analysis' }));
    expect(screen.queryByRole('region', { name: 'Whole-draft analysis' })).not.toBeInTheDocument();
    expect(api.requestDraftAdvice).toHaveBeenCalledTimes(2);
    await act(async () => release(health));
    await screen.findByRole('region', { name: 'Whole-draft analysis' });
  } finally {
    vi.useRealTimers();
  }
});
