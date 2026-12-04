import { lazy, Suspense, useRef, useState } from 'react';
import { floorLabel } from '../lib/room-labels';
import { Link, useSearchParams } from 'react-router-dom';
import { useScheduleWorkspace } from '../lib/use-schedule-workspace';
import { usePublishedRoomDirectory } from '../lib/use-published-room-directory';
import { calendarDateLabel } from '../lib/calendar-model';
import { timeRange } from '../lib/student-presentation';
import { Button } from '../components/ui/Button';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { ClassSessionDetails } from '../components/scheduling/ClassSessionDetails';
import { RoomSlotChecker } from '../components/rooms/RoomSlotChecker';
import { BuildingChips } from '../components/rooms/BuildingChips';
import { AdminRoomsDirectory } from './AdminRoomsDirectory';
import { WorkspaceHeader } from '../components/workspace/Panels';
import { PageHeader } from '../components/layout/PageHeader';
import { CommandBar, CommandField } from '../components/layout/CommandBar';
import type { UserRole } from '../types/ui';
import { WakingNotice } from '../components/loading/WakingNotice';
import { useSlow } from '../lib/app-query';
import './student-rooms.css';
import { EmptyStateCard } from '../components/ui/EmptyStateCard';
import { DoorOpen, CalendarX } from 'lucide-react';
import { teacherPeriodLabel } from '../lib/teacher-load';

const TeacherRoomsPage = lazy(() =>
  import('./teacher/TeacherRoomsPage').then((module) => ({ default: module.TeacherRoomsPage })),
);

export function ConnectedRoomsPage(props: { role: UserRole; detail?: boolean }) {
  return props.role === 'teacher' && !props.detail ? (
    <Suspense fallback={<ClassSyncSkeleton layout="rows" label="Loading rooms" />}>
      <TeacherRoomsPage />
    </Suspense>
  ) : (
    <RoomsPage {...props} />
  );
}

