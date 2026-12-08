import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '../components/ui/Button';
import { FailureBanner } from '../components/ui/AlertBanner';
import { SlideOverDrawer } from '../components/workspace/SlideOverDrawer';
import { WorkspaceSelect } from '../components/workspace/WorkspaceSelect';
import { createAcademicRosterStudent, loadAcademicRoster } from '../lib/academic-api';
import { addLateStudent } from '../lib/publication-api';
import { useFailure } from '../lib/failure';
import { formatStudentNumber } from '../auth/student-number';
import { checkRosterFields } from './roster-fields';
import './late-student.css';

export interface LateStudentSection {
  id: string;
  /** Program code as published, such as `bsit` or `bsba-hrm`. */
  program: string;
  year: number | null;
  label: string;
}

type Field = 'studentId' | 'name' | 'email' | 'program' | 'year' | 'section';

/** Server refusals that belong to one field, so they are shown beside it. */
const FIELD_OF: Record<string, Field> = {
  student_roster_duplicate: 'studentId',
  student_id_conflict: 'studentId',
  student_id_period_linked: 'studentId',
  student_email_conflict: 'email',
  late_student_section_mismatch: 'section',
  late_student_not_on_roster: 'studentId',
};

/** A select value for a year level; `none` for a section published without one. */
const yearKey = (year: number | null | undefined) => (year == null ? 'none' : String(year));

const yearLabel = (year: number | null) =>
  year === null ? 'Year not set' : `${year}${['st', 'nd', 'rd'][year - 1] ?? 'th'} year`;

/**
 * Administrator-only. Records a late enrollment on the roster, then lets that student see
 * their section's classes on the current published timetable. No class, room or instructor
 * changes and nothing is regenerated; a later publication supersedes the addition.
 */
