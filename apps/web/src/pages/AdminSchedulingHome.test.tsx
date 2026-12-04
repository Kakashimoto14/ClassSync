import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import * as academic from '../lib/academic-api';
import * as scheduling from '../lib/scheduling-api';
import { timetableRequest } from '../lib/publication-api';
import { AdminSchedulingHome } from './AdminSchedulingHome';
vi.mock('../lib/academic-api', () => ({
  listAcademicPeriods: vi.fn(),
  checkAcademicReadiness: vi.fn(),
}));
vi.mock('../lib/scheduling-api', () => ({
  schedulingSandboxEnabled: true,
  listSchedulingDrafts: vi.fn(),
}));
vi.mock('../lib/publication-api', () => ({ timetableRequest: vi.fn() }));
const period = {
  id: 'p',
  title: 'Sample period',
  revision: 2,
  source: 'development-entered' as const,
  created_at: '2026-10-19T00:00:00Z',
};
const readiness = {
  period,
  ready: true,
  issues: [],
  programs: 1,
  subjects: 2,
  sections: 1,
  faculty: 2,
  offerings: 2,
  eligible_resources: 4,
  inputs: null,
};
beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  vi.mocked(academic.listAcademicPeriods).mockResolvedValue({ periods: [period] });
  vi.mocked(academic.checkAcademicReadiness).mockResolvedValue(readiness);
  vi.mocked(scheduling.listSchedulingDrafts).mockResolvedValue({
    drafts: [],
    has_more: false,
    limit: 25,
    offset: 0,
  });
  vi.mocked(timetableRequest).mockResolvedValue({ periods: [] });
});
it('uses real readiness to lead with generation without claiming publication', async () => {
  render(
    <MemoryRouter>
      <AdminSchedulingHome />
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole('link', { name: 'Generate weekly schedule' }),
  ).toHaveAttribute('href', '/admin/ai-scheduling?period=p');
  expect(screen.getByText('No published timetable is recorded for this period.')).toBeInTheDocument();
  expect(timetableRequest).toHaveBeenCalledWith('sandbox/periods');
});
it('leads blocked periods to requirements rather than a generation promise', async () => {
  vi.mocked(academic.checkAcademicReadiness).mockResolvedValue({
    ...readiness,
    ready: false,
    issues: [
      { severity: 'blocking', code: 'missing_offerings', message: 'Create offerings.' },
      { severity: 'blocking', code: 'missing_operating_hours', message: 'Set permitted hours.' },
      { severity: 'blocking', code: 'section_without_offerings', message: 'Section needs offerings.' },
      { severity: 'blocking', code: 'no_eligible_room', message: 'No suitable classroom' },
    ],
  });
  render(
    <MemoryRouter>
      <AdminSchedulingHome />
    </MemoryRouter>,
  );
  expect(await screen.findByRole('link', { name: 'Resolve next blocker' })).toHaveAttribute(
    'href',
    '/admin/offerings?period=p',
  );
  // One queue lists every blocker in plain words; the fix opens in a drawer, not another page.
  expect(screen.getByRole('list', { name: 'Items that need attention' })).toBeInTheDocument();
  expect(screen.getByText('Section needs offerings.')).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: /^Inspect:/ })).toHaveLength(4);
  expect(screen.queryByRole('link', { name: 'Set up offerings' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Inspect: Set permitted hours.' }));
  const drawer = screen.getByRole('dialog', { name: 'Blocking requirement' });
  expect(within(drawer).getByRole('link', { name: 'Set operating hours' })).toHaveAttribute(
    'href',
    '/admin/scheduling-constraints?period=p',
  );
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Review requirement' })).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Generate weekly schedule' }),
  ).not.toBeInTheDocument();
});
it('keeps failed backend status recoverable without a fake ready state', async () => {
  vi.mocked(academic.listAcademicPeriods).mockRejectedValue(new Error('Gateway unavailable'));
  render(
    <MemoryRouter>
      <AdminSchedulingHome />
    </MemoryRouter>,
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('Gateway unavailable');
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Generate weekly schedule' }),
  ).not.toBeInTheDocument();
});

