import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { AcademicStudentRosterPage } from './AcademicStudentRosterPage';
import { listAcademicPeriods, loadAcademicRoster, createAcademicRosterStudent,
  updateAcademicRosterStudent, deleteAcademicRosterStudent } from '../lib/academic-api';

vi.mock('../config/runtime-config', () => ({ appMode: 'institutional' }));
const bulkRosterStatus = vi.hoisted(() => vi.fn());
vi.mock('../lib/admin-operations-api', () => ({ bulkRosterStatus }));
vi.mock('../lib/academic-api', () => ({
  listAcademicPeriods: vi.fn(),
  loadAcademicRoster: vi.fn(),
  createAcademicRosterStudent: vi.fn(),
  updateAcademicRosterStudent: vi.fn(),
  deleteAcademicRosterStudent: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listAcademicPeriods).mockResolvedValue({
    periods: [{ id: 'period', title: 'AY 2026-2027 · 1st Semester', revision: 1,
      created_at: '2026-01-01T00:00:00Z', source: 'institutional' }],
  });
  vi.mocked(loadAcademicRoster).mockResolvedValue({
    items: [{ student_id: '26-00101', display_name: 'Aira Santos',
      registered_email: 'student.26.00101@student.pnm.edu.ph', enrollment_status: 'unverified',
      section_id: 'section', section_label: 'BSIT-1A', year_level: 1 }],
    total: 1, limit: 20, offset: 0, period_revision: 7,
    sections: [
      { id: 'section', year_level: 1, label: 'BSIT-1A', active: true },
      { id: 'section-2', year_level: 2, label: 'BSIT-2B', active: true },
    ],
  });
  vi.mocked(createAcademicRosterStudent).mockResolvedValue({ created: true });
  vi.mocked(updateAcademicRosterStudent).mockResolvedValue({ updated: true });
  vi.mocked(deleteAcademicRosterStudent).mockResolvedValue({ deleted: true });
});

