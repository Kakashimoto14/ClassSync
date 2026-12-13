import { useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckSquare, Lock, Plus, Sparkles, Trash2 } from 'lucide-react';
import type {
  Assignment,
  Diagnostic,
  GenerationInput,
  Offering,
} from '../../../../../packages/shared-types/src/scheduling';
import { FieldError } from '../ui/AlertBanner';
import { Button } from '../ui/Button';
import { SlideOverDrawer } from '../workspace/SlideOverDrawer';
import { StatusPill } from '../workspace/StatusPill';
import {
  offeringCoverageSummary,
  permittedDurations,
  permittedStartTimes,
  roomAvailabilityOptions,
  teacherAvailabilityOptions,
  type OfferingCoverageItem,
  type ResourceAvailabilityOption,
} from '../../lib/draft-availability';
import {
  assignmentLabel,
  conflictType,
  DAY_NAMES,
  formatTimeRange12h,
  readableText,
  sectionLabel,
} from '../../lib/scheduling-labels';
import './draft-crud.css';

function groupedOptions(options: ResourceAvailabilityOption[]) {
  const groups: Array<{ label: string; items: ResourceAvailabilityOption[] }> = [
    { label: 'Available', items: options.filter((o) => o.status === 'available') },
    { label: 'Busy (will conflict)', items: options.filter((o) => o.status === 'busy') },
    { label: 'Unavailable / Restricted', items: options.filter((o) => o.status === 'unavailable') },
    { label: 'Ineligible', items: options.filter((o) => o.status === 'ineligible') },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/**
 * Right-side Session Inspector / Add-Edit Drawer for unpublished drafts and freshly generated
 * schedules. Uses SlideOverDrawer (matching LateStudentDrawer), 12-hour AM/PM 30-min slots,
 * real-time Room & Teacher availability badges, staged H14 Pin/Unpin, and inline H1–H15 conflicts.
 */
export function DraftSessionDrawer({
  mode,
  input,
  assignments,
  assignment,
  initialOfferingId,
  initialDay,
  initialStart,
  isLocked,
  conflicts,
  onToggleLock,
  onApply,
  onDelete,
  onFindSlot,
  onClose,
}: {
  mode: 'edit' | 'add';
  input: GenerationInput;
  assignments: readonly Assignment[];
  /** Present in `edit` mode. */
  assignment?: Assignment;
  /** Optional prefill in `add` mode (e.g. launched from Unscheduled Offerings or an open grid slot). */
  initialOfferingId?: string;
  initialDay?: number;
  initialStart?: number;
  isLocked: boolean;
  /** Current live H1–H15 conflicts from `POST /scheduling/validate`. */
  conflicts: readonly Diagnostic[];
  onToggleLock?: (assignmentId: string) => void;
  onApply: (next: Assignment) => void;
  onDelete?: (assignmentId: string) => void;
  onFindSlot?: (assignmentId: string) => void;
  onClose: () => void;
}) {
  const offerings = useMemo(() => input.offerings ?? [], [input.offerings]);
  const sections = useMemo(() => input.sections ?? [], [input.sections]);
  const coverage = useMemo(() => offeringCoverageSummary(input, assignments), [input, assignments]);

  const defaultOffering: Offering | undefined =
    (mode === 'edit' && assignment
      ? offerings.find((o) => o.id === assignment.offering_id)
      : offerings.find((o) => o.id === initialOfferingId) ??
        coverage.unscheduled[0]?.offering ??
        offerings[0]);

  const operatingDays = useMemo(() => {
    const set = new Set((input.operating_windows ?? []).map((w) => w.day));
    return set.size ? [...set].sort((a, b) => a - b) : [0, 1, 2, 3, 4, 5];
  }, [input.operating_windows]);

  const [offeringId, setOfferingId] = useState(defaultOffering?.id ?? '');
  const offering = offerings.find((o) => o.id === offeringId) ?? defaultOffering;

  const durations = useMemo(() => permittedDurations(offering), [offering]);
  const initialDuration =
    mode === 'edit' && assignment
      ? assignment.end - assignment.start
      : durations[0] ?? 180;

  const [day, setDay] = useState<number>(
    mode === 'edit' && assignment
      ? assignment.day
      : initialDay !== undefined
        ? initialDay
        : operatingDays[0] ?? 0,
  );
  const [duration, setDuration] = useState<number>(initialDuration);
  const startOptions = useMemo(
    () => permittedStartTimes(input, day, duration),
    [input, day, duration],
  );
  const [start, setStart] = useState<number>(() => {
    if (mode === 'edit' && assignment) return assignment.start;
    if (initialStart !== undefined && startOptions.some((s) => s.minutes === initialStart)) {
      return initialStart;
    }
    return startOptions[0]?.minutes ?? 480;
  });

  const safeStart = startOptions.some((s) => s.minutes === start)
    ? start
    : startOptions[0]?.minutes ?? start;
  const end = safeStart + duration;

  const roomOptions = useMemo(
    () =>
      roomAvailabilityOptions(
        input,
        assignments,
        offering,
        { day, start: safeStart, end },
        mode === 'edit' ? assignment?.id : undefined,
      ),
    [input, assignments, offering, day, safeStart, end, mode, assignment?.id],
  );

  const teacherOptions = useMemo(
    () =>
      teacherAvailabilityOptions(
        input,
        assignments,
        offering,
        { day, start: safeStart, end },
        mode === 'edit' ? assignment?.id : undefined,
      ),
    [input, assignments, offering, day, safeStart, end, mode, assignment?.id],
  );

  const [roomId, setRoomId] = useState<string>(
    mode === 'edit' && assignment
      ? assignment.room_id
      : roomOptions[0]?.id ?? offering?.eligible_room_ids?.[0] ?? '',
  );
  const [teacherId, setTeacherId] = useState<string>(
    mode === 'edit' && assignment
      ? assignment.teacher_id
      : teacherOptions[0]?.id ?? offering?.eligible_teacher_ids?.[0] ?? '',
  );

  const selectedRoom = roomOptions.find((r) => r.id === roomId);
  const selectedTeacher = teacherOptions.find((t) => t.id === teacherId);

  const sessionConflicts = useMemo(() => {
    if (mode !== 'edit' || !assignment) return [];
    return conflicts.filter(
      (c) =>
        (c.assignment_ids ?? []).includes(assignment.id) ||
        (c.offering_id && c.offering_id === assignment.offering_id),
    );
  }, [mode, assignment, conflicts]);

  const handleOfferingChange = (nextId: string) => {
    setOfferingId(nextId);
    const nextOff = offerings.find((o) => o.id === nextId);
    if (!nextOff) return;
    const nextDurations = permittedDurations(nextOff);
    const nextDur = nextDurations[0] ?? 180;
    setDuration(nextDur);
    const nextRooms = roomAvailabilityOptions(input, assignments, nextOff, {
      day,
      start: safeStart,
      end: safeStart + nextDur,
    });
    const nextTeachers = teacherAvailabilityOptions(input, assignments, nextOff, {
      day,
      start: safeStart,
      end: safeStart + nextDur,
    });
    if (nextRooms[0]) setRoomId(nextRooms[0].id);
    if (nextTeachers[0]) setTeacherId(nextTeachers[0].id);
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!offering || !roomId || !teacherId) return;
    if (mode === 'edit' && assignment && isLocked) return;
    const next: Assignment = {
      id: mode === 'edit' && assignment ? assignment.id : crypto.randomUUID(),
      offering_id: offering.id,
      subject_id: offering.subject_id,
      section_id: offering.section_id,
      teacher_id: teacherId,
      room_id: roomId,
      day,
      start: safeStart,
      end: safeStart + duration,
    };
    onApply(next);
  }

  const currentSection = offering
    ? sectionLabel(sections.find((s) => s.id === offering.section_id), input)
    : '';
  const formId = 'draft-session-drawer-form';

  return (
    <SlideOverDrawer
      title={mode === 'edit' ? (offering?.subject_name ?? 'Inspect session') : 'Add class session'}
      eyebrow={
        mode === 'edit' ? (
          <span>
            Draft session inspector{isLocked ? ' · Pinned (H14)' : ''}
          </span>
        ) : (
          'Draft schedule'
        )
      }
      onClose={onClose}
      primary={
        <Button
          type="submit"
          form={formId}
          disabled={!offering || !roomId || !teacherId || (mode === 'edit' && isLocked)}
        >
          {mode === 'edit' ? 'Apply changes' : 'Add session'}
        </Button>
      }
    >
      <form id={formId} className="draft-drawer-form" onSubmit={submit}>
        {mode === 'edit' && assignment && offering && (
          <div className="draft-drawer-summary">
            <strong>
              {offering.subject_code ? `${offering.subject_code} · ` : ''}
              {offering.subject_name}
            </strong>
            <span>
              {currentSection} · {DAY_NAMES[assignment.day]}{' '}
              {formatTimeRange12h(assignment.start, assignment.end)}
            </span>
          </div>
        )}

        {mode === 'edit' && assignment && onToggleLock && (
          <label className="draft-pin-box">
            <input
              type="checkbox"
              checked={isLocked}
              onChange={() => onToggleLock(assignment.id)}
            />
            <span>
              <strong>
                <Lock size={13} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 4 }} />
                Pin slot (H14 lock)
              </strong>
              <small>
                {isLocked
                  ? 'Pinned in working copy. Unpin to edit or delete this slot. Academic Setup locks update when you click Save validated revision.'
                  : 'Staged in your working copy. Updates Academic Setup locks on Save validated revision so Regenerate keeps this slot.'}
              </small>
            </span>
          </label>
        )}

        {sessionConflicts.length > 0 && (
          <div className="ws-callout ws-callout--danger" role="alert">
            <p>
              <StatusPill tone="danger">
                {`${sessionConflicts.length} hard ${sessionConflicts.length === 1 ? 'conflict' : 'conflicts'}`}
              </StatusPill>
            </p>
            <ul className="draft-conflict-list">
              {sessionConflicts.map((c, idx) => (
                <li key={`${c.code}-${idx}`}>
                  <div className="draft-conflict-list__text">
                    <strong>{conflictType(c.code)}</strong>
                    <span>{readableText(c.message, [...assignments], input)}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        <fieldset className="draft-drawer-fields" disabled={mode === 'edit' && isLocked}>
          {mode === 'add' && (
            <label>
              Subject offering
              <select
                value={offeringId}
                onChange={(e) => handleOfferingChange(e.target.value)}
              >
                {coverage.unscheduled.length > 0 && (
                  <optgroup label={`Unscheduled / Missing hours (${coverage.unscheduled.length})`}>
                    {coverage.unscheduled.map((item) => (
                      <option key={item.offering.id} value={item.offering.id}>
                        {item.offering.subject_code ? `${item.offering.subject_code} · ` : ''}
                        {item.offering.subject_name} ({item.sectionName}) — {item.allocatedMinutes}/
                        {item.requiredMinutes} min
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="All offerings">
                  {offerings.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.subject_code ? `${o.subject_code} · ` : ''}
                      {o.subject_name} ({sectionLabel(sections.find((s) => s.id === o.section_id), input)})
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
          )}

          <div className="draft-drawer-row">
            <label>
              Day
              <select value={day} onChange={(e) => setDay(Number(e.target.value))}>
                {operatingDays.map((d) => (
                  <option key={d} value={d}>
                    {DAY_NAMES[d]}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Duration
              <select
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
              >
                {durations.map((mins) => (
                  <option key={mins} value={mins}>
                    {mins} min ({mins / 60} h)
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label>
            Time slot (12-hour)
            <select value={safeStart} onChange={(e) => setStart(Number(e.target.value))}>
              {startOptions.map((slot) => (
                <option key={slot.minutes} value={slot.minutes}>
                  {slot.label}
                </option>
              ))}
            </select>
          </label>

          <label>
            Room
            <select value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              {groupedOptions(roomOptions).map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.items.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.name}
                      {opt.detail ? ` (${opt.detail})` : ''} — {opt.badge}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {selectedRoom && (
              <p
                className={`draft-drawer-hint ${
                  selectedRoom.status === 'available'
                    ? 'draft-drawer-hint--available'
                    : 'draft-drawer-hint--busy'
                }`}
              >
                {selectedRoom.name}: {selectedRoom.badge}
              </p>
            )}
          </label>

          <label>
            Teacher
            <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
              {groupedOptions(teacherOptions).map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.items.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.name} — {opt.badge}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {selectedTeacher && (
              <p
                className={`draft-drawer-hint ${
                  selectedTeacher.status === 'available'
                    ? 'draft-drawer-hint--available'
                    : 'draft-drawer-hint--busy'
                }`}
              >
                {selectedTeacher.name}: {selectedTeacher.badge}
              </p>
            )}
          </label>
        </fieldset>

        {mode === 'edit' && assignment && (
          <div className="draft-drawer-danger">
            {onFindSlot && !isLocked && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  onClose();
                  onFindSlot(assignment.id);
                }}
              >
                <Sparkles size={14} aria-hidden="true" />
                Find a better slot
              </Button>
            )}
            {onDelete && (
              <Button
                type="button"
                variant="ghost"
                disabled={isLocked}
                onClick={() => onDelete(assignment.id)}
              >
                <Trash2 size={14} aria-hidden="true" />
                Delete session
              </Button>
            )}
          </div>
        )}
      </form>
    </SlideOverDrawer>
  );
}

/**
 * Right-side drawer listing offerings with missing or incomplete H15 weekly hours,
 * allowing one-click re-add back into the working schedule.
 */
export function UnscheduledOfferingsDrawer({
  items,
  totalCount,
  scheduledCount,
  onScheduleOffering,
  onClose,
}: {
  items: readonly OfferingCoverageItem[];
  totalCount: number;
  scheduledCount: number;
  onScheduleOffering: (offeringId: string) => void;
  onClose: () => void;
}) {
  return (
    <SlideOverDrawer
      title="Unscheduled offerings"
      eyebrow={`${scheduledCount}/${totalCount} offerings scheduled (H15)`}
      cancelLabel="Close"
      onClose={onClose}
    >
      {items.length === 0 ? (
        <p className="muted">
          Every offering in this period meets its required weekly hours and meeting pattern.
        </p>
      ) : (
        <>
          <p className="muted">
            Every offering must meet its required weekly hours before you can save a validated
            revision or publish. Select an offering below to place it into an available slot.
          </p>
          <ul className="unscheduled-list" aria-label="Unscheduled offerings">
            {items.map((item) => (
              <li key={item.offering.id}>
                <div className="unscheduled-list__meta">
                  <strong>
                    {item.offering.subject_code ? `${item.offering.subject_code} · ` : ''}
                    {item.offering.subject_name}
                  </strong>
                  <span>
                    {item.sectionName} · {item.allocatedMinutes}/{item.requiredMinutes} min
                    {item.missingMinutes > 0
                      ? ` (missing ${item.missingMinutes} min)`
                      : ' (check pattern / distinct days)'}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => onScheduleOffering(item.offering.id)}
                >
                  <Plus size={14} aria-hidden="true" />
                  Add session
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </SlideOverDrawer>
  );
}

/**
 * Inline bar showing unsaved working edits, live H1–H15 validation status, conflict diagnostics,
 * Discard changes, and Save validated revision.
 */
export function DraftUnsavedBar({
  dirty,
  locksChanged,
  validating,
  saving,
  canSave,
  conflicts,
  validationError,
  saveError,
  scheduledCount,
  totalCount,
  input,
  assignments,
  onInspectSession,
  onOpenUnscheduled,
  onDiscard,
  onSave,
}: {
  dirty: boolean;
  locksChanged: boolean;
  validating: boolean;
  saving: boolean;
  canSave: boolean;
  conflicts: readonly Diagnostic[];
  validationError: string;
  saveError: string;
  scheduledCount: number;
  totalCount: number;
  input: GenerationInput;
  assignments: readonly Assignment[];
  onInspectSession: (assignmentId: string) => void;
  onOpenUnscheduled: () => void;
  onDiscard: () => void;
  onSave: () => void;
}) {
  if (!dirty && conflicts.length === 0 && !validationError && !saveError) return null;

  const hasBlockers = conflicts.length > 0 || scheduledCount < totalCount || Boolean(validationError);
  const toneClass = hasBlockers
    ? 'draft-unsaved-bar--error'
    : !validating && dirty
      ? 'draft-unsaved-bar--ready'
      : '';

  return (
    <section
      className={`draft-unsaved-bar ${toneClass}`}
      aria-label="Working draft status"
      aria-live="polite"
    >
      <div className="draft-unsaved-bar__head">
        <div className="draft-unsaved-bar__status">
          <strong>
            {validating
              ? 'Checking H1–H15 constraints…'
              : hasBlockers
                ? `${conflicts.length} hard ${conflicts.length === 1 ? 'conflict' : 'conflicts'} · ${scheduledCount}/${totalCount} offerings scheduled`
                : 'Validated · Ready to save revision'}
          </strong>
          <span>
            {validationError
              ? validationError
              : hasBlockers
                ? 'Save and Publish are blocked until all hard conflicts and missing offerings are resolved.'
                : locksChanged
                  ? 'Includes staged H14 pin updates; Academic Setup locks and a new immutable draft will save together.'
                  : 'Unsaved working edits in memory. Saving creates a new immutable draft; existing drafts stay unchanged.'}
          </span>
        </div>
        <div className="draft-unsaved-bar__actions">
          {dirty && (
            <Button type="button" variant="secondary" disabled={saving} onClick={onDiscard}>
              Discard changes
            </Button>
          )}
          {dirty && (
            <Button
              type="button"
              loading={saving}
              disabled={!canSave || validating || saving}
              onClick={onSave}
            >
              {saving ? 'Saving revision…' : 'Save validated revision'}
            </Button>
          )}
        </div>
      </div>

      {saveError && <FieldError id="draft-save-error">{saveError}</FieldError>}

      {conflicts.length > 0 && (
        <ul className="draft-conflict-list" aria-label="Live H1 to H15 conflicts">
          {conflicts.slice(0, 8).map((c, idx) => {
            const firstId = c.assignment_ids?.[0];
            const firstAssignment = firstId
              ? assignments.find((a) => a.id === firstId)
              : undefined;
            return (
              <li key={`${c.code}-${idx}`}>
                <div className="draft-conflict-list__text">
                  <strong>{conflictType(c.code)}</strong>
                  <span>
                    {readableText(c.message, [...assignments], input)}
                    {firstAssignment ? ` · ${assignmentLabel(firstAssignment, input)}` : ''}
                  </span>
                </div>
                {firstAssignment ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => onInspectSession(firstAssignment.id)}
                  >
                    Inspect
                  </Button>
                ) : c.code === 'unsatisfied_requirement' ? (
                  <Button type="button" variant="secondary" onClick={onOpenUnscheduled}>
                    Schedule
                  </Button>
                ) : null}
              </li>
            );
          })}
          {conflicts.length > 8 && (
            <li>
              <span>And {conflicts.length - 8} more hard conflicts…</span>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

export interface DraftCrudToolbarProps {
  scheduledCount: number;
  totalOfferings: number;
  unscheduledCount: number;
  selectMode: boolean;
  selectedCount: number;
  bulkNotice?: string;
  onAddSession: () => void;
  onOpenUnscheduled: () => void;
  onToggleSelectMode: () => void;
  onBulkToggleLock: () => void;
  onBulkDelete: () => void;
  onClearSelection: () => void;
}

/** Inline action buttons placed beside Filters on Row 1; hides the coverage pill when 100% scheduled. */
export function DraftCrudActions({
  scheduledCount,
  totalOfferings,
  unscheduledCount,
  selectMode,
  onAddSession,
  onOpenUnscheduled,
  onToggleSelectMode,
}: Pick<
  DraftCrudToolbarProps,
  | 'scheduledCount'
  | 'totalOfferings'
  | 'unscheduledCount'
  | 'selectMode'
  | 'onAddSession'
  | 'onOpenUnscheduled'
  | 'onToggleSelectMode'
>) {
  return (
    <>
      {unscheduledCount > 0 && (
        <button type="button" className="draft-unscheduled-btn" onClick={onOpenUnscheduled}>
          <AlertTriangle size={14} aria-hidden="true" />
          {`${unscheduledCount} unscheduled · ${scheduledCount}/${totalOfferings}`}
        </button>
      )}
      <Button type="button" variant="secondary" onClick={onAddSession}>
        <Plus size={14} aria-hidden="true" />
        Add session
      </Button>
      <Button
        type="button"
        variant={selectMode ? 'primary' : 'secondary'}
        aria-pressed={selectMode}
        onClick={onToggleSelectMode}
      >
        <CheckSquare size={14} aria-hidden="true" />
        {selectMode ? 'Done selecting' : 'Select'}
      </Button>
    </>
  );
}

/** Bulk selection action bar shown only while Select mode is active or a bulk status notice is set. */
export function DraftBulkBar({
  selectMode,
  selectedCount,
  bulkNotice,
  onBulkToggleLock,
  onBulkDelete,
  onClearSelection,
}: Pick<
  DraftCrudToolbarProps,
  | 'selectMode'
  | 'selectedCount'
  | 'bulkNotice'
  | 'onBulkToggleLock'
  | 'onBulkDelete'
  | 'onClearSelection'
>) {
  if (!selectMode && !bulkNotice) return null;
  return (
    <>
      {selectMode && (
        <div className="draft-bulk-bar" role="region" aria-label="Bulk session actions">
          <span className="draft-bulk-bar__count">
            {selectedCount} {selectedCount === 1 ? 'session' : 'sessions'} selected
          </span>
          <div className="draft-bulk-bar__actions">
            <Button
              type="button"
              variant="secondary"
              disabled={selectedCount === 0}
              onClick={onBulkToggleLock}
            >
              <Lock size={14} aria-hidden="true" />
              Pin / Unpin selected
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={selectedCount === 0}
              onClick={onBulkDelete}
            >
              <Trash2 size={14} aria-hidden="true" />
              Delete selected
            </Button>
            {selectedCount > 0 && (
              <Button type="button" variant="ghost" onClick={onClearSelection}>
                Clear
              </Button>
            )}
          </div>
        </div>
      )}

      {bulkNotice && (
        <p className="muted" role="status">
          {bulkNotice}
        </p>
      )}
    </>
  );
}

/** Compact toolbar above the draft WeekGrid: optional Unscheduled pill, + Add session, Select mode. */
export function DraftCrudToolbar(props: DraftCrudToolbarProps) {
  return (
    <>
      <div className="draft-crud-bar" role="toolbar" aria-label="Draft schedule editing actions">
        <div className="draft-crud-bar__right">
          <DraftCrudActions {...props} />
        </div>
      </div>
      <DraftBulkBar {...props} />
    </>
  );
}
