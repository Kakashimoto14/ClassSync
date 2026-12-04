import type {
  ActivityType,
  CustomRule,
  RuleMatch,
  Window,
} from '../../../../packages/shared-types/src/scheduling';
import { formatTime12h } from './time-format';

/** Plain-English wording for institutional rules; it mirrors the server's own sentences. */
export const RULE_DAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export const RULE_ACTIVITY_NAMES: Record<ActivityType, string> = {
  academic_instruction: 'lecture',
  computer_lab_instruction: 'computer lab',
  bse_science_instruction: 'science lab',
  pahfit: 'PAHFIT',
  sports: 'sports',
  assembly: 'assembly',
  rotc: 'ROTC',
  special_booking: 'special booking',
};

export const RULE_KINDS: Array<{ value: CustomRule['kind']; label: string; hint: string }> = [
  { value: 'allow_only', label: 'Allow only', hint: 'On these days, only matching classes may be scheduled.' },
  { value: 'block', label: 'Block', hint: 'Matching classes may not be scheduled on these days.' },
  { value: 'pin', label: 'Keep to', hint: 'Matching classes may only be scheduled on these days.' },
];

/** A Sunday teaching window: 7:00 AM to 5:00 PM. */
export const SUNDAY_WINDOW: Window = { day: 6, start: 420, end: 1020 };

const either = (values: string[]) => values.join(' or ');

export function dayPhrase(days: number[], lead = false): string {
  const sorted = [...days].sort((a, b) => a - b);
  const key = sorted.join(',');
  const named: Record<string, string> = {
    '0,1,2,3,4': 'weekdays',
    '5,6': 'weekends',
    '0,1,2,3,4,5,6': 'every day',
  };
  const names = sorted.map((day) => RULE_DAY_NAMES[day]);
  const text =
    named[key] ??
    (names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
  return lead ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

export function subjectPhrase(match: RuleMatch | undefined): string {
  const parts: string[] = [];
  if (match?.code_prefixes?.length) parts.push(`${either(match.code_prefixes)} subjects`);
  if (match?.subject_codes?.length) parts.push(either(match.subject_codes));
  if (match?.activity_types?.length) {
    parts.push(`${either(match.activity_types.map((a) => RULE_ACTIVITY_NAMES[a] ?? a))} classes`);
  }
  if (match?.room_types?.length) parts.push(`${either(match.room_types)} classes`);
  if (match?.program_ids?.length) {
    parts.push(`${either(match.program_ids.map((id) => id.toUpperCase()))} classes`);
  }
  if (parts.length === 0) return 'the chosen classes';
  return parts.length === 1 ? parts[0] : `classes matching ${parts.join(' and ')}`;
}

export function ruleSentence(rule: CustomRule): string {
  const what = subjectPhrase(rule.match);
  const window =
    rule.start != null && rule.end != null
      ? ` between ${formatTime12h(rule.start)} and ${formatTime12h(rule.end)}`
      : '';
  const capital = what.charAt(0).toUpperCase() + what.slice(1);
  if (rule.kind === 'allow_only') {
    const verb = rule.days.length === 1 ? 'allows' : 'allow';
    return `${dayPhrase(rule.days, true)} ${verb} ${what} only${window}.`;
  }
  if (rule.kind === 'block') return `${capital} cannot be scheduled on ${dayPhrase(rule.days)}${window}.`;
  return `${capital} can only be scheduled on ${dayPhrase(rule.days)}${window}.`;
}

export type RulePreset = { id: string; label: string; rule: Omit<CustomRule, 'id'> };

export const RULE_PRESETS: RulePreset[] = [
  {
    id: 'sunday-nstp',
    label: 'Sunday = NSTP only',
    rule: {
      kind: 'allow_only',
      name: 'Sunday = NSTP only',
      active: true,
      days: [6],
      match: { code_prefixes: ['NSTP'] },
    },
  },
  {
    id: 'weekday-labs',
    label: 'Labs on weekdays only',
    rule: {
      kind: 'pin',
      name: 'Labs on weekdays only',
      active: true,
      days: [0, 1, 2, 3, 4],
      match: { activity_types: ['computer_lab_instruction', 'bse_science_instruction'] },
    },
  },
];

/** A fresh id that no saved rule uses. */
export function nextRuleId(rules: CustomRule[], seed = 'rule'): string {
  const taken = new Set(rules.map((rule) => rule.id));
  const base = seed.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'rule';
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

export const hasMatch = (match: RuleMatch | undefined) =>
  Boolean(
    match &&
      (match.code_prefixes?.length ||
        match.subject_codes?.length ||
        match.activity_types?.length ||
        match.program_ids?.length ||
        match.room_types?.length),
  );

/** Days an active rule names that have no teaching window, for example Sunday. */
export function daysWithoutWindow(rules: CustomRule[], windows: Window[] | undefined): number[] {
  const open = new Set((windows ?? []).map((window) => window.day));
  const wanted = new Set<number>();
  for (const rule of rules) {
    if (rule.active === false || rule.kind === 'block') continue;
    for (const day of rule.days) if (!open.has(day)) wanted.add(day);
  }
  return [...wanted].sort((a, b) => a - b);
}

export const needsSundayWindow = (rules: CustomRule[], windows: Window[] | undefined) =>
  daysWithoutWindow(rules, windows).includes(6);

/** Comma separated codes ("NSTP, PE") as a clean, unique, uppercase list. */
export function parseCodes(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[,\s]+/)
        .map((item) => item.trim().toUpperCase())
        .filter(Boolean),
    ),
  ];
}
