import { lazy, Suspense } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { DevelopmentRoleProvider } from '../auth/DevelopmentRoleProvider';
import { useDevelopmentRole } from '../auth/useDevelopmentRole';
import { AppShell } from '../components/layout/AppShell';
import { dashboardPath } from './route-config';
import type { RouteDefinition } from './route-config';
import { capabilities } from '../config/runtime-config';
import { UniversitySessionProvider } from '../auth/UniversitySessionProvider';
import { useUniversitySession } from '../auth/university-session-context';
import { UniversitySessionPanel } from '../auth/UniversitySessionPanel';
import type { ReactNode } from 'react';
import { ClassSyncLogo } from '../components/brand/ClassSyncLogo';
import { ClassSyncPageLoader, ClassSyncPageSkeleton } from '../components/loading/ClassSyncLoading';

const OperationsPreviewPage = lazy(() =>
  import('../pages/OperationsPreviewPage').then((module) => ({ default: module.OperationsPreviewPage })),
);
const ComingSoonPage = lazy(() =>
  import('../pages/ComingSoonPage').then((module) => ({ default: module.ComingSoonPage })),
);
const ProductScreenPage = lazy(() =>
  import('../pages/ProductScreenPage').then((module) => ({ default: module.ProductScreenPage })),
);
const StudentHome = lazy(() =>
  import('../pages/StudentHome').then((module) => ({ default: module.StudentHome })),
);
const StudentRooms = lazy(() =>
  import('../pages/StudentRooms').then((module) => ({ default: module.StudentRooms })),
);
const StructuredCalendarPage = lazy(() =>
  import('../pages/StructuredCalendarPage').then((module) => ({ default: module.StructuredCalendarPage })),
);
const RegistrationScannerPage = lazy(() =>
  import('../pages/RegistrationScannerPage').then((module) => ({ default: module.RegistrationScannerPage })),
);
const AcademicManagementPage = lazy(() =>
  import('../pages/AcademicManagementPage').then((module) => ({ default: module.AcademicManagementPage })),
);
const AcademicStudentRosterPage = lazy(() =>
  import('../pages/AcademicStudentRosterPage').then((module) => ({ default: module.AcademicStudentRosterPage })),
);
const SchedulingSourcePage = lazy(() =>
  import('../pages/AcademicGenerationPage').then((module) => ({ default: module.SchedulingSourcePage })),
);
const SavedDraftsPage = lazy(() =>
  import('../pages/SchedulingDraftPages').then((module) => ({ default: module.SavedDraftsPage })),
);
const SavedDraftDetailPage = lazy(() =>
  import('../pages/SchedulingDraftPages').then((module) => ({ default: module.SavedDraftDetailPage })),
);
const PublicationAuditPage = lazy(() =>
  import('../pages/PublicationAuditPage').then((module) => ({ default: module.PublicationAuditPage })),
);
const ConflictCenterPage = lazy(() =>
  import('../pages/ConflictCenterPage').then((module) => ({ default: module.ConflictCenterPage })),
);
const ClassroomRequestsPage = lazy(() =>
  import('../pages/ClassroomRequestsPage').then((module) => ({ default: module.ClassroomRequestsPage })),
);
const ConnectedRoomsPage = lazy(() =>
  import('../pages/ConnectedRoomsPage').then((module) => ({ default: module.ConnectedRoomsPage })),
);
const AnnouncementsPage = lazy(() =>
  import('../pages/AnnouncementsPage').then((module) => ({ default: module.AnnouncementsPage })),
);
const AccountProfilePage = lazy(() =>
  import('../pages/AccountProfilePage').then((module) => ({ default: module.AccountProfilePage })),
);
const ConnectedUpdatesPage = lazy(() =>
  import('../pages/ConnectedUpdatesPage').then((module) => ({ default: module.ConnectedUpdatesPage })),
);

const AdminSchedulingHome = lazy(() =>
  import('../pages/AdminSchedulingHome').then((module) => ({ default: module.AdminSchedulingHome })),
);
const ConnectedOperationsPage = lazy(() =>
  import('../pages/ConnectedOperationsPage').then((module) => ({ default: module.ConnectedOperationsPage })),
);
const SchedulingRulesPage = lazy(() =>
  import('../pages/SchedulingRulesPage').then((module) => ({ default: module.SchedulingRulesPage })),
);

function RouteLoading() {
  const { pathname } = useLocation();
  return <ClassSyncPageSkeleton path={pathname} label="Loading your workspace" />;
}

function LazyPage({ children }: { children: ReactNode }) {
  return <Suspense fallback={<RouteLoading />}>{children}</Suspense>;
}

