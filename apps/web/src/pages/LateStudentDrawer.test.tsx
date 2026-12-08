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

const sections = [
  { id: 'section-1', program: 'bsit', year: 3, label: 'BSIT 3B' },
  { id: 'section-2', program: 'bsit', year: 3, label: 'BSIT 3A' },
  { id: 'section-3', program: 'bsit', year: 2, label: 'BSIT 2A' },
  { id: 'section-4', program: 'bsba-hrm', year: 1, label: 'BSBA-HRM 1A' },
];

const pick = (label: string, option: RegExp) => {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};

function render_() {
  return render(
    <LateStudentDrawer period="period-1" sections={sections} onAdded={vi.fn()} onClose={vi.fn()} />,
  );
}

function open(onAdded = vi.fn(), onClose = vi.fn()) {
  render(<LateStudentDrawer period="period-1" sections={sections} onAdded={onAdded} onClose={onClose} />);
  fireEvent.change(screen.getByLabelText('Student number'), { target: { value: '24-00123' } });
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: '  Late   Learner ' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' Late.Learner@Gmail.com ' } });
  pick('Program', /^BSIT$/);
  pick('Year level', /3rd year/);
  pick('Section', /BSIT 3B/);
  return { onAdded, onClose };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadAcademicRoster).mockResolvedValue({
    items: [], total: 0, limit: 5, offset: 0, period_revision: 4,
    sections: [{ id: 'section-1', year_level: 3, label: 'BSIT 3B', active: true }],
  });
  vi.mocked(createAcademicRosterStudent).mockResolvedValue({ created: true });
  vi.mocked(addLateStudent).mockResolvedValue({
    student_id: '24-00123', revision: 2, status: 'added', offerings: 8,
  });
});

describe('Add late student', () => {
  it('shows the format placeholders', () => {
    render_();
    expect(screen.getByLabelText('Student number')).toHaveAttribute('placeholder', '24-00001');
    expect(screen.getByLabelText('Full name')).toHaveAttribute('placeholder', 'e.g., Juan Dela Cruz');
    expect(screen.getByLabelText('Email')).toHaveAttribute('placeholder', 'e.g., juan.delacruz@gmail.com');
  });

  it('rejects bad input inline before anything is sent', () => {
    render_();
    fireEvent.change(screen.getByLabelText('Student number'), { target: { value: '123' } });
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: '12345' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'not-an-email' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));
    expect(screen.getByText('Use the format 24-00001.')).toBeInTheDocument();
    expect(screen.getByText('Enter the student’s name in letters.')).toBeInTheDocument();
    expect(screen.getByText(/Enter a valid email/)).toBeInTheDocument();
    expect(screen.getByText('Choose the student’s program.')).toBeInTheDocument();
    expect(screen.getByLabelText('Student number')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Student number')).toHaveFocus();
    expect(createAcademicRosterStudent).not.toHaveBeenCalled();
    expect(addLateStudent).not.toHaveBeenCalled();
  });

  it('formats the student number as it is typed', () => {
    render_();
    const field = screen.getByLabelText('Student number');
    fireEvent.change(field, { target: { value: ' 2400001 ' } });
    expect(field).toHaveValue('24-00001');
  });

  it('cascades Program, Year and Section, and resets the children when a parent changes', () => {
    render_();
    expect(screen.getByRole('combobox', { name: 'Year level' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Section' })).toBeDisabled();
    pick('Program', /^BSIT$/);
    fireEvent.click(screen.getByRole('combobox', { name: 'Year level' }));
    expect(screen.getAllByRole('option').map((item) => item.textContent)).toEqual([
      expect.stringContaining('2nd year'),
      expect.stringContaining('3rd year'),
    ]);
    fireEvent.click(screen.getByRole('option', { name: /3rd year/ }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Section' }));
    expect(screen.getAllByRole('option').map((item) => item.textContent)).toEqual([
      expect.stringContaining('BSIT 3A'),
      expect.stringContaining('BSIT 3B'),
    ]);
    fireEvent.click(screen.getByRole('option', { name: /BSIT 3B/ }));
    // A program with one year chooses it, and the old section is cleared.
    pick('Program', /BSBA-HRM/);
    expect(screen.getByRole('combobox', { name: 'Year level' })).toHaveTextContent('1st year');
    expect(screen.getByRole('combobox', { name: 'Section' })).toHaveTextContent('Choose a section');
  });

  it('adds the student to the roster, then to the published timetable, with clean values', async () => {
    const { onAdded, onClose } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));
    await waitFor(() => expect(onAdded).toHaveBeenCalled());
    expect(createAcademicRosterStudent).toHaveBeenCalledWith('period-1', expect.objectContaining({
      student_id: '24-00123', full_name: 'Late Learner', email: 'late.learner@gmail.com',
      section_id: 'section-1', year_level: 3, expected_period_revision: 4,
    }));
    expect(addLateStudent).toHaveBeenCalledWith('period-1', '24-00123', 'section-1');
    expect(onAdded.mock.calls[0][0].title).toBe('Late student added');
    expect(onClose).toHaveBeenCalled();
  });

  it('skips the roster write when the student is already in that section', async () => {
    vi.mocked(loadAcademicRoster).mockResolvedValue({
      items: [{ student_id: '24-00123', section_id: 'section-1', section_label: 'BSIT 3B' }],
      total: 1, limit: 5, offset: 0, period_revision: 4, sections: [],
    } as never);
    const { onAdded } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));
    await waitFor(() => expect(onAdded).toHaveBeenCalled());
    expect(createAcademicRosterStudent).not.toHaveBeenCalled();
  });

  it('refuses a student the roster places in another section', async () => {
    vi.mocked(loadAcademicRoster).mockResolvedValue({
      items: [{ student_id: '24-00123', section_id: 'section-3', section_label: 'BSIT 2A' }],
      total: 1, limit: 5, offset: 0, period_revision: 4, sections: [],
    } as never);
    const { onAdded } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));
    expect(await screen.findByText(/The roster has 24-00123 in BSIT 2A/)).toBeInTheDocument();
    expect(createAcademicRosterStudent).not.toHaveBeenCalled();
    expect(addLateStudent).not.toHaveBeenCalled();
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('shows a duplicate email beside the email field', async () => {
    vi.mocked(createAcademicRosterStudent).mockRejectedValue(
      Object.assign(new Error('That email already belongs to another roster student.'), {
        status: 409, serverCode: 'student_email_conflict',
      }),
    );
    const { onAdded } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));
    const note = await screen.findByText('That email already belongs to another roster student.');
    expect(note).toHaveAttribute('id', 'late-student-email-error');
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-describedby', 'late-student-email-error');
    expect(addLateStudent).not.toHaveBeenCalled();
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('shows a duplicate student number beside the number field', async () => {
    vi.mocked(createAcademicRosterStudent).mockRejectedValue(
      Object.assign(new Error('Name or email does not match the university record for this student ID.'), {
        status: 409, serverCode: 'student_id_conflict',
      }),
    );
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));
    expect(await screen.findByText(/does not match the university record/)).toHaveAttribute(
      'id', 'late-student-studentId-error',
    );
  });

  it('shows any other server reason and stays open', async () => {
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