describe('connected academic student roster', () => {
  it('starts on the active period, not the first one listed, so the roster is not empty', async () => {
    const row = (id: string, revision: number) => ({
      id, title: `Term ${id}`, revision, created_at: '2026-01-01T00:00:00Z', source: 'institutional',
    });
    vi.mocked(listAcademicPeriods).mockResolvedValue({ periods: [row('empty-term', 0), row('live-term', 2)] } as never);
    sessionStorage.setItem('classsync.active-period', 'live-term');
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    expect(await screen.findByText('Aira Santos')).toBeInTheDocument();
    expect(loadAcademicRoster).toHaveBeenCalledWith('live-term', expect.anything());
    expect(loadAcademicRoster).not.toHaveBeenCalledWith('empty-term', expect.anything());
    expect(screen.getByRole('combobox', { name: 'Academic period' })).toHaveValue('live-term');
    expect(screen.getByRole('link', { name: 'Student Roster' })).toHaveAttribute('aria-current', 'page');
    sessionStorage.removeItem('classsync.active-period');
  });

  it('loads paginated tenant roster records and applies year filters', async () => {
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    expect(await screen.findByText('Aira Santos')).toBeInTheDocument();
    expect(screen.getByText('26-00101')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Unverified' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Year level'), { target: { value: '1' } });
    expect(loadAcademicRoster).toHaveBeenLastCalledWith('period', {
      limit: 20, offset: 0, search: '', year_level: 1,
    });
  });

  it('filters by enrollment status on the server and returns to the first page', async () => {
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    expect(await screen.findByText('Aira Santos')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'unverified' } });
    await waitFor(() => expect(loadAcademicRoster).toHaveBeenLastCalledWith('period', {
      limit: 20, offset: 0, search: '', status: 'unverified',
    }));
    expect(await screen.findByText('1 unverified records · 20 per page')).toBeInTheDocument();
  });

  it('creates a student with the selected period section and current revision', async () => {
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    expect(await screen.findByText('Aira Santos')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: '+ Add Student' }));
    const form = screen.getByRole('form', { name: 'Add student' });
    const inputs = form.querySelectorAll('input');
    fireEvent.change(inputs[0], { target: { value: 'Aira Santos' } });
    fireEvent.change(inputs[1], { target: { value: '26-00102' } });
    fireEvent.change(inputs[2], { target: { value: 'aira.santos@student.pnm.edu.ph' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add Student' }));
    await waitFor(() => expect(createAcademicRosterStudent).toHaveBeenCalledWith('period', {
      expected_period_revision: 7, student_id: '26-00102', full_name: 'Aira Santos',
      email: 'aira.santos@student.pnm.edu.ph', year_level: 1, section_id: 'section',
      enrollment_status: 'unverified',
    }));
    expect(await screen.findByText('Student 26-00102 added to the roster.')).toBeInTheDocument();
  });

  it('normalizes the fields and shows a duplicate email on the email field', async () => {
    vi.mocked(createAcademicRosterStudent).mockRejectedValue(Object.assign(
      new Error('That email already belongs to another roster student.'),
      { status: 409, serverCode: 'student_email_conflict' },
    ));
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    expect(await screen.findByText('Aira Santos')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: '+ Add Student' }));
    const form = screen.getByRole('form', { name: 'Add student' });
    const inputs = form.querySelectorAll('input');
    expect(inputs[1]).toHaveAttribute('placeholder', '24-00001');
    fireEvent.change(inputs[0], { target: { value: ' Juan  Dela Cruz ' } });
    fireEvent.change(inputs[1], { target: { value: '2600103' } });
    expect(inputs[1]).toHaveValue('26-00103');
    fireEvent.change(inputs[2], { target: { value: ' Juan.DelaCruz@Gmail.com ' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add Student' }));
    await waitFor(() => expect(createAcademicRosterStudent).toHaveBeenCalledWith('period', expect.objectContaining({
      student_id: '26-00103', full_name: 'Juan Dela Cruz', email: 'juan.delacruz@gmail.com',
    })));
    await waitFor(() => expect(inputs[2]).toHaveAttribute('aria-invalid', 'true'));
    expect(within(form).getByText('That email already belongs to another roster student.')).toBeInTheDocument();
  });

  it('refuses a name without letters before sending', async () => {
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    expect(await screen.findByText('Aira Santos')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: '+ Add Student' }));
    const form = screen.getByRole('form', { name: 'Add student' });
    const inputs = form.querySelectorAll('input');
    fireEvent.change(inputs[0], { target: { value: '12345' } });
    fireEvent.change(inputs[1], { target: { value: '26-00104' } });
    fireEvent.change(inputs[2], { target: { value: 'numbers@example.com' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add Student' }));
    expect(await within(form).findByText('Enter the student’s name in letters.')).toBeInTheDocument();
    expect(createAcademicRosterStudent).not.toHaveBeenCalled();
  });

  it('edits a student and moves the enrollment to a different year section', async () => {
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    expect(await screen.findByText('Aira Santos')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit 26-00101' }));
    const form = screen.getByRole('form', { name: 'Edit student' });
    fireEvent.change(form.querySelectorAll('select')[0], { target: { value: '2' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save Student' }));
    await waitFor(() => expect(updateAcademicRosterStudent).toHaveBeenCalledWith('period', '26-00101', {
      expected_period_revision: 7, student_id: '26-00101', full_name: 'Aira Santos',
      email: 'student.26.00101@student.pnm.edu.ph', year_level: 2, section_id: 'section-2',
      enrollment_status: 'unverified',
    }));
    expect(await screen.findByText('Student 26-00101 updated.')).toBeInTheDocument();
  });

  it('confirms deletion and removes the row using the current period revision', async () => {
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete 26-00101' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/This cannot be undone\./)).toBeInTheDocument();
    expect(deleteAcademicRosterStudent).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete student' }));
    await waitFor(() => expect(deleteAcademicRosterStudent).toHaveBeenCalledWith('period', '26-00101', 7));
    expect(await screen.findByText('Student 26-00101 deleted from the roster.')).toBeInTheDocument();
  });

  it('leaves the student in place when the delete dialog is cancelled or dismissed with Escape', async () => {
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete 26-00101' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Delete 26-00101' }));
    await screen.findByRole('dialog');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(deleteAcademicRosterStudent).not.toHaveBeenCalled();
  });

  it('marks a seeded student active with the current profile and period revision', async () => {
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Activate 26-00101' }));
    await waitFor(() => expect(updateAcademicRosterStudent).toHaveBeenCalledWith('period', '26-00101', {
      student_id: '26-00101', full_name: 'Aira Santos',
      email: 'student.26.00101@student.pnm.edu.ph', year_level: 1, section_id: 'section',
      enrollment_status: 'active', expected_period_revision: 7,
    }));
    expect(await screen.findByRole('status')).toHaveTextContent('26-00101 is now active');
  });

  it('requires a name and email before a student can be marked active', async () => {
    vi.mocked(loadAcademicRoster).mockResolvedValue({
      items: [{ student_id: '26-00103', display_name: 'Ben Cruz', registered_email: null,
        enrollment_status: 'unverified', section_id: 'section', section_label: 'BSIT-1A',
        year_level: 1 }],
      total: 1, limit: 20, offset: 0, period_revision: 7,
      sections: [{ id: 'section', year_level: 1, label: 'BSIT-1A', active: true }],
    });
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    const button = await screen.findByRole('button', { name: 'Activate 26-00103' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Add the student’s name and institutional email first.');
    expect(updateAcademicRosterStudent).not.toHaveBeenCalled();
  });

  it('says when Add Student enrolled a continuing student and kept their status', async () => {
    vi.mocked(createAcademicRosterStudent).mockResolvedValue({
      created: true, continuing: true, enrollment_status: 'active',
    });
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    expect(await screen.findByText('Aira Santos')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+ Add Student' }));
    const form = screen.getByRole('form', { name: 'Add student' });
    const inputs = form.querySelectorAll('input');
    fireEvent.change(inputs[0], { target: { value: 'Ben Cruz' } });
    fireEvent.change(inputs[1], { target: { value: '25-00103' } });
    fireEvent.change(inputs[2], { target: { value: 'ben.cruz@student.pnm.edu.ph' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add Student' }));
    expect(await screen.findByText(/already had a university record.*Status stays active/))
      .toBeInTheDocument();
  });

  it('applies a status to the selected students with the current revision', async () => {
    bulkRosterStatus.mockResolvedValue({ updated: 1, skipped: 0, period_revision: 8 });
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    expect(await screen.findByText('Aira Santos')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Bulk roster actions' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all students on this page' }));
    const bar = screen.getByRole('group', { name: 'Bulk roster actions' });
    expect(within(bar).getByText('1 selected')).toBeInTheDocument();
    fireEvent.change(within(bar).getByLabelText('New status'), { target: { value: 'inactive' } });
    fireEvent.click(within(bar).getByRole('button', { name: 'Apply to selected' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Set to inactive' }));
    await waitFor(() => expect(bulkRosterStatus).toHaveBeenCalledWith('period', {
      expected_period_revision: 7, student_ids: ['26-00101'], enrollment_status: 'inactive',
    }));
    expect(await screen.findByText('1 students updated · 0 already inactive.')).toBeInTheDocument();
  });

  it('selects activatable unverified students and activates them with one confirmation', async () => {
    bulkRosterStatus.mockResolvedValue({ updated: 1, skipped: 0, period_revision: 8 });
    const student = (id: string, email: string | null, status: 'unverified' | 'active') => ({
      student_id: id, display_name: 'Student ' + id, registered_email: email,
      enrollment_status: status, section_id: 'section', section_label: 'BSIT-1A', year_level: 1,
    });
    vi.mocked(loadAcademicRoster).mockResolvedValue({
      items: [student('26-00101', 'a@student.pnm.edu.ph', 'unverified'),
        student('26-00102', null, 'unverified'),
        student('26-00103', 'c@student.pnm.edu.ph', 'active')],
      total: 3, limit: 20, offset: 0, period_revision: 7,
      sections: [{ id: 'section', year_level: 1, label: 'BSIT-1A', active: true }],
    });
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Select unverified on this page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Activate selected' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Set to active' }));
    await waitFor(() => expect(bulkRosterStatus).toHaveBeenCalledWith('period', {
      expected_period_revision: 7, student_ids: ['26-00101'], enrollment_status: 'active',
    }));
    expect(screen.getByText('1 need a name and email before activation.')).toBeInTheDocument();
  });

  it('shows the server result when no record has the chosen status', async () => {
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    expect(await screen.findByText('Aira Santos')).toBeInTheDocument();
    vi.mocked(loadAcademicRoster).mockResolvedValue({
      items: [], total: 0, limit: 20, offset: 0, period_revision: 7, sections: [],
    });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'active' } });
    expect(await screen.findByText('No roster records match these filters.')).toBeInTheDocument();
    expect(screen.queryByText('Aira Santos')).not.toBeInTheDocument();
  });

  it('floats the bulk bar after the list and gives it the only solid action', async () => {
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    expect(await screen.findByText('Aira Santos')).toBeInTheDocument();
    const add = screen.getByRole('button', { name: '+ Add Student' });
    expect(add).toHaveClass('button--primary');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select 26-00101' }));
    const bar = screen.getByRole('group', { name: 'Bulk roster actions' });
    expect(bar).toHaveClass('bulk-bar');
    // Sticky positioning only works when the bar follows the rows in document order.
    expect(screen.getByRole('table').compareDocumentPosition(bar))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(add).toHaveClass('button--secondary');
    expect(document.querySelectorAll('.button--primary')).toHaveLength(1);
    expect(within(bar).getByRole('button', { name: 'Activate selected' })).toHaveClass('button--primary');
    fireEvent.click(within(bar).getByRole('button', { name: 'Clear selection' }));
    expect(screen.queryByRole('group', { name: 'Bulk roster actions' })).not.toBeInTheDocument();
  });

  it('offers Retry when the roster cannot be read', async () => {
    vi.mocked(loadAcademicRoster).mockRejectedValueOnce(new Error("Couldn't load from the university service."));
    render(<MemoryRouter><AcademicStudentRosterPage /></MemoryRouter>);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Couldn't load the roster");
    expect(alert).not.toHaveTextContent('No save');
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Aira Santos')).toBeInTheDocument();
  });
});
