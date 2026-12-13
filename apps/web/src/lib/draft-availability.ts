/**
 * Pure client-side availability, H15 coverage, and H14 staged-lock utilities for manual
 * draft / generated schedule CRUD.
 *
 * Lives strictly inside lazy Admin scheduling chunks (zero main-entry bundle impact,
 * zero network calls, zero browser storage writes per NFR-06).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AcademicConstraints,
  Assignment,
  Diagnostic,
  GenerationInput,
  GenerationResult,
  Offering,
  Room,
  Teacher,
  ValidationResult,
  Window,
} from '../../../../packages/shared-types/src/scheduling';
import { loadAcademicPeriod, saveAcademicRecord } from './academic-api';
import { validateWeeklySchedule, type DraftDetail } from './scheduling-api';
import { readableText, sectionLabel } from './scheduling-labels';
import { formatTime12h } from './time-format';

export type AvailabilityStatus = 'available' | 'busy' | 'unavailable' | 'ineligible';

export interface ResourceAvailabilityOption {
  id: string;
  name: string;
  detail: string;
  status: AvailabilityStatus;
  badge: string;
  eligible: boolean;
}

export interface SlotCandidate {
  day: number;
  start: number;
  end: number;
}

export interface OfferingCoverageItem {
  offering: Offering;
  sectionName: string;
  sessions: Assignment[];
  allocatedMinutes: number;
  requiredMinutes: number;
  missingMinutes: number;
  patternValid: boolean;
  complete: boolean;
}

const STATUS_RANK: Record<AvailabilityStatus, number> = {
  available: 0,
  busy: 1,
  unavailable: 2,
  ineligible: 3,
};

function windowContains(windows: readonly Window[] | undefined, day: number, start: number, end: number): boolean {
  return Boolean(windows?.some((w) => w.day === day && w.start <= start && end <= w.end));
}

function windowIntersects(windows: readonly Window[] | undefined, day: number, start: number, end: number): boolean {
  return Boolean(windows?.some((w) => w.day === day && start < w.end && w.start < end));
}

function intervalsOverlap(
  aDay: number,
  aStart: number,
  aEnd: number,
  bDay: number,
  bStart: number,
  bEnd: number,
  buffer: number,
): boolean {
  const s1 = aDay * 1440 + aStart;
  const e1 = aDay * 1440 + aEnd;
  const s2 = bDay * 1440 + bStart;
  const e2 = bDay * 1440 + bEnd;
  return [-10080, 0, 10080].some(
    (offset) => s1 < e2 + offset + buffer && s2 + offset < e1 + buffer,
  );
}

function roomSatisfiesOffering(room: Room, offering: Offering, programId: string): boolean {
  if (!room.schedulable || room.condition !== 'operational') return false;
  if (room.allowed_activity_types && room.allowed_activity_types.length > 0) {
    if (!room.type_verified || !offering.activity_type || !room.allowed_activity_types.includes(offering.activity_type)) {
      return false;
    }
  }
  if (offering.required_room_type && (!room.type_verified || room.room_type !== offering.required_room_type)) {
    return false;
  }
  if (
    offering.minimum_capacity != null &&
    (!room.capacity_verified || room.capacity == null || room.capacity < offering.minimum_capacity)
  ) {
    return false;
  }
  if (
    offering.required_equipment?.length &&
    (!room.equipment_verified || !offering.required_equipment.every((eq) => (room.equipment ?? []).includes(eq)))
  ) {
    return false;
  }
  if (room.allowed_program_ids && !room.allowed_program_ids.includes(programId)) {
    return false;
  }
  if (offering.allowed_buildings && !offering.allowed_buildings.includes(room.building)) {
    return false;
  }
  return true;
}

function busyLabel(clashes: Assignment[], input: GenerationInput): string {
  const sections = input.sections ?? [];
  const names = [
    ...new Set(
      clashes.map((c) => sectionLabel(sections.find((s) => s.id === c.section_id), input)),
    ),
  ];
  if (names.length === 1) return `Busy: ${names[0]}`;
  return `Busy: ${names[0]} (+${names.length - 1})`;
}

/**
 * Evaluate every room for `(offering, slot)` and group/sort as:
 * Available -> Busy (<Section>) -> Unavailable/Blocked -> Ineligible.
 */