function RoomsPage({ role, detail = false }: { role: UserRole; detail?: boolean }) {
  const w = useScheduleWorkspace(role, false);
  const [params, setParams] = useSearchParams();
  const [selected, select] = useState('');
  const [slotBuildings, setSlotBuildings] = useState<string[]>([]);
  const ready = !w.loading && !w.error && w.data?.status !== 'not-published';
  const directory = usePublishedRoomDirectory(
    role,
    w.context.period,
    ready ? w.data?.version : null,
  );
  const waking = useSlow(w.loading || directory.loading);
  const base = role === 'administrator' ? '/admin' : `/${role}`;
  const home = base + (role === 'teacher' ? '/find-room' : '/rooms');
  const query = params.get('q') ?? '';
  const building = params.get('building') ?? '';
  // Several changes in one tick (Clear all) build on each other instead of the last one winning.
  const latest = useRef(params);
  latest.current = params;
  function change(key: string, value: string) {
    const next = new URLSearchParams(latest.current);
    if (value) next.set(key, value);
    else next.delete(key);
    latest.current = next;
    setParams(next, { replace: true });
  }
  const matching = directory.rooms.filter(
    (item) =>
      (!building || item.building === building) &&
      `${item.name} ${item.building}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const path = (target: string, id?: string) =>
    target +
    '?' +
    new URLSearchParams({
      period: w.context.period,
      date: w.date,
      ...(id ? { id } : {}),
    });
  const room = directory.rooms.find((item) => item.id === params.get('id'));
  const sessions = room ? w.records.filter((item) => item.room.id === room.id) : [];
  const current = w.records.find((item) => item.id === selected);
  return (
    <section className="student-rooms-page page-view" aria-busy={w.loading || directory.loading}>
      {role !== 'student' && !detail ? (
        <WorkspaceHeader
          title="Rooms"
          description="Published university room information. Check a time to see which rooms have a published class."
        />
      ) : (
        <PageHeader
          title={detail ? (room?.name ?? 'Room details') : 'Rooms'}
          meta={
            <span>
              Published university room information. Check a time to see which rooms have a published
              class.
            </span>
          }
        />
      )}
      {!(role !== 'student' && !detail) && (
      <CommandBar label="Room filters">
          <CommandField label="Academic period">
            <select value={w.context.period} onChange={(e) => w.change({ period: e.target.value })}>
              {!w.periods.length && <option value="">No published term</option>}
              {w.periods.map((period) => (
                <option key={period.id} value={period.id}>
                  {teacherPeriodLabel(period)}
                </option>
              ))}
            </select>
          </CommandField>
          {!detail && (
            <CommandField label="Search rooms" wide>
              <input
                type="search"
                placeholder="Search rooms or buildings"
                value={query}
                onChange={(e) => change('q', e.target.value)}
              />
            </CommandField>
          )}
        </CommandBar>
      )}
      {w.error || directory.error ? (
        <div role="alert" className="workspace-card">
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
        <EmptyStateCard icon={DoorOpen} title="No published rooms yet" />
      ) : detail ? (
        <>
          <Link to={path(home)}>Back to rooms</Link>
          {room ? (
            <article className="student-room-card">
              <h2>Location and facilities</h2>
              <p>
                {room.building || 'Building unavailable'}
                {room.floor ? ` · ${floorLabel(room.floor)}` : ''}
              </p>
              {room.location && <p>{room.location}</p>}
              <p>
                {room.room_type || 'Room type not verified'} ·{' '}
                {room.capacity ? `${room.capacity} seats` : 'Capacity not verified'}
              </p>
              <p>{room.equipment.length ? room.equipment.join(', ') : 'Equipment not verified'}</p>
              <h2>{role === 'teacher' ? 'Your classes here' : 'Published classes here'}</h2>
              <label>
                Show classes from
                <input
                  type="date"
                  value={w.date}
                  onChange={(e) => w.change({ date: e.target.value })}
                />
              </label>
              {sessions.length ? (
                sessions.map((item) => (
                  <button
                    className="student-room-class"
                    key={item.id}
                    onClick={() => select(item.id)}
                  >
                    <strong>
                      {item.subject.name} · {item.section.name}
                    </strong>
                    <span>
                      {calendarDateLabel(item.date)} · {timeRange(item.starts_at, item.ends_at)}
                    </span>
                  </button>
                ))
              ) : (
                <EmptyStateCard icon={CalendarX} title="No classes in this date range" />
              )}
            </article>
          ) : (
            <p>This room is not in your permitted current directory.</p>
          )}
        </>
      ) : role !== 'student' ? (
        <AdminRoomsDirectory
          rooms={directory.rooms}
          records={w.records}
          period={w.context.period}
          periodOptions={w.periods.map((period) => ({ value: period.id, label: period.title }))}
          onPeriod={(value) => w.change({ period: value })}
          building={building}
          query={query}
          onFilter={(key, value) => change(key, value)}
          roomPath={(id) => path(base + '/rooms/detail', id)}
          extraBuildings={slotBuildings}
        >
          <RoomSlotChecker
            role={role}
            period={w.context.period}
            initialDate={w.date}
            building={building}
            onBuildings={setSlotBuildings}
          />
        </AdminRoomsDirectory>
      ) : (
        <>
          <BuildingChips
            buildings={[...directory.rooms.map((item) => item.building), ...slotBuildings]}
            value={building}
            onChange={(value) => change('building', value)}
          />
          <RoomSlotChecker
            role={role}
            period={w.context.period}
            initialDate={w.date}
            building={building}
            onBuildings={setSlotBuildings}
          />
          <div className="student-rooms-grid">
            {matching.map((item) => (
              <article className="student-room-card" key={item.id}>
                <h2>{item.name}</h2>
                <p>{item.building}</p>
                <Link to={path(base + '/rooms/detail', item.id)}>Room details for {item.name}</Link>
              </article>
            ))}
          </div>
          {!matching.length && <EmptyStateCard icon={DoorOpen} title="No matching rooms" />}
        </>
      )}
      {current && (
        <ClassSessionDetails
          session={current}
          role={role}
          sample={false}
          published
          period={w.context.period}
          onClose={() => select('')}
        />
      )}
    </section>
  );
}
