export type ViewState =
  'loading_initial' | 'waking' | 'ready' | 'refreshing' | 'empty_confirmed' | 'error';

/** Empty can only be reported after every read it depends on has settled. */
export function viewState({
  failed,
  settled,
  empty,
  fetching = false,
  slow = false,
}: {
  failed: boolean;
  settled: boolean;
  empty: boolean;
  fetching?: boolean;
  slow?: boolean;
}): ViewState {
  if (failed) return 'error';
  if (!settled) return slow ? 'waking' : 'loading_initial';
  if (empty) return 'empty_confirmed';
  return fetching ? 'refreshing' : 'ready';
}
