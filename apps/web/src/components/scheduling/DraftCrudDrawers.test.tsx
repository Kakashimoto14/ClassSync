import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DraftDetail, GenerationInput, GenerationResult } from '../../lib/scheduling-api';

const mocks = vi.hoisted(() => ({
  loadSchedulingDraft: vi.fn(),
  saveDraftRevision: vi.fn(),
  saveRunRevision: vi.fn(),
  validateWeeklySchedule: vi.fn(),
  requestDraftAdvice: vi.fn(),
  loadAcademicPeriod: vi.fn(),
  saveAcademicRecord: vi.fn(),
  publishBlockedReason: '' as string | undefined,
}));

vi.mock('../../config/runtime-config', async () => {
  const { capabilitiesFor } = await import('../../config/app-mode');
  return { appMode: 'institutional', capabilities: capabilitiesFor('institutional') };
});

vi.mock('../../lib/scheduling-api', () => ({
  schedulingSandboxEnabled: false,
  loadSchedulingDraft: mocks.loadSchedulingDraft,
  listSchedulingDrafts: vi.fn(),
  saveSchedulingDraft: vi.fn(),
  saveDraftRevision: mocks.saveDraftRevision,
  saveRunRevision: mocks.saveRunRevision,
  validateWeeklySchedule: mocks.validateWeeklySchedule,
  requestDraftAdvice: mocks.requestDraftAdvice,
}));

vi.mock('../../lib/academic-api', () => ({
  loadAcademicPeriod: mocks.loadAcademicPeriod,
  saveAcademicRecord: mocks.saveAcademicRecord,
}));

vi.mock('../../lib/publication-api', () => ({
  timetableRequest: vi.fn().mockResolvedValue({ versions: [] }),
}));

vi.mock('../../pages/PublicationPanel', () => ({
  PublicationPanel: ({ blockedReason }: { blockedReason?: string }) => {
    mocks.publishBlockedReason = blockedReason;
    return (
      <div data-testid="publication-panel">
        {blockedReason ? <p role="alert">{blockedReason}</p> : <p>Publish ready</p>}
      </div>
    );
  },
}));

import { SavedDraftDetailPage } from '../../pages/SchedulingDraftPages';

const baseInput: GenerationInput = {
  period_id: 'period-2026-1',
  data_version: 'v1',
  scope_description: 'Test institutional term',
  synthetic: false,
  operating_windows: [
    { day: 0, start: 420, end: 1140 },
    { day: 1, start: 420, end: 1140 },
    { day: 2, start: 420, end: 1140 },
  ],
  programs: [{ id: 'prog-bsit', acronym: 'BSIT', name: 'BS Information Technology', institute: 'ICS' }],
  sections: [
    { id: 'sec-1a', program_id: 'prog-bsit', year_level: 1, section_letter: 'A' },
    { id: 'sec-1b', program_id: 'prog-bsit', year_level: 1, section_letter: 'B' },
  ],
  rooms: [
    {
      id: 'room-101',
      name: 'Room 101',
      building: 'PRRC',
      source: 'administrator-supplied',
      schedulable: true,
      condition: 'operational',
      room_type: 'lecture',
      type_verified: true,
      capacity: 40,
      capacity_verified: true,
      equipment: [],
      equipment_verified: true,
      availability: [
        { day: 0, start: 420, end: 1140 },
        { day: 1, start: 420, end: 1140 },
      ],
      blocked: [],
    },
    {
      id: 'room-102',
      name: 'Room 102',
      building: 'PRRC',
      source: 'administrator-supplied',
      schedulable: true,
      condition: 'operational',
      room_type: 'lecture',
      type_verified: true,
      capacity: 40,
      capacity_verified: true,
      equipment: [],
      equipment_verified: true,
      availability: [
        { day: 0, start: 420, end: 1140 },
        { day: 1, start: 420, end: 1140 },
      ],
      blocked: [],
    },
  ],
  teachers: [
    {
      id: 'teach-1',
      name: 'Prof. Santos',
      availability: [
        { day: 0, start: 420, end: 1140 },
        { day: 1, start: 420, end: 1140 },
      ],
      unavailable: [],
      max_weekly_minutes: 1080,
      max_daily_minutes: 360,
    },
    {
      id: 'teach-2',
      name: 'Prof. Reyes',
      availability: [
        { day: 0, start: 420, end: 1140 },
        { day: 1, start: 420, end: 1140 },
      ],
      unavailable: [],
      max_weekly_minutes: 1080,
      max_daily_minutes: 360,
    },
  ],
  offerings: [
    {
      id: 'off-1',
      subject_id: 'sub-1',
      subject_code: 'IT101',
      subject_name: 'Programming 1',
      section_id: 'sec-1a',
      required_weekly_minutes: 180,
      patterns: [{ id: 'pat-180', durations: [180], distinct_days: true }],
      eligible_room_ids: ['room-101', 'room-102'],
      eligible_teacher_ids: ['teach-1', 'teach-2'],
    },
    {
      id: 'off-2',
      subject_id: 'sub-2',
      subject_code: 'IT102',
      subject_name: 'Discrete Math',
      section_id: 'sec-1b',
      required_weekly_minutes: 180,
      patterns: [{ id: 'pat-180', durations: [180], distinct_days: true }],
      eligible_room_ids: ['room-101', 'room-102'],
      eligible_teacher_ids: ['teach-1', 'teach-2'],
    },
  ],
  locked_assignments: [],
};