export function LateStudentDrawer({
  period,
  sections,
  onClose,
  onAdded,
}: {
  period: string;
  sections: LateStudentSection[];
  onClose: () => void;
  onAdded: (message: { title: string; detail: string }) => void;
}) {
  const [studentId, setStudentId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [program, setProgram] = useState('');
  const [year, setYear] = useState('');
  const [section, setSection] = useState('');
  const [problems, setProblems] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useFailure();

  // Cascade from what the active period actually published: Program, then Year, then Section.
  const programs = useMemo(
    () =>
      [...new Set(sections.map((item) => item.program))]
        .sort()
        .map((value) => ({ value, label: value.toUpperCase() })),
    [sections],
  );
  const years = useMemo(
    () =>
      [...new Set(sections.filter((item) => item.program === program).map((item) => item.year))]
        .sort((a, b) => (a ?? 99) - (b ?? 99))
        .map((value) => ({ value: yearKey(value), label: yearLabel(value) })),
    [sections, program],
  );
  const choices = useMemo(
    () =>
      sections
        .filter((item) => item.program === program && yearKey(item.year) === year)
        .sort((a, b) => a.label.localeCompare(b.label))
        .map((item) => ({ value: item.id, label: item.label })),
    [sections, program, year],
  );

  const clear = (field: Field) =>
    setProblems((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });

  function chooseProgram(value: string) {
    setProgram(value);
    clear('program');
    const nextYears = new Set(sections.filter((item) => item.program === value).map((item) => item.year));
    // One available year is chosen for you; otherwise the dependent choices start over.
    setYear(nextYears.size === 1 ? yearKey([...nextYears][0]) : '');
    setSection('');
  }
  function chooseYear(value: string) {
    setYear(value);
    clear('year');
    setSection('');
  }

  const sectionLabel = (id: string) => sections.find((item) => item.id === id)?.label ?? id;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const { clean, problems: found } = checkRosterFields({ studentId, name, email });
    const next: Partial<Record<Field, string>> = { ...found };
    if (!program) next.program = 'Choose the student’s program.';
    else if (!year) next.year = 'Choose the year level.';
    else if (!section) next.section = 'Choose the student’s section.';
    setProblems(next);
    setStudentId(clean.studentId);
    setName(clean.name);
    setEmail(clean.email);
    if (Object.keys(next).length) {
      const first = (['studentId', 'name', 'email', 'program', 'year', 'section'] as Field[]).find(
        (field) => next[field],
      );
      document.getElementById(`late-student-${first}`)?.focus();
      return;
    }
    setBusy(true);
    setError('');
    try {
      // The roster is the source of truth for who is enrolled; add the student there first.
      const roster = await loadAcademicRoster(period, { limit: 5, search: clean.studentId });
      const onRoster = roster.items.find((item) => item.student_id === clean.studentId);
      if (onRoster && onRoster.section_id !== section) {
        setProblems({
          section: `The roster has ${clean.studentId} in ${onRoster.section_label ?? sectionLabel(onRoster.section_id ?? '')}. Choose that section, or move the student on the Students page first.`,
        });
        return;
      }
      if (!onRoster) {
        const chosen = sections.find((item) => item.id === section);
        await createAcademicRosterStudent(period, {
          expected_period_revision: roster.period_revision,
          student_id: clean.studentId,
          full_name: clean.name,
          email: clean.email,
          year_level: chosen?.year ?? 1,
          section_id: section,
          enrollment_status: 'active',
        });
      }
      const result = await addLateStudent(period, clean.studentId, section);
      onAdded({
        title: result.status === 'added' ? 'Late student added' : 'Student already sees the timetable',
        detail: `${clean.studentId} can now see the published classes of ${sectionLabel(section)}. No class, room or instructor changed.`,
      });
      onClose();
    } catch (failure) {
      const code = (failure as { serverCode?: string }).serverCode ?? '';
      const field = FIELD_OF[code];
      if (field) {
        setProblems({ [field]: (failure as Error).message || 'Check this value.' });
        document.getElementById(`late-student-${field}`)?.focus();
      } else setError(failure, 'The student was not added. Nothing was confirmed.');
    } finally {
      setBusy(false);
    }
  }

  const described = (field: Field) => (problems[field] ? `late-student-${field}-error` : undefined);
  const message = (field: Field) =>
    problems[field] && (
      <span id={`late-student-${field}-error`} className="field-error">
        {problems[field]}
      </span>
    );

  return (
    <SlideOverDrawer
      title="Add late student"
      eyebrow="Published timetable"
      onClose={() => {
        if (!busy) onClose();
      }}
      busy={busy}
      primary={
        <Button type="submit" form="late-student-form" loading={busy} disabled={busy}>
          {busy ? 'Adding student…' : 'Add student'}
        </Button>
      }
    >
      <form id="late-student-form" noValidate onSubmit={submit} className="late-student-form">
        <p className="muted">
          The student sees their section’s published classes right away. The published version
          is not changed, and this is recorded with your name and the time.
        </p>
        <fieldset className="late-student-group" disabled={busy}>
          <legend>Student</legend>
          <label htmlFor="late-student-studentId">Student number</label>
          <input
            id="late-student-studentId"
            value={studentId}
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            placeholder="24-00001"
            aria-invalid={!!problems.studentId}
            aria-describedby={described('studentId') ?? 'late-student-studentId-hint'}
            onChange={(event) => {
              setStudentId(formatStudentNumber(event.target.value));
              clear('studentId');
            }}
          />
          {message('studentId') || (
            <small id="late-student-studentId-hint" className="muted">
              Format: two-digit year, dash, five digits.
            </small>
          )}
          <label htmlFor="late-student-name">Full name</label>
          <input
            id="late-student-name"
            value={name}
            autoComplete="off"
            maxLength={160}
            placeholder="e.g., Juan Dela Cruz"
            aria-invalid={!!problems.name}
            aria-describedby={described('name')}
            onChange={(event) => {
              setName(event.target.value);
              clear('name');
            }}
          />
          {message('name')}
          <label htmlFor="late-student-email">Email</label>
          <input
            id="late-student-email"
            type="email"
            value={email}
            autoComplete="off"
            maxLength={320}
            placeholder="e.g., juan.delacruz@gmail.com"
            aria-invalid={!!problems.email}
            aria-describedby={described('email')}
            onChange={(event) => {
              setEmail(event.target.value);
              clear('email');
            }}
          />
          {message('email')}
        </fieldset>
        <fieldset className="late-student-group" disabled={busy}>
          <legend>Section on the published timetable</legend>
          <WorkspaceSelect
            id="late-student-program"
            label="Program"
            showLabel
            value={program}
            options={programs}
            placeholder="Choose a program"
            describedBy={described('program')}
            invalid={!!problems.program}
            onChange={chooseProgram}
          />
          {message('program')}
          <WorkspaceSelect
            id="late-student-year"
            label="Year level"
            showLabel
            value={year}
            options={years}
            disabled={!program}
            placeholder={program ? 'Choose a year level' : 'Choose a program first'}
            describedBy={described('year')}
            invalid={!!problems.year}
            onChange={chooseYear}
          />
          {message('year')}
          <WorkspaceSelect
            id="late-student-section"
            label="Section"
            showLabel
            value={section}
            options={choices}
            disabled={!year}
            placeholder={year ? 'Choose a section' : 'Choose a year level first'}
            describedBy={described('section')}
            invalid={!!problems.section}
            onChange={(value) => {
              setSection(value);
              clear('section');
            }}
          />
          {message('section')}
        </fieldset>
        <FailureBanner failure={error} />
      </form>
    </SlideOverDrawer>
  );
}
