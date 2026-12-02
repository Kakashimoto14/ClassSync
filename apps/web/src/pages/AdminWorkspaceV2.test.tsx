import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as scheduling from '../lib/scheduling-api';
import { ConflictCenterPage } from './ConflictCenterPage';
import { AdminRoomsDirectory } from './AdminRoomsDirectory';
import { setActivePeriod } from '../lib/active-period';

vi.mock('../lib/scheduling-api', () => ({
  schedulingSandboxEnabled: true,
  listSchedulingDrafts: vi.fn(),
  loadSchedulingDraft: vi.fn(),
  validateWeeklySchedule: vi.fn(),
  requestDraftAdvice: vi.fn(),
  saveDraftRevision: vi.fn(),
}));

const input = {
  period_id: 'p1',
  programs: [{ id: 'bsit', acronym: 'BSIT' }],
  sections: [{ id: 's1', program_id: 'bsit', year_level: 3, section_letter: 'A' }],
  offerings: [
    { id: 'o1', subject_name: 'Data Structures' },
    { id: 'o2', subject_name: 'Web Systems' },
  ],
  teachers: [
    { id: 't1', name: 'Prof. Reyes' },
    { id: 't2', name: 'Prof. Santos' },
  ],
  rooms: [
    { id: 'r1', name: 'NB-204' },
    { id: 'r3', name: 'SB-110' },
  ],
};
const a1 = { id: 'assignment-one', offering_id: 'o1', day: 0, start: 480, end: 570, room_id: 'r1', teacher_id: 't1', section_id: 's1', subject_id: 'o1' };
const a2 = { id: 'assignment-two', offering_id: 'o2', day: 0, start: 510, end: 600, room_id: 'r1', teacher_id: 't2', section_id: 's1', subject_id: 'o2' };
const detail = (id: string, title: string) =>
  ({
    id,
    title,
    period_id: 'p1',
    input_snapshot: input,
    generation_result: { assignments: [a1, a2], coverage: [], solver_status: 'feasible' },
  }) as never;
const conflicts = {
  valid: false,
  hard_conflict_count: 2,
  coverage: [],
  conflicts: [
    { code: 'room_overlap', message: 'assignment-one and assignment-two share a room.', assignment_ids: ['assignment-one', 'assignment-two'] },
    { code: 'teacher_overlap', message: 'A teacher is double booked.', assignment_ids: ['assignment-one'] },
  ],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(scheduling.listSchedulingDrafts).mockResolvedValue({
    drafts: [{ id: 'd1', title: 'First draft', period_id: 'p1', created_at: '2026-11-20T00:00:00Z' }],
    has_more: false,
    limit: 25,
    offset: 0,
  } as never);
  vi.mocked(scheduling.loadSchedulingDraft).mockImplementation(async (id: string) =>
    detail(id, id === 'd2' ? 'First draft · revised' : 'First draft'),
  );
  vi.mocked(scheduling.validateWeeklySchedule).mockResolvedValue(conflicts as never);
});

