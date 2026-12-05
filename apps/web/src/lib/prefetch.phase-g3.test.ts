/** Pass G3: one shared periods read, and sibling tabs warmed on intent or idle. */
import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listAcademicPeriods } from './academic-api';
import { listSchedulingDrafts } from './scheduling-api';
import { fetchPeriods, periodsKey } from './admin-queries';
import { markAcademicWrite, membershipKey, periodsStaleTime, PERIODS_STALE_MS } from './app-query';
import { prefetchTabs } from './prefetch-tabs';
import { warmTabs } from './prefetch';

vi.mock('./academic-api', () => ({
  listAcademicPeriods: vi.fn(),
  loadCurriculumCatalog: vi.fn(),
}));
vi.mock('./scheduling-api', () => ({
  schedulingSandboxEnabled: false,
  listSchedulingDrafts: vi.fn(),
}));
// Page chunks are not under test; only the reads behind them are.
vi.mock('../pages/AcademicManagementPage', () => ({}));
vi.mock('../pages/AcademicGenerationPage', () => ({}));
vi.mock('../pages/ConflictCenterPage', () => ({}));
vi.mock('../pages/ConnectedUpdatesPage', () => ({}));

const member = {
  uid: 'admin-1',
  tenant_id: 'tenant',
  role: 'administrator' as const,
  membership_revision: 1,
};
const authority = membershipKey(member);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listAcademicPeriods).mockResolvedValue({
    periods: [
      { id: 'a', title: 'Current' },
      { id: 'b', title: 'Old', archived_at: '2026-01-01' },
    ],
  } as never);
  vi.mocked(listSchedulingDrafts).mockResolvedValue({ drafts: [] } as never);
});

describe('shared periods read', () => {
  it('serves every caller from one request, narrowing archived periods per screen', async () => {
    const client = new QueryClient();
    const [all, selectable] = await Promise.all([
      fetchPeriods(client, authority, true),
      fetchPeriods(client, authority),
    ]);
    await fetchPeriods(client, authority);

    expect(listAcademicPeriods).toHaveBeenCalledOnce();
    expect(all.periods.map((p) => p.id)).toEqual(['a', 'b']);
    expect(selectable.periods.map((p) => p.id)).toEqual(['a']);
    expect(PERIODS_STALE_MS).toBeGreaterThanOrEqual(5 * 60_000);
  });

  it('reads again after a change from this browser, or when a linked period is missing', async () => {
    const client = new QueryClient();
    await fetchPeriods(client, authority);
    markAcademicWrite();
    expect(periodsStaleTime({ state: { dataUpdatedAt: 1 } })).toBe(0);
    await new Promise((done) => setTimeout(done, 5));
    await fetchPeriods(client, authority);
    expect(listAcademicPeriods).toHaveBeenCalledTimes(2);

    await fetchPeriods(client, authority, false, 'created-elsewhere');
    expect(listAcademicPeriods).toHaveBeenCalledTimes(3);
  });
});

describe('tab prefetching', () => {
  it('warms the Administrator sibling tabs once into the shared cache', async () => {
    // The previous test ends with a write from this browser; a read finished in that same
    // millisecond counts as stale, so let the clock move past it first.
    await new Promise((done) => setTimeout(done, 5));
    const client = new QueryClient();
    await prefetchTabs(client, member, '/admin/dashboard');
    await prefetchTabs(client, member, '/admin/academic?period=a');

    expect(listAcademicPeriods).toHaveBeenCalledOnce();
    expect(client.getQueryData(periodsKey(authority))).toBeDefined();
    await prefetchTabs(client, member, '/admin/conflicts');
    expect(listSchedulingDrafts).toHaveBeenCalledWith(0, 'academic');
    expect(client.getQueryData(['admin', authority, 'drafts'])).toEqual({ drafts: [] });
  });

  it('stays silent when a warm-up read fails', async () => {
    vi.mocked(listSchedulingDrafts).mockRejectedValue(new Error('offline'));
    await expect(
      prefetchTabs(new QueryClient(), member, '/admin/conflicts'),
    ).resolves.toBeUndefined();
  });

  it('acts on the link under the pointer, once, and on idle only at Home', async () => {
    const client = new QueryClient();
    const link = document.createElement('a');
    link.setAttribute('href', '/admin/conflicts');
    const icon = link.appendChild(document.createElement('span'));

    warmTabs(client, member, { target: document.createElement('div') });
    warmTabs(client, member);
    await new Promise((done) => setTimeout(done, 20));
    expect(listSchedulingDrafts).not.toHaveBeenCalled();

    warmTabs(client, member, { target: icon });
    warmTabs(client, member, { target: link });
    await vi.waitFor(() => expect(listSchedulingDrafts).toHaveBeenCalledOnce());
  });
});
