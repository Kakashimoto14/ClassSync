import { useEffect, useState, type FormEvent } from 'react';
import { institutionalRequest } from '../lib/institutional-api';
import { Button } from '../components/ui/Button';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import type { UserRole } from '../types/ui';
import { Megaphone } from 'lucide-react';
import { PageHeader } from '../components/layout/PageHeader';
import { EmptyPanel } from '../components/workspace/Panels';
import './triage.css';
import { FailureBanner } from '../components/ui/AlertBanner';
import { useFailure } from '../lib/failure';
import { useFieldErrors } from '../lib/field-errors';

interface Announcement {
  id: string;
  title: string;
  body: string;
  audience: UserRole[];
  revision: number;
  updated_at: string;
}
const audiences: UserRole[] = ['student', 'teacher', 'administrator'];

export function AnnouncementsPage({ role }: { role: UserRole }) {
  const fields = useFieldErrors();
  const [rows, setRows] = useState<Announcement[] | null>(null);
  const [error, setError] = useFailure();
  const [formError, setFormError] = useFailure();
  const [notice, setNotice] = useState('');
  const [refresh, reload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [editing, edit] = useState<Announcement | null>(null);
  const [composing, setComposing] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<UserRole[]>(['student', 'teacher']);
  useEffect(() => {
    const controller = new AbortController();
    setRows(null);
    setError('');
    institutionalRequest<{ announcements: Announcement[] }>('community/announcements', {
      role,
      signal: controller.signal,
    })
      .then((value) => {
        if (!controller.signal.aborted) setRows(value.announcements);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, [role, refresh, setError]);
  function clear() {
    edit(null);
    setComposing(false);
    setTitle('');
    setBody('');
    setAudience(['student', 'teacher']);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setFormError('');
    setNotice('');
    try {
      await institutionalRequest<Announcement>(
        'community/announcements' + (editing ? `/${editing.id}` : ''),
        {
          role,
          method: editing ? 'PATCH' : 'POST',
          body: {
            title,
            body,
            audience,
            ...(editing ? { expected_revision: editing.revision } : {}),
          },
        },
      );
      clear();
      setNotice(editing ? 'Announcement updated.' : 'Announcement published.');
      reload((value) => value + 1);
    } catch (failure) {
      if (!fields.place(failure)) setFormError(failure, 'Announcement not confirmed.');
      if ([401, 403].includes((failure as { status?: number }).status ?? 0)) setRows(null);
    } finally {
      setBusy(false);
    }
  }
  async function archive(row: Announcement) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await institutionalRequest(
        `community/announcements/${row.id}?expected_revision=${row.revision}`,
        { role, method: 'DELETE' },
      );
      if (editing?.id === row.id) clear();
      setNotice('Announcement archived.');
      reload((value) => value + 1);
    } catch (failure) {
      setError(failure, 'Archive not confirmed.');
      if ([401, 403].includes((failure as { status?: number }).status ?? 0)) setRows(null);
    } finally {
      setBusy(false);
    }
  }
  const campus = role === 'administrator';
  const refreshButton = (
    <Button variant="secondary" disabled={busy} onClick={() => reload((value) => value + 1)}>
      Refresh announcements
    </Button>
  );
  // Create is the page's one solid action, so it sits in the header beside Refresh.
  const createButton = (
    <Button
      type="button"
      aria-expanded={composing}
      aria-controls="announcement-composer"
      onClick={() => setComposing((open) => !open)}
    >
      Create announcement
    </Button>
  );
  const articles = rows?.map((row) => (
    <article className={campus ? undefined : 'workspace-card'} key={row.id}>
      <h2 style={{ overflowWrap: 'anywhere' }}>{row.title}</h2>
      <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{row.body}</p>
      <small>
        Updated{' '}
        {new Intl.DateTimeFormat('en-PH', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Asia/Manila',
        }).format(new Date(row.updated_at))}
      </small>
      {campus && (
        <div className="draft-actions">
          <Button
            disabled={busy}
            variant="secondary"
            onClick={() => {
              edit(row);
              setTitle(row.title);
              setBody(row.body);
              setAudience(row.audience);
            }}
          >
            Edit <span className="visually-hidden">{row.title}</span>
          </Button>
          <Button
            disabled={busy}
            variant="ghost"
            className="quiet-danger"
            onClick={() => void archive(row)}
          >
            Archive <span className="visually-hidden">{row.title}</span>
          </Button>
        </div>
      )}
    </article>
  ));
  return (
    <section className={campus ? 'triage' : 'workspace-card'} aria-busy={busy}>
      {campus ? (
        <PageHeader
          title="Announcements"
          meta={<span>Current notices from your university.</span>}
          actions={
            <>
              {refreshButton}
              {!editing && createButton}
            </>
          }
        />
      ) : (
        <>
          <h1>Announcements</h1>
          <p>Current notices from your university.</p>
        </>
      )}
      <FailureBanner failure={error} />
      {notice && <p role="status">{notice}</p>}
      {!campus && refreshButton}
      {campus && (
        <div className="notice-composer">
          {editing && <h2>Edit announcement</h2>}
          <form
            id="announcement-composer"
            hidden={!composing && !editing}
            ref={fields.ref}
            noValidate
            onSubmit={fields.submit(save)}
            className="academic-create-period"
          >
            <label htmlFor="announcement-title">Title</label>
            <input
              id="announcement-title"
              name="title"
              maxLength={120}
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={busy}
            />
            <label htmlFor="announcement-body">Message</label>
            <textarea
              id="announcement-body"
              name="body"
              maxLength={3000}
              required
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              disabled={busy}
            />
            <fieldset disabled={busy}>
              <legend>Who should see this?</legend>
              {audiences.map((item) => (
                <label key={item}>
                  <input
                    type="checkbox"
                    checked={audience.includes(item)}
                    onChange={(e) =>
                      setAudience((current) =>
                        e.target.checked
                          ? [...current, item]
                          : current.filter((value) => value !== item),
                      )
                    }
                  />
                  {item === 'administrator'
                    ? 'Administrators'
                    : item === 'teacher'
                      ? 'Teachers'
                      : 'Students'}
                </label>
              ))}
            </fieldset>
            <FailureBanner failure={formError} />
            <Button loading={busy} disabled={busy || !audience.length}>
              {busy ? 'Saving…' : editing ? 'Save announcement' : 'Publish announcement'}
            </Button>
            {editing && (
              <Button type="button" variant="secondary" onClick={clear} disabled={busy}>
                Cancel editing
              </Button>
            )}
          </form>
        </div>
      )}
      {!rows && !error && <ClassSyncSkeleton layout="table" label="Loading announcements" />}
      {rows?.length === 0 &&
        (campus ? (
          <EmptyPanel icon={Megaphone} title="No announcements yet">
            Notices you publish with Create announcement appear here, and show for the roles you
            choose.
          </EmptyPanel>
        ) : (
          <p>No announcements yet. New notices from your university appear here.</p>
        ))}
      {campus && rows?.length ? <div className="notice-list">{articles}</div> : articles}
    </section>
  );
}
