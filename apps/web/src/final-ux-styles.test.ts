import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(__dirname, path), 'utf8').replace(/\r/g, '');

describe('Final UX pass styles', () => {
  it('caps the mobile navigation drawer at min(82vw, 300px) over a light scrim', () => {
    const shell = read('components/layout/app-shell.css');
    const nav = '.drawer-overlay:has(> .drawer .mobile-drawer-nav)';
    expect(shell).toContain(`${nav} {\n  background: rgba(24, 24, 27, 0.42);`);
    expect(shell).toContain(`${nav} .drawer {\n  width: min(82vw, 300px);\n  max-width: 300px;`);
  });

  it('scrolls chip rails horizontally on phones instead of wrapping them', () => {
    const tokens = read('tokens.css');
    expect(tokens).toMatch(/@media \(max-width: 767px\) \{\n {2}\.chip-rail \{\n {4}flex-wrap: nowrap !important;\n {4}overflow-x: auto;/);
  });

  it('keeps the scanner file input visually hidden so the page never scrolls sideways', () => {
    expect(read('pages/registration-scanner.css')).toContain('.registration-scanner input:not(.visually-hidden),');
  });

  it('keeps the timeline chevron on the row when a state badge is shown', () => {
    expect(read('pages/teacher/teacher-redesign.css')).toContain(
      ".tw-timeline > li[data-state] .tw-class-row {\n  grid-template-columns: 76px minmax(0, 1fr) auto auto;",
    );
  });

  it('prints the student class schedule without the app chrome', () => {
    const css = read('pages/student-schedule.css');
    expect(css).toMatch(/\.student-print \{\n {2}display: none;/);
    expect(css).toMatch(/\.app-shell \.student-schedule > :not\(\.student-print\) \{\n {4}display: none;/);
  });
});