const page = () =>
  render(
    <MemoryRouter>
      <Routes>
        <Route path="*" element={<ConflictCenterPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe('Conflict Center split workflow', () => {
  it('opens on the latest draft of the Active Academic Period chosen elsewhere', async () => {
    sessionStorage.clear();
    setActivePeriod('p2');
    vi.mocked(scheduling.listSchedulingDrafts).mockResolvedValue({
      drafts: [
        { id: 'd1', title: 'Term one', period_id: 'p1', created_at: '2026-11-20T00:00:00Z' },
        { id: 'd9', title: 'Term two', period_id: 'p2', created_at: '2026-11-19T00:00:00Z' },
      ],
      has_more: false, limit: 25, offset: 0,
    } as never);
    page();
    await waitFor(() => expect(scheduling.loadSchedulingDraft).toHaveBeenCalledWith('d9', 'academic'));
    expect(scheduling.loadSchedulingDraft).not.toHaveBeenCalledWith('d1', 'academic');
    sessionStorage.clear();
  });

  it('checks as soon as a draft opens and lists each conflict in plain words', async () => {
    page();
    const table = await screen.findByRole('table', { name: 'Conflicts' });
    expect(scheduling.validateWeeklySchedule).toHaveBeenCalledTimes(1);
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('Room overlap')).toBeInTheDocument();
    // Session identifiers are replaced by their subject, section, time and room.
    expect(within(table).queryByText(/assignment-one/)).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Validation summary' })).toHaveTextContent('Hard conflicts');
  });

  it('filters by type and search, shows chips, and clears everything at once', async () => {
    page();
    await screen.findByRole('table', { name: 'Conflicts' });
    fireEvent.click(screen.getByRole('combobox', { name: /Conflict type/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Teacher overlap' }));
    expect(screen.getByRole('button', { name: 'Remove filter Type: Teacher overlap' })).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(2);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search conflicts' }), { target: { value: 'zzz' } });
    expect(await screen.findByText('No conflicts match these filters')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Clear all/ })[0]);
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });

  it('resolves a conflict in a drawer: find fixes, apply, and land on a verified draft with a confirmation', async () => {
    vi.mocked(scheduling.requestDraftAdvice).mockResolvedValue({
      available: true,
      message: 'One validated move.',
      ai: { source: 'deterministic', reason_code: 'not_configured' },
      suggestions: [{ assignment: { ...a2, room_id: 'r3' }, reason: 'SB-110 is free.' }],
    } as never);
    vi.mocked(scheduling.saveDraftRevision).mockResolvedValue(detail('d2', 'First draft · revised'));
    page();
    await screen.findByRole('table', { name: 'Conflicts' });
    fireEvent.click(screen.getByRole('button', { name: 'Resolve: Room overlap' }));
    const drawer = within(screen.getByRole('dialog', { name: 'Resolve conflict' }));
    const apply = drawer.getByRole('button', { name: 'Apply validated move' });
    // No move can be applied before one is chosen.
    expect(apply).toBeDisabled();
    fireEvent.click(drawer.getAllByRole('button', { name: /^Find fixes by moving/ })[1]);
    expect(await drawer.findByText(/Deterministically verified/)).toBeInTheDocument();
    expect(drawer.getByText('Saves a new draft. Nothing is published.')).toBeInTheDocument();
    // Only one solid action in the drawer.
    expect(document.querySelectorAll('.drawer .button--primary')).toHaveLength(1);
    vi.mocked(scheduling.validateWeeklySchedule).mockResolvedValue({ valid: true, hard_conflict_count: 0, conflicts: [], coverage: [] } as never);
    fireEvent.click(apply);
    await waitFor(() => expect(scheduling.saveDraftRevision).toHaveBeenCalledTimes(1));
    expect(vi.mocked(scheduling.saveDraftRevision).mock.calls[0][1].assignments.find((a) => a.id === a2.id)?.room_id).toBe('r3');
    expect(await screen.findByText(/Verified · 0 hard conflicts/)).toBeInTheDocument();
    expect(screen.getByText('Move applied')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps a failed advisor call recoverable with a Retry inside the drawer', async () => {
    vi.mocked(scheduling.requestDraftAdvice)
      .mockRejectedValueOnce(Object.assign(new Error('Advisor is warming up.'), { status: 503 }))
      .mockResolvedValueOnce({ available: true, message: 'ok', ai: { source: 'deterministic' }, suggestions: [] } as never);
    page();
    await screen.findByRole('table', { name: 'Conflicts' });
    fireEvent.click(screen.getByRole('button', { name: 'Resolve: Teacher overlap' }));
    fireEvent.click(screen.getByRole('button', { name: /^Find fixes by moving/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Advisor is warming up.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/No valid move exists/)).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('never shows a clear state when validation was not confirmed', async () => {
    vi.mocked(scheduling.validateWeeklySchedule).mockRejectedValue(new Error('Validation service unavailable'));
    page();
    expect(await screen.findByRole('alert')).toHaveTextContent('Validation service unavailable');
    expect(screen.queryByText(/Verified ·/)).not.toBeInTheDocument();
  });
});

describe('AdminRoomsDirectory', () => {
  const rooms = [
    { id: 'r1', name: 'NB-204', building: 'New Building', floor: '2', location: null, room_type: 'Lecture room', capacity: 45, equipment: ['Projector'] },
    { id: 'r2', name: 'SB-110', building: 'South Building', floor: null, location: null, room_type: null, capacity: null, equipment: [] },
  ];
  const records = [
    { id: 'c1', date: '2026-12-07', starts_at: '2026-12-07T08:00:00+08:00', ends_at: '2026-12-07T09:30:00+08:00', subject: { code: 'IT214', name: 'Data Structures' }, section: { name: 'BSIT 3A' }, room: { id: 'r1', name: 'NB-204' } },
  ] as never;
  const show = (extra: Record<string, string> = {}) => {
    const onFilter = vi.fn();
    render(
      <MemoryRouter>
        <AdminRoomsDirectory
          rooms={rooms}
          records={records}
          period="p1"
          periodOptions={[{ value: 'p1', label: 'AY 2026–2027' }]}
          onPeriod={() => {}}
          building={extra.building ?? ''}
          query={extra.q ?? ''}
          onFilter={onFilter}
          roomPath={(id) => `/admin/rooms/detail?id=${id}`}
        />
      </MemoryRouter>,
    );
    return onFilter;
  };

  it('shows what each room holds and how busy it is, without raw identifiers', () => {
    show();
    const table = screen.getByRole('table', { name: 'Rooms' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('Not verified')).toBeInTheDocument();
    expect(within(table).getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.getByRole('list', { name: 'Room directory summary' })).toHaveTextContent('1/2');
  });

  it('opens a drawer with the room’s details and classes, and Close leaves the list untouched', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Details for NB-204' }));
    const drawer = within(screen.getByRole('dialog', { name: 'NB-204' }));
    expect(drawer.getByText('Projector')).toBeInTheDocument();
    expect(drawer.getByText(/Data Structures · BSIT 3A/)).toBeInTheDocument();
    expect(drawer.getByRole('link', { name: 'Open room page' })).toHaveAttribute('href', '/admin/rooms/detail?id=r1');
    fireEvent.click(drawer.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Rooms' })).toBeInTheDocument();
  });

  it('names the active filter in a chip and offers a way out when nothing matches', () => {
    const onFilter = show({ building: 'Annex' });
    expect(screen.getByText('No matching rooms')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Clear all/ })[0]);
    expect(onFilter).toHaveBeenCalledWith('building', '');
  });
});
