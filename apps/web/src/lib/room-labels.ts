const TYPES: Record<string, string> = {
  lecture_classroom: 'Lecture classroom',
  computer_lab: 'Computer laboratory',
  science_lab: 'Science laboratory',
  special_activity: 'Special activity space',
  athletic_space: 'Athletic space',
};

/** A stored room type as people read it ("computer_lab" -> "Computer laboratory"). */
export function roomTypeLabel(type: string | null | undefined, fallback = 'Not verified') {
  if (!type) return fallback;
  return TYPES[type] ?? type.replace(/_/g, ' ').replace(/^./, (letter) => letter.toUpperCase());
}

/** "Floor 1" whether the record stores "1" or already says "Floor 1": never "Floor Floor 1". */
export function floorLabel(floor: string | null | undefined) {
  const text = (floor ?? '').trim();
  if (!text) return '';
  return /^(floor|flr\.?|level)\b/i.test(text) ? text : `Floor ${text}`;
}
