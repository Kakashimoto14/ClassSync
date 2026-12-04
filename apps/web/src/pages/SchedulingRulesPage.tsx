import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { InlineError } from '../components/ui/InlineError';
import { PageHeader } from '../components/layout/PageHeader';
import { CommandBar, CommandField } from '../components/layout/CommandBar';
import {
  loadAcademicPeriod,
  saveAcademicCalendar,
  saveAcademicRecord,
  type AcademicPeriod,
  type AcademicRecord,
  type AcademicSnapshot,
} from '../lib/academic-api';
import { COMMUTER_DEFAULTS } from './commuter-rules';
import { PatternPolicySelect, ShapeRuleFields } from './SchedulingRuleFields';
import { AlertBanner } from '../components/ui/AlertBanner';
import { useFailure } from '../lib/failure';
import { defaultAdminPeriod, fetchPeriods, periodChoices } from '../lib/admin-queries';
import { setActivePeriod } from '../lib/active-period';
import { AcademicSetupTabs } from './AcademicSetupTabs';
import { useAppQueryClient, useAuthorityKey } from '../lib/app-query';
import { useFieldErrors } from '../lib/field-errors';
import { daysWithoutWindow, SUNDAY_WINDOW } from '../lib/institutional-rules';
import type { CustomRule } from '../../../../packages/shared-types/src/scheduling';

const InstitutionalRuleBuilder = lazy(() => import('./InstitutionalRuleBuilder'));

type Constraints = Extract<AcademicRecord, { kind: 'constraints' }>;
/** Saved rules ride in the same record; an empty list leaves the field out entirely. */
function withRules(next: Constraints, rules: CustomRule[]): Constraints {
  const { custom_rules: _previous, ...rest } = next;
  void _previous;
  return rules.length ? { ...rest, custom_rules: rules } : rest;
}
const message = (failure: unknown, fallback: string) =>
  failure instanceof Error ? failure.message : fallback;