it('shows period-scoped KPI cards and the publication/draft panels from connected results', async () => {
  render(
    <MemoryRouter>
      <AdminSchedulingHome />
    </MemoryRouter>,
  );
  expect(await screen.findByRole('link', { name: /Active sections 1/ })).toHaveAttribute(
    'href',
    '/admin/sections?period=p',
  );
  expect(screen.getByRole('link', { name: /Subject offerings 2/ })).toHaveAttribute(
    'href',
    '/admin/offerings?period=p',
  );
  expect(screen.getByRole('link', { name: /Schedulable spaces 4/ })).toHaveAttribute(
    'href',
    '/admin/academic/resources?period=p',
  );
  expect(screen.getByRole('link', { name: /Saved drafts 0/ })).toHaveAttribute(
    'href',
    '/admin/schedule-manager/drafts?source=academic',
  );
  expect(screen.getByRole('heading', { name: 'Published timetable' })).toBeInTheDocument();
  expect(screen.getByText('No published timetable is recorded for this period.')).toBeInTheDocument();
  expect(screen.getByText(/No saved draft is recorded/)).toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Scheduling tools' })).not.toBeInTheDocument();
});

it('refreshes connected dashboard records without exposing stale data as a new period', async () => {
  const nextPeriod = { ...period, id: 'p-2', title: 'Next term' };
  vi.mocked(academic.listAcademicPeriods).mockResolvedValue({ periods: [period, nextPeriod] });
  let resolveNext: ((value: typeof readiness) => void) | undefined;
  vi.mocked(academic.checkAcademicReadiness)
    .mockResolvedValueOnce(readiness)
    .mockImplementationOnce(() => new Promise((resolve) => { resolveNext = resolve; }));
  render(
    <MemoryRouter>
      <AdminSchedulingHome />
    </MemoryRouter>,
  );
  expect(await screen.findByRole('link', { name: /Active sections 1/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('combobox', { name: /Academic period/ }));
  fireEvent.click(screen.getByRole('option', { name: /Next term/ }));
  expect(await screen.findByRole('status')).toHaveTextContent('Checking academic readiness');
  expect(screen.queryByRole('link', { name: /Active sections/ })).not.toBeInTheDocument();
  resolveNext?.({ ...readiness, period: nextPeriod, sections: 7 });
  await waitFor(() => expect(screen.getByRole('link', { name: /Active sections 7/ })).toBeInTheDocument());
  expect(vi.mocked(academic.checkAcademicReadiness)).toHaveBeenCalledTimes(2);
});

it('does not label publication as unpublished when its status request fails', async () => {
  vi.mocked(timetableRequest).mockRejectedValue(new Error('Publication service unavailable'));
  render(
    <MemoryRouter>
      <AdminSchedulingHome />
    </MemoryRouter>,
  );
  expect(await screen.findByText('Publication status is unavailable.')).toBeInTheDocument();
  expect(screen.getByText('Unavailable')).toBeInTheDocument();
  expect(screen.queryByText('Unpublished')).not.toBeInTheDocument();
});

it('re-renders from cache with no skeleton after switching away, while revalidating', async () => {
  const client = new QueryClient();
  const page = (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AdminSchedulingHome />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const first = render(page);
  expect(await screen.findByRole('link', { name: 'Generate weekly schedule' })).toBeInTheDocument();
  first.unmount();
  vi.mocked(academic.listAcademicPeriods).mockClear().mockReturnValue(new Promise(() => {}));
  vi.mocked(academic.checkAcademicReadiness).mockReturnValue(new Promise(() => {}));
  render(page);
  expect(screen.getByRole('link', { name: 'Generate weekly schedule' })).toBeInTheDocument();
  expect(screen.queryByText('Loading scheduling data')).not.toBeInTheDocument();
  // Readiness revalidates; the shared term list stays fresh for five minutes (Pass G3).
  await waitFor(() => expect(academic.checkAcademicReadiness).toHaveBeenCalledTimes(2));
  expect(academic.listAcademicPeriods).not.toHaveBeenCalled();
});

it('reflects a published revision in the setup journey even when records changed since the last draft', async () => {
  vi.mocked(timetableRequest).mockResolvedValue({ periods: [{ id: 'p', title: 'Sample period', revision: 2 }] });
  // The newest draft was built on an older academic revision, so it no longer looks "current".
  vi.mocked(scheduling.listSchedulingDrafts).mockResolvedValue({
    drafts: [
      {
        id: 'd1', period_id: 'p', title: 'Draft', created_at: '2026-11-01T00:00:00Z',
        data_version: 'academic:p:revision:1', validated: true,
      },
    ],
    has_more: false,
    limit: 25,
    offset: 0,
  } as never);
  render(
    <MemoryRouter>
      <AdminSchedulingHome />
    </MemoryRouter>,
  );
  const journey = await screen.findByRole('list', { name: 'Administrator setup journey' });
  const steps = within(journey).getAllByRole('listitem');
  expect(within(steps[2]).getByText('Done')).toBeInTheDocument();
  expect(within(steps[3]).getByText('Live · Rev 2')).toBeInTheDocument();
  expect(within(steps[3]).queryByText('Next')).not.toBeInTheDocument();
});