const baseAssignments = [
  {
    id: 'asgn-1',
    offering_id: 'off-1',
    subject_id: 'sub-1',
    section_id: 'sec-1a',
    teacher_id: 'teach-1',
    room_id: 'room-101',
    day: 0,
    start: 480,
    end: 660,
  },
  {
    id: 'asgn-2',
    offering_id: 'off-2',
    subject_id: 'sub-2',
    section_id: 'sec-1b',
    teacher_id: 'teach-2',
    room_id: 'room-102',
    day: 0,
    start: 480,
    end: 660,
  },
];

function makeDraft(overrides: Partial<GenerationInput> = {}): DraftDetail {
  const input_snapshot = { ...baseInput, ...overrides };
  const result: GenerationResult = {
    run_id: 'run-1',
    period_id: input_snapshot.period_id,
    input_hash: 'h'.repeat(64),
    data_version: input_snapshot.data_version,
    solver_status: 'optimal',
    assignments: baseAssignments,
    total_offerings_requested: 2,
    total_offerings_scheduled: 2,
    coverage: [
      { offering_id: 'off-1', required_minutes: 180, allocated_minutes: 180 },
      { offering_id: 'off-2', required_minutes: 180, allocated_minutes: 180 },
    ],
    hard_conflict_count: 0,
    diagnostics: [],
    validation: { valid: true, hard_conflict_count: 0, conflicts: [], coverage: [] },
    metadata: { solver: 'ortools', solver_version: '9.x', seed: 1, time_limit_seconds: 5, wall_time_seconds: 1 },
  };
  return {
    id: 'draft-1',
    title: 'First Sem Draft',
    period_id: input_snapshot.period_id,
    created_at: '2026-10-18T00:00:00+00:00',
    creator: 'admin-1',
    source: 'institutional',
    status: 'draft',
    published: false,
    schema_version: 1,
    run_id: result.run_id,
    input_hash: result.input_hash,
    data_version: input_snapshot.data_version,
    solver_status: 'optimal',
    session_count: 2,
    offerings_requested: 2,
    offerings_scheduled: 2,
    required_minutes: 360,
    allocated_minutes: 360,
    hard_conflict_count: 0,
    validated: true,
    input_snapshot,
    generation_result: result,
    validation: result.validation!,
  };
}

