import { isoTime12h } from '../lib/time-format';
import { floorLabel } from '../lib/room-labels';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  listRestrictions,
  preflightRestriction,
  saveRestriction,
  type RestrictionImpact,
  type SavedRestriction,
} from '../lib/admin-operations-api';
import { provisionalCdmRooms } from '../data/cdm-room-inventory';
import { Button } from '../components/ui/Button';
import { useConfirm } from '../components/ui/ConfirmDialog';
import { StatusBadge } from '../components/ui/StatusBadge';
import { InlineError } from '../components/ui/InlineError';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { rolePath } from '../routes/route-config';
import { DataTable } from '../components/ui/DataTable';
import { PageHeader } from '../components/layout/PageHeader';
import './admin-operations.css';
import { FailureBanner } from '../components/ui/AlertBanner';
import { useFailure } from '../lib/failure';
import { useFieldErrors } from '../lib/field-errors';

const buildings = [...new Set(provisionalCdmRooms.map((room) => room.building))].sort();
const roomName = (id: string) => provisionalCdmRooms.find((room) => room.id === id)?.name ?? id;

// Campus times are Manila time (UTC+08:00, no daylight saving).
const toCampus = (local: string) => `${local}:00+08:00`;
const toLocalInput = (value: string) =>
  new Date(new Date(value).getTime() + 8 * 3600_000).toISOString().slice(0, 16);
const readable = (value: string) => {
  const local = toLocalInput(value);
  return `${local.slice(0, 10)} ${isoTime12h(local)}`;
};

interface Draft {
  id: string;
  revision: number;
  room_id: string;
  starts: string;
  ends: string;
  kind: 'operational' | 'reservation';
  reason: string;
}

const newDraft = (roomId: string, reason = ''): Draft => ({
  id: crypto.randomUUID(), revision: 0, room_id: roomId,
  starts: '', ends: '', kind: 'operational', reason,
});

