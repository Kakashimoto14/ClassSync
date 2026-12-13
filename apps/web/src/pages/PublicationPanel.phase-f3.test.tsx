/** Phase F3: Review & Publish is inline, date-checked, confirmed and recoverable (D4). */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import type { DraftDetail } from '../lib/scheduling-api';
import { PublicationPanel } from './PublicationPanel';

const server = vi.hoisted(() => ({
  timetable: vi.fn(),
  academic: vi.fn(),
  readiness: vi.fn(),
  generate: vi.fn(),
  save: vi.fn(),
}));
vi.mock('../config/runtime-config', () => ({ appMode: 'institutional' }));
vi.mock('../lib/institutional-api', () => ({ institutionalRequest: vi.fn() }));
vi.mock('../lib/publication-api', () => ({ timetableRequest: server.timetable }));
vi.mock('../lib/academic-api', () => ({
  loadAcademicPeriod: server.academic,
  checkAcademicReadiness: server.readiness,
  generateAcademicSchedule: server.generate,
}));
vi.mock('../lib/scheduling-api', () => ({ saveSchedulingDraft: server.save }));
vi.mock('./OccurrenceExceptionEditor', () => ({ OccurrenceExceptionEditor: () => null }));

const draft = {
  id: 'stale-draft',
  title: 'First term — Draft',
  period_id: 'period-a',
  input_snapshot: { synthetic: false },
} as unknown as DraftDetail;
const calendar = { effective_start: '2026-08-03', effective_end: '2026-12-18', exceptions: [] };
let publishResult: () => Promise<unknown>;
let reviewResult: () => Promise<unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  server.academic.mockResolvedValue({ period: { revision: 4, calendar } });
  reviewResult = async () => ({ sections: 2, teachers: 3, rooms: 4, occurrences: 120 });
  publishResult = async () => ({ id: 'v2', draft_id: 'stale-draft', revision: 2, calendar });
  server.timetable.mockImplementation((path: string) =>
    path.startsWith('history/')
      ? Promise.resolve({ versions: [] })
      : path === 'publish'
        ? publishResult()
        : reviewResult(),
  );
});

function Location() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}
function open() {
  render(
    <MemoryRouter initialEntries={['/admin/schedule-manager/drafts/stale-draft']}>
      <Routes>
        <Route path="*" element={<PublicationPanel draft={draft} source="academic" />} />
      </Routes>
      <Location />
    </MemoryRouter>,
  );
}
const revalidate = () => screen.getByRole('button', { name: 'Revalidate for publication' });
const publish = () => screen.getByRole('button', { name: 'Publish reviewed timetable' });
const published = () => server.timetable.mock.calls.filter(([path]) => path === 'publish');
async function ready() {
  await waitFor(() => expect(revalidate()).toBeEnabled());
}

it('shows the review step without anything to expand', async () => {
  open();

  expect(screen.getByRole('heading', { name: 'Review and publish' })).toBeInTheDocument();
  await ready();
  expect(revalidate().closest('details')).toBeNull();
  expect(screen.queryByText('Review publication')).not.toBeInTheDocument();
});

it('rejects effective dates outside the saved term before asking the server', async () => {
  open();
  await ready();
  const end = screen.getByLabelText('Effective end');

  fireEvent.change(end, { target: { value: '2027-01-15' } });
  expect(end).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByText(/within the term, 2026-08-03 to 2026-12-18/)).toBeInTheDocument();
  expect(revalidate()).toBeDisabled();

  fireEvent.change(end, { target: { value: '2026-08-01' } });
  expect(screen.getByText(/end date must not be before the start/i)).toBeInTheDocument();
  expect(revalidate()).toBeDisabled();
});

it('publishes only after an explicit confirmation', async () => {
  open();
  await ready();
  fireEvent.click(revalidate());
  await waitFor(() => expect(publish()).toBeEnabled());

  fireEvent.click(publish());
  const confirm = screen.getByRole('group', { name: 'Confirm publication' });
  expect(confirm).toHaveTextContent('2026-08-03');
  expect(confirm).toHaveTextContent('120 dated sessions');
  expect(published()).toHaveLength(0);

  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('group', { name: 'Confirm publication' })).not.toBeInTheDocument();
  fireEvent.click(publish());
  fireEvent.click(screen.getByRole('button', { name: 'Confirm and publish' }));
  await waitFor(() => expect(published()).toHaveLength(1));
});

it('explains stale academic inputs and regenerates a fresh draft in one click', async () => {
  reviewResult = () =>
    Promise.reject(
      Object.assign(new Error('Saved draft does not match the current academic constraints.'), {
        status: 409,
        serverCode: 'academic_input_changed',
      }),
    );
  server.readiness.mockResolvedValue({
    ready: true,
    issues: [],
    period: { id: 'period-a', revision: 7, title: 'First term' },
  });
  server.generate.mockResolvedValue({
    run_id: 'run-2',
    input_hash: 'a'.repeat(64),
    solver_status: 'feasible',
    validation: { valid: true },
  });
  server.save.mockResolvedValue({ id: 'fresh-draft' });
  open();
  await ready();
  fireEvent.click(revalidate());

  const recovery = await screen.findByRole('region', { name: 'This draft is out of date' });
  expect(recovery).toHaveTextContent(/Enrollments, offerings, faculty, rooms or rules changed/);
  expect(recovery).toHaveTextContent(/current published timetable is unchanged/i);
  expect(publish()).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Regenerate draft from current data' }));

  await waitFor(() =>
    expect(screen.getByTestId('location')).toHaveTextContent(
      '/admin/schedule-manager/drafts/fresh-draft?source=academic',
    ),
  );
  expect(server.generate).toHaveBeenCalledWith('period-a', 7);
  expect(server.save).toHaveBeenCalledWith(
    expect.objectContaining({ run_id: 'run-2', input_hash: 'a'.repeat(64) }),
    'academic',
  );
});

it('sends the administrator to the missing items when regeneration is not possible', async () => {
  reviewResult = () =>
    Promise.reject(
      Object.assign(new Error('stale'), { status: 409, serverCode: 'academic_input_changed' }),
    );
  server.readiness.mockResolvedValue({
    ready: false,
    issues: [{ severity: 'blocking', code: 'missing_faculty', message: 'Assign faculty.' }],
    period: { id: 'period-a', revision: 7 },
  });
  open();
  await ready();
  fireEvent.click(revalidate());
  fireEvent.click(
    await screen.findByRole('button', { name: 'Regenerate draft from current data' }),
  );

  expect(await screen.findByText(/1 item must be fixed before a new draft/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Show what to fix' })).toHaveAttribute(
    'href',
    '/admin/ai-scheduling?period=period-a',
  );
  expect(server.generate).not.toHaveBeenCalled();
});

it('hides disabled publish actions when already published and replaces raw Firebase UIDs in audit history', async () => {
  server.timetable.mockImplementation((path: string) =>
    path.startsWith('history/')
      ? Promise.resolve({
          versions: [
            {
              id: 'v1',
              draft_id: 'stale-draft',
              revision: 1,
              status: 'published',
              actor: 'soM1ym61AbCdEfGhIjKlMnOpQr',
              created_at: '2026-12-01T08:00:00Z',
              calendar,
            },
          ],
        })
      : reviewResult(),
  );
  open();
  await screen.findByRole('button', { name: 'Prepare revised version' });
  expect(screen.queryByRole('button', { name: 'Revalidate for publication' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Publish reviewed timetable' })).not.toBeInTheDocument();
  expect(document.body.textContent).not.toContain('soM1ym61');
  expect(document.body.textContent).toContain('Administrator');
});