export function roomAvailabilityOptions(
  input: GenerationInput,
  assignments: readonly Assignment[],
  offering: Offering | undefined,
  slot: SlotCandidate,
  excludeAssignmentId?: string,
): ResourceAvailabilityOption[] {
  const rooms = input.rooms ?? [];
  const buffer = input.transition_buffer_minutes ?? 0;
  const section = offering ? (input.sections ?? []).find((s) => s.id === offering.section_id) : undefined;
  const programId = section?.program_id ?? '';
  const eligibleIds = new Set(offering?.eligible_room_ids ?? []);

  return rooms
    .map((room): ResourceAvailabilityOption => {
      const eligible = offering
        ? eligibleIds.has(room.id) && roomSatisfiesOffering(room, offering, programId)
        : true;
      const clashes = assignments.filter(
        (a) =>
          a.id !== excludeAssignmentId &&
          a.room_id === room.id &&
          intervalsOverlap(slot.day, slot.start, slot.end, a.day, a.start, a.end, buffer),
      );
      const blocked = windowIntersects(room.blocked, slot.day, slot.start, slot.end);
      const inHours = windowContains(room.availability, slot.day, slot.start, slot.end);

      let status: AvailabilityStatus = 'available';
      let badge = 'Available';
      if (!eligible) {
        status = 'ineligible';
        badge = 'Ineligible';
      } else if (clashes.length > 0) {
        status = 'busy';
        badge = busyLabel(clashes, input);
      } else if (blocked) {
        status = 'unavailable';
        badge = 'Blocked / Restricted';
      } else if (!inHours) {
        status = 'unavailable';
        badge = 'Outside room hours';
      }

      const metaParts = [room.building, room.capacity ? `${room.capacity} seats` : ''].filter(Boolean);
      return {
        id: room.id,
        name: room.name,
        detail: metaParts.join(' · '),
        status,
        badge,
        eligible,
      };
    })
    .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/**
 * Evaluate every instructor for `(offering, slot)` and group/sort as:
 * Available -> Busy (<Section>) -> Unavailable/Over workload -> Ineligible.
 */
export function teacherAvailabilityOptions(
  input: GenerationInput,
  assignments: readonly Assignment[],
  offering: Offering | undefined,
  slot: SlotCandidate,
  excludeAssignmentId?: string,
): ResourceAvailabilityOption[] {
  const teachers = input.teachers ?? [];
  const buffer = input.transition_buffer_minutes ?? 0;
  const eligibleIds = new Set(offering?.eligible_teacher_ids ?? []);
  const duration = Math.max(0, slot.end - slot.start);

  return teachers
    .map((teacher: Teacher): ResourceAvailabilityOption => {
      const eligible = offering ? eligibleIds.has(teacher.id) : true;
      const others = assignments.filter(
        (a) => a.id !== excludeAssignmentId && a.teacher_id === teacher.id,
      );
      const clashes = others.filter((a) =>
        intervalsOverlap(slot.day, slot.start, slot.end, a.day, a.start, a.end, buffer),
      );
      const unavailable =
        !windowContains(teacher.availability, slot.day, slot.start, slot.end) ||
        windowIntersects(teacher.unavailable, slot.day, slot.start, slot.end);
      const weeklyAfter = others.reduce((sum, a) => sum + (a.end - a.start), 0) + duration;
      const dailyAfter =
        others
          .filter((a) => a.day === slot.day)
          .reduce((sum, a) => sum + (a.end - a.start), 0) + duration;
      const overWeekly =
        teacher.max_weekly_minutes != null && weeklyAfter > teacher.max_weekly_minutes;
      const overDaily =
        teacher.max_daily_minutes != null && dailyAfter > teacher.max_daily_minutes;

      let status: AvailabilityStatus = 'available';
      let badge = 'Available';
      if (!eligible) {
        status = 'ineligible';
        badge = 'Ineligible';
      } else if (clashes.length > 0) {
        status = 'busy';
        badge = busyLabel(clashes, input);
      } else if (unavailable) {
        status = 'unavailable';
        badge = 'Unavailable';
      } else if (overDaily) {
        status = 'unavailable';
        badge = 'Over daily cap';
      } else if (overWeekly) {
        status = 'unavailable';
        badge = 'Over weekly cap';
      } else if (teacher.max_weekly_minutes != null) {
        const remainingHours = Math.max(0, (teacher.max_weekly_minutes - weeklyAfter) / 60);
        badge = `Available · ${Number.isInteger(remainingHours) ? remainingHours : remainingHours.toFixed(1)} h left`;
      }

      const currentHours = Math.round(others.reduce((sum, a) => sum + (a.end - a.start), 0) / 60);
      return {
        id: teacher.id,
        name: teacher.name,
        detail: `${currentHours} h assigned`,
        status,
        badge,
        eligible,
      };
    })
    .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.name.localeCompare(b.name));
}

