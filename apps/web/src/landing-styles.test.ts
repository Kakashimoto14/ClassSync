// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sheet = (path: string) =>
  readFileSync(join(process.cwd(), path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const css = sheet('src/pages/landing/landing.css');
const panel = sheet('src/pages/entrance-showcase.css');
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
    expect(css).toMatch(
      /\.lp\[data-motion='paused'\] \*::after \{\s*transition: none !important;\s*animation: none !important;/,
    );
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

describe('sign-in panel styles', () => {
  it('animates only transform and opacity, and only when motion is welcome', () => {
    for (const [, body] of panel.matchAll(/@keyframes [\w-]+ \{([\s\S]*?\})\s*\}/g))
      for (const [, property] of body.matchAll(/([a-z-]+)\s*:/g)) expect(GPU).toContain(property);
    const start = panel.indexOf('@media (prefers-reduced-motion: no-preference)');
    expect(start).toBeGreaterThan(0);
    expect(panel.slice(0, start)).not.toMatch(/animation(-name)?:|transition:/);
    expect(panel).toMatch(/\[data-motion='paused'\][^{]*\{\s*animation: none;/);
    // Beside a form there is no pause control, so nothing may loop.
    expect(panel).not.toMatch(/infinite/);
    expect(panel).not.toMatch(/https?:|@import|url\(/);
  });
});
