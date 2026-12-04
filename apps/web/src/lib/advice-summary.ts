/** Plain-English wording for the Gemini advisor. Imported by lazy Administrator pages only. */
import type { Assignment, GenerationInput } from '../../../../packages/shared-types/src/scheduling';
import type { AiRun, ScheduleAnalysis } from './scheduling-api';
import { roomLabel, slotLabel } from './scheduling-labels';

const REASONS: Record<string, string> = {
  not_configured: 'Gemini is not configured on the server.',
  invalid_model: 'The configured Gemini model name is not valid.',
  provider_timeout: 'Gemini did not answer in time.',
  provider_http_429: 'Gemini is rate limited right now.',
  provider_quota_exhausted: 'The Gemini quota is exhausted for now.',
  provider_key_invalid: 'Gemini rejected the server API key.',
  provider_key_restricted: 'The Gemini API key is restricted from this server.',
  provider_permission_denied: 'The Gemini API key lacks permission for this model.',
  provider_model_not_found: 'The configured Gemini model was not found.',
  provider_precondition_failed: 'Gemini is not available for this project or region.',
  provider_invalid_argument: 'Gemini rejected the request format.',
  provider_unavailable: 'Gemini could not be reached.',
  invalid_response: 'Gemini’s answer did not match the validated options.',
  failed_validation: 'Gemini’s move failed validation and was discarded.',
  no_single_move: 'No single move exists, so a two-step search was used.',
};

/** Why Gemini was not used, in one sentence. */
export function fallbackReason(code: string | null | undefined) {
  if (code && REASONS[code]) return REASONS[code];
  if (code?.startsWith('provider_http_'))
    return `Gemini refused the request (HTTP ${code.slice('provider_http_'.length)}).`;
  return 'Gemini was not used.';
}

/** One sentence under the source chip. Empty when Gemini answered. */
export function sourceNote(run: AiRun) {
  if (run.source === 'gemini') return '';
  const retry = run.reason_code === 'no_single_move' ? '' : ' Run it again to try Gemini once more.';
  return `${fallbackReason(run.reason_code)} The built-in checks answered instead.${retry}`;
}

/** The headline a dean reads first: how much there is to do, not how many fields came back. */
export function analysisHeadline(analysis: ScheduleAnalysis) {
  const conflicts = analysis.metrics.hard_conflicts ?? 0;
  if (conflicts > 0)
    return `${conflicts} ${conflicts === 1 ? 'conflict needs' : 'conflicts need'} fixing before you publish`;
  const improvements = analysis.findings.filter(
    (item) => item.kind !== 'conflict' && item.assignment_id,
  ).length;
  if (improvements > 0)
    return `${improvements} quick ${improvements === 1 ? 'improvement' : 'improvements'} found`;
  const sessions = analysis.metrics.sessions ?? 0;
  return `All ${sessions} ${sessions === 1 ? 'class is' : 'classes are'} balanced`;
}

/** What is shown while Gemini works. The wording changes at thresholds, not every second. */
export function progressText(kind: 'health' | 'conflict', seconds: number, offerings: number) {
  const base =
    kind === 'health'
      ? `Asking Gemini to review the campus summary of ${offerings} ${offerings === 1 ? 'offering' : 'offerings'}…`
      : 'Checking candidate moves against every scheduling rule…';
  if (seconds >= 25)
    return `${base} This is taking longer than usual. If Gemini does not answer, the built-in checks take over.`;
  if (seconds >= 8) return `${base} Still working.`;
  return base;
}

export interface MoveRow {
  label: string;
  before: string;
  after: string;
}

/**
 * What a move changes, as `Wed 11:30 AM · PRRC 302` becoming `Tue 11:30 AM · PRRC 304`. Time and
 * room share one row; an instructor change is its own row.
 */
export function moveRows(
  move: Assignment,
  assignments: Assignment[],
  input: GenerationInput,
): MoveRow[] {
  const before = assignments.find((item) => item.id === move.id);
  if (!before) return [];
  const place = (item: Assignment) => `${slotLabel(item)} · ${roomLabel(item.room_id, input)}`;
  const rows: MoveRow[] = [];
  const moved = slotLabel(before) !== slotLabel(move) || before.room_id !== move.room_id;
  if (moved) {
    const timeChanged = slotLabel(before) !== slotLabel(move);
    const roomChanged = before.room_id !== move.room_id;
    rows.push({
      label: timeChanged && roomChanged ? 'Time and room' : timeChanged ? 'Time' : 'Room',
      before: place(before),
      after: place(move),
    });
  }
  if (before.teacher_id !== move.teacher_id) {
    const name = (id: string) =>
      input.teachers?.find((teacher) => teacher.id === id)?.name ?? 'Unknown instructor';
    rows.push({ label: 'Instructor', before: name(before.teacher_id), after: name(move.teacher_id) });
  }
  return rows;
}