function sameDurationMultiset(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  const s1 = [...a].sort((x, y) => x - y);
  const s2 = [...b].sort((x, y) => x - y);
  return s1.every((v, i) => v === s2[i]);
}

/** Compute H15 weekly-hour & pattern coverage for every offering in the snapshot. */
export function offeringCoverageSummary(
  input: GenerationInput,
  assignments: readonly Assignment[],
): {
  scheduledCount: number;
  totalCount: number;
  allocatedMinutes: number;
  requiredMinutes: number;
  unscheduled: OfferingCoverageItem[];
  all: OfferingCoverageItem[];
} {
  const sections = input.sections ?? [];
  const byOffering = new Map<string, Assignment[]>();
  for (const a of assignments) {
    const list = byOffering.get(a.offering_id) ?? [];
    list.push(a);
    byOffering.set(a.offering_id, list);
  }

  let scheduledCount = 0;
  let totalAllocated = 0;
  let totalRequired = 0;
  const all: OfferingCoverageItem[] = [];
  const unscheduled: OfferingCoverageItem[] = [];

  for (const offering of input.offerings ?? []) {
    const sessions = byOffering.get(offering.id) ?? [];
    const required = offering.required_weekly_minutes ?? 180;
    const allocated = sessions.reduce((sum, a) => sum + (a.end - a.start), 0);
    const durations = sessions.map((a) => a.end - a.start);
    const distinctDays = new Set(sessions.map((a) => a.day)).size === sessions.length;
    const patterns = offering.patterns ?? [];
    const patternValid =
      patterns.length === 0
        ? allocated === required
        : patterns.some(
            (p) =>
              sameDurationMultiset(p.durations, durations) &&
              (!p.distinct_days || distinctDays),
          );
    const complete = allocated === required && patternValid;
    if (complete) scheduledCount += 1;
    totalAllocated += allocated;
    totalRequired += required;

    const item: OfferingCoverageItem = {
      offering,
      sectionName: sectionLabel(sections.find((s) => s.id === offering.section_id), input),
      sessions,
      allocatedMinutes: allocated,
      requiredMinutes: required,
      missingMinutes: Math.max(0, required - allocated),
      patternValid,
      complete,
    };
    all.push(item);
    if (!complete) unscheduled.push(item);
  }

  return {
    scheduledCount,
    totalCount: all.length,
    allocatedMinutes: totalAllocated,
    requiredMinutes: totalRequired,
    unscheduled,
    all,
  };
}

/** Permitted session durations (minutes) from an offering's patterns, sorted ascending. */
export function permittedDurations(offering: Offering | undefined): number[] {
  if (!offering?.patterns?.length) return [90, 120, 180];
  return [...new Set(offering.patterns.flatMap((p) => p.durations))].sort((a, b) => a - b);
}

/** 30-minute aligned start times on `day` that fit `duration` inside operating windows (12h AM/PM). */
export function permittedStartTimes(
  input: GenerationInput,
  day: number,
  duration: number,
): Array<{ minutes: number; label: string }> {
  const starts = new Set<number>();
  for (const w of input.operating_windows ?? []) {
    if (w.day !== day) continue;
    for (let m = w.start; m + duration <= w.end; m += 30) {
      starts.add(m);
    }
  }
  if (!starts.size) {
    for (let m = 420; m + duration <= 1260; m += 30) {
      starts.add(m);
    }
  }
  return [...starts]
    .sort((a, b) => a - b)
    .map((minutes) => ({
      minutes,
      label: `${formatTime12h(minutes)} – ${formatTime12h(minutes + duration)}`,
    }));
}

