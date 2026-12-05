import { useRef, useState } from 'react';
import { floorLabel } from '../lib/room-labels';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Building2, Clock, DoorOpen, MapPin, Search, X } from 'lucide-react';
import { useScheduleWorkspace } from '../lib/use-schedule-workspace';
import { presentationEnabled } from '../lib/presentation-sample';
import { useRoomSlot, type SlotPreset } from '../lib/use-published-room-directory';
import { formatTime12h } from '../lib/time-format';
import { BuildingChips } from '../components/rooms/BuildingChips';
import { provisionalCdmRooms } from '../data/cdm-room-inventory';
import {
  matchesRoom,
  roomClassPatterns,
  studentRooms,
  type StudentRoom,
} from '../lib/student-rooms';
import { calendarDateLabel } from '../lib/calendar-model';
import { studentOccurrence, timeRange } from '../lib/student-presentation';
import { FilterChips } from '../components/workspace/FilterChips';
import { StudentPageHeader } from '../components/ui/StudentPageHeader';
import { ClassSessionDetails } from '../components/scheduling/ClassSessionDetails';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { WakingNotice } from '../components/loading/WakingNotice';
import { Button } from '../components/ui/Button';
import { FailureBanner } from '../components/ui/AlertBanner';
import { usePublishedRoomDirectory } from '../lib/use-published-room-directory';
import './student-rooms.css';

