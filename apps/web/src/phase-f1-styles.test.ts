// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(process.cwd(), 'src');
const files = (dir: string, ext: RegExp): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name), ext)
      : ext.test(entry.name)
        ? [join(dir, entry.name)]
        : [],
  );
const rules = files(root, /\.css$/).flatMap((path) =>
  [...readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(
    (match) => ({ path, selector: match[1].trim(), body: match[2] }),
  ),
);
const tokens = readFileSync(join(root, 'tokens.css'), 'utf8');

describe('focus and error colour separation', () => {
  it('uses cobalt for focus and semantic red only for invalid fields', () => {
    expect(tokens).toMatch(/--focus-ring:\s*#1e40af;/i);
    expect(tokens).toMatch(/--focus-shadow:[^;]*30 64 175/);
    expect(tokens).toMatch(/--status-danger:\s*#dc2626;/i);
    const invalid = rules.filter((rule) => rule.selector.includes("aria-invalid='true'"));
    expect(invalid.some((rule) => /border-color:\s*var\(--status-danger\)/.test(rule.body))).toBe(true);
    expect(
      invalid.some((rule) => /:focus/.test(rule.selector) && /var\(--status-danger\)/.test(rule.body)),
    ).toBe(true);
  });

  it('never paints a focus state crimson or red unless the field is invalid', () => {
    const offenders = rules
      .filter((rule) => /:focus/.test(rule.selector) && !rule.selector.includes('aria-invalid'))
      .filter((rule) => /brand-crimson|var\(--primary\)|--danger|status-danger|#991b2e/i.test(rule.body))
      .map((rule) => `${rule.path} ${rule.selector}`);
    expect(offenders).toEqual([]);
  });
});

describe('error rendering', () => {
  it('leaves no bare or colour-only error paragraph in any page', () => {
    const offenders = files(root, /\.tsx$/)
      .filter((path) => !/\.test\.tsx$/.test(path))
      .flatMap((path) =>
        [...readFileSync(path, 'utf8').matchAll(/<p\b[^>]*role="alert"[^>]*>/g)]
          // The room capacity filter message is a styled field error already.
          .filter((match) => !match[0].includes('discovery-filter-error'))
          .map((match) => `${path.slice(root.length)} ${match[0].replace(/\s+/g, ' ')}`),
      );
    expect(offenders).toEqual([]);
  });
});

describe('password requirements on narrow screens', () => {
  it('lists one rule per line without wrapping inside a rule', () => {
    const list = rules.find((rule) => rule.selector === '.password-strength-checklist');
    expect(list?.body).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\)/);
    const item = rules.find((rule) => rule.selector === '.password-strength-checklist li');
    expect(item?.body).toMatch(/white-space:\s*nowrap/);
  });
});