export function BuildingsPage({ detail = false }: { detail?: boolean }) {
  const fields = useFieldErrors();
  const [params] = useSearchParams();
  const building = params.get('building') ?? '';
  const selectedRoom = params.get('room') ?? '';
  const [restrictions, setRestrictions] = useState<SavedRestriction[] | null>(null);
  const [error, setError] = useFailure();
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);
  // A facility issue link opens a prefilled form; saving still needs the usual check.
  const [draft, setDraft] = useState<Draft | null>(() =>
    params.get('restrict') === '1' &&
    provisionalCdmRooms.some(
      (room) => room.id === selectedRoom && room.schedulable && room.building === building,
    )
      ? newDraft(selectedRoom, (params.get('reason') ?? '').slice(0, 200))
      : null,
  );
  const [impact, setImpact] = useState<RestrictionImpact | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const [directory, setDirectory] = useState<'schedulable' | 'excluded'>('schedulable');

  useEffect(() => {
    let ignore = false;
    setLoadError('');
    listRestrictions()
      .then((result) => { if (!ignore) setRestrictions(result.restrictions); })
      .catch((cause: unknown) => {
        if (!ignore) setLoadError(cause instanceof Error ? cause.message : 'Restrictions could not be loaded.');
      });
    return () => { ignore = true; };
  }, [attempt]);

  const rooms = provisionalCdmRooms.filter((room) => room.building === building);
  const schedulable = rooms.filter((room) => room.schedulable);
  const excluded = rooms.filter((room) => !room.schedulable);
  const roomIds = new Set(schedulable.map((room) => room.id));
  const shown = (restrictions ?? []).filter(
    (item) => roomIds.has(item.room_id) && (!selectedRoom || item.room_id === selectedRoom),
  );
  const activeFor = (id: string) =>
    (restrictions ?? []).filter((item) => item.room_id === id && item.status === 'active').length;

  function change(next: Partial<Draft>) {
    setDraft((current) => (current ? { ...current, ...next } : current));
    setImpact(null);
  }
  function open(item?: SavedRestriction, roomId = selectedRoom || schedulable[0]?.id || '') {
    setError('');
    setNotice('');
    setImpact(null);
    setDraft(
      item
        ? {
            id: item.id, revision: item.revision, room_id: item.room_id,
            starts: toLocalInput(item.starts_at), ends: toLocalInput(item.ends_at),
            kind: item.kind, reason: item.reason,
          }
        : newDraft(roomId),
    );
  }
  const command = (value: Draft) => ({
    id: value.id,
    room_id: value.room_id,
    dataset: 'institutional' as const,
    starts_at: toCampus(value.starts),
    ends_at: toCampus(value.ends),
    kind: value.kind,
    reason: value.reason.trim(),
    expected_revision: value.revision,
    status: 'active' as const,
  });
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (cause) {
      setError(cause, 'The restriction could not be saved.');
    } finally {
      setBusy(false);
    }
  }
  function check(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    if (draft.starts >= draft.ends) {
      fields.reject([{ name: 'ends', message: 'The end must be after the start.' }]);
      return;
    }
    void run(async () => setImpact(await preflightRestriction(command(draft))));
  }
  const save = () =>
    run(async () => {
      if (!draft) return;
      await saveRestriction(command(draft));
      setDraft(null);
      setImpact(null);
      setNotice('Restriction saved.');
      setAttempt((value) => value + 1);
    });
  const cancel = async (item: SavedRestriction) => {
    const confirmed = await confirm({
      title: 'Cancel this restriction?',
      message: `${roomName(item.room_id)} becomes bookable again for the dated window. You can add a new restriction at any time.`,
      confirmLabel: 'Cancel restriction',
      cancelLabel: 'Keep restriction',
    });
    if (!confirmed) return;
    void run(async () => {
      await saveRestriction({
        id: item.id, room_id: item.room_id, dataset: item.dataset, starts_at: item.starts_at,
        ends_at: item.ends_at, kind: item.kind, reason: item.reason,
        expected_revision: item.revision, status: 'cancelled',
      });
      setNotice('Restriction cancelled.');
      setDraft(null);
      setAttempt((value) => value + 1);
    });
  };

  const readFailure = loadError && (
    <InlineError
      title="Couldn't load room restrictions"
      message={loadError}
      onRetry={() => setAttempt((value) => value + 1)}
    />
  );

  const schedulableTotal = provisionalCdmRooms.filter((room) => room.schedulable);
  const excludedTotal = provisionalCdmRooms.filter((room) => !room.schedulable);
  const buildingPath = (name: string) =>
    `${rolePath('administrator', 'building-detail')}?building=${encodeURIComponent(name)}`;
  const timeline = (items: SavedRestriction[]) => (
    <ol className="restriction-timeline">
      {items.map((item) => (
        <li key={item.id} data-status={item.status}>
          <div className="restriction-timeline__body">
            <span className="restriction-timeline__title">
              <strong>{roomName(item.room_id)}</strong>
              <StatusBadge tone={item.status === 'active' ? 'warning' : 'neutral'}>
                {item.status === 'active' ? 'Active' : 'Cancelled'}
              </StatusBadge>
            </span>
            <time>{`${readable(item.starts_at)} to ${readable(item.ends_at)}`}</time>
            <span className="muted">{item.reason}</span>
          </div>
          {detail && item.status === 'active' && (
            <div className="admin-ops__actions">
              <Button
                variant="secondary"
                disabled={busy}
                aria-label={`Edit ${roomName(item.room_id)} restriction`}
                onClick={() => open(item)}
              >
                Edit
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                aria-label={`Cancel ${roomName(item.room_id)} restriction`}
                onClick={() => cancel(item)}
              >
                Cancel restriction
              </Button>
            </div>
          )}
        </li>
      ))}
    </ol>
  );

  if (!detail) {
    const active = (restrictions ?? []).filter((item) => item.status === 'active');
    return (
      <div className="admin-ops">
        {confirmDialog}
        <PageHeader
          title="Buildings"
          meta={<span>Supplied campus inventory ({schedulableTotal.length} schedulable rooms). A term’s Room Directory lists only the rooms that term publishes. Physical condition is not verified.</span>}
        />
        {readFailure}
        <div className="segmented" role="group" aria-label="Space directory">
          <button type="button" aria-pressed={directory === 'schedulable'} onClick={() => setDirectory('schedulable')}>
            Schedulable ({schedulableTotal.length})
          </button>
          <button type="button" aria-pressed={directory === 'excluded'} onClick={() => setDirectory('excluded')}>
            Excluded ({excludedTotal.length})
          </button>
        </div>
        {directory === 'schedulable' ? (
          <DataTable
            label="Buildings"
            rows={buildings}
            rowKey={(name) => name}
            columns={[
              { header: 'Building', cell: (name) => <span className="cell-title">{name}</span> },
              {
                header: 'Schedulable',
                numeric: true,
                cell: (name) => <span>{schedulableTotal.filter((room) => room.building === name).length}</span>,
              },
              {
                header: 'Excluded',
                numeric: true,
                cell: (name) => <span>{excludedTotal.filter((room) => room.building === name).length}</span>,
              },
              {
                header: 'Active restrictions',
                numeric: true,
                cell: (name) => (
                  <span>
                    {restrictions === null
                      ? 'Not loaded'
                      : provisionalCdmRooms
                          .filter((room) => room.building === name)
                          .reduce((sum, room) => sum + activeFor(room.id), 0)}
                  </span>
                ),
              },
              {
                header: 'Actions',
                unlabelled: true,
                cell: (name) => (
                  <div className="row-actions">
                    <Link className="button button--secondary" aria-label={`Open ${name}`} to={buildingPath(name)}>
                      Open
                    </Link>
                  </div>
                ),
              },
            ]}
          />
        ) : (
          <DataTable
            label="Excluded spaces"
            rows={excludedTotal}
            rowKey={(room) => room.id}
            scroll
            columns={[
              { header: 'Space', cell: (room) => <span className="cell-title">{room.name}</span> },
              { header: 'Building', cell: (room) => <span>{room.building}</span> },
              { header: 'Floor', cell: (room) => <span>{room.floor ? floorLabel(room.floor) : 'Not recorded'}</span> },
            ]}
          />
        )}
        <section aria-label="Active restrictions">
          <h2>Active restrictions</h2>
          {restrictions === null && !loadError && <ClassSyncSkeleton label="Loading restrictions" />}
          {restrictions !== null && !active.length && <p className="muted">No active restrictions.</p>}
          {timeline(active)}
        </section>
      </div>
    );
  }

  return (
    <div className="admin-ops">
      {confirmDialog}
      <PageHeader
        title={building && rooms.length ? building : 'Building'}
        back={
          <Link className="page-header__back" to={rolePath('administrator', 'buildings')}>
            Back to buildings
          </Link>
        }
        meta={
          rooms.length > 0 && (
            <span>
              {schedulable.length} schedulable rooms · {excluded.length} excluded spaces
            </span>
          )
        }
        actions={
          rooms.length > 0 && (
            <Button
              variant={draft ? 'secondary' : 'primary'}
              disabled={busy || !schedulable.length}
              onClick={() => open()}
            >
              Add restriction
            </Button>
          )
        }
      />
      {!rooms.length ? (
        <p>Choose a building from the directory.</p>
      ) : (
        <>
          {notice && <p role="status">{notice}</p>}
          {readFailure}
          {!draft && <FailureBanner failure={error} />}
          {draft && (
            <form
              className="workspace-card"
              aria-label="Room restriction"
              ref={fields.ref}
              noValidate
              onSubmit={fields.submit(check)}
            >
              <h2>{draft.revision ? 'Edit restriction' : 'New restriction'}</h2>
              <div className="admin-ops__form">
                <label>
                  Room
                  <select name="room_id" required value={draft.room_id} onChange={(event) => change({ room_id: event.target.value })}>
                    {schedulable.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
                  </select>
                </label>
                <label>
                  Starts (campus time)
                  <input name="starts" required type="datetime-local" value={draft.starts} onChange={(event) => change({ starts: event.target.value })} />
                </label>
                <label>
                  Ends (campus time)
                  <input name="ends" required type="datetime-local" value={draft.ends} onChange={(event) => change({ ends: event.target.value })} />
                </label>
                <label>
                  Type
                  <select value={draft.kind} onChange={(event) => change({ kind: event.target.value as Draft['kind'] })}>
                    <option value="operational">Maintenance or closure</option>
                    <option value="reservation">Reservation</option>
                  </select>
                </label>
                <label>
                  Reason
                  <input name="reason" required maxLength={200} value={draft.reason} onChange={(event) => change({ reason: event.target.value })} />
                </label>
              </div>
              {impact && (
                <div role="status">
                  {impact.total === 0 ? (
                    <p>No published class is affected.</p>
                  ) : (
                    <>
                      <p>
                        {impact.total} published class meetings overlap. Move or cancel them before
                        saving this restriction.
                      </p>
                      <ul>
                        {impact.sessions.slice(0, 10).map((session) => (
                          <li key={`${session.starts_at}-${session.section.name}`}>
                            {session.date} {isoTime12h(session.starts_at)}–{isoTime12h(session.ends_at)} ·{' '}
                            {session.subject.code} · {session.section.name} · {session.teacher.name}
                          </li>
                        ))}
                      </ul>
                      {impact.total > 10 && <p className="muted">Showing 10 of {impact.total}.</p>}
                    </>
                  )}
                </div>
              )}
              <FailureBanner failure={error} />
              <div className="admin-ops__actions">
                <Button type="submit" variant="secondary" disabled={busy || !draft.reason.trim()}>
                  Check affected classes
                </Button>
                <Button type="button" loading={busy} disabled={busy || impact?.total !== 0} onClick={() => void save()}>
                  Save restriction
                </Button>
                <Button type="button" variant="ghost" disabled={busy} onClick={() => setDraft(null)}>
                  Close
                </Button>
              </div>
            </form>
          )}
          <section aria-label="Dated restrictions">
            <h2>Dated restrictions{selectedRoom ? ` · ${roomName(selectedRoom)}` : ''}</h2>
            {restrictions === null && !loadError && <ClassSyncSkeleton label="Loading restrictions" />}
            {restrictions !== null && !shown.length && <p className="muted">No restrictions recorded.</p>}
            {timeline(shown)}
          </section>
          <section aria-label="Schedulable rooms">
            <h2>{schedulable.length} schedulable rooms</h2>
            {schedulable.length ? (
              <DataTable
                label="Schedulable rooms"
                rows={schedulable}
                rowKey={(room) => room.id}
                scroll
                columns={[
                  { header: 'Room', cell: (room) => <span className="cell-title">{room.name}</span> },
                  { header: 'Floor', cell: (room) => <span>{room.floor ? floorLabel(room.floor) : 'Not recorded'}</span> },
                  {
                    header: 'Active restrictions',
                    numeric: true,
                    cell: (room) => <span>{activeFor(room.id)}</span>,
                  },
                  {
                    header: 'Actions',
                    unlabelled: true,
                    cell: (room) => (
                      <div className="row-actions">
                        <Link
                          className="button button--ghost"
                          aria-label={`Show ${room.name} restrictions`}
                          aria-current={selectedRoom === room.id ? 'true' : undefined}
                          to={`${buildingPath(building)}&room=${encodeURIComponent(room.id)}`}
                        >
                          History
                        </Link>
                        <Button
                          variant="secondary"
                          disabled={busy}
                          aria-label={`Restrict ${room.name}`}
                          onClick={() => open(undefined, room.id)}
                        >
                          Restrict
                        </Button>
                      </div>
                    ),
                  },
                ]}
              />
            ) : (
              <p className="muted">No schedulable rooms in this building.</p>
            )}
          </section>
          <section aria-label="Excluded spaces">
            <h2>{excluded.length} excluded spaces</h2>
            <p className="muted">These spaces are never scheduled and cannot be restricted or booked.</p>
            <ul className="space-chips">{excluded.map((room) => <li key={room.id}>{room.name}</li>)}</ul>
          </section>
        </>
      )}
    </div>
  );
}
