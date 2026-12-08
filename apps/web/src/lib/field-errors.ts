/**
 * One validation behaviour for every form: on submit, each missing or invalid field is marked,
 * described underneath, revealed if collapsed, and the first one is scrolled to and focused.
 * A mark clears as soon as the field holds a valid value. Imported by lazy pages only.
 */
import { useCallback, useRef, type FormEvent } from 'react';
import '../components/ui/alert-banner.css';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** A rejection the browser cannot see: `name` is the control's `name` attribute. */
export interface FieldProblem {
  name: string;
  message: string;
}

const controls = (form: HTMLElement) =>
  Array.from(form.querySelectorAll<Control>('input, select, textarea'));

/** The rule a control breaks, or '' when it may be sent. */
function ruleFor(control: Control): string {
  if (!control.willValidate) return '';
  const { validity } = control;
  const input = control as HTMLInputElement;
  const typed = input.type === 'password' ? control.value : control.value.trim();
  const least = (control as HTMLInputElement).minLength;
  if (validity.valid) {
    // The browser accepts blank text and only measures length after typing.
    if (control.required && control.value && !typed) return 'This field is required.';
    if (typed && least > 0 && typed.length < least) return `Use at least ${least} characters.`;
    return '';
  }
  if (validity.valueMissing) return 'This field is required.';
  if (validity.typeMismatch)
    return input.type === 'email' ? 'Enter a valid email address.' : 'Enter a valid value.';
  if (validity.patternMismatch) return input.title || 'Use the requested format.';
  if (validity.rangeUnderflow) return `Enter ${input.min} or more.`;
  if (validity.rangeOverflow) return `Enter ${input.max} or less.`;
  if (validity.stepMismatch) return `Use steps of ${input.step || 1}.`;
  if (validity.tooShort) return `Use at least ${input.minLength} characters.`;
  if (validity.badInput) return 'Enter a number.';
  return control.validationMessage || 'Enter a valid value.';
}

let sequence = 0;

