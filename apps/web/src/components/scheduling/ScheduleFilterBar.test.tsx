import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CalendarOccurrence } from '../../lib/calendar-model';
import {
  buildFilterCatalog,
  EMPTY_SCHEDULE_FILTERS,
  filterSessions,
  normalizePublishedSessions,
  type ScheduleFilterState,
} from '../../lib/schedule-filter-model';
import { ScheduleFilterBar, ScheduleFilterEmptyState } from './ScheduleFilterBar';

const makeOcc = (
  id: string,
  date: string,
  start: string,
  end: string,
  code: string,
  section: string,
  room: string,
  roomType: string,
  teacher: string,
): CalendarOccurrence => ({
  id,
  assignment_id: `a-${id}`,
  offering_id: `o-${id}`,
  date,
  starts_at: `${date}T${start}:00+08:00`,
  ends_at: `${date}T${end}:00+08:00`,
  changed: false,
  subject: { id: code, code, name: `${code} Subject` },
  section: { id: section, name: section, program_id: 'bsit', program_acronym: 'BSIT' },
  teacher: { id: teacher, name: teacher },
  room: { id: room, name: room, building: 'PRRC', floor: '3rd', room_type: roomType },
});

const sessions = normalizePublishedSessions([
  makeOcc('1', '2026-11-30', '07:00', '10:00', 'ITOPSYS', 'BSIT 3A', 'PRRC 302', 'computer_lab', 'Noel Villanueva'),
  makeOcc('2', '2026-11-30', '13:00', '16:00', 'ITNETW2', 'BSIT 3B', 'PRRC 304', 'lecture_classroom', 'Liza Mendoza'),
  makeOcc('3', '2026-12-02', '08:00', '11:00', 'ITDBSYS', 'BSIT 3A', 'PRRC 302', 'computer_lab', 'Noel Villanueva'),
]);

function Harness({ initial = EMPTY_SCHEDULE_FILTERS }: { initial?: ScheduleFilterState }) {
  const [state, setState] = useState<ScheduleFilterState>(initial);
  const catalog = buildFilterCatalog(sessions);
  const filtered = filterSessions(sessions, state);
  return (
    <div>
      <ScheduleFilterBar
        sessions={sessions}
        catalog={catalog}
        value={state}
        onChange={setState}
        totalCount={sessions.length}
        filteredCount={filtered.length}
      />
      <p data-testid="result-count">{filtered.length}</p>
      {filtered.length === 0 && (
        <ScheduleFilterEmptyState
          value={state}
          catalog={catalog}
          totalCount={sessions.length}
          onChange={setState}
        />
      )}
    </div>
  );
}

describe('ScheduleFilterBar', () => {
  it('shows grouped suggestions with live counts for ambiguous input without auto-guessing on Enter', () => {
    render(<Harness />);
    const input = screen.getByRole('combobox', { name: /search classes/i });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '3' } });

    const listbox = screen.getByRole('listbox', { name: 'Filter suggestions' });
    expect(within(listbox).getByRole('group', { name: 'Rooms' })).toBeInTheDocument();
    expect(within(listbox).getByRole('group', { name: 'Sections' })).toBeInTheDocument();
    expect(within(listbox).getByRole('group', { name: 'Time' })).toBeInTheDocument();

    // Ambiguous Enter must NOT silently apply a chip; it highlights the first option for explicit choice.
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByTestId('result-count')).toHaveTextContent('3');
    expect(screen.queryByRole('button', { name: /remove filter/i })).toBeNull();

    // Now pressing Enter on the highlighted option (PRRC 302 · 2 classes) applies it.
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('button', { name: 'Remove filter Room: PRRC 302' })).toBeInTheDocument();
    expect(screen.getByTestId('result-count')).toHaveTextContent('2');
  });

  it('syncs Filters popover selections bidirectionally with active chips and Clear all', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /filters/i }));

    const dialog = screen.getByRole('dialog', { name: 'Schedule filters' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Monday' }));
    fireEvent.change(within(dialog).getByLabelText('From hour'), { target: { value: '480' } }); // 8:00 AM
    fireEvent.change(within(dialog).getByLabelText('To hour'), { target: { value: '600' } }); // 10:00 AM

    // 7:00–10:00 AM lab on Monday overlaps 8:00 AM–10:00 AM -> 1 match.
    expect(screen.getByTestId('result-count')).toHaveTextContent('1');
    expect(screen.getByRole('button', { name: 'Remove filter Day: Monday' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Remove filter Time: 8:00 AM–10:00 AM' }),
    ).toBeInTheDocument();

    // Removing the Time chip updates the popover state too.
    fireEvent.click(screen.getByRole('button', { name: 'Remove filter Time: 8:00 AM–10:00 AM' }));
    expect(screen.getByTestId('result-count')).toHaveTextContent('2');

    // Close popover, then Clear all from the active chips bar restores everything.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByTestId('result-count')).toHaveTextContent('3');
  });

  it('renders zero-results empty state with per-chip removal and Clear all recovery', () => {
    render(
      <Harness
        initial={{
          ...EMPTY_SCHEDULE_FILTERS,
          rooms: ['PRRC 304'],
          days: [2], // Wednesday has no PRRC 304 class
        }}
      />,
    );
    expect(screen.getByTestId('result-count')).toHaveTextContent('0');
    const empty = screen.getByRole('status', { name: 'No matching classes' });
    expect(empty).toHaveTextContent('No classes match these filters');
    fireEvent.click(within(empty).getByRole('button', { name: 'Remove filter Day: Wednesday' }));
    expect(screen.getByTestId('result-count')).toHaveTextContent('1');
  });
});
