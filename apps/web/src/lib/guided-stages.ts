/**
 * The Administrator's 0–7 scheduling lifecycle, derived from saved records, the server's
 * readiness result, saved drafts and publication history. Imported by lazy Administrator pages.
 */
import type { ReadinessIssue } from '../../../../packages/shared-types/src/scheduling';
import type { AcademicKind, AcademicReadiness, AcademicRecord, AcademicSnapshot } from './academic-api';
import { academicPath } from './academic-labels';
import { requiredGaps } from './academic-required';
import { readinessActionForIssue } from './readiness-navigation';
import { provisionalCdmRooms } from '../data/cdm-room-inventory';

export type StageState = 'done' | 'attention' | 'locked';
export interface StageLink {
  label: string;
  to: string;
  /** Saved records that still miss something required. */
  required?: number;
}
export interface Stage {
  number: number;
  title: string;
  state: StageState;
  summary: string;
  /** Server readiness issues for this stage, each pointing at the item to fix. */
  blockers: { label: string; to: string }[];
  links: StageLink[];
  /** Post-publication destinations stay inert until something is published. */
  linksDisabled?: boolean;
  /** The single next step of Stages 5 and 6. */
  action?: { label: string; to?: string; reason?: string };
}

export interface StageDraft {
  id: string;
  period_id: string;
  created_at: string;
}
export interface StagePublication {
  draft_id: string;
  revision: number;
}

export interface StageInput {
  snapshot: AcademicSnapshot;
  /** `undefined` while checking, `null` when the check failed. */
  readiness: AcademicReadiness | null | undefined;
  drafts: StageDraft[] | null | undefined;
  publication: StagePublication | null | undefined;
}

const RECORD_PAGES: Record<string, AcademicKind> = {
  '/admin/programs': 'programs',
  '/admin/subjects': 'subjects',
  '/admin/sections': 'sections',
  '/admin/teachers': 'faculty',
  '/admin/offerings': 'offerings',
  '/admin/academic/resources': 'resources',
};
const CALENDAR_CODES = new Set(['missing_academic_calendar', 'operating_days_outside_calendar']);

function stageOfIssue(code: string, path: string) {
  if (CALENDAR_CODES.has(code)) return 0;
  if (/^\/admin\/(academic\/resources|rooms|buildings)/.test(path)) return 1;
  if (/^\/admin\/(programs|subjects|sections|teachers|academic$)/.test(path)) return 2;
  if (/^\/admin\/(offerings|students)/.test(path)) return 3;
  if (/^\/admin\/(scheduling-constraints|institutional-rules)/.test(path)) return 4;
  return 5;
}

