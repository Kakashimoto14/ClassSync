/** Phase F3: the server's readiness result outranks the rail's own field checks. */
import { expect, it } from 'vitest';
import type { AcademicReadiness, AcademicSnapshot } from './academic-api';
import { buildStages } from './guided-stages';

const records = [
  { kind: 'resources', id: 'room-a', name: 'Room A', building: 'Main' },
  { kind: 'offerings', id: 'offering-a', subject_id: 's', section_id: 'x' },
  { kind: 'constraints', id: 'rules', operating_windows: [] },
];
const snapshot = {
  period: { id: 'period-a', calendar: null },
  records: records.map((record) => ({ record, revision: 1 })),
} as unknown as AcademicSnapshot;
const build = (readiness: AcademicReadiness | undefined) =>
  buildStages({ snapshot, readiness, drafts: [], publication: null });

it('does not demand fields the server no longer requires', () => {
  const unchecked = build(undefined);
  expect([1, 3, 4].map((number) => unchecked[number].state)).toEqual([
    'attention',
    'attention',
    'attention',
  ]);
  expect(unchecked[3].links[0].required).toBe(1);

  const ready = build({ ready: true, issues: [] } as unknown as AcademicReadiness);
  expect([1, 3, 4].map((number) => ready[number].state)).toEqual(['done', 'done', 'done']);
  expect(ready.flatMap((stage) => stage.links).some((link) => link.required)).toBe(false);
});

it('never marks the catalog done while its links still count missing items', () => {
  const kinds = ['programs', 'subjects', 'sections', 'faculty'];
  const catalog = {
    period: { id: 'period-a' },
    records: kinds.map((kind) => ({ record: { kind, id: kind }, revision: 1 })),
  } as unknown as AcademicSnapshot;
  const stage = buildStages({
    snapshot: catalog,
    readiness: { ready: false, issues: [] } as unknown as AcademicReadiness,
    drafts: [],
    publication: null,
  })[2];

  expect(stage.links.some((link) => link.required)).toBe(true);
  expect(stage.state).toBe('attention');
});
