import { useState, type ReactNode } from 'react';
import { floorLabel, roomTypeLabel } from '../lib/room-labels';
import { provisionalCdmRooms } from '../data/cdm-room-inventory';
import { Link } from 'react-router-dom';
import { CalendarClock, DoorOpen, Search } from 'lucide-react';
import type { PublishedRoom } from '../lib/use-published-room-directory';
import type { CalendarOccurrence } from '../lib/calendar-model';
import { calendarDateLabel } from '../lib/calendar-model';
import { timeRange } from '../lib/student-presentation';
import { Button } from '../components/ui/Button';
import { SlideOverDrawer } from '../components/workspace/SlideOverDrawer';
import { WorkspaceSelect } from '../components/workspace/WorkspaceSelect';
import { FilterChips, FilterDisclosure } from '../components/workspace/FilterChips';
import { EmptyPanel } from '../components/workspace/Panels';
import { MetricStrip } from '../components/workspace/MetricStrip';

const ALL = '';

/**
 * Administrator room directory: a scannable table with what each room holds and how busy it is
 * this week, and a drawer for the details, so the list and its filters never lose their place.
 */
export function AdminRoomsDirectory({
  rooms,
  records,
  period,
  periodOptions,
  onPeriod,
  building,
  query,
  onFilter,
  roomPath,
  extraBuildings = [],
  children,
}: {
  rooms: PublishedRoom[];
  records: CalendarOccurrence[];
  period: string;
  periodOptions: Array<{ value: string; label: string }>;
  onPeriod: (value: string) => void;
  building: string;
  query: string;
  onFilter: (key: 'building' | 'q', value: string) => void;
  roomPath: (id: string) => string;
  /** Buildings known only from the time checker's results. */
  extraBuildings?: string[];
  /** The "check a time" tool, shown above the directory. */
  children?: ReactNode;
}) {
  const [openId, setOpenId] = useState('');
  const buildings = [...new Set([...rooms.map((room) => room.building), ...extraBuildings, building].filter(Boolean))].sort();
  const classesIn = (id: string) => records.filter((item) => item.room.id === id);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rooms.filter(
    (room) =>
      (!building || room.building === building) &&
      words.every((word) => `${room.name} ${room.building} ${room.room_type ?? ''} ${roomTypeLabel(room.room_type, '')}`.toLowerCase().includes(word)),
  );
  const opened = rooms.find((room) => room.id === openId);
  const filters = [
    ...(building ? [{ key: 'b', label: 'Building', value: building, onClear: () => onFilter('building', ALL) }] : []),
    ...(query.trim() ? [{ key: 'q', label: 'Search', value: query.trim(), onClear: () => onFilter('q', ALL) }] : []),
  ];
  const clearAll = () => {
    onFilter('building', ALL);
    onFilter('q', ALL);
  };
  const withCapacity = rooms.filter((room) => room.capacity).length;
  const inventoryRooms = provisionalCdmRooms.filter((room) => room.schedulable).length;

  return (
    <>
      <MetricStrip
        label="Room directory summary"
        items={[
          {
            label: 'Rooms in this term',
            value: rooms.length,
            // The Buildings page counts the whole inventory; a term lists the rooms it publishes.
            hint:
              rooms.length === inventoryRooms
                ? `${buildings.length} buildings`
                : `${buildings.length} buildings · ${inventoryRooms} schedulable in the CdM inventory`,
          },
          {
            label: 'In use this week',
            value: new Set(records.map((item) => item.room.id)).size,
            hint: 'Rooms with a published class',
          },
          {
            label: 'Capacity on file',
            value: `${withCapacity}/${rooms.length}`,
            hint: 'Rooms with a verified seat count',
            attention: withCapacity < rooms.length,
          },
        ]}
      />
      {children && (
        <details className="ws-card ws-disclosure">
          <summary>
            <CalendarClock size={16} aria-hidden="true" />
            Check room availability for a time slot
          </summary>
          {children}
        </details>
      )}
      <section className="ws-card ws-card--flush" aria-label="Room directory">
        <div className="ws-toolbar" style={{ padding: '16px 20px 8px' }}>
          <label className="ws-search">
            <Search size={16} aria-hidden="true" />
            <span className="visually-hidden">Search rooms</span>
            <input
              type="search"
              placeholder="Search rooms or buildings"
              value={query}
              onChange={(event) => onFilter('q', event.target.value)}
            />
          </label>
          <FilterDisclosure label="Room filters" count={building ? 1 : 0} onClear={() => onFilter('building', ALL)}>
            <WorkspaceSelect
              label="Academic period"
              value={period}
              options={periodOptions}
              placeholder="No published term"
              onChange={onPeriod}
            />
            <WorkspaceSelect
              label="Building"
              value={building}
              options={[{ value: ALL, label: 'All buildings' }, ...buildings.map((name) => ({ value: name, label: name }))]}
              onChange={(value) => onFilter('building', value)}
            />
          </FilterDisclosure>
        </div>
        <div style={{ padding: '0 20px 12px' }}>
          <FilterChips filters={filters} onClearAll={clearAll} count={`${shown.length} of ${rooms.length} rooms`} />
        </div>
        {shown.length === 0 ? (
          <EmptyPanel
            icon={DoorOpen}
            title="No matching rooms"
            actions={
              filters.length ? (
                <Button variant="secondary" onClick={clearAll}>
                  Clear all filters
                </Button>
              ) : undefined
            }
          >
            {rooms.length
              ? 'Your filters hide every room in this term.'
              : 'No rooms are published for this term yet. Publish a timetable to list its rooms.'}
          </EmptyPanel>
        ) : (
          <div className="ws-table-wrap">
            <table className="ws-table" aria-label="Rooms">
              <thead>
                <tr>
                  <th scope="col">Room</th>
                  <th scope="col">Building</th>
                  <th scope="col">Type</th>
                  <th scope="col" data-numeric>
                    Seats
                  </th>
                  <th scope="col" data-numeric>
                    Classes this week
                  </th>
                  <th scope="col">
                    <span className="visually-hidden">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((room) => (
                  <tr key={room.id}>
                    <td data-label="Room">
                      <strong className="ws-code">{room.name}</strong>
                    </td>
                    <td data-label="Building">
                      <div className="ws-cell-title">
                        <span>{room.building || 'Not recorded'}</span>
                        {room.floor && <small>{floorLabel(room.floor)}</small>}
                      </div>
                    </td>
                    <td data-label="Type">{roomTypeLabel(room.room_type)}</td>
                    <td data-label="Seats" data-numeric className="ws-code">
                      {room.capacity ?? '—'}
                    </td>
                    <td data-label="Classes this week" data-numeric className="ws-code">
                      {classesIn(room.id).length}
                    </td>
                    <td data-label="">
                      <Button
                        variant="secondary"
                        className="ws-row-action"
                        aria-label={`Details for ${room.name}`}
                        onClick={() => setOpenId(room.id)}
                      >
                        Details
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {opened && (
        <SlideOverDrawer
          title={opened.name}
          eyebrow={opened.building || 'Room'}
          onClose={() => setOpenId('')}
          cancelLabel="Close"
          primary={
            <Link className="button" to={roomPath(opened.id)}>
              Open room page
            </Link>
          }
        >
          <dl className="ws-facts">
            <div>
              <dt>Location</dt>
              <dd>
                {opened.building || 'Building unavailable'}
                {opened.floor ? ` · ${floorLabel(opened.floor)}` : ''}
                {opened.location ? ` · ${opened.location}` : ''}
              </dd>
            </div>
            <div>
              <dt>Room type</dt>
              <dd>{roomTypeLabel(opened.room_type, 'Room type not verified')}</dd>
            </div>
            <div>
              <dt>Seats</dt>
              <dd className="ws-code">{opened.capacity ?? 'Capacity not verified'}</dd>
            </div>
            <div>
              <dt>Equipment</dt>
              <dd>{opened.equipment.length ? opened.equipment.join(', ') : 'Equipment not verified'}</dd>
            </div>
          </dl>
          <p className="ws-section-title">Published classes here</p>
          {classesIn(opened.id).length ? (
            <ul className="ws-involved">
              {classesIn(opened.id).map((item) => (
                <li key={item.id}>
                  <div className="ws-cell-title">
                    <strong>
                      {item.subject.name} · {item.section.name}
                    </strong>
                    <small className="ws-code">
                      {calendarDateLabel(item.date)} · {timeRange(item.starts_at, item.ends_at)}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ws-card__hint">No published class uses this room in the selected dates.</p>
          )}
        </SlideOverDrawer>
      )}
    </>
  );
}
