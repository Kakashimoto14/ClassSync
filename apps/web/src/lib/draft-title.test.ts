import { expect, it } from 'vitest';
import { displayDraftTitle } from './draft-title';

it('keeps one trailing version mark', () => {
  expect(displayDraftTitle('Plan · v2 · v3 · v4')).toBe('Plan · v4');
  expect(displayDraftTitle('Plan · revised · revised')).toBe('Plan · v3');
  expect(displayDraftTitle('Plan · v4')).toBe('Plan · v4');
});

it('never shows a record identifier', () => {
  expect(
    displayDraftTitle('3f2c9a4e-5b1d-4c7e-9a10-0123456789ab — review draft · v2'),
  ).toBe('review draft · v2');
  expect(displayDraftTitle('3f2c9a4e-5b1d-4c7e-9a10-0123456789ab')).toBe('Saved draft');
});

it('leaves an ordinary title alone', () => {
  expect(displayDraftTitle('AY 2026-2027 1st Semester draft')).toBe('AY 2026-2027 1st Semester draft');
  expect(displayDraftTitle('')).toBe('Saved draft');
  expect(displayDraftTitle(undefined, 'Untitled')).toBe('Untitled');
});
