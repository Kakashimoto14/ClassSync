import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { registerServiceWorker } from './lib/register-service-worker';

const publicDir = resolve(__dirname, '../public');
const read = (name: string) => readFileSync(resolve(publicDir, name), 'utf8');
const manifest = JSON.parse(read('manifest.webmanifest'));
const ORIGIN = 'https://classsync.test';

/** Decode an 8-bit RGB PNG so the maskable safe zone is checked on real pixels. */
function rgbPixels(path: string) {
  const data = readFileSync(path);
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  expect([data[24], data[25]]).toEqual([8, 2]);
  const parts: Buffer[] = [];
  for (let offset = 8; offset < data.length; ) {
    const length = data.readUInt32BE(offset);
    if (data.toString('ascii', offset + 4, offset + 8) === 'IDAT')
      parts.push(data.subarray(offset + 8, offset + 8 + length));
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * 3 + 1;
  return {
    width,
    height,
    at(x: number, y: number) {
      expect(raw[y * stride]).toBe(0); // the generator writes unfiltered rows
      const start = y * stride + 1 + x * 3;
      return [raw[start], raw[start + 1], raw[start + 2]];
    },
  };
}

describe('web app manifest', () => {
  it('declares an installable standalone app in the current theme', () => {
    expect(manifest).toMatchObject({
      id: '/',
      name: 'ClassSync',
      short_name: 'ClassSync',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#991B2E',
      background_color: '#FAF8F8',
    });
    expect(manifest.description.length).toBeGreaterThan(20);
    const tokens = readFileSync(resolve(__dirname, 'tokens.css'), 'utf8').toUpperCase();
    expect(tokens).toContain(`--BRAND-CRIMSON: ${manifest.theme_color}`);
    expect(tokens).toContain(`--SURFACE-CANVAS: ${manifest.background_color}`);
    expect(readFileSync(resolve(__dirname, '../index.html'), 'utf8')).toContain(
      `<meta name="theme-color" content="${manifest.theme_color}" />`,
    );
  });

  it('ships every icon at its declared size, including maskable ones', () => {
    for (const icon of manifest.icons) {
      const file = resolve(publicDir, icon.src.replace(/^\//, ''));
      expect(existsSync(file), icon.src).toBe(true);
      const data = readFileSync(file);
      expect(`${data.readUInt32BE(16)}x${data.readUInt32BE(20)}`).toBe(icon.sizes);
    }
    const declared = manifest.icons.map(
      (icon: { sizes: string; purpose: string }) => `${icon.sizes} ${icon.purpose}`,
    );
    expect(declared).toEqual(
      expect.arrayContaining([
        '192x192 any',
        '512x512 any',
        '192x192 maskable',
        '512x512 maskable',
      ]),
    );
  });

  it('keeps the maskable mark inside the central safe circle on an opaque background', () => {
    const image = rgbPixels(resolve(publicDir, 'branding/classsync-logo-assets/classsync-maskable-512.png'));
    const background = image.at(0, 0);
    let farthest = 0;
    let marked = 0;
    for (let y = 0; y < image.height; y += 2)
      for (let x = 0; x < image.width; x += 2) {
        if (image.at(x, y).some((value, i) => Math.abs(value - background[i]) > 12)) {
          marked += 1;
          farthest = Math.max(farthest, Math.hypot(x - 256, y - 256));
        }
      }
    expect(marked).toBeGreaterThan(1000);
    expect(farthest).toBeLessThanOrEqual(512 * 0.4);
  });
});

describe('service worker registration', () => {
  const browser = (readyState: DocumentReadyState = 'loading') => {
    const register = vi.fn(() => Promise.resolve({}));
    const listeners: (() => void)[] = [];
    return {
      register,
      load: () => listeners.forEach((listener) => listener()),
      env: {
        production: true,
        navigator: { serviceWorker: { register } } as unknown as Navigator,
        window: {
          document: { readyState },
          addEventListener: (_: string, listener: () => void) => listeners.push(listener),
        } as unknown as Window,
      },
    };
  };

  it('registers only after load, bypassing the HTTP cache for updates', () => {
    const { env, register, load } = browser();
    registerServiceWorker(env);
    expect(register).not.toHaveBeenCalled();
    load();
    expect(register).toHaveBeenCalledExactlyOnceWith('/sw.js', { updateViaCache: 'none' });
  });

  it('registers at once when the page has already loaded', () => {
    const { env, register } = browser('complete');
    registerServiceWorker(env);
    expect(register).toHaveBeenCalledOnce();
  });

  it('does nothing in development or without service worker support', () => {
    const { env, register, load } = browser('complete');
    registerServiceWorker({ ...env, production: false });
    registerServiceWorker({ ...env, navigator: {} as Navigator });
    load();
    expect(register).not.toHaveBeenCalled();
  });

  it('swallows a failed registration so the app still starts', async () => {
    const { env, register } = browser('complete');
    register.mockImplementation(() => Promise.reject(new Error('blocked')));
    expect(() => registerServiceWorker(env)).not.toThrow();
    await Promise.resolve();
  });

  it('is wired into the application entry', () => {
    expect(readFileSync(resolve(__dirname, 'main.tsx'), 'utf8')).toMatch(/registerServiceWorker\(\)/);
  });
});

type Listener = (event: Record<string, unknown>) => void;

/** Run the real public/sw.js against in-memory Cache Storage and a stubbed network. */
function serviceWorker(network: (url: string) => Response | Promise<Response>) {
  const listeners: Record<string, Listener> = {};
  const stores = new Map<string, Map<string, Response>>();
  const absolute = (request: string | { url: string }) =>
    new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;
  const fetched = vi.fn(async (request: string | { url: string }) => network(absolute(request)));
  const caches = {
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return {
        match: async (request: string | { url: string }) => store.get(absolute(request))?.clone(),
        put: async (request: string | { url: string }, response: Response) => {
          store.set(absolute(request), response);
        },
        addAll: async (requests: { url: string }[]) => {
          for (const request of requests) {
            const response = await fetched(request);
            if (!response.ok) throw new Error('precache failed');
            store.set(absolute(request), response);
          }
        },
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  class StubRequest {
    url: string;
    constructor(url: string) {
      this.url = new URL(url, ORIGIN).href;
    }
  }
  new Function('self', 'caches', 'fetch', 'Request', read('sw.js'))(
    {
      location: { origin: ORIGIN },
      addEventListener: (type: string, listener: Listener) => (listeners[type] = listener),
    },
    caches,
    fetched,
    StubRequest,
  );
  const lifecycle = async (type: 'install' | 'activate') => {
    let pending: Promise<unknown> = Promise.resolve();
    listeners[type]({ waitUntil: (work: Promise<unknown>) => (pending = work) });
    await pending;
  };
  const request = (
    path: string,
    init: { method?: string; mode?: string; headers?: Record<string, string> } = {},
  ) => {
    let answer: Promise<Response> | undefined;
    listeners.fetch({
      request: {
        url: new URL(path, ORIGIN).href,
        method: init.method ?? 'GET',
        mode: init.mode ?? 'cors',
        headers: new Headers(init.headers),
      },
      respondWith: (response: Promise<Response>) => (answer = Promise.resolve(response)),
    });
    return answer;
  };
  const cached = () => [...stores.values()].flatMap((store) => [...store.keys()]);
  return { lifecycle, request, cached, stores, fetched };
}

const basic = (body: string, headers: Record<string, string> = {}, status = 200) => {
  const make = (): Response => {
    const response = new Response(body, {
      status,
      headers: { 'content-type': 'text/javascript', ...headers },
    });
    Object.defineProperty(response, 'type', { value: 'basic' });
    response.clone = make;
    return response;
  };
  return make();
};

describe('service worker caching rules', () => {
  const shell = (url: string) =>
    basic(url, url.endsWith('.html') ? { 'content-type': 'text/html' } : {});

  it('precaches only static files: no HTML document except the offline page, no API', async () => {
    const worker = serviceWorker(shell);
    await worker.lifecycle('install');
    const paths = worker.cached().map((url) => new URL(url).pathname);
    expect(paths).toContain('/offline.html');
    for (const path of paths) {
      expect(path).not.toMatch(/^\/api\//);
      expect(path === '/offline.html' || !path.endsWith('.html')).toBe(true);
      expect(existsSync(resolve(publicDir, `.${path}`)), path).toBe(true);
    }
  });

  it.each([
    ['/api/v1/auth/me', {}],
    ['/api/v1/timetables/calendar/p1?start=2026-08-01', {}],
    ['/api/v1/scheduling/drafts', { mode: 'navigate' }],
    ['/assets/app.js', { headers: { Authorization: 'Bearer token' } }],
    ['/assets/app.js', { method: 'POST' }],
    ['/assets/app.js?user=1', {}],
    ['/release.json', {}],
    ['https://identitytoolkit.googleapis.com/v1/accounts:lookup', {}],
    ['https://classsync-o3u3.onrender.com/api/v1/health', {}],
  ] as const)('leaves %s %o to the network and stores nothing', async (path, init) => {
    const worker = serviceWorker(shell);
    expect(worker.request(path, init)).toBeUndefined();
    expect(worker.cached()).toEqual([]);
  });

  it('serves a hashed asset from the cache after the first request', async () => {
    const worker = serviceWorker(shell);
    expect((await worker.request('/assets/app-abc.js'))?.status).toBe(200);
    expect((await worker.request('/assets/app-abc.js'))?.status).toBe(200);
    expect(worker.fetched).toHaveBeenCalledOnce();
  });

  it.each([
    ['an error status', basic('no', {}, 404)],
    ['a no-store response', basic('x', { 'cache-control': 'no-store' })],
    ['a private response', basic('x', { 'cache-control': 'private, max-age=60' })],
    ['an HTML document', basic('<html>', { 'content-type': 'text/html; charset=utf-8' })],
  ])('does not cache %s', async (_, response) => {
    const worker = serviceWorker(() => response);
    await worker.request('/assets/app-abc.js');
    expect(worker.cached()).toEqual([]);
  });

  it('shows the offline page for a failed navigation and never caches the app page', async () => {
    let online = true;
    const worker = serviceWorker((url) => {
      if (!online) throw new TypeError('offline');
      return shell(url);
    });
    await worker.lifecycle('install');
    const live = await worker.request('/student/schedule', { mode: 'navigate' });
    expect(await live?.text()).toContain('/student/schedule');
    online = false;
    const offline = await worker.request('/student/schedule', { mode: 'navigate' });
    expect(await offline?.text()).toContain('/offline.html');
    expect(worker.cached().some((url) => url.includes('/student/'))).toBe(false);
  });

  it('removes only older ClassSync caches on activate and does not force a takeover', async () => {
    const worker = serviceWorker(shell);
    worker.stores.set('classsync-shell-old', new Map());
    worker.stores.set('firebase-something', new Map());
    await worker.lifecycle('install');
    await worker.lifecycle('activate');
    const names = [...worker.stores.keys()];
    expect(names).not.toContain('classsync-shell-old');
    expect(names).toContain('firebase-something');
    expect(names.filter((name) => name.startsWith('classsync-shell-'))).toHaveLength(1);
    // A new worker waits for open tabs to close, so a running page never changes under the user.
    expect(read('sw.js')).not.toMatch(/skipWaiting|clients\.claim/);
  });

  it('ships a self-contained offline page that needs no script', () => {
    const page = read('offline.html');
    expect(page).toContain('<html lang="en">');
    expect(page).toContain('href="/offline.css"');
    expect(page).not.toMatch(/<script|<style| style=| on\w+=/);
    expect(page).toMatch(/<h1>[^<]*offline[^<]*<\/h1>/i);
    expect(read('offline.css')).toContain('#991b2e');
  });
});
