/**
 * Fetches a page's code on navigation intent (hover or focus on a sidebar link), so the click
 * that follows finds the chunk already in the browser cache. Loaded on demand from the
 * prefetch doorway, never part of the main entry. A failed fetch stays silent: the real
 * navigation reports its own error.
 */
const chunks: Array<[RegExp, () => Promise<unknown>]> = [
  [/\/conflicts(\/|$)/, () => import('../pages/ConflictCenterPage')],
  [/\/(requests|change-requests)(\/|$)/, () => import('../pages/ClassroomRequestsPage')],
  [/\/(rooms|find-room)(\/|$)/, () => import('../pages/ConnectedRoomsPage')],
  [/\/(reports|utilization)(\/|$)/, () => import('../pages/ReportsPage')],
  [/\/(academic|programs|subjects|sections|teachers|offerings)(\/|$)/, () => import('../pages/AcademicManagementPage')],
  [/\/students(\/|$)/, () => import('../pages/AcademicStudentRosterPage')],
  [/\/(calendar|schedule|schedule-manager)(\/|$)/, () => import('../pages/StructuredCalendarPage')],
  [/\/schedule-manager\/drafts/, () => import('../pages/SchedulingDraftPages')],
  [/\/(ai-scheduling|schedule-manager\/create)(\/|$)/, () => import('../pages/AcademicGenerationPage')],
  [/\/audit-logs(\/|$)/, () => import('../pages/PublicationAuditPage')],
  [/\/dashboard(\/|$)/, () => import('../pages/AdminSchedulingHome')],
];

const requested = new Set<string>();

export function preloadRoute(path: string) {
  const pathname = path.split(/[?#]/, 1)[0];
  if (requested.has(pathname)) return;
  requested.add(pathname);
  for (const [pattern, load] of chunks)
    if (pattern.test(pathname)) void load().catch(() => requested.delete(pathname));
}
