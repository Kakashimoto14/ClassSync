import { expect, it } from 'vitest';
import scenario from '../../../../services/scheduling/scenarios/synthetic-week.json';
import type { Assignment, GenerationInput } from '../../../../packages/shared-types/src/scheduling';
import {
  analysisHeadline,
  fallbackReason,
  moveRows,
  progressText,
  sourceNote,
} from './advice-summary';
import type { ScheduleAnalysis } from './scheduling-api';

const input = scenario as GenerationInput;
const offering = input.offerings![0];
const before: Assignment = {
  id: 'a-1',
  offering_id: offering.id,
  day: 2,
  start: 690,
  end: 780,
  room_id: input.rooms![0].id,
  teacher_id: input.teachers![0].id,
  section_id: offering.section_id,
  subject_id: offering.subject_id,
};
const analysis = (
  findings: ScheduleAnalysis['findings'],
  metrics: Record<string, number> = { sessions: 40, hard_conflicts: 0 },
): ScheduleAnalysis => ({
  available: true,
  message: '',
  ai: { source: 'gemini' },
  metrics,
  findings,
});
const finding = (kind: string, assignment_id: string | null = 'a-1') => ({
  id: `${kind}-1`,
  kind,
  title: 't',
  detail: 'd',
  assignment_id,
});

it('says how much there is to do, not how many fields came back', () => {
  expect(analysisHeadline(analysis([finding('room'), finding('gap'), finding('faculty')]))).toBe(
    '3 quick improvements found',
  );
  expect(analysisHeadline(analysis([finding('room')]))).toBe('1 quick improvement found');
  expect(analysisHeadline(analysis([]))).toBe('All 40 classes are balanced');
  expect(analysisHeadline(analysis([], { sessions: 1, hard_conflicts: 0 }))).toBe(
    'All 1 class is balanced',
  );
  expect(
    analysisHeadline(analysis([finding('conflict')], { sessions: 40, hard_conflicts: 2 })),
  ).toBe('2 conflicts need fixing before you publish');
  // A finding with no class to open is not something the dean can act on.
  expect(analysisHeadline(analysis([finding('room', null)]))).toBe('All 40 classes are balanced');
});

it('shows a move as Wed 11:30 AM · room becoming another day and room', () => {
  const move = { ...before, day: 1, room_id: input.rooms![1].id };
  expect(moveRows(move, [before], input)).toEqual([
    {
      label: 'Time and room',
      before: `Wed 11:30 AM · ${input.rooms![0].name}`,
      after: `Tue 11:30 AM · ${input.rooms![1].name}`,
    },
  ]);
  expect(moveRows({ ...before, day: 4 }, [before], input)[0].label).toBe('Time');
  expect(moveRows({ ...before, room_id: input.rooms![1].id }, [before], input)[0].label).toBe(
    'Room',
  );
  const other = input.teachers!.find((teacher) => teacher.id !== before.teacher_id)!;
  const rows = moveRows({ ...before, teacher_id: other.id }, [before], input);
  expect(rows).toEqual([{ label: 'Instructor', before: expect.any(String), after: other.name }]);
  expect(moveRows(before, [before], input)).toEqual([]);
  expect(moveRows(before, [], input)).toEqual([]);
});

it('never shows a 24-hour time or an internal id', () => {
  const text = JSON.stringify(
    moveRows({ ...before, day: 3, start: 13 * 60 + 30, end: 15 * 60 }, [before], input),
  );
  expect(text).toContain('1:30 PM');
  expect(text).not.toMatch(/13:30|a-1/);
});

it('explains a fallback once, in a sentence, and says nothing when Gemini answered', () => {
  expect(sourceNote({ source: 'gemini', model: 'm' })).toBe('');
  expect(sourceNote({ source: 'deterministic', reason_code: 'provider_timeout' })).toBe(
    'Gemini did not answer in time. The built-in checks answered instead. Run it again to try Gemini once more.',
  );
  expect(sourceNote({ source: 'deterministic', reason_code: 'no_single_move' })).not.toContain(
    'Run it again',
  );
  expect(fallbackReason('provider_http_418')).toBe('Gemini refused the request (HTTP 418).');
  expect(fallbackReason(undefined)).toBe('Gemini was not used.');
});

it('changes the progress wording at thresholds, not every second', () => {
  expect(progressText('health', 0, 3)).toBe(progressText('health', 7, 3));
  expect(progressText('health', 8, 3)).toContain('Still working');
  expect(progressText('health', 24, 3)).toBe(progressText('health', 8, 3));
  expect(progressText('conflict', 30, 3)).toContain('built-in checks take over');
  expect(progressText('health', 0, 1)).toContain('1 offering…');
});