/** Build the effective H14 locked_assignments array from base locks + staged working pins. */
export function buildEffectiveLockedAssignments(
  baseLocks: readonly Assignment[],
  workingAssignments: readonly Assignment[],
  stagedLockedIds: ReadonlySet<string>,
): Assignment[] {
  const byId = new Map(workingAssignments.map((a) => [a.id, a]));
  const result: Assignment[] = [];
  const seen = new Set<string>();
  // Keep locked assignments whose IDs are in stagedLockedIds (taking current working placement).
  for (const id of stagedLockedIds) {
    const match = byId.get(id) ?? baseLocks.find((b) => b.id === id);
    if (match && !seen.has(match.id)) {
      result.push(match);
      seen.add(match.id);
    }
  }
  return result.sort((a, b) => a.id.localeCompare(b.id));
}

/** Deterministic fingerprint of working assignments + staged H14 lock IDs. */
export function workingDraftFingerprint(
  assignments: readonly Assignment[],
  lockedIds: ReadonlySet<string>,
): string {
  const sortedAssignments = [...assignments]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((a) => `${a.id}|${a.offering_id}|${a.day}|${a.start}|${a.end}|${a.room_id}|${a.teacher_id}`);
  const sortedLocks = [...lockedIds].sort();
  return `${sortedAssignments.join(';')}#locks:${sortedLocks.join(',')}`;
}

export type DraftDrawerState =
  | null
  | { kind: 'edit'; assignmentId: string }
  | { kind: 'add'; offeringId?: string; day?: number; start?: number }
  | { kind: 'unscheduled' };

function lockListFingerprint(locks: readonly Assignment[]): string {
  return [...locks]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((a) => `${a.id}|${a.day}|${a.start}|${a.end}|${a.room_id}|${a.teacher_id}`)
    .join(';');
}

export interface UseDraftWorkingCopyArgs {
  enabled: boolean;
  baseKey: string;
  input: GenerationInput;
  baseResult: GenerationResult;
  persist: (args: {
    assignments: Assignment[];
    syncLocksFromAcademic: boolean;
    idempotencyKey: string;
  }) => Promise<DraftDetail>;
  onSaved: (saved: DraftDetail) => void;
}

/**
 * In-memory working-copy controller for manual draft & generated-schedule CRUD:
 * - Zero DB migrations; keeps conflicting/incomplete edits in session memory with `beforeunload`.
 * - Runs live H1–H15 validation via `POST /api/v1/scheduling/validate` on every mutation.
 * - Stages H14 Pin/Unpin toggles and commits Academic Setup `locked_assignments` + immutable
 *   revision together ONLY on `Save validated revision`.
 */
