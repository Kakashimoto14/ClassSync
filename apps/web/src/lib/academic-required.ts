/**
 * What a saved record still needs before readiness can pass. A display aid only: the server's
 * readiness check remains the authority. Imported by lazy Administrator pages.
 */
import type { AcademicRecord } from './academic-api';

export interface RequiredGap {
  label: string;
  /** The editor disclosure holding the field, when it is inside one. */
  section?: string;
}

type Check = [missing: boolean, label: string, section?: string];

const empty = (value: unknown) =>
  value == null || value === '' || (Array.isArray(value) && value.length === 0);

function checks(record: AcademicRecord): Check[] {
  switch (record.kind) {
    case 'programs':
      return [
        [empty(record.acronym), 'Acronym'],
        [empty(record.name), 'Program name'],
        [empty(record.institute), 'Institute'],
      ];
    case 'subjects':
      return [
        [empty(record.required_weekly_minutes), 'Weekly contact minutes'],
        [empty(record.patterns), 'Meeting pattern'],
        [!record.curriculum_review_verified, 'Curriculum review check'],
        [!record.contact_minutes_verified, 'Contact minutes check'],
      ];
    case 'sections': {
      const population = 'Section capacity and student population';
      const verification = 'Institutional section verification';
      return [
        [!record.population, 'Student population', population],
        [!record.population_verified, 'Population check', population],
        [!record.cohort_assignment_verified, 'Cohort curriculum check', verification],
        [!record.identity_verified, 'Section identity check', verification],
      ];
    }
    case 'faculty':
      return [
        [empty(record.subject_ids), 'Eligible subjects'],
        [empty(record.availability), 'Availability windows'],
        [!record.eligibility_verified, 'Eligibility check'],
        [!record.availability_verified, 'Availability check'],
        [!record.workload_verified, 'Workload check'],
      ];
    case 'resources':
      return [
        [record.condition !== 'operational', 'Operational condition'],
        [!record.schedulable, 'Scheduling eligibility'],
        [empty(record.room_type) || !record.type_verified, 'Verified room type'],
        [!record.capacity || !record.capacity_verified, 'Verified capacity'],
        [empty(record.availability) || !record.availability_verified, 'Verified availability'],
      ];
    case 'offerings': {
      const overridden =
        record.weekly_minutes_override != null ||
        record.patterns_override != null ||
        record.pattern_policy != null;
      return [
        [empty(record.subject_id), 'Subject'],
        [empty(record.section_id), 'Section'],
        [empty(record.teacher_ids), 'Assigned faculty'],
        [empty(record.room_ids), 'Eligible rooms'],
        [!record.term_offering_verified, 'Approved offering check'],
        [
          overridden && !record.override_requirements_verified,
          'Override approval',
          'Offering-specific requirements',
        ],
      ];
    }
    case 'constraints':
      return [
        [empty(record.operating_windows), 'Operating hours'],
        [!record.operating_windows_verified, 'Operating hours approval'],
        [!record.all_intended_offerings_supplied, 'Complete offering declaration'],
        [!record.shared_scope_verified, 'Shared-scope review'],
      ];
    default:
      return [];
  }
}

export function requiredGaps(record: AcademicRecord): RequiredGap[] {
  if ('active' in record && record.active === false) return [];
  return checks(record)
    .filter(([missing]) => missing)
    .map(([, label, section]) => ({ label, section }));
}