function renderDraftPage() {
  return render(
    <MemoryRouter initialEntries={['/admin/schedule-manager/drafts/draft-1?source=academic']}>
      <Routes>
        <Route path="/admin/schedule-manager/drafts/:draftId" element={<SavedDraftDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.validateWeeklySchedule.mockReset();
  window.localStorage.clear();
  mocks.publishBlockedReason = undefined;
  mocks.loadSchedulingDraft.mockResolvedValue(makeDraft());
  mocks.validateWeeklySchedule.mockResolvedValue({
    valid: true,
    hard_conflict_count: 0,
    conflicts: [],
    coverage: [],
  });
  mocks.loadAcademicPeriod.mockResolvedValue({
    period: { id: 'period-2026-1', revision: 4, title: 'AY 2026-2027', created_at: '', source: 'institutional' },
    records: [
      {
        revision: 4,
        updated_at: '',
        updated_by: 'admin-1',
        record: { kind: 'constraints', id: 'rules', locked_assignments: [] },
      },
    ],
  });
  mocks.saveAcademicRecord.mockResolvedValue({});
  mocks.saveDraftRevision.mockResolvedValue({ ...makeDraft(), id: 'draft-2', title: 'First Sem Draft · Rev 2' });
});

describe('PR 2 Manual Draft CRUD', () => {
  it('shows availability hints, runs live H1-H15 validation, marks AI Review stale, and blocks Publish on conflicts', async () => {
    mocks.validateWeeklySchedule.mockResolvedValueOnce({
      valid: false,
      hard_conflict_count: 1,
      conflicts: [
        {
          code: 'room_overlap',
          message: 'Room 102 is double-booked',
          assignment_ids: ['asgn-1', 'asgn-2'],
        },
      ],
      coverage: [],
    });

    renderDraftPage();
    await screen.findByRole('heading', { name: 'First Sem Draft' });

    // Open session inspector drawer for Programming 1
    fireEvent.click(screen.getAllByRole('button', { name: /^Programming 1/ })[0]);
    const dialog = within(await screen.findByRole('dialog', { name: 'Programming 1' }));

    // Room 102 is busy with BSIT 1B at Mon 8:00 AM - 11:00 AM
    const roomSelect = dialog.getByRole('combobox', { name: /Room/i });
    const roomTexts = within(roomSelect)
      .getAllByRole('option')
      .map((opt) => opt.textContent ?? '');
    expect(roomTexts.some((t) => t.includes('Room 101') && t.includes('Available'))).toBe(true);
    expect(roomTexts.some((t) => t.includes('Room 102') && t.includes('Busy: BSIT-1B'))).toBe(true);

    // Move Programming 1 into Room 102 (creating a conflict)
    fireEvent.change(roomSelect, { target: { value: 'room-102' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Apply changes' }));

    await waitFor(() => expect(mocks.validateWeeklySchedule).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/1 hard conflict · 2\/2 offerings scheduled/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save validated revision/i })).toBeDisabled();

    // Publish panel is blocked
    fireEvent.click(screen.getByRole('tab', { name: /Publish & Exceptions/i }));
    expect(mocks.publishBlockedReason).toMatch(/Publish is blocked while hard H1–H15 conflicts/i);

    // Gemini AI Review tab shows stale warning and disables running analysis
    fireEvent.click(screen.getByRole('tab', { name: /Gemini Insights/i }));
    expect(screen.getByText(/Gemini AI Review is outdated after manual edits/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Run Gemini AI Campus Analysis/i })).toBeDisabled();

    // NFR-06: zero localStorage writes
    expect(window.localStorage.length).toBe(0);
  });

  it('tracks deleted sessions in Unscheduled Offerings and lets admins re-add them cleanly', async () => {
    mocks.validateWeeklySchedule
      .mockResolvedValueOnce({
        valid: false,
        hard_conflict_count: 1,
        conflicts: [
          {
            code: 'unsatisfied_requirement',
            message: 'Programming 1 is missing 180 minutes',
            offering_id: 'off-1',
            assignment_ids: [],
          },
        ],
        coverage: [],
      })
      .mockResolvedValueOnce({
        valid: true,
        hard_conflict_count: 0,
        conflicts: [],
        coverage: [],
      });

    renderDraftPage();
    await screen.findByRole('heading', { name: 'First Sem Draft' });

    // Delete Programming 1
    fireEvent.click(screen.getAllByRole('button', { name: /^Programming 1/ })[0]);
    const editDialog = within(await screen.findByRole('dialog', { name: 'Programming 1' }));
    fireEvent.click(editDialog.getByRole('button', { name: /Delete session/i }));

    // Unscheduled offerings badge updates to 1 unscheduled · 1/2
    const unscheduledBtn = await screen.findByRole('button', { name: /1 unscheduled · 1\/2/i });
    expect(screen.getByRole('button', { name: /Save validated revision/i })).toBeDisabled();

    // Open Unscheduled Offerings drawer and click Add session
    fireEvent.click(unscheduledBtn);
    const unscheduledDialog = within(
      await screen.findByRole('dialog', { name: 'Unscheduled offerings' }),
    );
    expect(unscheduledDialog.getByText(/Programming 1/)).toBeInTheDocument();
    fireEvent.click(unscheduledDialog.getByRole('button', { name: /Add session/i }));

    // Add drawer opens prefilled for Programming 1; submit restores 2/2 and enables Save
    const addDialog = within(await screen.findByRole('dialog', { name: 'Add class session' }));
    fireEvent.click(addDialog.getByRole('button', { name: 'Add session' }));

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /unscheduled/i })).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Draft summary')).toHaveTextContent('2/2 offerings');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Save validated revision/i })).toBeEnabled(),
    );
  });

  it('stages H14 Pin/Unpin in working copy, never mutates Academic Setup on Discard, and commits together on Save', async () => {
    renderDraftPage();
    await screen.findByRole('heading', { name: 'First Sem Draft' });

    // Toggle Pin on Programming 1
    fireEvent.click(screen.getAllByRole('button', { name: /^Programming 1/ })[0]);
    const dialog = within(await screen.findByRole('dialog', { name: 'Programming 1' }));
    const pinBox = dialog.getByRole('checkbox', { name: /Pin slot \(H14 lock\)/i });
    fireEvent.click(pinBox);
    // Must NOT touch Academic Setup immediately
    expect(mocks.loadAcademicPeriod).not.toHaveBeenCalled();
    expect(mocks.saveAcademicRecord).not.toHaveBeenCalled();

    // Close drawer and verify beforeunload guard is active while dirty
    fireEvent.keyDown(document, { key: 'Escape' });
    const unloadEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unloadEvent);
    expect(unloadEvent.defaultPrevented).toBe(true);

    // Discard changes resets everything with zero Academic Setup calls
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
    expect(mocks.loadAcademicPeriod).not.toHaveBeenCalled();
    expect(mocks.saveAcademicRecord).not.toHaveBeenCalled();
    expect(mocks.saveDraftRevision).not.toHaveBeenCalled();

    // Pin again and Save validated revision -> updates Academic Setup + saves revision with sync_locks_from_academic: true
    fireEvent.click(screen.getAllByRole('button', { name: /^Programming 1/ })[0]);
    const dialog2 = within(await screen.findByRole('dialog', { name: 'Programming 1' }));
    fireEvent.click(dialog2.getByRole('checkbox', { name: /Pin slot \(H14 lock\)/i }));
    fireEvent.keyDown(document, { key: 'Escape' });

    const saveBtn = await screen.findByRole('button', { name: /Save validated revision/i });
    await waitFor(() => expect(saveBtn).toBeEnabled());
    fireEvent.click(saveBtn);

    await waitFor(() => expect(mocks.saveAcademicRecord).toHaveBeenCalledTimes(1));
    expect(mocks.saveAcademicRecord).toHaveBeenCalledWith(
      'period-2026-1',
      expect.objectContaining({
        expected_revision: 4,
        record: expect.objectContaining({
          kind: 'constraints',
          id: 'rules',
          locked_assignments: [expect.objectContaining({ id: 'asgn-1' })],
        }),
      }),
    );
    await waitFor(() => expect(mocks.saveDraftRevision).toHaveBeenCalledTimes(1));
    expect(mocks.saveDraftRevision).toHaveBeenCalledWith(
      'draft-1',
      expect.objectContaining({
        sync_locks_from_academic: true,
      }),
    );
  });

  it('supports Select mode bulk delete while skipping H14-pinned sessions', async () => {
    mocks.loadSchedulingDraft.mockResolvedValue(
      makeDraft({ locked_assignments: [baseAssignments[0]] }),
    );
    renderDraftPage();
    await screen.findByRole('heading', { name: 'First Sem Draft' });

    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    const checkboxes = screen.getAllByRole('checkbox', { name: /Select /i });
    expect(checkboxes.length).toBeGreaterThanOrEqual(2);
    // Select both sessions in the week grid
    fireEvent.click(checkboxes[0]);
    fireEvent.click(checkboxes[1]);
    expect(screen.getByText(/2 sessions selected/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Delete selected/i }));
    expect(
      await screen.findByText(/Deleted 1 session\. Skipped 1 pinned \(H14\) session/i),
    ).toBeInTheDocument();
  });
});
