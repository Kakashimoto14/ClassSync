import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LateStudentDrawer } from './LateStudentDrawer';
import { createAcademicRosterStudent, loadAcademicRoster } from '../lib/academic-api';
import { addLateStudent } from '../lib/publication-api';

vi.mock('../config/runtime-config', () => ({ appMode: 'institutional' }));
vi.mock('../lib/academic-api', () => ({
  loadAcademicRoster: vi.fn(),
  createAcademicRosterStudent: vi.fn(),
}));
vi.mock('../lib/publication-api', () => ({ addLateStudent: vi.fn() }));

const sections = [{ id: 'section-1', label: 'BSIT 3B' }];

function open(onAdded = vi.fn(), onClose = vi.fn()) {
  render(<LateStudentDrawer period="period-1" sections={sections} onAdded={onAdded} onClose={onClose} />);
  fireEvent.change(screen.getByLabelText('Student number'), { target: { value: '26-00123' } });
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Late Learner' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'late@example.com' } });
  fireEvent.click(screen.getByRole('combobox', { name: 'Section' }));
  fireEvent.click(screen.getByRole('option', { name: /BSIT 3B/ }));
  return { onAdded, onClose };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadAcademicRoster).mockResolvedValue({
    items: [], total: 0, limit: 1, offset: 0, period_revision: 4,
    sections: [{ id: 'section-1', year_level: 3, label: 'BSIT 3B', active: true }],
  });
  vi.mocked(createAcademicRosterStudent).mockResolvedValue({ created: true });
  vi.mocked(addLateStudent).mockResolvedValue({
    student_id: '26-00123', revision: 2, status: 'added', offerings: 8,
  });
});

describe('Add late student', () => {
  it('rejects bad input before anything is sent', () => {
    render(<LateStudentDrawer period="period-1" sections={sections} onAdded={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Student number'), { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));
    expect(screen.getByText('Use the format 26-00001.')).toBeInTheDocument();
    expect(screen.getByText('Choose the student’s section.')).toBeInTheDocument();
    expect(createAcademicRosterStudent).not.toHaveBeenCalled();
    expect(addLateStudent).not.toHaveBeenCalled();
  });

  it('adds the student to the roster, then to the published timetable, and confirms', async () => {
    const { onAdded, onClose } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));
    await waitFor(() => expect(onAdded).toHaveBeenCalled());
    expect(createAcademicRosterStudent).toHaveBeenCalledWith('period-1', expect.objectContaining({
      student_id: '26-00123', section_id: 'section-1', year_level: 3, expected_period_revision: 4,
    }));
    expect(addLateStudent).toHaveBeenCalledWith('period-1', '26-00123', 'section-1');
    expect(onAdded.mock.calls[0][0].title).toBe('Late student added');
    expect(onClose).toHaveBeenCalled();
  });

  it('continues when the student is already on the roster', async () => {
    vi.mocked(createAcademicRosterStudent).mockRejectedValue(
      Object.assign(new Error('That student is already in this period roster.'), {
        status: 409, serverCode: 'student_roster_duplicate',
      }),
    );
    const { onAdded } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));
    await waitFor(() => expect(addLateStudent).toHaveBeenCalled());
    expect(onAdded).toHaveBeenCalled();
  });

  it('shows the server reason and stays open when the sync is refused', async () => {
    vi.mocked(addLateStudent).mockRejectedValue(
      Object.assign(new Error('That section is not on the published timetable.'), { status: 422 }),
    );
    const { onAdded, onClose } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));
    expect(await screen.findByText('That section is not on the published timetable.')).toBeInTheDocument();
    expect(onAdded).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
