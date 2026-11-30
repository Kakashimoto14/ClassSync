import { useEffect, useRef } from 'react';
import { ClassSyncLogo } from '../components/brand/ClassSyncLogo';

/**
 * Last-resort screen for a render error or a page chunk that could not be fetched. It stays in
 * the main entry, because a lazy fallback could not load while the network is down. The error
 * itself is never shown.
 */
export function SystemErrorGate() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const offline = !navigator.onLine;
  return (
    <main className="system-state-page">
      <section className="system-state">
        <ClassSyncLogo size="medium" />
        <p className="eyebrow">{offline ? 'Network error' : 'System error'}</p>
        <h1 ref={heading} tabIndex={-1}>
          {offline ? 'You are offline' : 'This page could not load'}
        </h1>
        <p>
          {offline
            ? 'Reconnect to the internet, then reload.'
            : 'Reload to try again. If it keeps happening, contact the Office of the Registrar.'}
        </p>
        <div className="system-state__actions">
          <button type="button" className="button" onClick={() => window.location.reload()}>
            Reload page
          </button>
          {/* A full navigation, so a stale build is fetched again. */}
          <a className="text-action" href="/auth/login">
            Return to sign in
          </a>
        </div>
      </section>
    </main>
  );
}