const CONNECTED_DUPLICATES: Partial<Record<RouteDefinition['id'], string>> = {
  'teacher.availability': '/teacher/find-room',
  'administrator.schedule-create': '/admin/ai-scheduling',
  'administrator.schedule-manager': '/admin/calendar',
  // The rules builder lives in Academic Setup's Rules & Constraints tab.
  'administrator.institutional-rules': '/admin/academic/rules',
};

function ConnectedUniversityRoute({ definition }: { definition: RouteDefinition }) {
  const { state, signOut } = useUniversitySession();
  const location = useLocation();
  // These addresses duplicate another page when connected, so each opens the canonical one.
  const canonical = CONNECTED_DUPLICATES[definition.id];
  if (canonical)
    return <Navigate to={{ pathname: canonical, search: location.search }} replace />;
  if (state.status === 'checking')
    return (
      <main className="system-state-page">
        <ClassSyncPageLoader
          label={state.waking ? 'Waking university services…' : 'Checking university access…'}
          skeleton
        />
      </main>
    );
  if (state.status === 'signed-out')
    return (
      <Navigate
        to={`/auth/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`}
        replace
      />
    );
  if (definition.kind === 'registration-scanner')
    return state.status === 'authorized' && state.membership.role === 'student' ? (
      <AppShell>
        <LazyPage><RegistrationScannerPage /></LazyPage>
      </AppShell>
    ) : (
      <main className="system-state-page">
        <LazyPage><RegistrationScannerPage /></LazyPage>
      </main>
    );
  // Signing out clears the stale identity; the signed-out branch above then keeps this address.
  if (state.status === 'expired')
    return (
      <main className="system-state-page">
        <section className="system-state">
          <ClassSyncLogo size="medium" />
          <p className="eyebrow">Session expired</p>
          <h1>Please sign in again</h1>
          <p>Your session ended to protect your account. Sign in to return to this page.</p>
          <div className="system-state__actions">
            <button type="button" className="button" onClick={() => signOut()}>
              Sign in again
            </button>
          </div>
        </section>
      </main>
    );
  if (state.status !== 'authorized')
    return (
      <main className="system-state-page">
        <section className="system-state">
          <ClassSyncLogo size="medium" />
          <h1>University access unavailable</h1>
          <UniversitySessionPanel />
          <Link className="text-action" to="/auth/login">
            Return to access
          </Link>
        </section>
      </main>
    );
  if (state.membership.role !== definition.role)
    return (
      <main className="system-state-page">
        <section className="system-state">
          <ClassSyncLogo size="medium" />
          <p className="eyebrow">403 · Access restricted</p>
          <h1>University access unavailable</h1>
          <p>This page requires your university to grant the matching workspace role.</p>
          <div className="system-state__actions">
            <Link className="button" to="/auth/login">
              Check access
            </Link>
            <button type="button" className="button button--secondary" onClick={() => signOut()}>
              Sign out
            </button>
          </div>
        </section>
      </main>
    );
  if (definition.kind === 'academic-detail') return <Navigate to="/admin/sections" replace />;
  if (
    ['announcements', 'profile', 'settings'].includes(definition.kind) ||
    (definition.kind === 'notifications' && definition.role !== 'student')
  )
    return (
      <AppShell
        key={`${state.membership.uid}:${state.membership.role}:${state.membership.membership_revision}`}
      >
        <LazyPage>
          {definition.kind === 'announcements' ? (
            <AnnouncementsPage role={definition.role} />
          ) : definition.kind === 'notifications' ? (
            <ConnectedUpdatesPage role={definition.role} />
          ) : (
            <AccountProfilePage role={definition.role} settings={definition.kind === 'settings'} />
          )}
        </LazyPage>
      </AppShell>
    );
  if (definition.role !== 'student')
    return (
      <AppShell
        key={`${state.membership.uid}:${state.membership.role}:${state.membership.membership_revision}`}
      >
        <LazyPage>
          {['rooms', 'room-detail'].includes(definition.kind) ? (
            <ConnectedRoomsPage role={definition.role} detail={definition.kind === 'room-detail'} />
          ) : ['requests', 'request-detail', 'request-create'].includes(definition.kind) ? (
            <ClassroomRequestsPage
              role={definition.role}
              create={definition.kind === 'request-create'}
              detail={definition.kind === 'request-detail'}
            />
          ) : ['report-issue', 'reports', 'buildings', 'building-detail'].includes(
              definition.kind,
            ) ? (
            <ConnectedOperationsPage definition={definition} />
          ) : definition.role === 'teacher' &&
            ['dashboard', 'schedule', 'calendar', 'notifications'].includes(definition.kind) ? (
            <StructuredCalendarPage role="teacher" dashboard={definition.kind === 'dashboard'} />
          ) : definition.role === 'administrator' && definition.kind === 'dashboard' ? (
            <AdminSchedulingHome />
          ) : definition.role === 'administrator' && definition.kind === 'academic-manage' ? (
            <AcademicManagementPage initialKind={definition.academicKind} />
          ) : definition.role === 'administrator' && definition.kind === 'scheduling-rules' ? (
            <SchedulingRulesPage />
          ) : definition.role === 'administrator' && definition.id === 'administrator.students' ? (
            <AcademicStudentRosterPage />
          ) : definition.role === 'administrator' && definition.kind === 'schedule-create' ? (
            <SchedulingSourcePage />
          ) : definition.role === 'administrator' && definition.kind === 'schedule-drafts' ? (
            <SavedDraftsPage />
          ) : definition.role === 'administrator' && definition.kind === 'schedule-draft-detail' ? (
            <SavedDraftDetailPage />
          ) : definition.role === 'administrator' && definition.kind === 'audit' ? (
            <PublicationAuditPage />
          ) : definition.role === 'administrator' &&
            ['conflicts', 'conflict-detail'].includes(definition.kind) ? (
            <ConflictCenterPage />
          ) : definition.role === 'administrator' &&
            ['calendar', 'schedule'].includes(definition.kind) ? (
            <StructuredCalendarPage role="administrator" />
          ) : (
            <section className="workspace-card">
              <h1>This service is not connected</h1>
              <Link to="/auth/login">Return to your account</Link>
            </section>
          )}
        </LazyPage>
      </AppShell>
    );
  return (
    <AppShell>
      <LazyPage>
        {definition.kind === 'dashboard' ? (
          <StudentHome />
        ) : ['schedule', 'calendar'].includes(definition.kind) ? (
          <StructuredCalendarPage role="student" />
        ) : definition.kind === 'notifications' ? (
          <StudentHome alerts />
        ) : ['rooms', 'room-detail'].includes(definition.kind) ? (
          <StudentRooms key={definition.id} detail={definition.kind === 'room-detail'} />
        ) : (
          <section className="workspace-card">
            <h1>This service is not connected</h1>
            <Link to="/student/dashboard">Return home</Link>
          </section>
        )}
      </LazyPage>
    </AppShell>
  );
}

