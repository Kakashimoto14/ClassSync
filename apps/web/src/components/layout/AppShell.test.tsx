import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DevelopmentRoleContext } from '../../auth/development-role-context';
import {
  mobileNavigationForRole,
  navigationForRole,
  navigationOwner,
  routeDefinitions,
} from '../../routes/route-config';
import type { UserRole } from '../../types/ui';
import { AppShell } from './AppShell';

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

function renderShell(role: UserRole, path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <DevelopmentRoleContext.Provider value={{ role, startDemo: vi.fn(), signOut: vi.fn() }}>
        <Routes>
          <Route
            path="*"
            element={
              <AppShell>
                <h1>Workspace content</h1>
              </AppShell>
            }
          />
        </Routes>
      </DevelopmentRoleContext.Provider>
    </MemoryRouter>,
  );
}

describe('workspace navigation', () => {
  it('discloses preview options and closes them with Escape without changing role', () => {
    renderShell('student', '/student/dashboard');
    const summary = screen.getByText('Student demo');
    const details = summary.closest('details')!;
    fireEvent.click(summary);
    expect(details).toHaveAttribute('open');
    expect(within(details).getByRole('link', { name: 'Switch preview role' })).toHaveAttribute(
      'href',
      '/dev/role-preview',
    );
    fireEvent.keyDown(summary, { key: 'Escape' });
    expect(details).not.toHaveAttribute('open');
    expect(summary).toHaveFocus();
  });
  it('takes Teacher Rooms directly to the working resource directory', () => {
    const rooms = mobileNavigationForRole('teacher').find((route) => route.mobileLabel === 'Rooms');
    expect(rooms?.path).toBe('/teacher/find-room');
    expect(navigationOwner('/teacher/room-availability', true)).toBe('teacher.find-room');
    expect(navigationOwner('/teacher/rooms/detail', true)).toBe('teacher.find-room');
  });
  it('offers a selection-only quick-jump palette without record details', async () => {
    renderShell('administrator', '/admin/dashboard');
    expect(screen.queryByRole('textbox', { name: 'Search ClassSync' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Search pages' }));
    // The palette is a lazy chunk; its first load can be slow on a busy machine.
    const palette = within(await screen.findByRole('dialog', { name: 'Jump to a page' }, { timeout: 8000 }));
    expect(palette.getByRole('option', { name: /Room Directory/ })).toBeInTheDocument();
    expect(palette.queryByRole('option', { name: /Room Details/ })).not.toBeInTheDocument();
    expect(palette.queryByRole('option', { name: /Conflict Details/ })).not.toBeInTheDocument();
  });

  it('opens the palette with Ctrl+K or "/", never from inside a field, and restores focus on Escape', async () => {
    renderShell('administrator', '/admin/dashboard');
    const trigger = screen.getByRole('button', { name: 'Search pages' });
    trigger.focus();
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Jump to a page' });
    const input = within(dialog).getByRole('combobox', { name: 'Search pages' });
    await waitFor(() => expect(input).toHaveFocus());
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(within(dialog).getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    // A slash typed into a field is just text.
    const field = document.createElement('input');
    document.body.append(field);
    fireEvent.keyDown(field, { key: '/' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    field.remove();
    fireEvent.keyDown(document.body, { key: '/' });
    expect(await screen.findByRole('dialog', { name: 'Jump to a page' })).toBeInTheDocument();
  });

  it('collapses the sidebar to a 64px rail, remembers the choice and labels the toggle', () => {
    localStorage.removeItem('classsync.sidebar');
    const { container, unmount } = renderShell('administrator', '/admin/dashboard');
    const shell = container.querySelector('.app-shell')!;
    expect(shell).not.toHaveAttribute('data-rail');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(shell).toHaveAttribute('data-rail', 'true');
    expect(localStorage.getItem('classsync.sidebar')).toBe('rail');
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-pressed', 'true');
    // Labels stay in the accessibility tree while only the icon rail shows.
    expect(
      within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('link', { name: 'Dashboard' }),
    ).toHaveAttribute('data-tip', 'Dashboard');
    unmount();
    const again = renderShell('administrator', '/admin/dashboard');
    expect(again.container.querySelector('.app-shell')).toHaveAttribute('data-rail', 'true');
    localStorage.removeItem('classsync.sidebar');
  });
  it('focuses the destination and returns to its heading after navigation', () => {
    renderShell('student', '/student/dashboard');
    vi.mocked(window.scrollTo).mockClear();
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('link', {
        name: 'Rooms',
      }),
    );
    expect(screen.getByRole('main')).toHaveFocus();
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
  });
  it.each(['student', 'teacher', 'administrator'] as const)(
    'keeps every %s navigation and account link registered and role-owned',
    (role) => {
      const path = role === 'administrator' ? '/admin/dashboard' : '/' + role + '/dashboard';
      renderShell(role, path);
      const registered = routeDefinitions
        .filter((route) => route.role === role)
        .map((route) => route.path);
      for (const link of screen.getAllByRole('link', { hidden: true })) {
        const href = link.getAttribute('href');
        if (href === '/dev/role-preview') expect(link).toHaveTextContent('Switch preview role');
        else if (href !== '#main-content') expect(registered).toContain(href);
      }
      const navigation = screen.getByRole('navigation', { name: 'Primary navigation' });
      const links = [...navigation.querySelectorAll('a')].map((link) => link.getAttribute('href'));
      expect(new Set(links).size).toBe(links.length);
      for (const route of navigationForRole(role).flatMap((group) => group.items)) {
        if (route.plannedFeature) expect(links).not.toContain(route.path);
        else if (route.kind !== 'settings') expect(links).toContain(route.path);
      }
    },
  );

  it('preserves the four Student mobile destinations and closes the secondary drawer after navigation', () => {
    renderShell('student', '/student/dashboard');
    const bottom = screen.getByRole('navigation', { name: 'Mobile navigation' });
    expect(
      within(bottom)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Home', 'Schedule', 'Rooms', 'Alerts']);
    const trigger = screen.getByRole('button', { name: 'Open navigation menu' });
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const dialog = screen.getByRole('dialog', { name: 'Student menu' });
    // A capped slide-over (see app-shell.css), never a full-width sheet.
    expect(dialog.parentElement).toHaveClass('drawer-overlay');
    expect(dialog.querySelector('.mobile-drawer-nav')).not.toBeNull();
    fireEvent.click(within(dialog).getByRole('link', { name: 'Settings' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('keeps generation active and consolidates the calendar alias under Schedule', () => {
    expect(navigationOwner('/admin/schedule-manager/create')).toBe('administrator.ai-scheduling');
    expect(navigationOwner('/admin/schedule-manager/create', true)).toBe(
      'administrator.ai-scheduling',
    );
    expect(navigationOwner('/student/calendar')).toBe('student.schedule');
    expect(navigationOwner('/student/calendar', true)).toBe('student.schedule');
    renderShell('administrator', '/admin/schedule-manager/create');
    expect(
      within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('link', {
        name: 'Schedule Generation',
      }),
    ).toHaveAttribute('aria-current', 'location');
  });

  it('condenses academic data entry in the sidebar while keeping category destinations searchable', async () => {
    renderShell('administrator', '/admin/dashboard');
    const navigation = screen.getByRole('navigation', { name: 'Primary navigation' });
    expect(within(navigation).getByRole('link', { name: 'Academic Setup' })).toHaveAttribute(
      'href',
      '/admin/academic',
    );
    for (const label of ['Faculty', 'Subjects', 'Sections', 'Programs', 'Subject Offerings']) {
      expect(within(navigation).queryByRole('link', { name: label })).not.toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Search pages' }));
    fireEvent.change(await screen.findByRole('combobox', { name: 'Search pages' }), {
      target: { value: 'Faculty' },
    });
    expect(screen.getAllByRole('option').some((option) => /^Faculty/.test(option.textContent ?? ''))).toBe(true);
  });

  it('gives non-Administrator roles the same accessible destination search', async () => {
    renderShell('student', '/student/dashboard');
    fireEvent.click(screen.getByRole('button', { name: 'Search pages' }));
    fireEvent.change(await screen.findByRole('combobox', { name: 'Search pages' }), {
      target: { value: 'Profile' },
    });
    expect(screen.getByRole('option', { name: /Profile/ })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('resolves every navigation owner within the route role', () => {
    for (const route of routeDefinitions) {
      const owner = navigationOwner(route.path);
      if (owner) expect(routeDefinitions.find((item) => item.id === owner)?.role).toBe(route.role);
      const mobile = navigationOwner(route.path, true);
      if (mobile)
        expect(mobileNavigationForRole(route.role).some((item) => item.id === mobile)).toBe(true);
    }
  });
});
