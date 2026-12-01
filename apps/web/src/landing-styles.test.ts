// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/pages/landing/landing.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);
const GPU = ['transform', 'opacity'];

describe('public overview styles', () => {
  it('animates only transform and opacity', () => {
    const frames = [...css.matchAll(/@keyframes [\w-]+ \{([\s\S]*?\})\s*\}/g)];
    expect(frames.length).toBeGreaterThan(4);
    for (const [, body] of frames)
      for (const [, property] of body.matchAll(/([a-z-]+)\s*:/g)) expect(GPU).toContain(property);
    for (const [, value] of css.matchAll(/transition:\s*([^;]+);/g))
      if (value.trim() !== 'none !important')
        for (const part of value.split(',')) expect(part.trim()).toMatch(/^(transform|opacity) /);
  });

  it('starts motion only inside a no-preference block', () => {
    const start = css.indexOf('@media (prefers-reduced-motion: no-preference)');
    expect(start).toBeGreaterThan(0);
    expect(css.slice(0, start)).not.toMatch(/animation(-name)?:|transition:|scroll-behavior:/);
    expect(css).toMatch(/\.lp\[data-motion='paused'\] \[data-reveal\] \{\s*opacity: 1;/);
  });

  it('loads nothing from outside the application, so the content policy stays unchanged', () => {
    expect(css).not.toMatch(/https?:|@import|url\(/);
  });

  it('scopes every rule to the overview because the sheet stays loaded afterwards', () => {
    const selectors = css
      .replace(/@keyframes [\w-]+ \{[\s\S]*?\}\s*\}/g, '')
      .replace(/@media[^{]+\{/g, '')
      .matchAll(/([^{}]+)\{/g);
    for (const [, list] of selectors)
      for (const selector of list.split(/,(?![^(]*\))/))
        expect(selector.trim()).toMatch(/^(\.lp\b|\.lp-|html:has\(\.lp)/);
  });
});
