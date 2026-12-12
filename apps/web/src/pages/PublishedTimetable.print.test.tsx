import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { CalendarOccurrence } from '../lib/calendar-model';
import { PublishedTimetable } from './PublishedTimetable';

const occurrence = (
  id: string,
  date: string,
  start: string,
  end: string,
  code: string,
  section: string,
  room: string,
  teacher: string,
): CalendarOccurrence => ({
  id,
  assignment_id: `a-${id}`,
  offering_id: `o-${id}`,
  date,
  starts_at: `${date}T${start}:00+08:00`,
  ends_at: `${date}T${end}:00+08:00`,
  changed: false,
  subject: { id: code, code, name: `${code} subject` },
  section: { id: section, name: section },
  teacher: { id: teacher, name: teacher },
  room: { id: room, name: room, building: 'New Building', floor: null },
});

// Week of Mon 30 Nov 2026, plus one class in the next week that must not print.
const records = [
  occurrence('3', '2026-12-02', '07:00', '10:00', 'ITOPSYS', 'BSIT 3A', 'PRRC 302', 'Noel Villanueva'),
  occurrence('1', '2026-11-30', '10:30', '13:30', 'ITNETW2', 'BSIT 3B', 'PRRC 304', 'Liza Mendoza'),
  occurrence('2', '2026-11-30', '07:00', '09:00', 'PE1', 'BSBA-HRM 1A', 'Gym', 'Benjamin Soria'),
  occurrence('4', '2026-12-07', '07:00', '10:00', 'NEXTWK', 'BSIT 1A', 'PRRC 101', 'Next Week'),
];

function renderTimetable(props: Partial<Parameters<typeof PublishedTimetable>[0]> = {}) {
  return render(
    <MemoryRouter>
      <PublishedTimetable
        records={records}
        date="2026-12-02"
        onDate={vi.fn()}
        scope={{
          institute: 'all',
          onInstitute: vi.fn(),
          program: 'bsit',
          programIds: ['bsit'],
          onProgram: vi.fn(),
        }}
        printHeading={{ title: 'Published timetable', meta: 'AY 2026–2027 · 1st Semester · Rev 1' }}
        exportable
        loading={false}
        onSelect={vi.fn()}
        {...props}
      />
    </MemoryRouter>,
  );
}

describe('Administrator published timetable print view', () => {
  it('lists the selected week one class per row in day and time order', () => {
    renderTimetable();
    const print = screen.getByTestId('published-print');
    expect(print).toHaveAttribute('aria-hidden', 'true');
    expect(print).toHaveTextContent('Published timetable');
    expect(print).toHaveTextContent('AY 2026–2027 · 1st Semester · Rev 1');
    expect(print).toHaveTextContent('Week of Nov 30 – Dec 6');
    expect(print).toHaveTextContent('Program BSIT');
    const headers = within(print)
      .getAllByRole('columnheader', { hidden: true })
      .map((cell) => cell.textContent);
    expect(headers).toEqual(['Day', 'Time', 'Subject', 'Section', 'Room', 'Instructor']);
    const rows = within(print).getAllByRole('row', { hidden: true }).slice(1);
    expect(rows.map((row) => row.querySelector('td:nth-child(3) strong')?.textContent)).toEqual([
      'PE1',
      'ITNETW2',
      'ITOPSYS',
    ]);
    const cells = [...rows[0].querySelectorAll('td')].map((cell) => cell.textContent);
    expect(cells).toEqual(['Mon, Nov 30', '7:00–9:00 AM', 'PE1 PE1 subject', 'BSBA-HRM 1A', 'Gym', 'Benjamin Soria']);
    expect(print).not.toHaveTextContent('NEXTWK');
  });

  it('says so when the week has no classes', () => {
    renderTimetable({ date: '2026-12-21' });
    const print = screen.getByTestId('published-print');
    expect(print.querySelector('table')).toBeNull();
    expect(print).toHaveTextContent('No classes in this week.');
  });

  it('syncs tokenized search and Filters popover with Week grid, Agenda list, and print table', () => {
    renderTimetable({ scope: undefined });
    const search = screen.getByRole('combobox', { name: /search classes/i });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: '8am' } });
    fireEvent.click(screen.getByRole('option', { name: /8:00 AM/i }));

    // Both 7:00–10:00 AM (ITOPSYS) and 7:00–9:00 AM (PE1) overlap 8:00 AM; 10:30–1:30 PM (ITNETW2) does not.
    const print = screen.getByTestId('published-print');
    expect(print).toHaveTextContent('Time 8:00 AM');
    const rows = within(print).getAllByRole('row', { hidden: true }).slice(1);
    expect(rows.map((row) => row.querySelector('td:nth-child(3) strong')?.textContent)).toEqual([
      'PE1',
      'ITOPSYS',
    ]);

    // Narrow further by Room PRRC 302 -> only ITOPSYS remains in both grid and print table.
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'PRRC 302' } });
    fireEvent.click(screen.getByRole('option', { name: /PRRC 302/i }));
    const narrowedRows = within(print).getAllByRole('row', { hidden: true }).slice(1);
    expect(narrowedRows.map((row) => row.querySelector('td:nth-child(3) strong')?.textContent)).toEqual([
      'ITOPSYS',
    ]);
    expect(print).toHaveTextContent('Room PRRC 302 · Time 8:00 AM');

    // Switch to Agenda list -> filter persists identically.
    fireEvent.click(screen.getByRole('button', { name: 'Agenda list' }));
    const agendaDay = screen.getByRole('region', { name: 'Wed, Dec 2 timetable' });
    expect(within(agendaDay).getByText('ITOPSYS subject')).toBeInTheDocument();
    expect(within(agendaDay).queryByText('PE1 subject')).not.toBeInTheDocument();

    // Add a non-matching day via Filters popover -> clean zero-results state with chip recovery.
    fireEvent.click(screen.getByRole('button', { name: /filters/i }));
    const dialog = screen.getByRole('dialog', { name: 'Schedule filters' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Monday' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('status', { name: 'No matching classes' })).toBeInTheDocument();
    expect(print).toHaveTextContent('No classes match these filters.');
  });

  it('is not rendered for Teachers, who print their own load', () => {
    renderTimetable({ role: 'teacher', scope: undefined, printHeading: undefined });
    expect(screen.queryByTestId('published-print')).toBeNull();
    expect(screen.queryByRole('combobox', { name: /search classes/i })).toBeNull();
  });

  it('prints only the table, without clipping, and repeats the header row', () => {
    const css = readFileSync(resolve(__dirname, 'published-print.css'), 'utf8').replace(/\r/g, '');
    expect(css).toMatch(/^\.published-print \{\n {2}display: none;/m);
    expect(css).toContain(
      '.app-shell .structured-calendar:has(> .published-print) > :not(.published-print) {\n    display: none !important;',
    );
    expect(css).toContain('    overflow: visible !important;');
    expect(css).toContain('    max-height: none !important;');
    expect(css).toContain('.published-print thead {\n    display: table-header-group;');
    expect(css).toContain('.published-print tr {\n    break-inside: avoid;');
    // Every print rule is scoped so it never reaches another page that keeps this stylesheet loaded.
    const printBlock = css.slice(css.indexOf('@media print')).replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = (printBlock.match(/^ {2}[^\s}][^{]*\{/gm) ?? []).flatMap((group) =>
      group.replace('{', '').split(','),
    );
    expect(selectors.length).toBeGreaterThan(10);
    for (const selector of selectors) {
      expect(selector).toMatch(/published-print/);
    }
  });
});