/** The setup screen for an issue, opening the exact record when the server named one. */
function blockerFor(issue: ReadinessIssue, snapshot: AcademicSnapshot) {
  const action = readinessActionForIssue(issue, snapshot.period.id);
  const [path] = action.to.split(/[?#]/);
  const kind = RECORD_PAGES[path];
  const named =
    kind &&
    issue.record_id &&
    snapshot.records.some((e) => e.record.kind === kind && e.record.id === issue.record_id);
  const to = CALENDAR_CODES.has(issue.code)
    ? `/admin/dashboard?period=${encodeURIComponent(snapshot.period.id)}#stage-0`
    : named
      ? `${action.to}&record=${encodeURIComponent(issue.record_id!)}`
      : action.to;
  return { stage: stageOfIssue(issue.code, path), label: issue.message, to };
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function latestDraft(drafts: StageDraft[] | null | undefined, periodId: string) {
  return drafts
    ?.filter((draft) => draft.period_id === periodId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
}

export function buildStages({ snapshot, readiness, drafts, publication }: StageInput): Stage[] {
  const period = snapshot.period.id;
  const query = `?period=${encodeURIComponent(period)}`;
  const of = <Kind extends AcademicKind>(kind: Kind) =>
    snapshot.records
      .map((entry) => entry.record as AcademicRecord)
      .filter(
        (record): record is Extract<AcademicRecord, { kind: Kind }> =>
          record.kind === kind && !('active' in record && record.active === false),
      );
  // The server is the authority: once it says ready, the local field checks stop applying.
  const ready = readiness?.ready === true;
  const complete = (record: AcademicRecord) => ready || requiredGaps(record).length === 0;
  const link = (label: string, kind: AcademicKind): StageLink => ({
    label,
    to: academicPath(kind, period),
    required: of(kind).filter((record) => !complete(record)).length,
  });

  const blocking = (readiness?.issues ?? [])
    .filter((issue) => issue.severity === 'blocking')
    .map((issue) => blockerFor(issue, snapshot));
  const blockers = (number: number) =>
    blocking.filter((item) => item.stage === number).map(({ label, to }) => ({ label, to }));
  const state = (done: boolean, number: number): StageState =>
    done && !blockers(number).length ? 'done' : 'attention';

  const calendar = snapshot.period.calendar;
  const excluded = new Set(provisionalCdmRooms.filter((room) => !room.schedulable).map((r) => r.id));
  const rooms = of('resources');
  const candidates = rooms.filter((room) => !excluded.has(room.id));
  const verified = candidates.filter(complete);
  // Summaries count every saved record, as Quick record editing does; only active ones are used.
  const saved = (kind: AcademicKind, one: string, many?: string) => {
    const total = snapshot.records.filter((entry) => entry.record.kind === kind).length;
    const inactive = total - of(kind).length;
    return `${count(total, one, many)}${inactive ? ` (${inactive} inactive)` : ''}`;
  };
  const programs = of('programs');
  const subjects = of('subjects');
  const sections = of('sections');
  const faculty = of('faculty');
  const offerings = of('offerings');
  const rules = of('constraints')[0];
  const students = rules?.enrollments?.length ?? 0;
  const draft = latestDraft(drafts, period);
  const published = publication ?? null;
  const unpublishedDraft = Boolean(draft && published && published.draft_id !== draft.id);

  const stages: Stage[] = [
    {
      number: 0,
      title: 'Academic year and term',
      state: state(Boolean(calendar), 0),
      summary: calendar
        ? `AY ${calendar.academic_year} · ${calendar.semester} semester · ${calendar.effective_start} to ${calendar.effective_end}`
        : 'No term calendar saved',
      blockers: blockers(0),
      links: [],
    },
    {
      number: 1,
      title: 'Campus and rooms',
      state: state(verified.length > 0, 1),
      summary: `${verified.length} of ${candidates.length} schedulable rooms ready · ${rooms.length - candidates.length} excluded`,
      blockers: blockers(1),
      links: [
        link('Rooms and resources', 'resources'),
        { label: 'Buildings', to: '/admin/buildings' },
        { label: 'Room directory', to: '/admin/rooms' },
      ],
    },
    {
      number: 2,
      title: 'Academic catalog',
      state: state(
        [programs, subjects, sections, faculty].every(
          (list) => list.length > 0 && list.every(complete),
        ),
        2,
      ),
      summary: [
        saved('programs', 'program'),
        saved('subjects', 'subject'),
        saved('sections', 'section'),
        saved('faculty', 'faculty', 'faculty'),
      ].join(' · '),
      blockers: blockers(2),
      links: [
        link('Programs', 'programs'),
        link('Subjects', 'subjects'),
        link('Sections', 'sections'),
        link('Faculty', 'faculty'),
      ],
    },
    {
      number: 3,
      title: 'Offerings and enrollments',
      state: state(offerings.length > 0 && offerings.every(complete), 3),
      summary: `${saved('offerings', 'offering')} · ${count(students, 'enrolled student')}`,
      blockers: blockers(3),
      links: [link('Subject offerings', 'offerings'), { label: 'Student roster', to: '/admin/students' }],
    },
    {
      number: 4,
      title: 'Rules and constraints',
      state: state(Boolean(rules && complete(rules)), 4),
      summary: rules
        ? `${count(rules.operating_windows?.length ?? 0, 'teaching window')} saved`
        : 'No scheduling rules saved',
      blockers: blockers(4),
      links: [
        link('Scheduling rules', 'constraints'),
        { label: 'Institutional rules', to: '/admin/institutional-rules' },
      ],
    },
  ];

  // Stages 0–4 already list their own items, so Stage 5 points at them instead of repeating.
  const earlier = blocking.filter((item) => item.stage < 5);
  const unlock =
    !ready && earlier.length
      ? `Complete the remaining items in Stages ${earlier.some((item) => item.stage === 0) ? 0 : 1}–4 to unlock generation.`
      : '';

  stages.push({
    number: 5,
    title: 'Generate and AI review',
    state: !ready ? 'locked' : draft ? 'done' : 'attention',
    summary:
      readiness === undefined
        ? 'Checking readiness…'
        : readiness === null
          ? 'Readiness could not be checked'
          : ready
            ? draft
              ? 'Draft saved · open it for AI review'
              : 'Ready to generate'
            : unlock || `${count(blocking.length, 'item')} must be fixed first`,
    blockers: blockers(5),
    links: draft
      ? [{ label: 'AI review of latest draft', to: `${draftHref(draft.id)}#ai-review` }]
      : [],
    action: ready
      ? { label: 'Generate schedule', to: `/admin/ai-scheduling${query}` }
      : { label: 'Generate schedule', reason: unlock ? undefined : 'Available when readiness passes.' },
  });
  stages.push({
    number: 6,
    title: 'Review and publish',
    state: !draft && !published ? 'locked' : published && !unpublishedDraft ? 'done' : 'attention',
    summary: published
      ? unpublishedDraft
        ? `Version ${published.revision} is live · a newer draft is not published`
        : `Version ${published.revision} is live`
      : draft
        ? 'A validated draft is waiting for review'
        : drafts === null
          ? 'Saved drafts could not be loaded'
          : 'Generate and save a draft first',
    blockers: [],
    links: [{ label: 'Saved drafts', to: '/admin/schedule-manager/drafts?source=academic' }],
    action: draft
      ? { label: 'Review and publish latest draft', to: `${draftHref(draft.id)}#publication` }
      : undefined,
  });
  stages.push({
    number: 7,
    title: 'Live operations',
    state: published ? 'done' : 'locked',
    summary: published
      ? 'Manage changes to the published timetable'
      : publication === undefined
        ? 'Publication status unavailable'
        : 'Begins after the first publication',
    blockers: [],
    linksDisabled: !published,
    links: [
      { label: 'Room change requests', to: '/admin/requests' },
      { label: 'Room issue triage', to: '/admin/requests?tab=issues' },
      { label: 'Schedule revisions', to: '/admin/schedule-manager/drafts?source=academic' },
      { label: 'Announcements', to: '/admin/announcements' },
      { label: 'Reports', to: '/admin/reports' },
      { label: 'Audit logs', to: '/admin/audit-logs' },
    ],
  });
  return stages;
}

function draftHref(id: string) {
  return `/admin/schedule-manager/drafts/${encodeURIComponent(id)}?source=academic`;
}
