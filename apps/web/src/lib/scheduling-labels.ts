import { formatTime12h } from './time-format';
import type { Assignment, GenerationInput, Offering, Section } from '../../../../packages/shared-types/src/scheduling';

export function sectionLabel(section: Section | undefined, input: GenerationInput) {
  if (!section) return 'Unknown section';
  const program = input.programs?.find((p) => p.id === section.program_id);
  return (
    section.custom_label ||
    `${program?.acronym ?? section.program_id}-${section.year_level}${section.section_letter}`
  );
}
export const draftPath = (id: string, source: 'synthetic' | 'academic' = 'synthetic') => `/admin/schedule-manager/drafts/${encodeURIComponent(id)}${source === 'academic' ? '?source=academic' : ''}`;

export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export {
  clockValue24,
  formatCompactTimeRange12h,
  formatTime12h,
  formatTimeRange12h,
} from './time-format';
export const clockLabel = formatTime12h;
export const slotLabel = (a: Assignment) => `${DAY_NAMES[a.day]?.slice(0, 3)} ${clockLabel(a.start)}`;
export const roomLabel = (id: string, input: GenerationInput) =>
  input.rooms?.find((room) => room.id === id)?.name ?? 'Unknown room';

/** `Subject · Section · Mon 08:00 · NB-204`, never a record identifier. */
export function assignmentLabel(a: Assignment, input: GenerationInput) {
  const offering = input.offerings?.find((o) => o.id === a.offering_id);
  const section = input.sections?.find((s) => s.id === a.section_id);
  return [
    offering?.subject_name ?? 'Unknown subject',
    sectionLabel(section, input),
    slotLabel(a),
    roomLabel(a.room_id, input),
  ].join(' · ');
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** Server and advisor prose with session ids replaced by their labels. */
export function readableText(text: string, assignments: Assignment[], input: GenerationInput) {
  return (
    [...assignments]
      // Very short ids could also be ordinary words, so they are left alone.
      .filter((a) => a.id.length >= 6)
      .sort((a, b) => b.id.length - a.id.length)
      .reduce((value, a) => value.split(a.id).join(assignmentLabel(a, input)), text)
      .replace(UUID, 'record')
  );
}

const SESSION_LABELS = {
  lecture: 'Lecture',
  computer_lab: 'Computer lab',
  science_lab: 'Science lab',
  athletic: 'Athletic',
} as const;
export type SessionType = keyof typeof SESSION_LABELS;
export function sessionType(offering?: Offering): { type: SessionType; label: string } {
  const activity = offering?.activity_type;
  const room = offering?.required_room_type;
  const type: SessionType =
    activity === 'computer_lab_instruction' || room === 'computer_lab'
      ? 'computer_lab'
      : activity === 'bse_science_instruction' || room === 'science_lab'
        ? 'science_lab'
        : activity === 'pahfit' || activity === 'sports' || activity === 'rotc' || room === 'athletic_space'
          ? 'athletic'
          : 'lecture';
  // Assemblies and special bookings share the neutral colour but are not called lectures.
  const label =
    activity === 'assembly'
      ? 'Assembly'
      : activity === 'special_booking'
        ? 'Special booking'
        : SESSION_LABELS[type];
  return { type, label };
}

/** `room_overlap` reads as "Room overlap": a conflict type in the administrator's words. */
export const conflictType = (code: string) => {
  const text = code.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const REVISION_MARK = /\s*·\s*(?:revised|v(\d+))\s*$/i;
/** `Plan · v2`, `Plan · v3`: editing never stacks `· revised · revised`. */
export function nextRevisionTitle(title: string) {
  let base = title.trim();
  let revision = 1;
  for (let match = REVISION_MARK.exec(base); match; match = REVISION_MARK.exec(base)) {
    revision = match[1] ? Math.max(revision, Number(match[1])) : revision + 1;
    base = base.slice(0, match.index).trimEnd();
  }
  return `${base} · v${revision + 1}`;
}
