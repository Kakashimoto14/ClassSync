import { useId, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import type {
  ActivityType,
  CustomRule,
} from '../../../../packages/shared-types/src/scheduling';
import { AlertBanner } from '../components/ui/AlertBanner';
import { Button } from '../components/ui/Button';
import {
  RULE_ACTIVITY_NAMES,
  RULE_DAY_NAMES,
  RULE_KINDS,
  RULE_PRESETS,
  hasMatch,
  nextRuleId,
  parseCodes,
  ruleSentence,
} from '../lib/institutional-rules';
import { formatTime12h } from '../lib/time-format';
import './institutional-rule-builder.css';

const TIMES = Array.from({ length: 49 }, (_, index) => index * 30);
const ACTIVITIES = Object.keys(RULE_ACTIVITY_NAMES) as ActivityType[];

type Draft = {
  id: string | null;
  name: string;
  kind: CustomRule['kind'];
  days: number[];
  start: string;
  end: string;
  prefixes: string;
  codes: string;
  activities: ActivityType[];
};

const blank = (): Draft => ({
  id: null,
  name: '',
  kind: 'allow_only',
  days: [],
  start: '',
  end: '',
  prefixes: '',
  codes: '',
  activities: [],
});

const draftOf = (rule: CustomRule): Draft => ({
  id: rule.id,
  name: rule.name ?? '',
  kind: rule.kind,
  days: [...rule.days],
  start: rule.start == null ? '' : String(rule.start),
  end: rule.end == null ? '' : String(rule.end),
  prefixes: (rule.match?.code_prefixes ?? []).join(', '),
  codes: (rule.match?.subject_codes ?? []).join(', '),
  activities: [...(rule.match?.activity_types ?? [])],
});

/** The saved rule a draft stands for, keeping match fields the form does not edit. */
function ruleOf(draft: Draft, previous: CustomRule | undefined, id: string): CustomRule {
  const windowed = draft.start !== '' && draft.end !== '';
  const match = { ...(previous?.match ?? {}) };
  const prefixes = parseCodes(draft.prefixes);
  const codes = parseCodes(draft.codes);
  if (prefixes.length) match.code_prefixes = prefixes;
  else delete match.code_prefixes;
  if (codes.length) match.subject_codes = codes;
  else delete match.subject_codes;
  if (draft.activities.length) match.activity_types = draft.activities;
  else delete match.activity_types;
  const rule: CustomRule = {
    id,
    kind: draft.kind,
    active: previous?.active ?? true,
    days: [...draft.days].sort((a, b) => a - b),
    match,
  };
  if (draft.name.trim()) rule.name = draft.name.trim();
  if (windowed) {
    rule.start = Number(draft.start);
    rule.end = Number(draft.end);
  }
  return rule;
}

function problem(draft: Draft, rule: CustomRule): string {
  if (!draft.days.length) return 'Choose at least one day.';
  if (!hasMatch(rule.match)) return 'Say which classes the rule is about: a code prefix, a subject code or a class type.';
  if ((draft.start === '') !== (draft.end === '')) return 'Set both a start and an end time, or leave both empty.';
  if (draft.start !== '' && Number(draft.start) >= Number(draft.end)) return 'The start time must be before the end time.';
  return '';
}

export type DayWindowAction = {
  /** Days an active rule names that have no teaching window. */
  missing: number[];
  busy: boolean;
  note: string;
  onAddSunday: () => void;
  teachingWindowsPath: string;
};

export default function InstitutionalRuleBuilder({
  rules,
  onChange,
  windows,
}: {
  rules: CustomRule[];
  onChange: (rules: CustomRule[]) => void;
  windows: DayWindowAction;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [showProblem, setShowProblem] = useState(false);
  const heading = useId();
  const editing = draft?.id ? rules.find((rule) => rule.id === draft.id) : undefined;

  const preview = draft
    ? ruleOf(draft, editing, draft.id ?? 'preview')
    : null;
  const issue = draft && preview ? problem(draft, preview) : '';

  const patch = (change: Partial<Draft>) => setDraft((current) => (current ? { ...current, ...change } : current));
  const toggle = <T,>(list: T[], value: T) =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

  function save() {
    if (!draft || !preview) return;
    if (issue) {
      setShowProblem(true);
      return;
    }
    const id = draft.id ?? nextRuleId(rules, draft.name || draft.kind);
    const rule = { ...preview, id };
    onChange(draft.id ? rules.map((item) => (item.id === id ? rule : item)) : [...rules, rule]);
    setDraft(null);
    setShowProblem(false);
  }

  const stopEnter = (event: KeyboardEvent) => {
    if (event.key === 'Enter') event.preventDefault();
  };

  return (
    <section className="rule-builder" aria-labelledby={heading}>
      <div className="rule-builder__head">
        <h2 id={heading}>Day and subject rules</h2>
        <p className="muted">
          Keep certain classes on certain days, for example Sundays for NSTP only. The timetable
          generator, the validator and the AI advisor all follow these rules.
        </p>
      </div>

      {windows.missing.length > 0 && (
        <AlertBanner
          tone="warning"
          title={`${windows.missing.map((day) => RULE_DAY_NAMES[day]).join(' and ')} has no teaching window`}
          action={
            <div className="rule-builder__actions">
              {windows.missing.includes(6) && (
                <Button
                  type="button"
                  variant="secondary"
                  loading={windows.busy}
                  onClick={windows.onAddSunday}
                >
                  Add Sunday teaching window (7:00 AM–5:00 PM)
                </Button>
              )}
              <Link to={windows.teachingWindowsPath}>Review teaching windows</Link>
            </div>
          }
        >
          An active rule uses {windows.missing.length === 1 ? 'a day' : 'days'} with no teaching
          window, so no class can be placed there. Adding the window needs fresh approval of the
          teaching hours.
        </AlertBanner>
      )}
      {windows.note && (
        <p role="status" className="rule-builder__note">
          {windows.note}
        </p>
      )}

      {rules.length === 0 && !draft && (
        <p className="muted">No custom rules yet. Start from a preset or add your own.</p>
      )}
      {rules.length > 0 && (
        <ul className="rule-builder__list" aria-label="Saved institutional rules">
          {rules.map((rule) => {
            const label = rule.name || ruleSentence(rule);
            return (
              <li key={rule.id} className={rule.active === false ? 'is-off' : undefined}>
                <div className="rule-builder__text">
                  <strong>{label}</strong>
                  <span>{ruleSentence(rule)}</span>
                </div>
                <label className="rule-builder__toggle">
                  <input
                    type="checkbox"
                    checked={rule.active !== false}
                    onChange={(event) =>
                      onChange(
                        rules.map((item) =>
                          item.id === rule.id ? { ...item, active: event.target.checked } : item,
                        ),
                      )
                    }
                  />
                  <span>
                    Active<span className="visually-hidden">: {label}</span>
                  </span>
                </label>
                <Button
                  type="button"
                  variant="secondary"
                  aria-label={`Edit rule: ${label}`}
                  onClick={() => {
                    setDraft(draftOf(rule));
                    setShowProblem(false);
                  }}
                >
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  aria-label={`Delete rule: ${label}`}
                  onClick={() => onChange(rules.filter((item) => item.id !== rule.id))}
                >
                  Delete
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {!draft && (
        <div className="rule-builder__actions">
          <Button type="button" variant="secondary" onClick={() => setDraft(blank())}>
            Add a rule
          </Button>
          <span className="rule-builder__presets" role="group" aria-label="Quick rules">
            {RULE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="rule-chip"
                onClick={() =>
                  onChange([...rules, { ...preset.rule, id: nextRuleId(rules, preset.id) }])
                }
              >
                <Plus size={14} aria-hidden="true" />
                <span className="visually-hidden">Preset: </span>
                {preset.label}
              </button>
            ))}
          </span>
        </div>
      )}

      {draft && (
        <div className="rule-builder__editor" role="group" aria-label={draft.id ? 'Edit rule' : 'New rule'}>
          <label>
            Rule name{' '}
            <span className="academic-field-indicator" aria-hidden="true">
              Optional
            </span>
            <input
              value={draft.name}
              maxLength={80}
              onChange={(event) => patch({ name: event.target.value })}
              onKeyDown={stopEnter}
            />
          </label>
          <label>
            Rule type
            <select
              value={draft.kind}
              onChange={(event) => patch({ kind: event.target.value as CustomRule['kind'] })}
            >
              {RULE_KINDS.map((kind) => (
                <option key={kind.value} value={kind.value}>
                  {kind.label}
                </option>
              ))}
            </select>
            <span className="muted">{RULE_KINDS.find((kind) => kind.value === draft.kind)?.hint}</span>
          </label>
          <fieldset className="rule-builder__days">
            <legend>Days</legend>
            {RULE_DAY_NAMES.map((name, day) => (
              <label key={name}>
                <input
                  type="checkbox"
                  checked={draft.days.includes(day)}
                  onChange={() => patch({ days: toggle(draft.days, day) })}
                />
                {name}
              </label>
            ))}
          </fieldset>
          <div className="rule-builder__times">
            <label>
              From{' '}
              <span className="academic-field-indicator" aria-hidden="true">
                Optional
              </span>
              <select value={draft.start} onChange={(event) => patch({ start: event.target.value })}>
                <option value="">Any time</option>
                {TIMES.slice(0, -1).map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {formatTime12h(minutes)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              To{' '}
              <span className="academic-field-indicator" aria-hidden="true">
                Optional
              </span>
              <select value={draft.end} onChange={(event) => patch({ end: event.target.value })}>
                <option value="">Any time</option>
                {TIMES.slice(1).map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {formatTime12h(minutes)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Subject code starts with
            <input
              value={draft.prefixes}
              placeholder="NSTP, PATHFIT"
              onChange={(event) => patch({ prefixes: event.target.value })}
              onKeyDown={stopEnter}
            />
          </label>
          <label>
            Exact subject codes
            <input
              value={draft.codes}
              placeholder="IT101, IT102"
              onChange={(event) => patch({ codes: event.target.value })}
              onKeyDown={stopEnter}
            />
          </label>
          <fieldset className="rule-builder__days">
            <legend>Class types</legend>
            {ACTIVITIES.map((activity) => (
              <label key={activity}>
                <input
                  type="checkbox"
                  checked={draft.activities.includes(activity)}
                  onChange={() => patch({ activities: toggle(draft.activities, activity) })}
                />
                {RULE_ACTIVITY_NAMES[activity]}
              </label>
            ))}
          </fieldset>
          <p className="rule-builder__preview" aria-live="polite">
            <span className="muted">This rule says: </span>
            <strong>{issue ? 'Fill in the fields above to see the rule.' : ruleSentence(preview!)}</strong>
          </p>
          {showProblem && issue && (
            <AlertBanner title="This rule is not complete yet">{issue}</AlertBanner>
          )}
          <div className="rule-builder__actions">
            <Button type="button" variant="secondary" onClick={save}>
              {draft.id ? 'Update rule' : 'Add rule'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDraft(null);
                setShowProblem(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