function clearField(control: Control) {
  const id = control.dataset.errorId;
  if (!id) return;
  document.getElementById(id)?.remove();
  control.removeAttribute('aria-invalid');
  const others = (control.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter((part) => part && part !== id);
  if (others.length) control.setAttribute('aria-describedby', others.join(' '));
  else control.removeAttribute('aria-describedby');
  delete control.dataset.errorId;
}

function markField(control: Control, message: string) {
  clearField(control);
  const id = `field-error-${++sequence}`;
  const note = document.createElement('span');
  note.id = id;
  note.className = 'field-error';
  note.textContent = message;
  // Read through aria-describedby only, so it never becomes part of the field's name.
  note.setAttribute('aria-hidden', 'true');
  const label = control.closest('label');
  if (label) label.append(note);
  else control.after(note);
  control.dataset.errorId = id;
  control.setAttribute('aria-invalid', 'true');
  const described = control.getAttribute('aria-describedby');
  control.setAttribute('aria-describedby', described ? `${described} ${id}` : id);
}

/** Opens every collapsed disclosure around a marked field, then goes to the first one. */
function reveal(form: HTMLFormElement) {
  const marked = controls(form).filter((control) => control.dataset.errorId);
  for (const control of marked)
    for (let node = control.closest('details'); node; node = node.parentElement?.closest('details') ?? null)
      node.open = true;
  const first = marked[0];
  // Disclosure panels and wizard steps open themselves synchronously on this event.
  if (first)
    for (let host = first.closest('[data-reveal-host]'); host; host = host.parentElement?.closest('[data-reveal-host]') ?? null)
      host.dispatchEvent(new CustomEvent('classsync:reveal'));
  if (!first) return;
  first.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  first.focus({ preventScroll: true });
}

function revalidate(event: Event) {
  const control = event.target as Control;
  if (control.dataset?.errorId && !ruleFor(control)) clearField(control);
}

export function useFieldErrors() {
  const form = useRef<HTMLFormElement | null>(null);
  const ref = useCallback((node: HTMLFormElement | null) => {
    for (const type of ['input', 'change']) {
      form.current?.removeEventListener(type, revalidate);
      node?.addEventListener(type, revalidate);
    }
    form.current = node;
  }, []);

  /** Marks every invalid field (only those inside `scope`, when given); true when valid. */
  const check = useCallback((scope?: HTMLElement | null) => {
    const node = form.current;
    if (!node) return true;
    let valid = true;
    for (const control of controls(scope ?? node)) {
      clearField(control);
      const rule = ruleFor(control);
      if (!rule) continue;
      markField(control, rule);
      valid = false;
    }
    if (!valid) reveal(node);
    return valid;
  }, []);

  /** Places server rejections on their fields; returns those with no field to hold them. */
  const reject = useCallback((problems: FieldProblem[]) => {
    const node = form.current;
    if (!node) return problems;
    const unplaced = problems.filter(({ name, message }) => {
      const control = controls(node).find((item) => item.name === name);
      if (control) markField(control, message);
      return !control;
    });
    // The fieldset may still be disabled by the save that just failed.
    window.setTimeout(() => reveal(node), 0);
    return unplaced;
  }, []);

  /** True when a failed save was entirely about fields, and they are now marked. */
  const place = useCallback(
    (error: unknown) => {
      const problems = fieldProblems(
        error,
        (name) => !!form.current && controls(form.current).some((item) => item.name === name),
      );
      if (problems.length) reject(problems);
      return problems.length > 0;
    },
    [reject],
  );

  const submit = useCallback(
    (send: (event: FormEvent<HTMLFormElement>) => unknown) =>
      (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (check()) void send(event);
      },
    [check],
  );

  return { ref, check, reject, place, submit };
}

// Conflicts the services name by code, and the field that holds the clashing value.
const CONFLICT_FIELDS: Record<string, string> = {
  student_email_conflict: 'email',
  student_roster_duplicate: 'student_id',
  student_id_conflict: 'student_id',
  student_id_period_linked: 'student_id',
};

// Rules the services state in words rather than by field.
const MESSAGE_FIELDS: Array<[RegExp, string[]]> = [
  [/verified section population/i, ['population']],
  [/verified capacity/i, ['capacity']],
  [/verified room type/i, ['room_type']],
  [/verification source\/note/i, ['verification_note']],
  [/total (the )?required weekly/i, ['weekly_minutes_override', 'required_weekly_minutes']],
  [/structured year level and section/i, ['year_level', 'section_letter']],
  [/year level is outside/i, ['year_level']],
  [/custom section label/i, ['custom_label']],
  [/cohort/i, ['entry_cohort_year']],
  [/not associated with this section|same curriculum version/i, ['subject_id']],
  [/^Enter (name|acronym|code|building)\.$/, []],
];

/**
 * Field problems carried by a rejected save: the service's field list when it sends one,
 * otherwise the rule its message states. Empty for anything that is not about a field.
 */
export function fieldProblems(error: unknown, present: (name: string) => boolean): FieldProblem[] {
  const failure = (error ?? {}) as {
    status?: number;
    message?: string;
    serverCode?: string;
    fields?: Array<{ field: string; message: string }>;
  };
  const conflict = failure.serverCode ? CONFLICT_FIELDS[failure.serverCode] : undefined;
  if (conflict && present(conflict))
    return [{ name: conflict, message: failure.message || 'This value is already in use.' }];
  if (failure.status !== 422) return [];
  const stated = failure.fields?.length
    ? failure.fields
    : [{ field: '', message: failure.message ?? '' }];
  return stated.flatMap(({ field, message }) => {
    const text = message.replace(/^Value error, /, '');
    const shown = /^field required$/i.test(text) ? 'This field is required.' : text;
    const direct = field.split('.').reverse().find((part) => present(part));
    if (direct) return [{ name: direct, message: shown }];
    const rule = MESSAGE_FIELDS.find(([pattern]) => pattern.test(text));
    if (!rule) return [];
    const named = /^Enter (name|acronym|code|building)\.$/.exec(text)?.[1];
    return (named ? [named] : rule[1])
      .filter(present)
      .map((name) => ({ name, message: shown }));
  });
}
