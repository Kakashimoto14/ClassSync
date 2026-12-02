/**
 * Dependency-free doorway to the prefetch tasks, so the main entry lists one small chunk rather
 * than every module a prefetch reads. A target warms the link under it; none warms every sibling.
 */
type Tabs = typeof import('./prefetch-tabs');
type Warm = Parameters<Tabs['prefetchTabs']>;

let last = '';

export function warmTabs(client: Warm[0], member: Warm[1], event?: { target?: EventTarget }) {
  const target = event?.target as Element | undefined;
  // Without intent, only a settled Home warms every sibling tab.
  if (!target && !window.location.pathname.endsWith('/dashboard')) return;
  const path = target?.closest?.('a')?.getAttribute('href');
  // Pointer movement inside one link repeats the event; act on each destination once in a row.
  if (target && (!path || path === last)) return;
  last = path ?? '';
  // The page's own code is fetched too, so the click that follows is instant.
  if (path) void import('./route-chunks').then((chunks) => chunks.preloadRoute(path)).catch(() => undefined);
  const run = () =>
    void import('./prefetch-tabs')
      .then((tabs) => tabs.prefetchTabs(client, member, path ?? undefined))
      .catch(() => undefined);
  if (!path && window.requestIdleCallback) window.requestIdleCallback(run);
  else run();
}
