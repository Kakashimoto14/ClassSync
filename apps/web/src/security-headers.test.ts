import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../..');
const source = (path: string) => readFileSync(resolve(root, path), 'utf8');
const config = JSON.parse(source('vercel.json'));

const rule = config.headers?.find((entry: { source: string }) => entry.source === '/(.*)');
const headers = new Map<string, string>(
  (rule?.headers ?? []).map((header: { key: string; value: string }) => [
    header.key.toLowerCase(),
    header.value,
  ]),
);
const directives = new Map(
  (headers.get('content-security-policy') ?? '')
    .split(';')
    .map((part) => part.trim().split(/\s+/))
    .filter((part) => part[0])
    .map(([name, ...values]) => [name, values]),
);
const allows = (directive: string, origin: string) =>
  directives.get(directive)?.some((value) => {
    if (value === origin) return true;
    const wildcard = value.match(/^https:\/\/\*(\..+)$/);
    return Boolean(wildcard && origin.startsWith('https://') && origin.endsWith(wildcard[1]));
  }) ?? false;

describe('vercel.json security headers', () => {
  it('applies one well-formed header set to every route', () => {
    expect(rule).toBeDefined();
    const keys = rule.headers.map((header: { key: string }) => header.key.toLowerCase());
    expect(new Set(keys).size).toBe(keys.length);
    for (const header of rule.headers) expect(header.value).not.toMatch(/[\r\n]/);
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('x-frame-options')).toBe('DENY');
    expect(headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(headers.get('strict-transport-security')).toMatch(/^max-age=31536000; includeSubDomains$/);
    for (const feature of ['camera', 'microphone', 'geolocation', 'payment'])
      expect(headers.get('permissions-policy')).toContain(`${feature}=()`);
    // Isolates the page while keeping the Google sign-in popup's link back to it.
    expect(headers.get('cross-origin-opener-policy')).toBe('same-origin-allow-popups');
    expect(headers.has('cross-origin-embedder-policy')).toBe(false);
  });

  it('is restrictive by default and never allows inline or evaluated script', () => {
    expect(directives.get('default-src')).toEqual(["'self'"]);
    expect(directives.get('object-src')).toEqual(["'none'"]);
    expect(directives.get('base-uri')).toEqual(["'self'"]);
    expect(directives.get('form-action')).toEqual(["'self'"]);
    expect(directives.get('frame-ancestors')).toEqual(["'none'"]);
    const script = directives.get('script-src')!;
    for (const forbidden of ["'unsafe-inline'", "'unsafe-eval'", '*', 'https:', 'data:'])
      expect(script).not.toContain(forbidden);
    for (const values of directives.values()) {
      expect(values).not.toContain('*');
      expect(values).not.toContain('https:');
      expect(values.some((value) => value.startsWith('http:'))).toBe(false);
    }
    // The built page must not depend on anything the policy blocks.
    const page = source('apps/web/index.html');
    expect(page).not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>/);
    expect(page).not.toMatch(/https?:\/\//);
  });

  it('allows the Turnstile script the widget actually loads, and its frame', () => {
    const url = source('apps/web/src/auth/TurnstileWidget.tsx').match(
      /SCRIPT_URL = '([^']+)'/,
    )![1];
    const origin = new URL(url).origin;
    expect(origin).toBe('https://challenges.cloudflare.com');
    expect(allows('script-src', origin)).toBe(true);
    expect(allows('frame-src', origin)).toBe(true);
    expect(allows('connect-src', origin)).toBe(true);
  });

  it('allows Firebase email and Google sign-in', () => {
    for (const origin of [
      'https://identitytoolkit.googleapis.com',
      'https://securetoken.googleapis.com',
      'https://www.googleapis.com',
    ])
      expect(allows('connect-src', origin), origin).toBe(true);
    expect(allows('script-src', 'https://apis.google.com')).toBe(true);
    expect(allows('frame-src', 'https://accounts.google.com')).toBe(true);
    expect(allows('frame-src', 'https://example-project.firebaseapp.com')).toBe(true);
    expect(directives.get('frame-src')).toContain("'self'");
  });

  it('allows the same-origin API and the origin it is rewritten to', () => {
    const api = config.rewrites.find((entry: { source: string }) =>
      entry.source.startsWith('/api/v1/'),
    );
    expect(directives.get('connect-src')).toContain("'self'");
    expect(allows('connect-src', new URL(api.destination.replace(':path*', '')).origin)).toBe(true);
  });

  it('allows the app shell: bundled script, styles, font, images, worker and manifest', () => {
    for (const directive of ['script-src', 'style-src', 'font-src', 'img-src', 'worker-src', 'manifest-src'])
      expect(directives.get(directive), directive).toContain("'self'");
    expect(directives.get('img-src')).toContain('data:'); // the select chevron in tokens.css
  });
});