export function RoleRoute({ definition }: { definition: RouteDefinition }) {
  const { role } = useDevelopmentRole();
  const location = useLocation();
  if (definition.redirectTo)
    return (
      <Navigate
        to={{ pathname: definition.redirectTo, search: location.search, hash: location.hash }}
        replace
      />
    );
  if (!capabilities.previewRoles) return <ConnectedUniversityRoute definition={definition} />;
  if (!role)
    return (
      <Navigate
        to={`/auth/login?returnTo=${encodeURIComponent(location.pathname + location.search + location.hash)}`}
        replace
      />
    );
  if (role !== definition.role)
    return (
      <Navigate
        to={`/forbidden?returnTo=${encodeURIComponent(location.pathname + location.search + location.hash)}`}
        replace
      />
    );
  if (definition.kind === 'academic-detail') return <Navigate to="/admin/sections" replace />;
  if (definition.kind === 'dashboard') return <LazyPage><OperationsPreviewPage /></LazyPage>;
  if (definition.kind === 'registration-scanner')
    return (
      <AppShell>
        <LazyPage><RegistrationScannerPage /></LazyPage>
      </AppShell>
    );
  if (definition.kind === 'coming-soon' && definition.plannedFeature)
    return (
      <AppShell>
        <LazyPage><ComingSoonPage feature={definition.plannedFeature} role={role} /></LazyPage>
      </AppShell>
    );
  return <LazyPage><ProductScreenPage definition={definition} /></LazyPage>;
}
export function ForbiddenPage() {
  const { role } = useDevelopmentRole();
  if (!role) return <Navigate to="/auth/login" replace />;
  return (
    <div className="system-state-page">
      <section className="system-state">
        <ClassSyncLogo size="medium" />
        <p className="eyebrow">Access restricted</p>
        <h1>This page is not available for your demo role.</h1>
        <p>Your current development preview is set to {role}.</p>
        <Link className="button" to={dashboardPath(role)}>
          Return to your dashboard
        </Link>
      </section>
    </div>
  );
}
export function RoleProviderLayout() {
  return (
    <DevelopmentRoleProvider>
      <UniversitySessionProvider>
        <Outlet />
      </UniversitySessionProvider>
    </DevelopmentRoleProvider>
  );
}
