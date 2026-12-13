import { describe, expect, it } from 'vitest';
import type { Assignment, GenerationInput } from '../../../../packages/shared-types/src/scheduling';
import {
  buildEffectiveLockedAssignments,
  offeringCoverageSummary,
  permittedStartTimes,
  roomAvailabilityOptions,
  teacherAvailabilityOptions,
  workingDraftFingerprint,
} from './draft-availability';

const INPUT: GenerationInput = {
  contract_version: 'v1',
  period_id: 'period-1',
  data_version: 'v1',
  scope_description: 'Test',
  operating_windows: [{ day: 0, start: 420, end: 720 }],
  transition_buffer_minutes: 30,
  programs: [{ id: 'bsit', acronym: 'BSIT', name: 'BS Information Technology', institute: 'ICS' }],
  sections: [
    { id: 'sec-2a', program_id: 'bsit', year_level: 2, section_letter: 'A' },
    { id: 'sec-3a', program_id: 'bsit', year_level: 3, section_letter: 'A' },
  ],
  teachers: [
    {
      id: 't-1',
      name: 'Prof. Santos',
      availability: [{ day: 0, start: 420, end: 720 }],
      unavailable: [],
      max_weekly_minutes: 360,
      max_daily_minutes: 360,
    },
    {
      id: 't-2',
      name: 'Prof. Reyes',
      availability: [{ day: 0, start: 420, end: 720 }],
      unavailable: [{ day: 0, start: 480, end: 600 }],
      max_weekly_minutes: 360,
    },
  ],
  rooms: [
    {
      id: 'r-302',
      name: 'PRRC 302',
      building: 'PRRC',
      source: 'administrator-supplied',
      schedulable: true,
      condition: 'operational',
      room_type: 'computer_lab',
      type_verified: true,
      capacity: 40,
      capacity_verified: true,
      availability: [{ day: 0, start: 420, end: 720 }],
      blocked: [],
    },
    {
      id: 'r-304',
      name: 'PRRC 304',
      building: 'PRRC',
      source: 'administrator-supplied',
      schedulable: true,
      condition: 'operational',
      room_type: 'computer_lab',
      type_verified: true,
      capacity: 40,
      capacity_verified: true,
      availability: [{ day: 0, start: 420, end: 720 }],
      blocked: [],
    },
    {
      id: 'r-101',
      name: 'Room 101',
      building: 'Old',
      source: 'administrator-supplied',
      schedulable: true,
      condition: 'operational',
      room_type: 'lecture_classroom',
      type_verified: true,
      capacity: 40,
      capacity_verified: true,
      availability: [{ day: 0, start: 420, end: 720 }],
      blocked: [],
    },
  ],
  offerings: [
    {
      id: 'o-1',
      subject_id: 's-1',
      subject_name: 'Operating Systems',
      subject_code: 'ITOPSYS',
      section_id: 'sec-2a',
      eligible_teacher_ids: ['t-1', 't-2'],
      eligible_room_ids: ['r-302', 'r-304'],
      required_weekly_minutes: 180,
      required_room_type: 'computer_lab',
      patterns: [{ id: 'one-180', durations: [180], distinct_days: true }],
    },
    {
      id: 'o-2',
      subject_id: 's-2',
      subject_name: 'Database Systems',
      subject_code: 'ITDBSYS',
      section_id: 'sec-3a',
      eligible_teacher_ids: ['t-1', 't-2'],
      eligible_room_ids: ['r-302', 'r-304'],
      required_weekly_minutes: 180,
      required_room_type: 'computer_lab',
      patterns: [{ id: 'one-180', durations: [180], distinct_days: true }],
    },
  ],
  locked_assignments: [],
};

const ASSIGNMENTS: Assignment[] = [
  {
    id: 'a-1',
    offering_id: 'o-1',
    subject_id: 's-1',
    section_id: 'sec-2a',
    teacher_id: 't-1',
    room_id: 'r-302',
    day: 0,
    start: 420,
    end: 600,
  },
];

describe('draft-availability engine', () => {
  it('badges rooms as Available, Busy (<Section>), and Ineligible with buffer awareness', () => {
    const offering = INPUT.offerings![1];
    // 10:00 AM–12:00 PM (600..720) collides with 7:00–10:00 AM (420..600) due to 30-min transition buffer!
    const opts = roomAvailabilityOptions(INPUT, ASSIGNMENTS, offering, {
      day: 0,
      start: 600,
      end: 720,
    });
    expect(opts.map((o) => [o.id, o.status, o.badge])).toEqual([
      ['r-304', 'available', 'Available'],
      ['r-302', 'busy', 'Busy: BSIT-2A'],
      ['r-101', 'ineligible', 'Ineligible'],
    ]);
  });

  it('badges teachers as Busy or Unavailable accurately', () => {
    const offering = INPUT.offerings![1];
    const opts = teacherAvailabilityOptions(INPUT, ASSIGNMENTS, offering, {
      day: 0,
      start: 480,
      end: 660,
    });
    expect(opts.find((t) => t.id === 't-1')?.badge).toBe('Busy: BSIT-2A');
    expect(opts.find((t) => t.id === 't-2')?.badge).toBe('Unavailable');
  });

  it('tracks unscheduled offerings and H15 minutes coverage cleanly', () => {
    const cov = offeringCoverageSummary(INPUT, ASSIGNMENTS);
    expect(cov.scheduledCount).toBe(1);
    expect(cov.totalCount).toBe(2);
    expect(cov.unscheduled).toHaveLength(1);
    expect(cov.unscheduled[0].offering.id).toBe('o-2');
    expect(cov.unscheduled[0].missingMinutes).toBe(180);
  });

  it('formats 12-hour AM/PM 30-min start slots and tracks staged H14 locks cleanly', () => {
    const starts = permittedStartTimes(INPUT, 0, 180);
    expect(starts[0]).toEqual({ minutes: 420, label: '7:00 AM – 10:00 AM' });
    expect(starts[starts.length - 1]).toEqual({ minutes: 540, label: '9:00 AM – 12:00 PM' });

    const locks = buildEffectiveLockedAssignments([], ASSIGNMENTS, new Set(['a-1']));
    expect(locks).toHaveLength(1);
    expect(workingDraftFingerprint(ASSIGNMENTS, new Set(['a-1']))).not.toBe(
      workingDraftFingerprint(ASSIGNMENTS, new Set()),
    );
  });
});
