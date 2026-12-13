import { describe, expect, it } from 'vitest';
import {
  clockValue24,
  formatClock24As12h,
  formatCompactTimeRange12h,
  formatTime12h,
  formatTimeRange12h,
  isoTime12h,
} from './time-format';
import { nextRevisionTitle } from './scheduling-labels';

describe('12-hour time formatting', () => {
  it('formats minutes after midnight', () => {
    expect(formatTime12h(0)).toBe('12:00 AM');
    expect(formatTime12h(420)).toBe('7:00 AM');
    expect(formatTime12h(570)).toBe('9:30 AM');
    expect(formatTime12h(720)).toBe('12:00 PM');
    expect(formatTime12h(13 * 60)).toBe('1:00 PM');
    expect(formatTime12h(1260)).toBe('9:00 PM');
  });
  it('formats ranges with an en dash', () => {
    expect(formatTimeRange12h(450, 540)).toBe('7:30 AM–9:00 AM');
    expect(formatTimeRange12h(780, 870)).toBe('1:00 PM–2:30 PM');
  });
  it('formats compact ranges by omitting repeated meridiem', () => {
    expect(formatCompactTimeRange12h(420, 600)).toBe('7:00–10:00 AM');
    expect(formatCompactTimeRange12h(660, 840)).toBe('11:00 AM–2:00 PM');
    expect(formatCompactTimeRange12h(780, 960)).toBe('1:00–4:00 PM');
  });
  it('converts clock text and ISO strings, leaving other text alone', () => {
    expect(formatClock24As12h('07:30')).toBe('7:30 AM');
    expect(formatClock24As12h('18:00:00')).toBe('6:00 PM');
    expect(formatClock24As12h('soon')).toBe('soon');
    expect(isoTime12h('2026-03-02T13:05:00')).toBe('1:05 PM');
  });
  it('keeps a 24-hour machine value only for inputs', () => {
    expect(clockValue24(450)).toBe('07:30');
  });
});

describe('draft revision names', () => {
  it('numbers revisions instead of stacking suffixes', () => {
    expect(nextRevisionTitle('AY 2026 — Draft')).toBe('AY 2026 — Draft · v2');
    expect(nextRevisionTitle('AY 2026 — Draft · v2')).toBe('AY 2026 — Draft · v3');
    // Two old "revised" suffixes mean this is already the third version.
    expect(nextRevisionTitle('AY 2026 — Draft · revised · revised')).toBe('AY 2026 — Draft · v4');
  });
});
