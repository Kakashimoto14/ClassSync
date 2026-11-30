import { useState, type FormEvent } from 'react';
import type { AcademicSnapshot } from '../lib/academic-api';
import { Button } from '../components/ui/Button';
import { env } from '../lib/env';
import { liveFetch } from '../config/runtime-config';
import { markAcademicWrite } from '../lib/app-query';
import { appMode } from '../config/runtime-config';
import { institutionalRequest } from '../lib/institutional-api';
import { addDays } from '../lib/calendar-model';
import { FailureBanner } from '../components/ui/AlertBanner';
import { useFailure } from '../lib/failure';
import { useFieldErrors } from '../lib/field-errors';
export function AcademicCalendarEditor({
  snapshot,
  onSaved,
}: {
  snapshot: AcademicSnapshot;
  onSaved: (snapshot: AcademicSnapshot) => void;
}) {
  const fields = useFieldErrors();
  const c = snapshot.period.calendar;
  const [year, setYear] = useState(c?.academic_year ?? '2026-2027');
  const [semester, setSemester] = useState<'' | 'first' | 'second'>(c?.semester ?? 'first');
  const [start, setStart] = useState(c?.effective_start ?? '');
  const [end, setEnd] = useState(c?.effective_end ?? '');
  const [midterm, setMidterm] = useState(c?.phases?.find((p) => p.name === 'midterm')?.end ?? '');
  const [days, setDays] = useState(c?.instructional_days ?? [0, 1, 2, 3, 4, 5]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useFailure();
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = {
        expected_revision: snapshot.period.revision,
        calendar: {
          academic_year: year,
          semester: semester as 'first' | 'second',
          effective_start: start,
          effective_end: end,
          timezone: 'Asia/Manila',
          instructional_days: days,
          phases: midterm
            ? [
                { name: 'midterm', start, end: midterm },
                { name: 'final', start: addDays(midterm, 1), end },
              ]
            : [],
          exceptions: c?.exceptions ?? [],
          published_version: null,
        },
      };
      if (appMode === 'institutional') {
        onSaved(
          await institutionalRequest<AcademicSnapshot>(
            `academic/periods/${snapshot.period.id}/calendar`,
            { method: 'PUT', body, role: 'administrator' },
          ),
        );
        return;
      }
      const r = await liveFetch(
        `${env.apiBaseUrl}/academic/sandbox/periods/${snapshot.period.id}/calendar`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      );
      const p = await r.json();
      if (!r.ok)
        throw new Error(
          typeof p.error?.message === 'string'
            ? p.error.message
            : JSON.stringify(p.detail ?? p.error),
        );
      onSaved(p.data);
    } catch (e) {
      if (!fields.place(e)) setError(e, 'Calendar save failed');
    } finally {
      markAcademicWrite();
      setBusy(false);
    }
  }
  return (
    <section className="academic-calendar" aria-label="Academic year, semester and calendar">
      <form
        className="academic-create-period"
        ref={fields.ref}
        noValidate
        onSubmit={fields.submit(submit)}
      >
        <p className="muted">
          Asia/Manila. Use the approved dates; saving a change requires drafts to be revalidated.
        </p>
        {!c && <p role="note">No academic calendar is saved for this period yet.</p>}
        <label>
          Academic year <span className="academic-field-indicator" aria-hidden="true">Required</span>
          <input
            pattern="[0-9]{4}-[0-9]{4}"
            required
            placeholder="e.g., 2026-2027"
            value={year}
            onChange={(e) => setYear(e.target.value)}
          />
        </label>
        <label>
          Semester <span className="academic-field-indicator" aria-hidden="true">Required</span>
          <select
            required
            value={semester}
            onChange={(e) => setSemester(e.target.value as '' | 'first' | 'second')}
          >
            <option value="">Choose semester</option>
            <option value="first">First semester</option>
            <option value="second">Second semester</option>
          </select>
        </label>
        <label>
          Effective start <span className="academic-field-indicator" aria-hidden="true">Required</span>
          <input required type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label>
          Effective end <span className="academic-field-indicator" aria-hidden="true">Required</span>
          <input required type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <label>
          Midterm phase ends <span className="academic-field-indicator" aria-hidden="true">Optional</span>
          <input type="date" value={midterm} onChange={(e) => setMidterm(e.target.value)} />
        </label>
        <fieldset aria-describedby="academic-calendar-days-help">
          <legend>Instructional days</legend>
          {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(
            (name, day) => (
              <label key={day} className="academic-checkbox">
                <input
                  type="checkbox"
                  checked={days.includes(day)}
                  onChange={(e) =>
                    setDays(
                      e.target.checked ? [...days, day].sort() : days.filter((d) => d !== day),
                    )
                  }
                />
                {name}
              </label>
            ),
          )}
        </fieldset>
        <p id="academic-calendar-days-help" className="muted">
          Include Saturday or Sunday only if approved.
        </p>
        <FailureBanner failure={error} />
        <Button disabled={busy || days.length === 0} loading={busy}>
          {busy ? 'Saving calendar…' : 'Save academic calendar'}
        </Button>
      </form>
    </section>
  );
}
