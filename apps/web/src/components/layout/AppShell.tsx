import { lazy, Suspense, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { Bell, ChevronDown, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search, Settings, UserRound } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useDevelopmentRole } from '../../auth/useDevelopmentRole';
import {
  dashboardPath,
  mobileNavigationForRole,
  navigationForRole,
  navigationOwner,
  navigationTrail,
  rolePath,
  routeDefinitions,
  type RouteDefinition,
} from '../../routes/route-config';
import { Drawer } from '../ui/Drawer';
import { ClassSyncLogo } from '../brand/ClassSyncLogo';
import { capabilities } from '../../config/runtime-config';
import { previewProfiles } from '../../data/preview-profiles';
import { useUniversitySession } from '../../auth/university-session-context';

// The quick-jump palette is a workspace chunk, fetched on first use rather than with the shell.
const QuickJump = lazy(() =>
  import('../workspace/QuickJump').then((module) => ({ default: module.QuickJump })),
);
// Idle timeout, cross-tab sign-out and email sync: a signed-in-only chunk.
const SessionGuards = lazy(() => import('../../auth/SessionGuards'));
const roleNames = { student: 'Student', teacher: 'Teacher', administrator: 'Administrator' };

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const preview = useDevelopmentRole();
  const university = useUniversitySession();
  const institutional = !capabilities.previewRoles;
  const role = institutional
    ? university.state.status === 'authorized'
      ? university.state.membership.role
      : null
    : preview.role;
  const signOut = institutional ? university.signOut : preview.signOut;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [rail, setRail] = useState(() => {
    try {
      return localStorage.getItem('classsync.sidebar') === 'rail';
    } catch {
      return false;
    }
  });
  const accountMenu = useRef<HTMLDetailsElement>(null);
  const main = useRef<HTMLElement>(null);
  const closeMenu = useCallback(() => setMobileOpen(false), []);

  // Sibling tabs are warmed from a lazy chunk, on navigation intent or once Home settles.
  const queryClient = useContext(QueryClientContext);
  const member = university.state.status === 'authorized' && university.state.membership;
  const warm = (event?: object) => {
    if (queryClient && member)
      void import('../../lib/prefetch').then((m) => m.warmTabs(queryClient, member, event));
  };
  useEffect(() => {
    const timer = window.setTimeout(warm, 1500);
    return () => window.clearTimeout(timer);
    // One idle warm-up per page and identity; the doorway only acts on Home.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, member && member.uid]);

  useEffect(() => {
    closeMenu();
    setJumpOpen(false);
    setAccountOpen(false);
    // Also runs when switching screen families remounts the shell.
    main.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [location.pathname, closeMenu]);

  useEffect(() => {
    closeMenu();
    // Query-only changes (for example directory pagination) own their focus.
  }, [location.search, location.hash, closeMenu]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const onResize = () => {
      if (desktop.matches) closeMenu();
    };
    desktop.addEventListener('change', onResize);
    return () => desktop.removeEventListener('change', onResize);
  }, [closeMenu]);

  // Ctrl+K anywhere, or "/" outside a field, opens the quick-jump palette.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const field = event.target as HTMLElement | null;
      const typing = !!field && (field.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(field.tagName));
      const chord = event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey);
      const slash = event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey;
      if ((!chord && !slash) || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      setJumpOpen(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!accountOpen) return;
    const closeOutside = (event: PointerEvent) => {
      const menu = accountMenu.current;
      if (menu && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [accountOpen]);

  if (!role) return <Navigate to={institutional ? '/auth/login' : '/dev/role-preview'} replace />;
  const profile = institutional
    ? { name: 'University account', initials: 'CS', label: roleNames[role] }
    : previewProfiles[role];
  const availableRoute = (route: RouteDefinition) =>
    !route.plannedFeature &&
    (!institutional ||
      ([
        'dashboard',
        'schedule',
        'calendar',
        'rooms',
        'notifications',
        'announcements',
        'profile',
        'settings',
        'registration-scanner',
        'academic-manage',
        'requests',
        'request-detail',
        'request-create',
        'conflicts',
        'conflict-detail',
        'schedule-create',
        'schedule-drafts',
        'schedule-draft-detail',
        'audit',
        'academic-list',
        'scheduling-rules',
        'reports',
        'buildings',
        'report-issue',
      ].includes(route.kind) &&
        route.roomMode !== 'availability'));
  const groups = navigationForRole(role);
  const bottomItems = mobileNavigationForRole(role).filter(availableRoute);
  const primaryItems = [...bottomItems];
  if (role !== 'student') {
    const requests = routeDefinitions.find((route) => route.path === rolePath(role, 'requests'));
    if (
      requests &&
      availableRoute(requests) &&
      !primaryItems.some((item) => item.id === requests.id)
    )
      primaryItems.splice(3, 0, requests);
  }
  // Teachers see every destination in labelled sections, never a one-item accordion.
  const sectioned = role === 'teacher';
  const secondaryGroups = groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (route) =>
          (sectioned || !primaryItems.some((primary) => primary.id === route.id)) &&
          route.kind !== 'settings' &&
          availableRoute(route),
      ),
    }))
    .filter((group) => group.items.length);
  const roleRoutes = routeDefinitions.filter(
    (route) =>
      route.role === role &&
      availableRoute(route) &&
      (route.navigationLabel || route.kind === 'profile' || route.kind === 'settings'),
  );
  const commandRoutes = roleRoutes.filter(
    (route) =>
      !route.path.includes(':') &&
      ![
        'academic-detail',
        'building-detail',
        'conflict-detail',
        'request-detail',
        'room-detail',
        'schedule-draft-detail',
      ].includes(route.kind),
  );
  const commandGroups = commandRoutes.reduce<Array<{ title: string; routes: RouteDefinition[] }>>(
    (groups, route) => {
      const title = route.navigationGroup ?? 'More destinations';
      const group = groups.find((item) => item.title === title);
      if (group) group.routes.push(route);
      else groups.push({ title, routes: [route] });
      return groups;
    },
    [],
  );
  const destinations = commandGroups.flatMap((group) =>
    group.routes.map((route) => ({
      id: route.id,
      title: route.title,
      description: route.description,
      path: route.path,
      group: group.title,
      icon: route.icon,
    })),
  );
  const toggleRail = () =>
    setRail((value) => {
      try {
        localStorage.setItem('classsync.sidebar', value ? 'full' : 'rail');
      } catch {
        // The choice then lasts for this visit only.
      }
      return !value;
    });

  const owner = navigationOwner(location.pathname);
  // Top-level sidebar destinations need no breadcrumb; every nested page gets one.
  const trail = (sectioned ? groups.flatMap((group) => group.items) : primaryItems).some(
    (item) => item.path === location.pathname,
  )
    ? []
    : navigationTrail(location.pathname);
  const mobileOwner = navigationOwner(location.pathname, true);
  const leaveDemo = () => {
    // Leave the guarded route before clearing its role, so its missing-session
    // redirect cannot race the explicit Exit destination.
    navigate('/auth/login', { replace: true, flushSync: true });
    signOut();
  };
  const destination = (route: RouteDefinition) => (
    <Link
      key={route.id}
      className={'nav-item' + (owner === route.id ? ' nav-item--active' : '')}
      aria-current={
        location.pathname === route.path ? 'page' : owner === route.id ? 'location' : undefined
      }
      to={route.path}
      data-tip={route.navigationLabel ?? route.title}
      onClick={closeMenu}
    >
      <route.icon size={18} aria-hidden="true" />
      <span className="nav-item__label">
        {route.navigationLabel ?? route.title}
        {route.plannedFeature && <small>Coming Soon</small>}
      </span>
    </Link>
  );
  const secondaryNavigation = secondaryGroups.map((group) =>
    sectioned ? (
      <div className="nav-section" role="group" aria-label={group.title} key={group.title}>
        <p className="nav-section__title">{group.title}</p>
        {group.items.map(destination)}
      </div>
    ) : (
    <details
      className={
        'nav-group' +
        (group.items.some((route) => route.id === owner) ? ' nav-group--active' : '')
      }
      key={group.title}
      open={rail || group.items.some((route) => route.id === owner)}
    >
      <summary>
        {role === 'student' && group.title === 'Rooms' ? 'Room tools' : group.title}
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div>{group.items.map(destination)}</div>
    </details>
    ),
  );
  const accountLinks = (
    <div className="account-links">
      {institutional && (
        <Link className="nav-item" to="/auth/account" onClick={closeMenu}>
          {role === 'administrator' ? 'University accounts' : 'Account access'}
        </Link>
      )}
      {!institutional && (
        <>
          <Link className="nav-item" to={rolePath(role, 'profile')} onClick={closeMenu}>
            <UserRound size={18} aria-hidden="true" />
            Profile
          </Link>
          <Link className="nav-item" to={rolePath(role, 'settings')} onClick={closeMenu}>
            <Settings size={18} aria-hidden="true" />
            Settings
          </Link>
        </>
      )}
      <button className="nav-item" onClick={leaveDemo}>
        <LogOut size={18} aria-hidden="true" />
        {institutional ? 'Sign out' : 'Exit demo'}
      </button>
      {!institutional && (
        <Link className="nav-item" to="/dev/role-preview" onClick={closeMenu}>
          Switch preview role
        </Link>
      )}
    </div>
  );

  return (
    <div
      className={`app-shell brand-shell ${role === 'student' ? 'student-shell' : ''}`}
      data-rail={rail || undefined}
      onMouseOver={warm}
      onFocus={warm}
      onTouchStart={warm}
    >
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="sidebar" aria-label="Workspace sidebar">
        <Link className="brand" to={dashboardPath(role)} aria-label="ClassSync home">
          <ClassSyncLogo decorative />
        </Link>
        <button
          type="button"
          className="rail-toggle"
          aria-label={rail ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-pressed={rail}
          data-tip={rail ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={toggleRail}
        >
          {rail ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
        </button>
        <nav className="sidebar-navigation" aria-label="Primary navigation">
          <div className="primary-links">{(sectioned ? [] : primaryItems).map(destination)}</div>
          {secondaryNavigation}
        </nav>
        <div className="sidebar-user">
          <Link className="sidebar-profile" to={rolePath(role, 'profile')}>
            <span className="avatar">{profile.initials}</span>
            <span>
              <strong>{profile.name}</strong>
              <small>
                {profile.label}
                {` · ${institutional ? 'University' : 'Demo'}`}
              </small>
            </span>
          </Link>
          <div className="account-actions">
            {!institutional && (
              <Link className="icon-button" to={rolePath(role, 'settings')} aria-label="Settings">
                <Settings size={18} />
              </Link>
            )}
            <button
              className="icon-button"
              onClick={leaveDemo}
              aria-label={institutional ? 'Sign out' : 'Exit demo'}
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-start">
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              aria-haspopup="dialog"
              onClick={() => setMobileOpen(true)}
            >
              <Menu />
            </button>
            <Link className="mobile-brand" to={dashboardPath(role)} aria-label="ClassSync home">
              <ClassSyncLogo size="small" decorative />
            </Link>
          </div>
          {trail.length > 1 ? (
            <nav className="breadcrumbs" aria-label="Breadcrumb">
              <ol>
                {trail.map((crumb, index) => (
                  <li key={crumb.label}>
                    {crumb.path ? (
                      <Link to={crumb.path}>{crumb.label}</Link>
                    ) : (
                      <span aria-current={index === trail.length - 1 ? 'page' : undefined}>
                        {crumb.label}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </nav>
          ) : (
            <span className="topbar-title" aria-hidden="true">
              {routeDefinitions.find((route) => route.id === owner)?.navigationLabel}
            </span>
          )}
          <div className="topbar-actions">
            <span className="workspace-chip">Asia/Manila · PHT</span>
            <div className="global-search">
              <button
                className="header-search command-trigger"
                type="button"
                aria-label="Search pages"
                aria-haspopup="dialog"
                aria-keyshortcuts="Control+K /"
                onClick={() => setJumpOpen(true)}
              >
                <Search size={18} aria-hidden="true" />
                <span>Search pages</span>
                <kbd aria-hidden="true">Ctrl K</kbd>
              </button>
            </div>
            {!institutional && (
              <Link
                className="icon-button header-alerts"
                aria-label="Notifications"
                to={rolePath(role, 'notifications')}
              >
                <Bell />
              </Link>
            )}
            <details
              className="preview-indicator"
              ref={accountMenu}
              key={location.pathname}
              onToggle={(event) => setAccountOpen(event.currentTarget.open)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector('summary')?.focus();
                }
              }}
            >
              <summary>
                <UserRound size={18} aria-hidden="true" />
                {profile.label} {institutional ? 'Workspace' : 'demo'}{' '}
                <ChevronDown size={14} aria-hidden="true" />
              </summary>
              <div className="preview-menu">
                <p>
                  {institutional
                    ? 'Access is checked against your current university membership. Published schedules only.'
                    : `Preview role only; no account is authenticated. ${capabilities.description}`}
                </p>
                <Link
                  className="text-action"
                  to={institutional ? '/auth/account' : '/dev/role-preview'}
                >
                  {institutional
                    ? role === 'administrator'
                      ? 'University accounts'
                      : 'Account access'
                    : 'Switch preview role'}
                </Link>
                {accountOpen && (
                  <button type="button" className="text-action" onClick={leaveDemo}>
                    {institutional ? 'Sign out' : 'Exit demo'}
                  </button>
                )}
              </div>
            </details>
          </div>
        </header>
        <main id="main-content" className="main-content" ref={main} tabIndex={-1}>
          {children}
        </main>
      </div>
      <nav className="bottom-nav" aria-label="Mobile navigation">
        {bottomItems.map((route) => (
          <Link
            key={route.id}
            to={route.path}
            className={mobileOwner === route.id ? 'bottom-nav--active' : ''}
            aria-current={
              mobileOwner === route.id
                ? location.pathname === route.path
                  ? 'page'
                  : 'location'
                : undefined
            }
          >
            <route.icon size={20} aria-hidden="true" />
            <span>{route.mobileLabel ?? route.navigationLabel}</span>
          </Link>
        ))}
      </nav>
      {institutional && member && (
        <Suspense fallback={null}>
          <SessionGuards />
        </Suspense>
      )}
      {jumpOpen && (
        <Suspense fallback={null}>
          <QuickJump
            destinations={destinations}
            current={location.pathname}
            onClose={() => setJumpOpen(false)}
          />
        </Suspense>
      )}
      {mobileOpen && (
        <Drawer title={profile.label + ' menu'} onClose={closeMenu}>
          <nav className="mobile-drawer-nav" aria-label={profile.label + ' secondary navigation'}>
            {primaryItems
              .filter((route) => !bottomItems.some((item) => item.id === route.id))
              .map(destination)}
            {secondaryNavigation}
            {accountLinks}
          </nav>
        </Drawer>
      )}
    </div>
  );
}
