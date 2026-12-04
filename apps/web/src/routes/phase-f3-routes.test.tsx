/** Phase F3 polish: duplicate routes redirect and Teachers have one Rooms entry. */
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { DevelopmentRoleContext } from '../auth/development-role-context';
import { UniversitySessionContext } from '../auth/university-session-context';
import { RoleRoute } from './RouteGuard';
import {
  mobileNavigationForRole,
  navigationForRole,
  navigationOwner,
  routeDefinitions,
} from './route-config';

vi.mock('../config/runtime-config', async () => {
  const { capabilitiesFor } = await import('../config/app-mode');
  return { appMode: 'institutional', capabilities: capabilitiesFor('institutional') };
});

function Location() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

function visit(from: string) {
  const definition = routeDefinitions.find((item) => item.path === from.split('?')[0])!;
  render(
    <MemoryRouter initialEntries={[from]}>
      <DevelopmentRoleContext.Provider value={{ role: null, startDemo: vi.fn(), signOut: vi.fn() }}>
        <UniversitySessionContext.Provider
          value={{
            available: true,
            state: { status: 'checking' },
            refresh: vi.fn(),
            signOut: vi.fn(),
          }}
        >
          <Routes>
            <Route path={definition.path} element={<RoleRoute definition={definition} />} />
            <Route path="*" element={<p>Canonical page</p>} />
          </Routes>
          <Location />
        </UniversitySessionContext.Provider>
      </DevelopmentRoleContext.Provider>
    </MemoryRouter>,
  );
}

describe('duplicate routes', () => {
  it.each([
    ['/student/calendar', '/student/schedule'],
    ['/teacher/calendar', '/teacher/schedule'],
    ['/teacher/room-availability', '/teacher/find-room'],
    ['/admin/schedule-manager/create', '/admin/ai-scheduling'],
    ['/admin/schedule-manager', '/admin/calendar'],
    ['/admin/institutional-rules', '/admin/academic/rules'],
  ])('%s redirects to %s and keeps the query', async (from, to) => {
    visit(`${from}?period=p1&date=2026-09-01`);

    expect(await screen.findByText('Canonical page')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(`${to}?period=p1&date=2026-09-01`);
  });
});

describe('Teacher room navigation', () => {
  it('offers exactly one Rooms destination on desktop and phone', () => {
    const desktop = navigationForRole('teacher')
      .flatMap((group) => group.items)
      .filter((item) => item.kind === 'rooms');

    expect(desktop.map((item) => [item.path, item.navigationLabel, item.title])).toEqual([
      ['/teacher/find-room', 'Rooms', 'Rooms'],
    ]);
    expect(mobileNavigationForRole('teacher').filter((item) => item.kind === 'rooms')).toHaveLength(
      1,
    );
    expect(navigationOwner('/teacher/room-availability')).toBe('teacher.find-room');
  });
});
