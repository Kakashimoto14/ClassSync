// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) =>
  readFileSync(join(process.cwd(), 'src', path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('Pass G2 styles', () => {
  it('moves the save notice only when motion is allowed, using transform and opacity', () => {
    const css = read('pages/academic-setup.css');
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: no-preference\) \{\s*\.save-notice:not\(\.save-notice--empty\) \{\s*animation: save-notice-in/,
    );
    expect(css.match(/animation:/g)).toHaveLength(1);
    const frames = css.match(/@keyframes save-notice-in \{([\s\S]*?\})\s*\}/)![1];
    for (const [, property] of frames.matchAll(/([a-z-]+)\s*:/g))
      expect(['opacity', 'transform']).toContain(property);
  });

  it('keeps focused content clear of the phone navigation', () => {
    expect(read('components/layout/app-shell.css')).toMatch(
      /@media \(max-width: 1023px\) \{\s*html:has\(\.bottom-nav\) \{\s*scroll-padding-bottom: calc\(var\(--bottom-nav-height\)/,
    );
  });

  it('gives campus announcements one column instead of the legacy icon column', () => {
    expect(read('pages/triage.css')).toMatch(
      /\.triage \.notice-list > article \{\s*grid-template-columns: minmax\(0, 1fr\);/,
    );
  });

  it('lets a long proposed move wrap on narrow screens', () => {
    expect(read('pages/triage.css')).toMatch(/\.triage \.move-pill \{[^}]*white-space: normal;/);
  });

  it('keeps workspace text at 12px or larger where the audit found less', () => {
    expect(read('components/scheduling/week-grid.css')).toMatch(
      /\.generated-session small \{\s*font-size: 0\.75rem;/,
    );
    expect(read('components/scheduling/week-grid.css')).toMatch(
      /\.session-type \{[^}]*font-size: 0\.75rem;/,
    );
  });
});
