import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(__dirname, path), 'utf8').replace(/\r/g, '');
const tokens = read('tokens.css');
const shell = read('components/layout/app-shell.css');
const ws = read('components/workspace/workspace.css');

describe('Workspace redesign v2 styles', () => {
  it('uses a 256px sidebar that collapses to a 64px rail and a 56px top bar', () => {
    expect(tokens).toMatch(/--sidebar-width: 256px;/);
    expect(tokens).toMatch(/--sidebar-rail-width: 64px;/);
    expect(tokens).toMatch(/--header-height: 56px;/);
    expect(shell).toMatch(/\.app-shell\[data-rail\] \{\s*--sidebar-width: var\(--sidebar-rail-width\);/);
  });

  it('washes the active item with 8% Soft Rouge behind a 3px accent bar', () => {
    expect(tokens).toMatch(/--brand-crimson-wash: rgb\(153 27 46 \/ 8%\);/);
    expect(shell).toMatch(/\.nav-item--active,\n\.nav-item--active:hover \{\n {2}background: var\(--brand-crimson-wash\)/);
  });

  it('keeps every new control at the shared 36px pointer / 44px touch floor', () => {
    expect(tokens).toMatch(/@media \(pointer: coarse\) \{\s*:root \{\s*--control-h: 44px;/);
    const block = (selector: string) => {
      const start = ws.indexOf(`${selector} {`);
      return ws.slice(start, ws.indexOf('}', start));
    };
    for (const selector of ['.ws-select__trigger', '.ws-select__option', '.ws-search', '.ws-row-action', '.ws-toast__close'])
      expect(block(selector), selector).toContain('var(--control-h)');
    expect(shell).toMatch(/\.command-trigger \{[^}]*width: 44px;[^}]*height: 44px;/);
    expect(ws).toMatch(/@media \(pointer: coarse\) \{\s*\.ws-chip,\s*\.ws-filters__clear \{\s*min-height: 44px;/);
  });

  it('moves only opacity and transform, and only when motion is allowed', () => {
    for (const [, frames] of ws.matchAll(/@keyframes [\w-]+ \{([\s\S]*?\})\s*\}/g))
      for (const [, property] of frames.matchAll(/([a-z-]+)\s*:/g)) expect(['opacity', 'transform']).toContain(property);
    const outside = ws.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}\n/g, '');
    expect(outside).not.toMatch(/animation:/);
  });

  it('keeps the brand red off focus rings and out of status colours', () => {
    expect(ws).toMatch(/\.ws-select__trigger:focus-visible,[^{]*\{[^}]*var\(--focus-ring\)/);
    expect(ws).not.toMatch(/focus[^{]*\{[^}]*(?:--brand-crimson|#991b2e)/i);
    // Brand red appears only on the checkmark of the chosen option.
    expect([...ws.matchAll(/brand-crimson/g)]).toHaveLength(1);
  });

  it('flattens cards to a 1px hairline with the 12px outer radius, and stacks tables on phones', () => {
    expect(ws).toMatch(/\.ws-card \{[^}]*border: 1px solid var\(--border-subtle\);[^}]*border-radius: var\(--radius-card\)/);
    expect(ws).not.toMatch(/\.ws-card \{[^}]*box-shadow/);
    expect(ws).toMatch(/@media \(max-width: 767px\) \{[\s\S]*\.ws-table td::before \{\s*content: attr\(data-label\)/);
    expect(ws).toMatch(/\.ws-table \{[^}]*min-width: 0;/);
  });

  it('adds no remote request', () => {
    for (const css of [ws, shell]) expect(css).not.toMatch(/(?:url\(|@import)\s*['"]?https?:\/\//);
  });

  it('lets a long breadcrumb shrink with an ellipsis and hides the time-zone chip first on narrow desktops', () => {
    expect(shell).toMatch(/\.topbar \.breadcrumbs li:last-child \{[^}]*text-overflow: ellipsis;/);
    expect(shell).toMatch(/max-width: 1279px\) \{\s*\.topbar \.workspace-chip \{\s*display: none;/);
  });
});
