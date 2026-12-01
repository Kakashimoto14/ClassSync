import { lazy, Suspense, useEffect } from 'react';
import { useUniversitySession } from '../auth/university-session-context';
import { ClassSyncPageLoader } from '../components/loading/ClassSyncLoading';
import { institutionalAccessRequired } from '../config/runtime-config';
import { AuthPage } from './AuthPage';

const LandingPage = lazy(() =>
  import('./landing/LandingPage').then((module) => ({ default: module.LandingPage })),
);

// A yes/no hint with no identity in it: it only stops the overview flashing past for
// someone whose saved session is still being restored. It never grants access.
const RETURNING = 'classsync.returning';

function returning() {
  try {
    return localStorage.getItem(RETURNING) === '1';
  } catch {
    return false;
  }
}

/** "/": the public overview for visitors; every other session state keeps the entrance. */
export function HomeEntry() {
  const { status } = useUniversitySession().state;
  useEffect(() => {
    try {
      if (status === 'authorized') localStorage.setItem(RETURNING, '1');
      if (status === 'signed-out') localStorage.removeItem(RETURNING);
    } catch {
      // Storage can be blocked; the overview then shows while the session is restored.
    }
  }, [status]);

  const visitor =
    status === 'signed-out' ||
    status === 'unavailable' ||
    (status === 'checking' && !returning());
  if (!institutionalAccessRequired || !visitor) return <AuthPage />;
  return (
    <Suspense
      fallback={
        <main className="system-state-page">
          <ClassSyncPageLoader label="Loading ClassSync…" />
        </main>
      }
    >
      <LandingPage />
    </Suspense>
  );
}
