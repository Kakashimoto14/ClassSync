/** Pass G3: the shell passes hover, focus and touch intent to the lazy prefetch doorway. */
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { AppShell } from './AppShell';
import { warmTabs } from '../../lib/prefetch';

vi.mock('../../lib/prefetch', () => ({ warmTabs: vi.fn() }));
vi.mock('../../config/runtime-config', () => ({
  capabilities: { previewRoles: false, description: '' },
}));
vi.mock('../../auth/useDevelopmentRole', () => ({
  useDevelopmentRole: () => ({ role: null, signOut: vi.fn() }),
}));
vi.mock('../../auth/university-session-context', () => ({
  useUniversitySession: () => ({
    state: { status: 'authorized', membership: { uid: 'u', role: 'student' } },
    signOut: vi.fn(),
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});

it.each([
  ['hover', (node: Element) => fireEvent.mouseOver(node)],
  ['focus', (node: Element) => fireEvent.focus(node)],
  ['touch', (node: Element) => fireEvent.touchStart(node)],
])('warms a primary navigation destination on %s', async (_name, act) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/student/schedule']}>
        <AppShell>
          <h1>Content</h1>
        </AppShell>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const mobile = screen.getByRole('navigation', { name: 'Mobile navigation' });
  const link = mobile.querySelector('a[href="/student/rooms"]')!;
  // Let the focus move made on mount load the doorway first.
  await vi.waitFor(() => expect(warmTabs).toHaveBeenCalled());
  vi.mocked(warmTabs).mockClear();
  act(link);

  // The shell also reports its own focus moves; the doorway ignores anything that is not a link.
  const target = (call: unknown[]) => (call[2] as { target?: Element } | undefined)?.target;
  await vi.waitFor(() =>
    expect(vi.mocked(warmTabs).mock.calls.map(target)).toContain(link),
  );
  expect(vi.mocked(warmTabs).mock.calls[0][1].role).toBe('student');
});