export function SchedulingRulesPage() {
  const [params, setParams] = useSearchParams();
  const period = params.get('period') ?? '';
  const [periods, setPeriods] = useState<AcademicPeriod[] | null>(null);
  const [snapshot, setSnapshot] = useState<AcademicSnapshot | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  const client = useAppQueryClient();
  const authority = useAuthorityKey();
  useEffect(() => {
    let ignore = false;
    fetchPeriods(client, authority)
      .then((value) => {
        if (ignore) return;
        const list = value.periods ?? [];
        setPeriods(list);
        // Start on the Active Academic Period instead of asking for one.
        const chosen = defaultAdminPeriod(list);
        if (chosen && !params.get('period')) setParams({ period: chosen }, { replace: true });
      })
      .catch((failure) => {
        if (!ignore) setError(message(failure, 'Academic periods could not be loaded.'));
      });
    return () => {
      ignore = true;
    };
    // The address's own period is read once; later changes go through the picker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, client, authority]);

  useEffect(() => {
    let ignore = false;
    setSnapshot(null);
    if (!period) return;
    setError('');
    loadAcademicPeriod(period)
      .then((value) => {
        if (!ignore) setSnapshot(value);
      })
      .catch((failure) => {
        if (!ignore) setError(message(failure, 'This period could not be loaded.'));
      });
    return () => {
      ignore = true;
    };
  }, [period, reload]);

  return (
    <div className="page-view">
      <PageHeader
        title="Rules & Constraints"
        meta={<span>Teaching hours, commuter-friendly day shape and subject rules, per academic period.</span>}
      />
      <AcademicSetupTabs current="rules" period={period} />
      <CommandBar label="Rules period">
        <CommandField label="Academic period" wide>
          <select
            value={period}
            onChange={(e) => {
              if (e.target.value) setActivePeriod(e.target.value);
              setParams(e.target.value ? { period: e.target.value } : {});
            }}
          >
            {!period && <option value="">Choose a period</option>}
            {periodChoices(periods ?? []).map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </CommandField>
      </CommandBar>
      {!periods && !error && <ClassSyncSkeleton layout="kpis" label="Loading academic periods" />}
      {periods?.length === 0 && (
        <p>
          <Link to="/admin/academic">Create an academic period</Link> before setting its rules.
        </p>
      )}
      {error && (
        <InlineError
          title="Couldn't load scheduling rules"
          message={error}
          onRetry={() => {
            setError('');
            setReload((n) => n + 1);
          }}
        />
      )}
      {period && !snapshot && !error && (
        <ClassSyncSkeleton layout="kpis" label="Loading scheduling rules" />
      )}
      {snapshot && (
        <RulesForm
          key={snapshot.period.id}
          snapshot={snapshot}
          onSaved={setSnapshot}
          onReload={() => setReload((n) => n + 1)}
        />
      )}
    </div>
  );
}

function RulesForm({
  snapshot,
  onSaved,
  onReload,
}: {
  snapshot: AcademicSnapshot;
  onSaved: (snapshot: AcademicSnapshot) => void;
  onReload: () => void;
}) {
  const fields = useFieldErrors();
  const existing = snapshot.records.find((item) => item.record.kind === 'constraints');
  const record = (existing?.record ?? { id: 'rules', kind: 'constraints' }) as Constraints;
  const [shape, setShape] = useState(record.daily_shape ?? null);
  const [policy, setPolicy] = useState(record.pattern_policy_180 ?? null);
  const [customRules, setCustomRules] = useState<CustomRule[]>(record.custom_rules ?? []);
  const [busy, setBusy] = useState(false);
  const [sundayBusy, setSundayBusy] = useState(false);
  const [sundayNote, setSundayNote] = useState('');
  const [error, setError] = useFailure();
  const [saved, setSaved] = useState(false);

  async function addSundayWindow() {
    if (busy || sundayBusy) return;
    setSundayBusy(true);
    setError('');
    setSundayNote('');
    let next: AcademicSnapshot;
    try {
      // Only the saved teaching hours change; unsaved rule edits stay in the form.
      next = await saveAcademicRecord(snapshot.period.id, {
        expected_revision: existing?.revision ?? 0,
        record: {
          ...record,
          operating_windows: [
            ...(record.operating_windows ?? []).filter((window) => window.day !== 6),
            SUNDAY_WINDOW,
          ],
          operating_windows_verified: false,
        },
      });
      onSaved(next);
    } catch (failure) {
      setError(failure, 'The Sunday teaching window was not saved.');
      setSundayBusy(false);
      return;
    }
    const calendar = next.period.calendar;
    // The contract's default teaching week when a calendar does not list its days.
    const days = calendar?.instructional_days ?? [0, 1, 2, 3, 4];
    try {
      if (!calendar) {
        setSundayNote(
          'Sunday teaching window saved. No academic calendar exists for this period yet, so also set Sunday as an instructional day there.',
        );
      } else if (days.includes(6)) {
        setSundayNote(
          'Sunday teaching window saved (7:00 AM–5:00 PM). Approve the teaching hours again before generating.',
        );
      } else {
        onSaved(
          await saveAcademicCalendar(next.period.id, {
            expected_revision: next.period.revision,
            calendar: {
              ...calendar,
              instructional_days: [...days, 6].sort((a, b) => a - b),
            },
          }),
        );
        setSundayNote(
          'Sunday teaching window saved (7:00 AM–5:00 PM) and Sunday added as an instructional day. Approve the teaching hours again before generating.',
        );
      }
    } catch (failure) {
      setSundayNote(
        `Sunday teaching window saved, but Sunday could not be added as an instructional day: ${message(failure, 'the calendar was not saved')}. Add it in the academic calendar before generating.`,
      );
    } finally {
      setSundayBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      const next = await saveAcademicRecord(snapshot.period.id, {
        expected_revision: existing?.revision ?? 0,
        record: withRules({ ...record, daily_shape: shape, pattern_policy_180: policy }, customRules),
      });
      setSaved(true);
      onSaved(next);
    } catch (failure) {
      setError(failure, 'The rules were not saved.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="workspace-card academic-record-form"
      aria-label="Scheduling rules"
      aria-busy={busy}
      ref={fields.ref}
      noValidate
      onSubmit={fields.submit(submit)}
    >
      <fieldset disabled={busy} className="academic-form-fields">
        <ShapeRuleFields value={shape} onChange={setShape} />
        <PatternPolicySelect
          label="Default pattern for 180-minute subjects"
          emptyLabel="Use each subject's saved patterns"
          value={policy}
          onChange={setPolicy}
        />
        <p className="muted">
          The period default leaves laboratory and athletic subjects as saved. A subject or offering
          setting overrides it.
        </p>
        <Suspense fallback={<ClassSyncSkeleton layout="kpis" label="Loading day rules" />}>
          <InstitutionalRuleBuilder
            rules={customRules}
            onChange={(next) => {
              setCustomRules(next);
              setSaved(false);
            }}
            windows={{
              missing: daysWithoutWindow(customRules, record.operating_windows),
              busy: sundayBusy,
              note: sundayNote,
              onAddSunday: addSundayWindow,
              teachingWindowsPath: '/admin/scheduling-constraints',
            }}
          />
        </Suspense>
      </fieldset>
      {error && (
        <AlertBanner title={error.title} focus={error} action={<Button type="button" variant="secondary" onClick={onReload}>
            Reload saved rules
          </Button>}>
          {error.message}
        </AlertBanner>
      )}
      {saved && <p role="status">Rules saved. They apply to the next generated timetable.</p>}
      <div className="draft-actions">
        <Button type="submit" disabled={busy} loading={busy}>
          Save rules
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setShape(COMMUTER_DEFAULTS);
            setPolicy('flexible');
          }}
        >
          Fill commuter defaults
        </Button>
        <Link to={`/admin/ai-scheduling?period=${encodeURIComponent(snapshot.period.id)}`}>
          Generate a timetable
        </Link>
      </div>
    </form>
  );
}
