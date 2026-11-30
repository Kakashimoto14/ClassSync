import { Link } from 'react-router-dom';
import { ClassSyncLogo } from '../components/brand/ClassSyncLogo';
import { useDevelopmentRole } from '../auth/useDevelopmentRole';
import { dashboardPath } from '../routes/route-config';
export function NotFoundPage() {
  const { role } = useDevelopmentRole();
  return (
    <main className="system-state-page">
      <section className="system-state">
        <ClassSyncLogo size="medium" />
        <p className="eyebrow">Error 404</p>
        <h1>We could not find that page.</h1>
        <p>The link may be out of date, or this area may not be available for your role.</p>
        <Link className="button" to={role ? dashboardPath(role) : '/auth/login'}>
          {role ? 'Return to dashboard' : 'Return to sign in'}
        </Link>
      </section>
    </main>
  );
}
