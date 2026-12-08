/** Shared rules for every form that adds or edits a roster student. */
import { isValidAccountEmail } from '../auth/student-number';

/** `24-00001`: two-digit year, five-digit number. The server enforces the same shape. */
export const STUDENT_NUMBER = /^[0-9]{2}-[0-9]{5}$/;

/** At least one letter anywhere (the HTML `pattern` matches the whole value). */
export const NAME_PATTERN = '.*[A-Za-zÀ-ÖØ-öø-ÿ].*';
const HAS_LETTER = /\p{L}/u;

export interface RosterFields {
  studentId: string;
  name: string;
  email: string;
}

/** Trimmed, normalized values the server will accept, and a message per invalid field. */
export function checkRosterFields(values: RosterFields) {
  const clean = {
    studentId: values.studentId.trim(),
    name: values.name.trim().replace(/\s+/g, ' '),
    email: values.email.trim().toLowerCase(),
  };
  const problems: Partial<Record<keyof RosterFields, string>> = {};
  if (!clean.studentId) problems.studentId = 'Enter the student number.';
  else if (!STUDENT_NUMBER.test(clean.studentId)) problems.studentId = 'Use the format 24-00001.';
  if (!clean.name) problems.name = 'Enter the student’s full name.';
  else if (!HAS_LETTER.test(clean.name)) problems.name = 'Enter the student’s name in letters.';
  if (!clean.email) problems.email = 'Enter the student’s email address.';
  else if (!isValidAccountEmail(clean.email)) problems.email = 'Enter a valid email, such as juan.delacruz@gmail.com.';
  return { clean, problems };
}
