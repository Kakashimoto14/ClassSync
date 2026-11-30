// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) =>
  readFileSync(join(process.cwd(), path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const sheets = [
  'src/styles.css',
  'src/pages/institutional-entrance.css',
  'public/offline.css',
].map(read);

/** Bodies of every top-level or nested block whose prelude matches. */
function blocks(css: string, prelude: RegExp) {
  const found: string[] = [];
  for (const match of css.matchAll(new RegExp(prelude.source + '[^{]*\\{', 'g'))) {
    let depth = 1;
    let end = match.index + match[0].length;
    while (depth && end < css.length) {
      if (css[end] === '{') depth += 1;
      if (css[end] === '}') depth -= 1;
      end += 1;
    }
    found.push(css.slice(match.index, end));
  }
  return found;
}
const motionSafe = (css: string) => blocks(css, /@media[^{]*prefers-reduced-motion: no-preference/);

describe('gate motion', () => {
  it('moves only transform and opacity', () => {
    for (const css of sheets) {
      for (const block of blocks(css, /@keyframes (feedback-in|scrim-in|dialog-in|drawer-in|entrance-reveal)/))
        for (const [, property] of block.matchAll(/([a-z-]+)\s*:/g))
          expect(['opacity', 'transform']).toContain(property);
      for (const block of motionSafe(css))
        for (const [, value] of block.matchAll(/transition:\s*([^;]+);/g))
          for (const part of value.split(','))
            expect(part.trim()).toMatch(/^(transform|opacity) /);
    }
  });

  it('starts every new entrance only when motion is welcome', () => {
    for (const css of sheets) {
      const outside = motionSafe(css).reduce((rest, block) => rest.replace(block, ''), css);
      expect(outside).not.toMatch(/animation:\s*(feedback-in|scrim-in|dialog-in|drawer-in|entrance-reveal)/);
    }
  });
});

describe('control hierarchy', () => {
  const css = sheets[0];
  const rule = (selector: string) =>
    css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.[\]()']/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? '';

  it('keeps destructive buttons outlined until hover', () => {
    expect(rule('.button--danger')).toMatch(/background:\s*var\(--surface\)/);
    expect(rule('.button--danger:hover:not(:disabled)')).toMatch(/background:\s*var\(--danger\)/);
  });

  it('keeps a loading button in its own colours', () => {
    expect(rule(".button[aria-busy='true']:disabled")).toMatch(/background:\s*var\(--primary\)/);
  });

  it('tints alert banners with their tone, like alerts and status pills', () => {
    expect(css).toMatch(/\.alert,\s*\.alert-banner,\s*\.status \{[^}]*background:\s*var\(--tone-soft\)/);
  });

  it('marks read-only fields differently from editable ones', () => {
    expect(css).toMatch(/textarea\[readonly\] \{[^}]*border-style:\s*dashed/);
  });
});
