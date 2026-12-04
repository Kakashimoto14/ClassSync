import { beforeEach, describe, expect, it } from 'vitest';
import { defaultAdminPeriod, periodChoices } from './admin-queries';
import { setActivePeriod } from './active-period';

const cal = (semester: 'first' | 'second') => ({
  academic_year: '2026-2027',
  semester,
  effective_start: '2026-08-01',
  effective_end: '2027-01-01',
});
const period = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, title: `Term ${id}`, revision: 0, source: 'x', created_at: '', calendar: cal('first'), ...extra }) as never;

beforeEach(() => sessionStorage.clear());

describe('defaultAdminPeriod', () => {
  it('starts on the Active Academic Period when it is offered', () => {
    setActivePeriod('b');
    expect(defaultAdminPeriod([period('a'), period('b')])).toBe('b');
  });
  it('else prefers an open, published period over the first listed one', () => {
    expect(defaultAdminPeriod([period('old', { revision: 0 }), period('live', { revision: 2 })])).toBe('live');
    expect(defaultAdminPeriod([period('gone', { archived_at: 'x', revision: 5 }), period('open')])).toBe('open');
  });
  it('never invents a period', () => {
    expect(defaultAdminPeriod([])).toBe('');
  });
});

describe('periodChoices', () => {
  it('lists each period once and tells clones with the same label apart', () => {
    const list = [period('a'), period('a'), period('b', { title: 'Clone' }), period('c', { calendar: cal('second') })];
    const choices = periodChoices(list);
    expect(choices.map((c) => c.value)).toEqual(['a', 'b', 'c']);
    expect(new Set(choices.map((c) => c.label)).size).toBe(3);
    expect(choices[0].label).toContain('Term a');
    expect(choices[2].label).not.toContain('Term');
  });
  it('marks archived periods', () => {
    expect(periodChoices([period('a', { archived_at: 'x' })])[0].label).toMatch(/\(Archived\)$/);
  });
});
