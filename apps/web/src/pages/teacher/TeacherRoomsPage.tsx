import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CalendarClock,
  CircleDot,
  Clock,
  DoorOpen,
  Monitor,
  PlugZap,
  Presentation,
  Projector,
  Search,
  Snowflake,
  Users,
  Wifi,
  type LucideIcon,
} from 'lucide-react';
import { ClassSyncSkeleton } from '../../components/loading/ClassSyncLoading';
import { WakingNotice } from '../../components/loading/WakingNotice';
import { FailureBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { EmptyStateCard } from '../../components/ui/EmptyStateCard';
import { calendarDateLabel, manilaToday } from '../../lib/calendar-model';
import { slotTimes as times, useRoomSlot, type Occupancy, type SlotPreset } from '../../lib/use-published-room-directory';
import { FilterDisclosure } from '../../components/workspace/FilterChips';
import { floorLabel, roomTypeLabel } from '../../lib/room-labels';
import { useSlow } from '../../lib/app-query';
import { formatTime12h } from '../../lib/time-format';
import { usePublishedRoomDirectory, type PublishedRoom } from '../../lib/use-published-room-directory';
import { useScheduleWorkspace } from '../../lib/use-schedule-workspace';
import { PeriodSelect, RefreshButton, TeacherHeader } from './parts';

const statusLabel: Record<Occupancy, string> = { free: 'Available', occupied: 'Occupied', restricted: 'Restricted' };
const typeChips = [
  { value: '', label: 'All' },
  { value: 'lecture_classroom', label: 'Lecture' },
  { value: 'computer_lab', label: 'Computer Lab' },
  { value: 'science_lab', label: 'Science Lab' },
  { value: 'athletic_space', label: 'Athletic' },
] as const;

function equipmentIcon(name: string): LucideIcon {
  const text = name.toLowerCase();
  if (/projector|display|screen|tv/.test(text)) return Projector;
  if (/air|a\/c|aircon|cool/.test(text)) return Snowflake;
  if (/wi-?fi|internet|network/.test(text)) return Wifi;
  if (/computer|pc|workstation|laptop/.test(text)) return Monitor;
  if (/board|presentation|whiteboard/.test(text)) return Presentation;
  if (/power|outlet|electric/.test(text)) return PlugZap;
  return CircleDot;
}

export function TeacherRoomsPage() {
  const w = useScheduleWorkspace('teacher', false);
  const [params, setParams] = useSearchParams();
  const ready = !w.loading && !w.error && !!w.data && w.data.status !== 'not-published';
  const directory = usePublishedRoomDirectory('teacher', w.context.period, ready ? w.data?.version : null);
  const waking = useSlow(w.loading || directory.loading);
  const period = w.context.period;

  const [day, setDay] = useState(manilaToday);
  const [start, setStart] = useState(480);
  const [end, setEnd] = useState(570);
  const [custom, setCustom] = useState(false);
  const [type, setType] = useState('');
  const slot = useRoomSlot('teacher', period, ready);
  const { result, busy, hint, error, free, used } = slot;

  const building = params.get('building') ?? '';
  const query = params.get('q') ?? '';
  const freeOnly = params.get('free') === '1';
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  function preset(kind: SlotPreset) {
    const picked = slot.preset(kind);
    if (!picked) return;
    setDay(picked.date);
    setStart(picked.start);
    setEnd(picked.end);
  }
  const check = () => void slot.check({ date: day, start, end });

  const occupancy = new Map(result?.rooms.map((room) => [room.id, room.occupancy]));
  const buildings = [...new Set(directory.rooms.map((room) => room.building).filter(Boolean))].sort();
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = directory.rooms.filter(
    (room) =>
      (!type || room.room_type === type) &&
      (!building || room.building === building) &&
      (!freeOnly || occupancy.get(room.id) === 'free') &&
      words.every((word) => `${room.name} ${room.building} ${roomTypeLabel(room.room_type, '')}`.toLowerCase().includes(word)),
  );
  const slotRooms = result?.rooms ?? [];
  const activeFilters = (building ? 1 : 0) + (freeOnly ? 1 : 0);
  const slotText = result ? `${calendarDateLabel(result.date)} · ${formatTime12h(result.start)}–${formatTime12h(result.end)}` : '';

  const requestPath = (room: PublishedRoom) =>
    `/teacher/change-requests/new?${new URLSearchParams({ period, date: result?.date ?? day, room: room.id })}`;

  return (
    <section className="tw-page tw-rooms" aria-busy={w.loading || directory.loading}>
      <TeacherHeader
        title="Rooms"
        eyebrow="Published rooms and which are free when."
      >
        <PeriodSelect periods={w.periods} value={period} onChange={(id) => w.change({ period: id })} />
        <RefreshButton
          onClick={() => {
            w.retry();
            directory.retry();
          }}
          busy={directory.loading}
        />
      </TeacherHeader>
      {w.error || directory.error ? (
        <div role="alert" className="tw-card">
          <h2>Room information unavailable</h2>
          <p>{w.error || directory.error}</p>
          <Button
            onClick={() => {
              w.retry();
              directory.retry();
            }}
          >
            Try again
          </Button>
        </div>
      ) : w.loading || directory.loading ? (
        <>
          <WakingNotice show={waking} pending={w.loading || directory.loading} />
          <ClassSyncSkeleton layout="rows" label="Loading rooms" />
        </>
      ) : !w.data || w.data.status === 'not-published' ? (
        <div className="tw-card">
          <EmptyStateCard icon={DoorOpen} title="No published rooms yet" />
        </div>
      ) : (
        <>
          <section className="tw-card tw-avail" aria-labelledby="slot-title">
            <div className="tw-avail__row">
              <div className="tw-avail__summary">
                <h2 id="slot-title" className="tw-avail__title">
                  <Clock size={16} aria-hidden="true" />
                  {result?.preset === 'now' ? 'Right now' : 'Availability'}
                  <span className="tw-avail__when" data-numeric>
                    {busy && !result ? 'Checking…' : result ? slotText : 'Pick a time'}
                  </span>
                </h2>
                <ul className="tw-stat-pills" aria-label="Room summary">
                  <li data-numeric>
                    <strong>{directory.rooms.length}</strong> schedulable rooms
                  </li>
                  {result && (
                    <>
                      <li data-tone="free" data-numeric>
                        <strong>{free}</strong> available
                      </li>
                      <li data-tone="used" data-numeric>
                        <strong>{used}</strong> in use
                      </li>
                    </>
                  )}
                </ul>
              </div>
              <div className="tw-presets chip-rail" role="group" aria-label="Quick times">
                <button type="button" className="tw-chip" aria-pressed={result?.preset === 'now'} onClick={() => preset('now')} disabled={busy}>
                  Free right now
                </button>
                <button type="button" className="tw-chip" aria-pressed={result?.preset === 'next90'} onClick={() => preset('next90')} disabled={busy}>
                  Next 90 min
                </button>
                <button type="button" className="tw-chip" aria-pressed={result?.preset === 'tomorrow'} onClick={() => preset('tomorrow')} disabled={busy}>
                  Tomorrow morning
                </button>
                <button
                  type="button"
                  className="tw-chip"
                  aria-expanded={custom}
                  aria-controls="tw-slot-form"
                  onClick={() => setCustom((open) => !open)}
                >
                  <CalendarClock size={14} aria-hidden="true" />
                  Custom time
                </button>
              </div>
            </div>
            {custom && (
              <form
                id="tw-slot-form"
                className="tw-slot-form"
                onSubmit={(event: FormEvent) => {
                  event.preventDefault();
                  check();
                }}
              >
                <label className="tw-field">
                  <span className="tw-field__label">Date</span>
                  <input type="date" required value={day} onChange={(event) => setDay(event.target.value)} />
                </label>
                <label className="tw-field">
                  <span className="tw-field__label">From</span>
                  <select
                    value={start}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      setStart(next);
                      if (end <= next) setEnd(next + 30);
                    }}
                  >
                    {times.slice(0, -1).map((minute) => (
                      <option key={minute} value={minute}>
                        {formatTime12h(minute)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="tw-field">
                  <span className="tw-field__label">Until</span>
                  <select value={end} onChange={(event) => setEnd(Number(event.target.value))}>
                    {times.slice(1).map((minute) => (
                      <option key={minute} value={minute} disabled={minute <= start}>
                        {formatTime12h(minute)}
                      </option>
                    ))}
                  </select>
                </label>
                <Button type="submit" variant="secondary" loading={busy} disabled={busy || end <= start}>
                  {busy ? 'Checking…' : 'Check availability'}
                </Button>
              </form>
            )}
            {hint && (
              <p role="status" className="tw-muted">
                {hint}
              </p>
            )}
            <FailureBanner failure={error} onRetry={check} />
            {result && (
              <p role="status" aria-live="polite" className="visually-hidden">
                {free} of {slotRooms.length} rooms have no published class on {slotText}.
              </p>
            )}
            {result && !result.restrictions_checked && (
              <p className="tw-muted tw-avail__note">Reservations are confirmed by an Administrator when a change is approved.</p>
            )}
          </section>
          <section className="tw-card" aria-labelledby="rooms-title">
            <h2 id="rooms-title" className="visually-hidden">
              Room list
            </h2>
            <div className="tw-filterbar">
              <div className="tw-presets chip-rail" role="group" aria-label="Room type">
                {typeChips.map((chip) => (
                  <button key={chip.value} type="button" className="tw-chip" aria-pressed={type === chip.value} onClick={() => setType(chip.value)}>
                    {chip.label}
                  </button>
                ))}
              </div>
              <label className="tw-search">
                <Search size={16} aria-hidden="true" />
                <span className="visually-hidden">Search rooms</span>
                <input type="search" placeholder="Search rooms" value={query} onChange={(event) => setParam('q', event.target.value)} />
              </label>
              <FilterDisclosure
                label="Room filters"
                count={activeFilters}
                onClear={() => {
                  const next = new URLSearchParams(params);
                  next.delete('building');
                  next.delete('free');
                  setParams(next, { replace: true });
                }}
              >
                <label className="tw-field tw-field--inline">
                  <span className="tw-field__label">Building</span>
                  <select value={building} onChange={(event) => setParam('building', event.target.value)}>
                    <option value="">All buildings</option>
                    {buildings.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="tw-check">
                  <input type="checkbox" checked={freeOnly} disabled={!result} onChange={(event) => setParam('free', event.target.checked ? '1' : '')} />
                  <span>Available only</span>
                </label>
              </FilterDisclosure>
            </div>
            {shown.length ? (
              <ul className="tw-room-grid" aria-label="Rooms">
                {shown.map((room) => {
                  const state = occupancy.get(room.id);
                  const detailPath = `/teacher/rooms/detail?${new URLSearchParams({ id: room.id, period, date: result?.date ?? day })}`;
                  return (
                    <li key={room.id} className="tw-room">
                      <div className="tw-room__top">
                        <div>
                          <h3>{room.name}</h3>
                          <p>
                            {[room.building && !room.name.toLowerCase().includes(room.building.toLowerCase()) ? room.building : '', floorLabel(room.floor)]
                              .filter(Boolean)
                              .join(' · ') || roomTypeLabel(room.room_type, 'Location not recorded')}
                          </p>
                        </div>
                        {state && <span className={`tw-state tw-state--${state}`}>{statusLabel[state]}</span>}
                      </div>
                      <p className="tw-room__facts">
                        <span className="tw-pill">{roomTypeLabel(room.room_type, 'Type not verified')}</span>
                        <span className="tw-pill" data-numeric>
                          <Users size={14} aria-hidden="true" />
                          {room.capacity ? `${room.capacity} seats` : 'Capacity not verified'}
                        </span>
                      </p>
                      {room.equipment.length > 0 && (
                        <ul className="tw-equipment" aria-label={`Equipment in ${room.name}`}>
                          {room.equipment.slice(0, 5).map((item) => {
                            const Icon = equipmentIcon(item);
                            return (
                              <li key={item} className="tw-pill">
                                <Icon size={14} aria-hidden="true" />
                                {item}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      <div className="tw-room__actions">
                        {state === 'free' && (
                          <Link className="button button--secondary tw-room__request" to={requestPath(room)} aria-label={`Request ${room.name} for a class`}>
                            Request for a class
                          </Link>
                        )}
                        <Link className="button button--ghost" to={detailPath} aria-label={`Room details for ${room.name}`}>
                          Details
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyStateCard icon={DoorOpen} title="No matching rooms" detail="Try another room type, building or search." />
            )}
          </section>
        </>
      )}
    </section>
  );
}