export function StudentRooms({ detail = false }: { detail?: boolean }) {
  const w = useScheduleWorkspace('student', false);
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<string | null>(null);
  const category = ['all', 'labs'].includes(params.get('category') ?? '')
    ? params.get('category')!
    : 'my';
  const query = params.get('q') ?? '';
  const building = params.get('building') ?? '';
  const ready = !w.loading && !w.error && w.data && w.data.status !== 'not-published';
  const live = !presentationEnabled && !detail && !!ready;
  const slot = useRoomSlot('student', w.context.period, live);
  const publishedDirectory = usePublishedRoomDirectory(
    'student',
    w.context.period,
    ready ? w.data?.version : null,
  );
  const mine = studentRooms(ready ? w.records : []).sort((a, b) => {
    const next = (item: StudentRoom) =>
      item.classes.find((session) => session.date >= w.date)?.starts_at ?? '9999';
    return next(a).localeCompare(next(b)) || a.name.localeCompare(b.name);
  });
  // The owner-supplied catalog is available in preview, never injected into an institutional tenant.
  const directory: StudentRoom[] = presentationEnabled
    ? provisionalCdmRooms.map((room) => ({ ...room, classes: [] }))
    : publishedDirectory.rooms.map((room) => ({
        ...room,
        classes: ready ? w.records.filter((item) => item.room.id === room.id) : [],
      }));
  const labs = directory.filter((room) =>
    /(^|[\s_-])(lab|laboratory)([\s_-]|$)/i.test(room.room_type ?? ''),
  );
  const rooms = category === 'my' ? mine : category === 'all' ? directory : labs;
  const filtered = rooms.filter(
    (room) => matchesRoom(room, query) && (!building || room.building === building),
  );
  const room = (params.get('directory') === '1' ? directory : mine).find(
    (item) => item.id === params.get('id'),
  );
  const currentClass = ready ? w.records.find((item) => item.id === selected) : undefined;
  // Several changes in one tick (Clear all) build on each other instead of the last one winning.
  const latest = useRef(params);
  latest.current = params;
  function change(key: string, value: string) {
    const next = new URLSearchParams(latest.current);
    if (value) next.set(key, value);
    else next.delete(key);
    latest.current = next;
    setParams(next, { replace: key === 'q' });
  }
  function path(target: string, extra: Record<string, string> = {}) {
    const next = new URLSearchParams(params);
    next.set('date', w.date);
    next.set('period', w.context.period);
    next.set('schedule', '1');
    next.delete('id');
    next.delete('directory');
    Object.entries(extra).forEach(([key, value]) => next.set(key, value));
    return target + '?' + next;
  }
  const schedule =
    '/student/schedule?' + new URLSearchParams({ date: w.date, period: w.context.period });
  const state = w.error ? (
    <div className="student-rooms-state" role="alert">
      <MapPin aria-hidden="true" />
      <h2>
        {[401, 403].includes(w.errorStatus)
          ? 'Your schedule is not accessible'
          : 'Your timetable is unavailable'}
      </h2>
      <p>
        {[401, 403].includes(w.errorStatus)
          ? 'Check your university access to see your assigned rooms.'
          : 'We cannot load your assigned rooms right now. Please try again.'}
      </p>
      <Button onClick={w.retry}>Try again</Button>
    </div>
  ) : w.loading ? (
    <div className="student-rooms-state" aria-busy="true">
      <WakingNotice show={w.status === 'waking'} pending={w.status === 'loading_initial'} />
      <ClassSyncSkeleton label="Loading your rooms" />
    </div>
  ) : null;
  function card(item: StudentRoom) {
    const patterns = roomClassPatterns(item.classes);
    return (
      <article className="student-room-card" key={item.id}>
        <div className="student-room-card-heading">
          <span className="student-room-icon">
            <Building2 size={21} aria-hidden="true" />
          </span>
          <div>
            <h2>{item.name}</h2>
            <p>
              {item.building || 'Building details unavailable'}
              {item.location && ` · ${item.location}`}
            </p>
          </div>
        </div>
        {item.alias && (
          <p className="student-room-alias">
            {item.alias}
            {item.aliasUnconfirmed && ' · Unconfirmed'}
          </p>
        )}
        {patterns.length > 0 && (
          <div className="student-rooms-classes">
            {patterns.slice(0, 3).map((pattern, i) => (
              <div key={i}>
                <strong>{pattern.subject}</strong>
                <span>
                  {pattern.days.join(' · ')} · {timeRange(pattern.start, pattern.end)}
                </span>
              </div>
            ))}
          </div>
        )}
        <Link
          className="student-rooms-card-action"
          aria-label={`View ${item.name} details`}
          to={path('/student/rooms/detail', {
            id: item.id,
            ...(category === 'all' ? { directory: '1' } : {}),
          })}
        >
          Room details <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      </article>
    );
  }
  return (
    <section className="student-rooms-page" data-published-version={w.data?.version ?? ''}>
      {detail ? (
        <>
          <Link className="student-rooms-back" to={path('/student/rooms')}>
            <ArrowLeft size={16} aria-hidden="true" /> Back to Rooms
          </Link>
          {params.get('directory') !== '1' && state ? (
            <>
              <StudentPageHeader title="Room details" />
              {state}
            </>
          ) : room ? (
            <>
              <StudentPageHeader title={room.name} />
              <div className="student-room-detail-layout">
                <section className="student-room-card student-room-location">
                  <span className="student-room-icon">
                    <Building2 size={28} aria-hidden="true" />
                  </span>
                  <h2>Location</h2>
                  <p>{room.building || 'Building details unavailable'}</p>
                  {room.floor && <p>{floorLabel(room.floor)}</p>}
                  {room.location && <p>{room.location}</p>}
                  {room.alias && (
                    <p>
                      {room.alias}
                      {room.aliasUnconfirmed && ' · Unconfirmed'}
                    </p>
                  )}
                  <Link className="student-rooms-card-action" to={schedule}>
                    Back to Schedule <ArrowUpRight size={16} aria-hidden="true" />
                  </Link>
                </section>
                {room.classes.length > 0 ? (
                  <section className="student-room-card">
                    <h2>Your classes here</h2>
                    <p className="student-room-muted">{calendarDateLabel(w.date)}</p>
                    {room.classes
                      .filter((item) => item.date === w.date)
                      .map((item) => (
                        <button
                          className="student-room-class"
                          key={item.id}
                          onClick={() => setSelected(item.id)}
                        >
                          <strong>{item.subject.name}</strong>
                          <span>{timeRange(item.starts_at, item.ends_at)}</span>
                          <span>{item.teacher.name}</span>
                          <ArrowUpRight size={17} aria-hidden="true" />
                        </button>
                      ))}
                    {!room.classes.some((item) => item.date === w.date) && (
                      <p>No classes in this room on this date.</p>
                    )}
                    <details>
                      <summary>Other dates in your schedule</summary>
                      {room.classes
                        .filter((item) => item.date !== w.date)
                        .map((item) => (
                          <button
                            className="student-room-class"
                            key={item.id}
                            onClick={() => setSelected(item.id)}
                          >
                            <strong>{item.subject.name}</strong>
                            <span>
                              {calendarDateLabel(item.date)} ·{' '}
                              {timeRange(item.starts_at, item.ends_at)}
                            </span>
                          </button>
                        ))}
                    </details>
                  </section>
                ) : (
                  <section className="student-room-card">
                    <h2>Room information</h2>
                    <p>
                      {presentationEnabled
                        ? 'This room is in the provisional directory.'
                        : 'This room is in the published university directory.'}{' '}
                      It is not linked to your current schedule.
                    </p>
                  </section>
                )}
              </div>
              <p className="student-room-source">
                {room.classes.length
                  ? 'Room details from your schedule. Physical availability is not confirmed.'
                  : presentationEnabled
                    ? 'Provisional room information. Facilities and physical availability are not confirmed.'
                    : 'Published university room information. Physical availability is not confirmed.'}
              </p>
            </>
          ) : (
            <div className="student-rooms-state">
              <MapPin aria-hidden="true" />
              <h1>Room details unavailable</h1>
              <p>This room is not in the selected schedule or accessible directory.</p>
              <Link to={schedule}>Back to Schedule</Link>
            </div>
          )}
        </>
      ) : (
        <>
          <StudentPageHeader title="Rooms" />
          <p className="student-rooms-intro">Find where your classes are held and which rooms are free.</p>
          {live && (
            <FreeRoomsStrip
              slot={slot}
              building={building}
            />
          )}
          <div className="student-rooms-toolbar">
            <div className="student-rooms-search">
              <Search size={20} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search rooms or buildings"
                placeholder="Search rooms or buildings"
                value={query}
                onChange={(event) => change('q', event.target.value)}
              />
              {query && (
                <button aria-label="Clear search" onClick={() => change('q', '')}>
                  <X size={18} aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="student-room-categories" aria-label="Room categories">
              {[
                ['my', 'My rooms'],
                ['all', 'All rooms'],
                ['labs', 'Labs'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  aria-pressed={category === key}
                  onClick={() => change('category', key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <BuildingChips
            buildings={rooms.map((item) => item.building)}
            value={building}
            onChange={(value) => change('building', value)}
          />
          <FilterChips
            filters={[
              ...(category !== 'my' ? [{ key: 'category', label: 'Rooms', value: category === 'labs' ? 'Labs' : 'All rooms', onClear: () => change('category', 'my') }] : []),
              ...(building ? [{ key: 'building', label: 'Building', value: building, onClear: () => change('building', '') }] : []),
              ...(query.trim() ? [{ key: 'q', label: 'Search', value: query.trim(), onClear: () => change('q', '') }] : []),
            ]}
            onClearAll={() => {
              change('q', '');
              change('building', '');
              change('category', 'my');
            }}
          />
          {category === 'my' && state ? (
            state
          ) : category === 'labs' && !labs.length ? (
            <div className="student-rooms-state">
              <Building2 aria-hidden="true" />
              <h2>Lab information is not confirmed</h2>
              <p>The available room information does not include verified lab classifications.</p>
              <Button variant="secondary" onClick={() => change('category', 'all')}>
                Browse all rooms
              </Button>
            </div>
          ) : category === 'all' && !presentationEnabled && !publishedDirectory.available ? (
            <div className="student-rooms-state">
              <Building2 aria-hidden="true" />
              <h2>
                {publishedDirectory.loading
                  ? <ClassSyncSkeleton label="Loading room directory" />
                  : 'Room directory unavailable'}
              </h2>
              <p>
                {publishedDirectory.error ||
                  'Rooms become available with your authorized published schedule.'}
              </p>
              {publishedDirectory.error && (
                <Button
                  onClick={() => {
                    w.retry();
                    publishedDirectory.retry();
                  }}
                >
                  Try again
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="student-rooms-results" role="status">
                {filtered.length} {filtered.length === 1 ? 'room' : 'rooms'}
                {query && ` matching “${query}”`}
              </div>
              {category === 'all' && (
                <p className="student-room-source">
                  {presentationEnabled
                    ? 'Owner-supplied provisional directory · Room details have not been verified.'
                    : 'Rooms from your current published university timetable. Physical availability is not confirmed.'}
                </p>
              )}
              {filtered.length ? (
                <div className="student-rooms-grid">{filtered.map(card)}</div>
              ) : (
                <div className="student-rooms-state">
                  <MapPin aria-hidden="true" />
                  <h2>{query ? 'No matching rooms' : 'No assigned rooms yet'}</h2>
                  <p>
                    {query
                      ? 'Try a different room name or building.'
                      : 'Rooms will appear here when they are assigned in your schedule.'}
                  </p>
                  <Button
                    variant="secondary"
                    onClick={() => (query ? change('q', '') : change('category', 'all'))}
                  >
                    {query ? 'Clear search' : 'Browse all rooms'}
                  </Button>
                </div>
              )}
              {category === 'my' && (
                <p className="student-room-source">
                  Rooms in your selected schedule. Physical availability is not confirmed.
                </p>
              )}
            </>
          )}
          {presentationEnabled && (
            <details className="student-room-preview">
              <summary>Preview tools</summary>
              <Link to="/student/rooms?inventory=demo">Example inventory &amp; filters</Link>
              <Link to="/student/find-room">Schedule-based room search</Link>
            </details>
          )}
        </>
      )}
      {currentClass && (
        <ClassSessionDetails
          session={studentOccurrence(currentClass)}
          role="student"
          sample={w.context.mode !== 'published'}
          presentation={w.context.mode === 'presentation'}
          published={w.context.mode === 'published'}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  );
}

const presetNames: Array<[SlotPreset, string]> = [
  ['now', 'Free right now'],
  ['next90', 'Next 90 min'],
  ['tomorrow', 'Tomorrow morning'],
];

/** Free rooms for the current Manila slot, checked on arrival: data first, no form to fill in. */
function FreeRoomsStrip({ slot, building }: { slot: ReturnType<typeof useRoomSlot>; building: string }) {
  const { result, busy, hint, error } = slot;
  const scoped = result?.rooms.filter((room) => !building || room.building === building) ?? [];
  const free = scoped.filter((room) => room.occupancy === 'free');
  const when = result
    ? `${result.preset === 'tomorrow' ? calendarDateLabel(result.date) + ' · ' : ''}${formatTime12h(result.start)}–${formatTime12h(result.end)}`
    : '';
  return (
    <section className="student-free-now" aria-labelledby="free-now-title">
      <div className="student-free-now__head">
        <h2 id="free-now-title">
          <Clock size={16} aria-hidden="true" />
          {result?.preset === 'now' ? 'Free right now' : result?.preset === 'next90' ? 'Free in the next 90 min' : 'Free rooms'}
          {when && (
            <span className="student-free-now__when" data-numeric="">
              {when}
            </span>
          )}
        </h2>
        {result && (
          <p className="student-free-now__count" role="status" data-numeric="">
            <strong>{free.length}</strong> of {scoped.length} rooms have no published class
            {building && ` in ${building}`}
          </p>
        )}
      </div>
      <div className="student-free-now__presets chip-rail" role="group" aria-label="Quick times">
        {presetNames.map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            aria-pressed={result?.preset === kind}
            disabled={busy}
            onClick={() => slot.preset(kind)}
          >
            {label}
          </button>
        ))}
      </div>
      {busy && !result && <p className="student-room-muted">Checking rooms…</p>}
      {hint && (
        <p role="status" className="student-room-muted">
          {hint}
        </p>
      )}
      <FailureBanner failure={error} onRetry={() => slot.preset('now') ?? slot.preset('tomorrow')} />
      {result && (
        free.length ? (
          <ul className="student-free-now__list chip-rail" aria-label="Free rooms">
            {free.slice(0, 12).map((room) => (
              <li key={room.id}>
                <DoorOpen size={15} aria-hidden="true" />
                <strong>{room.name}</strong>
                <span>
                  {[room.building && !room.name.toLowerCase().includes(room.building.toLowerCase()) ? room.building : '', floorLabel(room.floor)]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </li>
            ))}
            {free.length > 12 && <li className="student-free-now__more">+{free.length - 12} more</li>}
          </ul>
        ) : (
          <p className="student-room-muted">No room is free in this slot. Try another time.</p>
        )
      )}
      {result && !result.restrictions_checked && (
        <p className="student-room-muted">Reservations are confirmed by an Administrator; physical availability is not guaranteed.</p>
      )}
    </section>
  );
}
