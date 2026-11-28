import { lazy, Suspense } from 'react';
import type { RouteDefinition } from '../routes/route-config';
import { PageHeader } from '../components/layout/PageHeader';
import { ClassSyncPageLoader } from '../components/loading/ClassSyncLoading';

// Nested lazy imports keep these pages' preload lists out of the main entry.
const BuildingsPage = lazy(() =>
  import('./BuildingsPage').then((module) => ({ default: module.BuildingsPage })),
);
const ReportsPage = lazy(() =>
  import('./ReportsPage').then((module) => ({ default: module.ReportsPage })),
);
const TeacherIssueReportPage = lazy(() =>
  import('./TeacherIssueReportPage').then((module) => ({
    default: module.TeacherIssueReportPage,
  })),
);

export function ConnectedOperationsPage({ definition }: { definition: RouteDefinition }) {
  return (
    <>
      {/* Administrator reports and buildings render their own page header. */}
      {definition.kind === 'report-issue' && (
        <PageHeader
          title={definition.title}
          meta={<span>Reports go to an Administrator and never change a published class.</span>}
        />
      )}
      <Suspense fallback={<ClassSyncPageLoader label="Loading this page…" />}>
        {definition.kind === 'report-issue' ? (
          <TeacherIssueReportPage />
        ) : definition.kind === 'reports' ? (
          <ReportsPage
            key={definition.id}
            title={definition.title}
            utilization={definition.id.endsWith('.utilization')}
          />
        ) : (
          <BuildingsPage key={definition.id} detail={definition.kind === 'building-detail'} />
        )}
      </Suspense>
    </>
  );
}