export function useDraftWorkingCopy({
  enabled,
  baseKey,
  input,
  baseResult,
  persist,
  onSaved,
}: UseDraftWorkingCopyArgs) {
  const baseAssignments = useMemo(() => baseResult.assignments ?? [], [baseResult.assignments]);
  const baseLocks = useMemo(() => input.locked_assignments ?? [], [input.locked_assignments]);
  const baseLockedIds = useMemo(() => new Set(baseLocks.map((a) => a.id)), [baseLocks]);
  const baseFingerprint = useMemo(
    () => workingDraftFingerprint(baseAssignments, baseLockedIds),
    [baseAssignments, baseLockedIds],
  );
  const baseLockSig = useMemo(() => lockListFingerprint(baseLocks), [baseLocks]);

  const [assignments, setAssignments] = useState<Assignment[]>(() => [...baseAssignments]);
  const [stagedLockedIds, setStagedLockedIds] = useState<Set<string>>(() => new Set(baseLockedIds));
  const [drawer, setDrawer] = useState<DraftDrawerState>(null);
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<ValidationResult | null>(null);
  const [validationError, setValidationError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [bulkNotice, setBulkNotice] = useState('');

  const seqRef = useRef(0);
  const saveKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const lastBaseKeyRef = useRef(baseKey);

  useEffect(() => {
    if (lastBaseKeyRef.current === baseKey) return;
    lastBaseKeyRef.current = baseKey;
    seqRef.current += 1;
    setAssignments([...baseAssignments]);
    setStagedLockedIds(new Set(baseLockedIds));
    setDrawer(null);
    setValidating(false);
    setValidationResult(null);
    setValidationError('');
    setSaving(false);
    setSaveError('');
    setBulkNotice('');
    saveKeyRef.current = null;
  }, [baseKey, baseAssignments, baseLockedIds]);

  const currentFingerprint = useMemo(
    () => workingDraftFingerprint(assignments, stagedLockedIds),
    [assignments, stagedLockedIds],
  );
  const dirty = enabled && currentFingerprint !== baseFingerprint;

  const effectiveLocks = useMemo(
    () => buildEffectiveLockedAssignments(baseLocks, assignments, stagedLockedIds),
    [baseLocks, assignments, stagedLockedIds],
  );
  const locksChanged = useMemo(
    () => lockListFingerprint(effectiveLocks) !== baseLockSig,
    [effectiveLocks, baseLockSig],
  );
  const effectiveInput = useMemo<GenerationInput>(
    () => (locksChanged ? { ...input, locked_assignments: effectiveLocks } : input),
    [input, locksChanged, effectiveLocks],
  );

  const coverage = useMemo(
    () => offeringCoverageSummary(input, assignments),
    [input, assignments],
  );

  useEffect(() => {
    if (!enabled || !dirty) {
      seqRef.current += 1;
      setValidating(false);
      setValidationResult(null);
      setValidationError('');
      return;
    }
    const seq = ++seqRef.current;
    setValidating(true);
    setValidationError('');
    setSaveError('');
    validateWeeklySchedule(effectiveInput, assignments)
      .then((res) => {
        if (seq !== seqRef.current) return;
        setValidationResult(res);
      })
      .catch((err) => {
        if (seq !== seqRef.current) return;
        setValidationResult(null);
        setValidationError(
          err instanceof Error
            ? readableText(err.message, assignments, input)
            : 'Live H1–H15 validation could not be completed. Retry before saving.',
        );
      })
      .finally(() => {
        if (seq === seqRef.current) setValidating(false);
      });
  }, [enabled, dirty, currentFingerprint, effectiveInput, assignments, input]);

  useEffect(() => {
    if (!enabled || !dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [enabled, dirty]);

  const conflicts: readonly Diagnostic[] = useMemo(
    () => (dirty ? (validationResult?.conflicts ?? []) : []),
    [dirty, validationResult],
  );

  const conflictAssignmentIds = useMemo(() => {
    const ids = new Set<string>();
    for (const c of conflicts) {
      for (const id of c.assignment_ids ?? []) ids.add(id);
    }
    return ids;
  }, [conflicts]);

  const canSave =
    dirty &&
    !validating &&
    !validationError &&
    Boolean(validationResult?.valid) &&
    conflicts.length === 0 &&
    coverage.unscheduled.length === 0;

  const applySession = useCallback((next: Assignment) => {
    setBulkNotice('');
    setSaveError('');
    setAssignments((prev) =>
      prev.some((a) => a.id === next.id)
        ? prev.map((a) => (a.id === next.id ? next : a))
        : [...prev, next],
    );
    setDrawer(null);
  }, []);

  const deleteSession = useCallback(
    (id: string) => {
      if (stagedLockedIds.has(id)) return;
      setBulkNotice('');
      setSaveError('');
      setAssignments((prev) => prev.filter((a) => a.id !== id));
      setDrawer(null);
    },
    [stagedLockedIds],
  );

  const toggleLock = useCallback((id: string) => {
    setBulkNotice('');
    setSaveError('');
    setStagedLockedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const bulkDelete = useCallback(
    (ids: string[]) => {
      const pinned = ids.filter((id) => stagedLockedIds.has(id));
      const removable = new Set(ids.filter((id) => !stagedLockedIds.has(id)));
      setSaveError('');
      if (removable.size > 0) {
        setAssignments((prev) => prev.filter((a) => !removable.has(a.id)));
      }
      if (pinned.length > 0 && removable.size > 0) {
        setBulkNotice(
          `Deleted ${removable.size} ${removable.size === 1 ? 'session' : 'sessions'}. Skipped ${pinned.length} pinned (H14) ${pinned.length === 1 ? 'session' : 'sessions'} — unpin first to delete.`,
        );
      } else if (pinned.length > 0) {
        setBulkNotice(
          `Skipped ${pinned.length} pinned (H14) ${pinned.length === 1 ? 'session' : 'sessions'} — unpin first to delete.`,
        );
      } else if (removable.size > 0) {
        setBulkNotice(
          `Deleted ${removable.size} ${removable.size === 1 ? 'session' : 'sessions'}. Re-add missing offerings from Unscheduled offerings before saving.`,
        );
      }
    },
    [stagedLockedIds],
  );

  const bulkToggleLock = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setSaveError('');
    setStagedLockedIds((prev) => {
      const allLocked = ids.every((id) => prev.has(id));
      const next = new Set(prev);
      for (const id of ids) {
        if (allLocked) next.delete(id);
        else next.add(id);
      }
      setBulkNotice(
        allLocked
          ? `Unpinned ${ids.length} ${ids.length === 1 ? 'session' : 'sessions'} in working copy.`
          : `Pinned ${ids.length} ${ids.length === 1 ? 'session' : 'sessions'} (H14) in working copy. Click Save validated revision to update Academic Setup locks.`,
      );
      return next;
    });
  }, []);

  const discard = useCallback(() => {
    seqRef.current += 1;
    setAssignments([...baseAssignments]);
    setStagedLockedIds(new Set(baseLockedIds));
    setDrawer(null);
    setValidating(false);
    setValidationResult(null);
    setValidationError('');
    setSaveError('');
    setBulkNotice('');
    saveKeyRef.current = null;
  }, [baseAssignments, baseLockedIds]);

  const save = useCallback(async () => {
    if (!canSave || saving) return;
    setSaving(true);
    setSaveError('');
    if (!saveKeyRef.current || saveKeyRef.current.fingerprint !== currentFingerprint) {
      saveKeyRef.current = { fingerprint: currentFingerprint, key: crypto.randomUUID() };
    }
    const idempotencyKey = saveKeyRef.current.key;
    try {
      if (locksChanged) {
        const snapshot = await loadAcademicPeriod(input.period_id);
        const existingEnvelope = snapshot.records.find((r) => r.record.kind === 'constraints');
        const existing = existingEnvelope?.record as AcademicConstraints | undefined;
        await saveAcademicRecord(input.period_id, {
          expected_revision: snapshot.period.revision,
          record: {
            ...(existing ?? {}),
            kind: 'constraints',
            id: 'rules',
            locked_assignments: effectiveLocks,
          },
        });
      }
      const saved = await persist({
        assignments,
        syncLocksFromAcademic: locksChanged,
        idempotencyKey,
      });
      saveKeyRef.current = null;
      onSaved(saved);
    } catch (err) {
      const msg =
        err instanceof Error
          ? readableText(err.message, assignments, input)
          : 'Revision could not be saved. Retry safely.';
      setSaveError(msg);
    } finally {
      setSaving(false);
    }
  }, [
    canSave,
    saving,
    currentFingerprint,
    locksChanged,
    input,
    effectiveLocks,
    persist,
    assignments,
    onSaved,
  ]);

  const workingResult = useMemo<GenerationResult>(
    () => ({
      ...baseResult,
      assignments,
      coverage: coverage.all.map((item) => ({
        offering_id: item.offering.id,
        required_minutes: item.requiredMinutes,
        allocated_minutes: item.allocatedMinutes,
      })),
      total_offerings_scheduled: coverage.scheduledCount,
      total_offerings_requested: coverage.totalCount,
      hard_conflict_count: dirty ? conflicts.length : (baseResult.hard_conflict_count ?? 0),
    }),
    [baseResult, assignments, coverage, dirty, conflicts.length],
  );

  return {
    assignments,
    workingResult,
    effectiveInput,
    stagedLockedIds,
    dirty,
    locksChanged,
    coverage,
    validating,
    validationResult,
    validationError,
    conflicts,
    conflictAssignmentIds,
    canSave,
    saving,
    saveError,
    bulkNotice,
    drawer,
    setDrawer,
    applySession,
    deleteSession,
    toggleLock,
    bulkDelete,
    bulkToggleLock,
    discard,
    save,
  };
}
