import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Inbox, Search } from 'lucide-react';
import { ClassSyncSkeleton } from '../../components/loading/ClassSyncLoading';
import { EmptyStateCard } from '../../components/ui/EmptyStateCard';
import { InlineError } from '../../components/ui/InlineError';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { calendarDateLabel, manilaTime } from '../../lib/calendar-model';
import type { ClassroomRequest } from '../ClassroomRequestsPage';
import { RefreshButton, TeacherHeader } from './parts';
import { requestBuckets, requestLabel, requestTone, type RequestBucket } from './status';

const chips: Array<{ id: RequestBucket; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'declined', label: 'Declined' },
];

/** The Teacher's own classroom requests as trackable cards. Data and reload come from the page. */
export function TeacherRequestsView({
  requests,
  loadError,
  onReload,
  notice,
}: {
  requests: ClassroomRequest[] | null;
  loadError: string;
  onReload: () => void;
  notice?: string;
}) {
  const [bucket, setBucket] = useState<RequestBucket>('all');
  const [query, setQuery] = useState('');
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const count = (id: RequestBucket) => requests?.filter((item) => requestBuckets[id](item.status)).length ?? 0;
  const shown = (requests ?? []).filter((item) => {
    const c = item.context.class;
    const text = `${c.subject.code} ${c.subject.name} ${c.section.name} ${c.room.name} ${item.context.proposed_room.name} ${item.reason}`.toLowerCase();
    return requestBuckets[bucket](item.status) && words.every((word) => text.includes(word));
  });
  return (
    <section className="tw-page tw-requests">
      <TeacherHeader title="Classroom requests">
        <Link className="button" to="/teacher/change-requests/new">
          New room change request
        </Link>
        <RefreshButton onClick={onReload} busy={!requests && !loadError} />
      </TeacherHeader>
      {notice && <p role="status">{notice}</p>}
      <div className="tw-filterbar">
        <div className="tw-presets chip-rail" role="group" aria-label="Filter by status">
          {chips.map((chip) => (
            <button key={chip.id} type="button" className="tw-chip" aria-pressed={bucket === chip.id} onClick={() => setBucket(chip.id)}>
              {chip.label}
              <span className="tw-chip__count" data-numeric>
                {count(chip.id)}
              </span>
            </button>
          ))}
        </div>
        <label className="tw-search">
          <Search size={16} aria-hidden="true" />
          <span className="visually-hidden">Search requests</span>
          <input type="search" placeholder="Search subject, section or room" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      </div>
      {loadError && <InlineError title="Couldn't load classroom requests" message={loadError} onRetry={onReload} />}
      {!requests && !loadError && <ClassSyncSkeleton layout="rows" label="Loading classroom requests" />}
      {requests?.length === 0 && (
        <div className="tw-card">
          <EmptyStateCard
            icon={Inbox}
            title="No classroom requests yet"
            detail="Need a different room? Pick a class and propose one."
            action={
              <Link className="button button--secondary" to="/teacher/change-requests/new">
                Pick a class
              </Link>
            }
          />
        </div>
      )}
      {requests && requests.length > 0 && shown.length === 0 && (
        <div className="tw-card">
          <EmptyStateCard icon={Inbox} title="No requests match" detail="Try another status or search." />
        </div>
      )}
      {shown.length > 0 && (
        <ul className="tw-request-list">
          {shown.map((item) => {
            const c = item.context.class;
            return (
              <li key={item.id} className="tw-card tw-request">
                <div className="tw-request__top">
                  <div>
                    <h2>
                      <span className="tw-code">{c.subject.code}</span> {c.subject.name}
                    </h2>
                    <p className="tw-muted" data-numeric>
                      {c.section.name} · {calendarDateLabel(c.date)} · {manilaTime(c.starts_at)}–{manilaTime(c.ends_at)}
                    </p>
                  </div>
                  <StatusBadge tone={requestTone[item.status]}>{requestLabel[item.status]}</StatusBadge>
                </div>
                <p className="tw-transition" aria-label={`Room change from ${c.room.name} to ${item.context.proposed_room.name}`}>
                  <span className="tw-pill">{c.room.name}</span>
                  <span aria-hidden="true">→</span>
                  <span className="tw-pill tw-pill--accent">{item.context.proposed_room.name}</span>
                </p>
                <p className="tw-request__reason">
                  <span className="tw-request__label">Your reason</span>
                  {item.reason}
                </p>
                {item.decision_note && (
                  <p className="tw-request__reason tw-request__decision">
                    <span className="tw-request__label">Administrator decision</span>
                    {item.decision_note}
                  </p>
                )}
                <Link
                  className="button button--ghost tw-request__open"
                  to={`/teacher/change-requests/detail?id=${encodeURIComponent(item.id)}`}
                  aria-label={`View details for ${c.subject.code}`}
                >
                  View details
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
