import { useState, type FormEvent } from 'react';
import { Button } from '../components/ui/Button';
import { FailureBanner } from '../components/ui/AlertBanner';
import { SlideOverDrawer } from '../components/workspace/SlideOverDrawer';
import { WorkspaceSelect } from '../components/workspace/WorkspaceSelect';
import { createAcademicRosterStudent, loadAcademicRoster } from '../lib/academic-api';
import { addLateStudent } from '../lib/publication-api';
import { useFailure } from '../lib/failure';

const STUDENT_NUMBER = /^[0-9]{2}-[0-9]{5}$/;

export interface LateStudentSection {
  id: string;
  label: string;
}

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
  const [section, setSection] = useState('');
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useFailure();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    const number = studentId.trim();
    if (!STUDENT_NUMBER.test(number)) next.studentId = 'Use the format 26-00001.';
    if (!name.trim()) next.name = 'Enter the student’s full name.';
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) next.email = 'Enter a valid email address.';
    if (!section) next.section = 'Choose the student’s section.';
    setProblems(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setError('');
    try {
      // The roster is the source of truth for who is enrolled; add the student there first.
      const roster = await loadAcademicRoster(period, { limit: 1 });
      const chosen = roster.sections.find((item) => item.id === section);
      try {
        await createAcademicRosterStudent(period, {
          expected_period_revision: roster.period_revision,
          student_id: number,
          full_name: name.trim(),
          email: email.trim(),
          year_level: chosen?.year_level ?? 1,
          section_id: section,
          enrollment_status: 'active',
        });
      } catch (failure) {
        // Already on the roster is fine: only the published timetable needs the student.
        if ((failure as { serverCode?: string }).serverCode !== 'student_roster_duplicate') throw failure;
      }
      const result = await addLateStudent(period, number, section);
      onAdded({
        title: result.status === 'added' ? 'Late student added' : 'Student already sees the timetable',
        detail: `${number} can now see the published classes of ${
          sections.find((item) => item.id === section)?.label ?? 'their section'
        }. No class, room or instructor changed.`,
      });
      onClose();
    } catch (failure) {
      setError(failure, 'The student was not added. Nothing was confirmed.');
    } finally {
      setBusy(false);
    }
  }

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
        <label>
          Student number
          <input
            value={studentId}
            inputMode="numeric"
            autoComplete="off"
            placeholder="26-00001"
            aria-invalid={!!problems.studentId}
            aria-describedby={problems.studentId ? 'late-student-number-error' : undefined}
            onChange={(event) => setStudentId(event.target.value)}
          />
          {problems.studentId && (
            <span id="late-student-number-error" className="field-error">
              {problems.studentId}
            </span>
          )}
        </label>
        <label>
          Full name
          <input
            value={name}
            autoComplete="off"
            aria-invalid={!!problems.name}
            onChange={(event) => setName(event.target.value)}
          />
          {problems.name && <span className="field-error">{problems.name}</span>}
        </label>
        <label>
          Email
          <input
            type="email"
            value={email}
            autoComplete="off"
            aria-invalid={!!problems.email}
            onChange={(event) => setEmail(event.target.value)}
          />
          {problems.email && <span className="field-error">{problems.email}</span>}
        </label>
        <WorkspaceSelect
          label="Section"
          showLabel
          value={section}
          options={sections.map((item) => ({ value: item.id, label: item.label }))}
          placeholder="Choose a section"
          onChange={setSection}
        />
        {problems.section && <span className="field-error">{problems.section}</span>}
        <FailureBanner failure={error} />
      </form>
    </SlideOverDrawer>
  );
}
