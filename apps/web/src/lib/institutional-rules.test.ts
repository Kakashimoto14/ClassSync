import { describe, expect, it } from 'vitest';
import type { CustomRule } from '../../../../packages/shared-types/src/scheduling';
import {
  RULE_PRESETS,
  daysWithoutWindow,
  dayPhrase,
  needsSundayWindow,
  nextRuleId,
  parseCodes,
  ruleSentence,
} from './institutional-rules';

const rule = (extra: Partial<CustomRule>): CustomRule => ({
  id: 'r1',
  kind: 'allow_only',
  days: [6],
  match: { code_prefixes: ['NSTP'] },
  ...extra,
});

describe('institutional rule wording', () => {
  it('says what the Sunday preset does in one plain sentence', () => {
    expect(ruleSentence(rule({}))).toBe('Sunday allows NSTP subjects only.');
    expect(ruleSentence({ ...RULE_PRESETS[0].rule, id: 'x' })).toBe('Sunday allows NSTP subjects only.');
  });

  it('words block and pin rules, activity types and 12-hour windows', () => {
    expect(
      ruleSentence(rule({ kind: 'block', days: [5, 6], match: { activity_types: ['sports'] } })),
    ).toBe('Sports classes cannot be scheduled on weekends.');
    expect(ruleSentence({ ...RULE_PRESETS[1].rule, id: 'x' })).toBe(
      'Computer lab or science lab classes can only be scheduled on weekdays.',
    );
    expect(ruleSentence(rule({ kind: 'pin', start: 420, end: 1020, days: [0, 2] }))).toBe(
      'NSTP subjects can only be scheduled on Monday and Wednesday between 7:00 AM and 5:00 PM.',
    );
  });

  it('names several days and joins several filters', () => {
    expect(dayPhrase([0, 2, 4])).toBe('Monday, Wednesday and Friday');
    expect(
      ruleSentence(rule({ match: { code_prefixes: ['NSTP'], program_ids: ['bsit'] } })),
    ).toBe('Sunday allows classes matching NSTP subjects and BSIT classes only.');
  });
});

describe('Sunday window detection', () => {
  const rules = [rule({})];
  it('flags an active rule day that has no teaching window', () => {
    expect(daysWithoutWindow(rules, [{ day: 0, start: 420, end: 1260 }])).toEqual([6]);
    expect(needsSundayWindow(rules, [])).toBe(true);
  });
  it('stays quiet when the window exists, the rule is off or it only blocks', () => {
    expect(needsSundayWindow(rules, [{ day: 6, start: 420, end: 1020 }])).toBe(false);
    expect(needsSundayWindow([rule({ active: false })], [])).toBe(false);
    expect(needsSundayWindow([rule({ kind: 'block' })], [])).toBe(false);
  });
});

describe('rule ids and codes', () => {
  it('never reuses an id', () => {
    expect(nextRuleId([rule({ id: 'sunday' })], 'Sunday')).toBe('sunday-2');
    expect(nextRuleId([], '!!!')).toBe('rule');
  });
  it('cleans a code list', () => {
    expect(parseCodes('nstp, pe  PE')).toEqual(['NSTP', 'PE']);
  });
});
