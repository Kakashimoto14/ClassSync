import { expect, it } from 'vitest';
import { viewState } from './view-state';

const base = { failed: false, settled: true, empty: false };

it.each([
  [{ settled: false, empty: true }, 'loading_initial'],
  [{ settled: false, empty: true, slow: true }, 'waking'],
  [{ settled: false, failed: true, slow: true }, 'error'],
  [{ empty: true }, 'empty_confirmed'],
  [{ empty: true, fetching: true }, 'empty_confirmed'],
  [{ fetching: true }, 'refreshing'],
  [{}, 'ready'],
])('maps %o to %s', (flags, expected) => {
  expect(viewState({ ...base, ...flags })).toBe(expected);
});
