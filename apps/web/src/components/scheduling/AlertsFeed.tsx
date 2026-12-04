import { useCallback, useState, type ReactNode } from 'react';
import { announcementsQuery, type Notice } from '../../lib/facility-issues';
import { isDenied, useAppQuery, useAuthorityKey } from '../../lib/app-query';
import { calendarDateLabel, type CalendarOccurrence } from '../../lib/calendar-model';
import { timeRange } from '../../lib/student-presentation';
import { ClassSyncSkeleton } from '../loading/ClassSyncLoading';
import { InlineError } from '../ui/InlineError';
import { Button } from '../ui/Button';
import { StatusPill } from '../workspace/StatusPill';
import { FilterChips } from '../workspace/FilterChips';
import { AlertTriangle, CheckCircle2, Megaphone } from 'lucide-react';
import { EmptyStateCard } from '../ui/EmptyStateCard';
import './alerts-feed.css';

/** Which entries this person has marked read, kept on this device only. */
function useReadKeys(role: string) {
  const storeKey = `classsync.alerts-read.${role}`;
  const [read, setRead] = useState<string[]>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(storeKey) ?? '[]');
      return Array.isArray(stored) ? stored.filter((item) => typeof item === 'string') : [];
    } catch {
      return [];
    }
  });
  const save = useCallback(
    (next: string[]) => {
      setRead(next);
      try {
        localStorage.setItem(storeKey, JSON.stringify(next.slice(-300)));
      } catch {
        // The choice then lasts for this visit only.
      }
    },
    [storeKey],
  );
  return [read, save] as const;
}

const published = (value: string) =>
  new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'Asia/Manila' }).format(
    new Date(value),
  );

/**
 * Published class changes and tenant announcements in one list, newest date first. The
 * server scopes both: the timetable to this identity, announcements to tenant and audience.
 */
export function AlertsFeed({
  role,
  changes,
  scheduleReady,
  action,
}: {
  role: 'student' | 'teacher';
  changes: CalendarOccurrence[];
  scheduleReady: boolean;
  action: (item: CalendarOccurrence) => ReactNode;
}) {
  const authority = useAuthorityKey();
  const [read, saveRead] = useReadKeys(role);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const query = useAppQuery<Notice[]>(announcementsQuery(authority, role));
  const failed = !!query.error && (!query.data || isDenied(query.error));
  const notices = failed ? null : (query.data ?? null);

  const entries = [
    ...changes.map((item) => ({
      key: `change:${item.id}`,
      at: Date.parse(item.starts_at),
      urgent: true,
      node: (
        <>
          <p className="alert-entry__label">
            <AlertTriangle size={15} aria-hidden="true" />
            Urgent · Class change
          </p>
          <h3>{item.subject.name}</h3>
          <p>
            {calendarDateLabel(item.date)} · {timeRange(item.starts_at, item.ends_at)}
          </p>
          <p>
            Current classroom: {item.room.name} · {item.section.name}
          </p>
          {action(item)}
        </>
      ),
    })),
    ...(notices ?? []).map((item) => ({
      key: `notice:${item.id}`,
      at: Date.parse(item.updated_at),
      urgent: false,
      node: (
        <>
          <p className="alert-entry__label">
            <Megaphone size={15} aria-hidden="true" />
            Announcement
          </p>
          <h3>{item.title}</h3>
          <p className="alert-entry__body">{item.body}</p>
          <p className="muted">Updated {published(item.updated_at)}</p>
        </>
      ),
    })),
  ].sort((a, b) => b.at - a.at);
  const unread = entries.filter((entry) => !read.includes(entry.key));
  const shown = unreadOnly ? unread : entries;

  function card(urgent: boolean) {
    const list = shown.filter((entry) => entry.urgent === urgent);
    const Icon = urgent ? AlertTriangle : Megaphone;
    const heading = urgent ? 'Schedule changes' : 'Campus notices';
    const id = urgent ? 'alerts-changes-heading' : 'alerts-notices-heading';
    const loading = urgent ? !scheduleReady : !notices && !failed;
    return (
      <section className="alerts-card" aria-labelledby={id}>
        <h2 id={id}>
          <Icon size={18} aria-hidden="true" /> {heading}
        </h2>
        {loading ? (
          <ClassSyncSkeleton rows={1} label={`Loading ${heading.toLowerCase()}`} />
        ) : list.length ? (
          list.map((entry) => {
            const isRead = read.includes(entry.key);
            return (
              <article
                className={`alert-entry alert-entry--${entry.urgent ? 'urgent' : 'notice'}`}
                key={entry.key}
                data-read={isRead || undefined}
              >
                {!isRead && (
                  <p className="alert-entry__new">
                    <StatusPill tone="info">New</StatusPill>
                  </p>
                )}
                {entry.node}
                {!isRead && (
                  <Button
                    variant="ghost"
                    aria-label="Mark this alert read"
                    onClick={() => saveRead([...read, entry.key])}
                  >
                    Mark read
                  </Button>
                )}
              </article>
            );
          })
        ) : (
          <EmptyStateCard
            icon={urgent ? CheckCircle2 : Megaphone}
            title={urgent ? 'All caught up — no schedule changes' : 'No active announcements'}
          />
        )}
      </section>
    );
  }

  return (
    <div className="alerts-feed">
      {failed && (
        <InlineError
          title="Couldn't load announcements"
          message="Class changes from your timetable are still listed."
          retryLabel="Retry announcements"
          onRetry={() => void query.refetch()}
        />
      )}
      {entries.length > 0 && (
        <div className="alerts-toolbar">
          <div className="segmented" role="group" aria-label="Show alerts">
            <button type="button" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>
              All <span>{entries.length}</span>
            </button>
            <button type="button" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>
              Unread <span>{unread.length}</span>
            </button>
          </div>
          <Button
            variant="ghost"
            disabled={!unread.length}
            onClick={() => saveRead([...new Set([...read, ...entries.map((entry) => entry.key)])])}
          >
            Mark all read
          </Button>
        </div>
      )}
      <FilterChips
        filters={unreadOnly ? [{ key: 'unread', label: 'Show', value: 'Unread only', onClear: () => setUnreadOnly(false) }] : []}
        onClearAll={() => setUnreadOnly(false)}
      />
      {unreadOnly && entries.length > 0 && !unread.length && (
        <p role="status">You are all caught up. Nothing unread.</p>
      )}
      {card(true)}
      {card(false)}
    </div>
  );
}
