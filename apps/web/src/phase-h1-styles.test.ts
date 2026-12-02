// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = join(process.cwd(), 'src');
// Windows checkouts use CRLF; the rules below are written against LF.
const read = (path: string) =>
  readFileSync(join(src, path), 'utf8').replaceAll(String.fromCharCode(13), '').replace(/\/\*[\s\S]*?\*\//g, '');
const cssFiles = (dir = src): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? cssFiles(full) : full.endsWith('.css') ? [full] : [];
  });

describe('Pass H1 workspace styles', () => {
  const tokens = read('tokens.css');
  const elevation = read('workspace-elevation.css');

  it('shares the landing page palette: warm porcelain, warm hairline, charcoal ink, Soft Rouge', () => {
    expect(tokens).toMatch(/--surface-canvas: #faf8f8;/);
    expect(tokens).toMatch(/--surface-primary: #ffffff;/);
    expect(tokens).toMatch(/--border-subtle: #ebe0de;/);
    expect(tokens).toMatch(/--ink-primary: #18181b;/);
    expect(tokens).toMatch(/--brand-crimson: #991b2e;/);
  });

  it('keeps muted text at 4.5:1 or better on the canvas and the subtle well', () => {
    const luminance = (hex: string) => {
      const channel = (i: number) => {
        const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
    };
    const ratio = (a: string, b: string) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const value = (name: string) => tokens.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))![1];
    for (const ink of ['ink-primary', 'ink-secondary', 'ink-muted'])
      for (const surface of ['surface-canvas', 'surface-primary', 'surface-subtle'])
        expect(ratio(value(ink), value(surface))).toBeGreaterThanOrEqual(4.5);
  });

  it('never uses the brand red for a focus ring; focus stays cobalt', () => {
    expect(tokens).toMatch(/--focus-ring: #1e40af;/);
    for (const file of cssFiles()) {
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [, selector, body] of css.matchAll(/([^{}]*:focus(?:-visible|-within)?[^{}]*)\{([^}]*)\}/g)) {
        if (/aria-invalid|:invalid|danger|error/.test(selector)) continue;
        expect(body, `${file} ${selector.trim()}`).not.toMatch(/153\s*27\s*46|#991b2e|var\(--brand-crimson|var\(--primary\)/i);
      }
    }
  });

  it('self-hosts type: no remote font or script request in any stylesheet', () => {
    for (const file of cssFiles())
      expect(readFileSync(file, 'utf8'), file).not.toMatch(
        /(?:url\(|@import)\s*['"]?https?:\/\/|fonts\.googleapis|fonts\.gstatic|cdn\./i,
      );
  });

  it('applies the display face to titles and mono tabular figures to codes and times', () => {
    expect(tokens).toMatch(/--font-display: 'Bricolage Grotesque Variable'/);
    expect(tokens).toMatch(/--font-mono: 'JetBrains Mono Variable'/);
    expect(elevation).toMatch(/\.main-content h1[\s\S]*?font-family: var\(--font-display\)/);
    expect(elevation).toMatch(/\.code,[\s\S]*?time,[\s\S]*?font-family: var\(--font-mono\);\s*font-variant-numeric: tabular-nums;/);
  });

  it('moves only opacity and transform, only when motion is allowed, and stops on Pause motion', () => {
    const animated = elevation.match(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}\n/)![0];
    expect(animated.match(/animation:/g)!.length).toBeGreaterThanOrEqual(3);
    for (const [, frames] of elevation.matchAll(/@keyframes [\w-]+ \{([\s\S]*?\})\s*\}/g))
      for (const [, property] of frames.matchAll(/([a-z-]+)\s*:/g))
        expect(['opacity', 'transform']).toContain(property);
    expect(elevation).toMatch(/html\[data-motion='paused'\] \*/);
    expect(elevation).toMatch(/animation-duration: 0\.001ms !important/);
    // Durations stay within the 150–250ms band.
    expect(tokens).toMatch(/--dur-fast: 150ms;/);
    expect(tokens).toMatch(/--dur-med: 220ms;/);
  });

  it('keeps skeletons the same box as their content: the shimmer is an overlay, not a size change', () => {
    expect(elevation).toMatch(/\.classsync-skeleton__item::after \{[^}]*position: absolute;[^}]*inset: 0;[^}]*transform: translateX\(-100%\)/);
    expect(elevation).not.toMatch(/\.classsync-skeleton[^{]*\{[^}]*(?:height|min-height|padding|margin)/);
  });

  it('floors sidebar group labels at the shared pointer target', () => {
    expect(elevation).toMatch(/\.nav-group > summary \{\s*min-height: var\(--control-h\);/);
  });

  it('is imported last by the entry so it refines the shared primitives', () => {
    const main = readFileSync(join(src, 'main.tsx'), 'utf8');
    const imports = [...main.matchAll(/^import '([^']+\.css)';$/gm)].map((m) => m[1]);
    expect(imports.at(-1)).toBe('./workspace-elevation.css');
  });
});
