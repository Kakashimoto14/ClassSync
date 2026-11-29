/** Register the offline shell in built deployments only; a failure never blocks the app. */
export function registerServiceWorker({
  production = import.meta.env.PROD,
  navigator: agent = navigator,
  window: page = window,
}: { production?: boolean; navigator?: Navigator; window?: Window } = {}) {
  if (!production || !('serviceWorker' in agent)) return;
  const register = () =>
    void agent.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
  if (page.document.readyState === 'complete') register();
  else page.addEventListener('load', register, { once: true });
}
