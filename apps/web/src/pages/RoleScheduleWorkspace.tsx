import { formatTime12h } from '../lib/time-format';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import { EmptyStateCard } from '../components/ui/EmptyStateCard';
import { ReminderBanner } from '../components/scheduling/ClassReminders';
import { TeacherRequestOverview } from '../components/scheduling/TeacherRequestOverview';
import { Button } from '../components/ui/Button';
import { ClassSessionDetails } from '../components/scheduling/ClassSessionDetails';
import { ExportIcsButton } from '../components/scheduling/ExportIcsButton';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { WakingNotice } from '../components/loading/WakingNotice';
import {
  addDays,
  calendarDateLabel,
  manilaTime,
  manilaToday,
  type CalendarOccurrence,
} from '../lib/calendar-model';
import { sessionRoomPath, teacherClassPath } from '../lib/session-room';
import { useScheduleWorkspace } from '../lib/use-schedule-workspace';
import {
  facultyDisplayName,
  presentationEnabled,
  presentationOnlyBuild,
} from '../lib/presentation-sample';
import { schedulingSandboxEnabled } from '../lib/scheduling-api';
import { periodLabel, shouldAnnounceConnectionLoss } from '../lib/workspace-context';
import { termLabel } from '../lib/student-presentation';
import type { UserRole } from '../types/ui';
import { suppliedAcademicProgramCatalog } from '../data/academic-program-catalog';
import { INSTITUTES, instituteCode } from '../lib/program-scope';
import { PublishedTimetable } from './PublishedTimetable';
import { PageHeader } from '../components/layout/PageHeader';
import { WorkspaceHeader } from '../components/workspace/Panels';
import { TeacherRequestsPanel } from './TeacherRequestsPanel';
import { WorkspaceSelect } from '../components/workspace/WorkspaceSelect';
import { FilterChips } from '../components/workspace/FilterChips';
import { useToast } from '../components/workspace/Toast';
import { LateStudentDrawer } from './LateStudentDrawer';
import { UpNextHero } from '../components/scheduling/UpNextHero';
import '../components/scheduling/week-grid.css';

const catalogInstitutes = new Map(
  suppliedAcademicProgramCatalog.map((program) => [program.id, instituteCode(program.institute)]),
);

export function RoleScheduleWorkspace({
  role,
  dashboard = false,
}: {
  role: UserRole;
  dashboard?: boolean;
}) {
  const w = useScheduleWorkspace(role, dashboard);
  const { context, change, data, records: allRecords, date, loading, error } = w;
  // Administrator-only Institute/Program view filters; Teachers and Students see their own scope.
  const [lateOpen, setLateOpen] = useState(false);
  const [toast, toaster] = useToast();
  const [institute, setInstitute] = useState('all');
  const [program, setProgram] = useState('all');
  const sectionPrograms = new Map((data?.sections ?? []).map((s) => [s.id, s.program_id]));
  const programIds = [...new Set(sectionPrograms.values())]
    .filter((id) => institute === 'all' || catalogInstitutes.get(id) === institute)
    .sort();
  // The Administrator campus timetable owns its own multi-variable ScheduleFilterBar on allRecords.
  const campus = role === 'administrator' && !dashboard;
  const records = role === 'administrator' && !campus && (institute !== 'all' || program !== 'all')
    ? allRecords.filter((o) => {
        const owner = sectionPrograms.get(o.section.id) ?? '';
        return (program === 'all' || owner === program)
          && (institute === 'all' || catalogInstitutes.get(owner) === institute);
      })
    : allRecords;
  const [expanded, setExpanded] = useState(false);
  const view = context.view ?? 'week';
  // Teachers read their term as a week matrix or agenda list.
  const teaching = role === 'teacher' && !dashboard;
  const isPresentation = context.mode === 'presentation';
  const isSample = schedulingSandboxEnabled || isPresentation;
  const settings = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<CalendarOccurrence | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const currentSelection = selected ? records.find((o) => o.id === selected.id) : undefined;
  const base = role === 'administrator' ? '/admin' : `/${role}`;
  const next = dashboard ? records.find((o) => Date.parse(o.ends_at) > now) : undefined;
  const agenda = records.filter(
    (o) => o.date === date && (!dashboard || Date.parse(o.ends_at) > now) && o.id !== next?.id,
  );
  const month = date.slice(0, 7),
    first = month + '-01',
    offset = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const count = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  ).getUTCDate();
  const week = addDays(date, -((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7));
  const weekRecords = records.filter((o) => o.date >= week && o.date < addDays(week, 7));
  const minute = (v: string) => Number(v.slice(11, 13)) * 60 + Number(v.slice(14, 16));
  const begin = Math.floor(Math.min(480, ...weekRecords.map((o) => minute(o.starts_at))) / 60) * 60;
  const finish =
    Math.ceil(
      Math.max(
        1080,
        ...weekRecords.map(
          (o) => minute(o.starts_at) + (Date.parse(o.ends_at) - Date.parse(o.starts_at)) / 60000,
        ),
      ) / 60,
    ) * 60;
  const section = data?.sections.find((s) => s.id === context.identity);
  const scopeLabel =
    role === 'administrator'
      ? 'Campus timetable'
      : role === 'teacher'
        ? facultyDisplayName(
            data?.teachers.find((t) => t.id === context.identity)?.name ??
              (!isSample
                ? (data?.teachers[0]?.name ?? 'Your teaching assignments')
                : 'Choose teacher'),
          )
        : (section?.custom_label ??
          (section
            ? `${section.program_id.toUpperCase()} ${section.year_level ?? ''}${section.section_letter ?? ''}`
            : 'Choose a sample'));
  function move(delta: number) {
    const d = new Date(first + 'T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + delta);
    change({ date: d.toISOString().slice(0, 10) });
  }
  const unpublished = data?.status === 'not-published';
  // Shared by the page header and the Administrator print heading.
  const campusTitle =
    context.mode === 'review' ? 'Timetable review' : isPresentation ? 'Sample timetable' : 'Published timetable';
  const campusMeta =
    data && !unpublished && context.mode === 'published'
      ? `${termLabel(data.calendar)}${data.revision ? ` · Rev ${data.revision}` : ''}`
      : scopeLabel;
  // Prefilled follow-ups exist only for the published university timetable.
  const teacherBoard = role === 'teacher' && dashboard && !isSample;
  const classActions =
    role === 'teacher' && !isSample && context.mode === 'published' && !!context.period;
  const nextRoomPath =
    next && sessionRoomPath(role, next.room.id, { period: context.period, date: next.date });
  return (
    <section
      className={`structured-calendar ux-calendar ${dashboard ? 'is-dashboard' : ''}${teacherBoard ? ' teacher-board' : ''}`}
      data-published-version={context.mode === 'published' ? (data?.version ?? '') : ''}
    >
      {campus && (
        <PageHeader
          title={campusTitle}
          meta={<span>{campusMeta}</span>}
          actions={
            <div className="page-header__actions">
              {context.mode !== 'review' && (
                <label className="header-period-select">
                  <span className="visually-hidden">Academic period</span>
                  <select
                    value={context.period}
                    onChange={(e) => change({ period: e.target.value, identity: '' })}
                  >
                    {!context.period && <option value="">Choose a period</option>}
                    {w.periods.map((p) => (
                      <option key={p.id} value={p.id}>
                        {periodLabel(p)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!isSample && (
                <nav aria-label="Schedule management" className="page-header__actions">
                  {data && !unpublished && !error && context.mode === 'published' && (
                    <Button variant="secondary" onClick={() => setLateOpen(true)}>
                      Add late student
                    </Button>
                  )}
                  <Link
                    className="button button--secondary"
                    to="/admin/schedule-manager/drafts?source=academic"
                  >
                    Review drafts
                  </Link>
                  <Link className="button" to="/admin/schedule-manager/create">
                    Generate timetable
                  </Link>
                </nav>
              )}
            </div>
          }
        />
      )}
      {dashboard && teacherBoard && (
        <WorkspaceHeader
          title="Your teaching day"
          description={calendarDateLabel(manilaToday())}
        />
      )}
      {dashboard && teacherBoard && <ReminderBanner role="teacher" />}
      {dashboard && !teacherBoard && (
        <PageHeader
          title={
            role === 'teacher'
              ? 'Your teaching day'
              : role === 'administrator'
                ? 'Published timetable'
                : 'Your day'
          }
          meta={<span>{calendarDateLabel(manilaToday())}</span>}
        />
      )}
      {teaching && (
        <PageHeader
          title="My teaching schedule"
          meta={
            <>
              <span>{scopeLabel}</span>
              {data && <span>{termLabel(data.calendar)}</span>}
            </>
          }
        />
      )}
      {(!campus || isSample) && (
      <div className="ux-context-bar">
        <span>
          {isPresentation
            ? `Read-only sample · ${scopeLabel ?? 'Loading'} · v1`
            : schedulingSandboxEnabled
              ? context.mode === 'review'
                ? `Sample · ${scopeLabel ?? 'Choose identity'} · Unpublished`
                : `Sample · ${role === 'administrator' ? 'Campus timetable' : (scopeLabel ?? 'Loading identity')}`
              : 'University timetable'}
          {loading ? ' · Loading…' : ''}
        </span>
        <div className="ux-context-controls" ref={settings}>
            {role === 'administrator' && !campus && (data?.sections.length ?? 0) > 0 && (
              <>
                <WorkspaceSelect
                  label="Institute"
                  showLabel
                  value={institute}
                  options={[{ value: 'all', label: 'All institutes' }, ...INSTITUTES.map((code) => ({ value: code, label: code }))]}
                  onChange={(value) => { setInstitute(value); setProgram('all'); }}
                />
                <WorkspaceSelect
                  label="Program"
                  showLabel
                  value={program}
                  options={[{ value: 'all', label: 'All programs' }, ...programIds.map((id) => ({ value: id, label: id.toUpperCase() }))]}
                  onChange={setProgram}
                />
                <FilterChips
                  filters={[
                    ...(institute !== 'all' ? [{ key: 'institute', label: 'Institute', value: institute, onClear: () => { setInstitute('all'); setProgram('all'); } }] : []),
                    ...(program !== 'all' ? [{ key: 'program', label: 'Program', value: program.toUpperCase(), onClear: () => setProgram('all') }] : []),
                  ]}
                  onClearAll={() => { setInstitute('all'); setProgram('all'); }}
                />
              </>
            )}
            {!campus && context.mode !== 'review' && (
              <label>
                <span className="ux-context-label">Academic period</span>
                <select
                  value={context.period}
                  onChange={(e) => change({ period: e.target.value, identity: '' })}
                >
                  {!context.period && <option value="">Choose a period</option>}
                  {w.periods.map((p) => (
                    <option key={p.id} value={p.id}>
                      {periodLabel(p)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {isSample && role !== 'administrator' && data && (
              <label>
                {role === 'teacher' ? 'Mock teacher' : 'Mock section'}
                <select
                  value={context.identity}
                  onChange={(e) => change({ identity: e.target.value })}
                >
                  {role === 'teacher'
                    ? data.teachers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))
                    : data.sections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.custom_label ??
                            `${s.program_id.toUpperCase()} ${s.year_level ?? ''}${s.section_letter ?? ''}`}
                        </option>
                      ))}
                </select>
              </label>
            )}
            {(schedulingSandboxEnabled || presentationEnabled) && (
              <details>
                <summary>Data source details</summary>
                <p>
                  {isPresentation
                    ? 'Versioned synthetic presentation, October–December 2026. No live synchronization or backend writes.'
                    : 'Local sample identities only. University records require verified identity.'}{' '}
                  Asia/Manila.
                </p>
                <label>
                  Schedule source
                  <select
                    value={context.mode}
                    onChange={(e) =>
                      change({
                        mode: e.target.value as 'published' | 'review' | 'presentation',
                        identity: '',
                        draft: '',
                      })
                    }
                  >
                    {!presentationOnlyBuild && (
                      <option value="published">Published timetables</option>
                    )}
                    {schedulingSandboxEnabled && (
                      <option value="review">Unpublished generated review</option>
                    )}
                    {presentationEnabled && (
                      <option value="presentation">Read-only presentation sample v1</option>
                    )}
                  </select>
                </label>
                {context.mode === 'review' && (
                  <label>
                    Generated calendar review
                    <select
                      value={context.draft}
                      onChange={(e) => change({ draft: e.target.value })}
                    >
                      <option value="">Choose a saved sample</option>
                      {w.drafts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </details>
            )}
        </div>
      </div>
      )}
      {w.notice && (
        <p role="status" className="ux-update">
          {w.notice}
        </p>
      )}
      {shouldAnnounceConnectionLoss(context.mode, w.connected, Boolean(data)) && (
        <p role="status">Updates interrupted. Last confirmed timetable shown; reconnecting.</p>
      )}
      {error && (
        <div role="alert" className="workspace-card">
          <h2>Couldn't load your timetable.</h2>
          <p>
            {w.errorStatus === 403 || w.errorStatus === 401
              ? isSample
                ? 'This timetable is not permitted for your current access. Choose an available sample.'
                : 'Your current account cannot access this timetable. Check your university membership or assigned schedule.'
              : w.errorStatus === 404
                ? isSample
                  ? 'That saved sample is unavailable. Choose another sample.'
                  : 'No published timetable was found for this period.'
                : w.errorStatus === 422
                  ? isPresentation
                    ? 'Choose an identity included in this presentation sample.'
                    : 'This sample needs valid academic calendar dates. Ask the Administrator to review its academic setup.'
                  : 'The timetable service is unavailable. Check the connection, then retry.'}
          </p>
          <Button variant="secondary" onClick={w.retry}>
            Retry
          </Button>
          {isPresentation && (
            <Button
              variant="secondary"
              onClick={() => change({ identity: role === 'student' ? 'syn-bsit-3-A' : '' })}
            >
              Reset sample identity
            </Button>
          )}
          {schedulingSandboxEnabled && (
            <Button
              variant="secondary"
              onClick={() => {
                const source = settings.current?.querySelector('details');
                if (source) source.open = true;
                settings.current?.querySelector('select')?.focus();
              }}
            >
              Change sample
            </Button>
          )}
          {presentationEnabled && !isPresentation && (
            <Button
              variant="secondary"
              onClick={() => change({ mode: 'presentation', identity: '', draft: '' })}
            >
              Open read-only presentation
            </Button>
          )}
          <details className="ux-error-details">
            <summary>Technical details</summary>
            <p>{error}</p>
          </details>
        </div>
      )}
      <WakingNotice show={w.status === 'waking'} pending={w.status === 'loading_initial'} />
      {loading && !data && <ClassSyncSkeleton layout="timetable" label="Loading your timetable" />}
      {!loading && !error && (unpublished || !data) && (
        <div className="workspace-card ux-empty">
          {presentationEnabled && !isPresentation && (
            <Button
              variant="secondary"
              onClick={() => change({ mode: 'presentation', identity: '', draft: '' })}
            >
              Open read-only presentation
            </Button>
          )}
          <h2>
            {unpublished
              ? 'No timetable published yet'
              : context.mode === 'review'
                ? 'No generated sample yet'
                : 'Choose an available timetable'}
          </h2>
          <p>
            {unpublished
              ? 'Choose another sample period above or open an existing generated sample.'
              : context.mode === 'review'
                ? 'An Administrator can generate and save a sample, or you can return to published timetables.'
                : 'Choose an academic period above. Missing records are never replaced by invented classes.'}
          </p>
          {schedulingSandboxEnabled &&
            (context.mode === 'review' ? (
              <div className="draft-actions">
                <Button variant="secondary" onClick={() => change({ mode: 'published' })}>
                  Choose published timetable
                </Button>
                <Link to="/dev/role-preview?returnTo=/admin/ai-scheduling">Set up a sample</Link>
              </div>
            ) : (
              <Button variant="secondary" onClick={() => change({ mode: 'review' })}>
                Open a sample timetable
              </Button>
            ))}
        </div>
      )}
      {dashboard &&
        data &&
        !unpublished &&
        !error &&
        !loading &&
        !records.some((o) => o.date === date) && (
          <p className="ux-day-empty" role="status">
            No classes today.
          </p>
        )}
      {dashboard && next && !error && (
        <UpNextHero
          label={role === 'teacher' ? 'Next teaching assignment' : 'Next class'}
          status={
            Date.parse(next.starts_at) <= now
              ? 'In progress'
              : role === 'teacher'
                ? 'Teaching next'
                : 'Next class'
          }
          next={{
            time: `${manilaTime(next.starts_at)}–${manilaTime(next.ends_at)}`,
            date: calendarDateLabel(next.date),
            code: next.subject.code,
            title: next.subject.name,
            room: next.room.name,
            place: `${next.room.building}${next.room.floor ? ` · ${next.room.floor}` : ''}`,
            context: `${role === 'student' ? `${facultyDisplayName(next.teacher.name)} · ` : ''}${next.section.name}`,
            changed: next.changed,
            onOpen: () => setSelected(next),
          }}
          actions={
            <>
              {classActions && (
                <>
                  <Link className="button" to={teacherClassPath('room-change', context.period, next)}>
                    Request room change
                  </Link>
                  <Link
                    className="button button--secondary"
                    to={teacherClassPath('issue', context.period, next)}
                  >
                    Report room issue
                  </Link>
                </>
              )}
              <Link
                // The room-change action is the primary one when it is offered.
                className={classActions ? 'button button--secondary' : 'button'}
                to={base + '/schedule'}
              >
                Open Schedule
              </Link>
              {nextRoomPath && (
                <Link className="button button--secondary" to={nextRoomPath}>
                  Room Details
                </Link>
              )}
            </>
          }
        />
      )}
      {dashboard && data && !unpublished && !next && !loading && !error && (
        <div className="workspace-card ux-empty">
          <EmptyStateCard
            icon={CalendarCheck}
            title={
              records.some((o) => o.date === manilaToday())
                ? 'You’re done for today'
                : 'No upcoming classes'
            }
            action={
              <Link className="button button--secondary" to={base + '/schedule'}>
                Open schedule
              </Link>
            }
          />
        </div>
      )}
      {lateOpen && data && (
        <LateStudentDrawer
          period={context.period}
          sections={data.sections.map((section) => ({
            id: section.id,
            program: section.program_id,
            year: section.year_level ?? null,
            label:
              section.custom_label ??
              `${section.program_id.toUpperCase()} ${section.year_level ?? ''}${section.section_letter ?? ''}`,
          }))}
          onClose={() => setLateOpen(false)}
          onAdded={toast}
        />
      )}
      {toaster}
      {campus && data && !unpublished && !error && (
        <PublishedTimetable
          records={allRecords}
          sectionPrograms={sectionPrograms}
          date={date}
          onDate={(value) => change({ date: value })}
          printHeading={{ title: campusTitle, meta: campusMeta }}
          exportable={context.mode === 'published' && !loading}
          loading={loading}
          onSelect={setSelected}
        />
      )}
      {teaching && data && !unpublished && !error && (
        <PublishedTimetable
          role="teacher"
          records={records}
          date={date}
          onDate={(value) => change({ date: value })}
          exportable={context.mode === 'published' && !loading}
          loading={loading}
          onSelect={setSelected}
        />
      )}
      {/* Not routed: Students use StudentSchedule. Kept for the shared date-context behaviour. */}
      {!campus && !teaching && !dashboard && data && !unpublished && (
        <>
          <div className="calendar-toolbar">
            <Button variant="secondary" aria-label="Previous month" onClick={() => move(-1)}>
              <ChevronLeft size={18} />
            </Button>
            <h2>
              {new Date(first + 'T00:00:00Z').toLocaleDateString('en', {
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC',
              })}
            </h2>
            <Button variant="secondary" aria-label="Next month" onClick={() => move(1)}>
              <ChevronRight size={18} />
            </Button>
            <Button variant="secondary" onClick={() => change({ date: manilaToday() })}>
              Today
            </Button>
          </div>
          {context.mode === 'published' && !error && !loading && (
            <ExportIcsButton records={records} role={role} view={view} date={date} />
          )}
          <div className="calendar-view-options">
            <Button
              className="calendar-mobile-expand"
              variant="secondary"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? 'Compact week' : 'Expand month'}
            </Button>
            <label className="calendar-desktop-view">
              View
              <select
                value={view}
                onChange={(e) => change({ view: e.target.value as 'day' | 'week' | 'month' })}
              >
                <option value="day">Day</option>
                <option value="week">Week</option>
                <option value="month">Month</option>
              </select>
            </label>
          </div>
          <div
            className={`calendar-month ${expanded ? 'is-expanded' : ''} ${view !== 'month' ? 'desktop-week-view' : ''}`}
            role="group"
            aria-label="Select a date"
          >
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <span key={d}>{d}</span>
            ))}
            {Array.from({ length: offset }, (_, i) => (
              <span key={'blank' + i} />
            ))}
            {Array.from({ length: count }, (_, i) => {
              const d = `${month}-${String(i + 1).padStart(2, '0')}`,
                n = records.filter((o) => o.date === d).length;
              return (
                <button
                  key={d}
                  aria-pressed={d === date}
                  aria-label={`${calendarDateLabel(d)}, ${n} classes`}
                  onClick={() => change({ date: d })}
                >
                  <time dateTime={d}>{i + 1}</time>
                  {n > 0 && <span className="calendar-dot" />}
                </button>
              );
            })}
          </div>
          <div className="ux-week-navigation">
            <Button
              variant="ghost"
              aria-label="Previous week"
              onClick={() => change({ date: addDays(date, -7) })}
            >
              <ChevronLeft size={16} />
            </Button>
            <div className="calendar-week-strip" role="group" aria-label="Selected week">
              {Array.from({ length: 7 }, (_, i) => {
                const d = addDays(week, i);
                return (
                  <button
                    key={d}
                    aria-label={calendarDateLabel(d)}
                    aria-pressed={d === date}
                    onClick={() => change({ date: d })}
                  >
                    <span>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i]}</span>
                    <strong>{Number(d.slice(-2))}</strong>
                    {records.some((o) => o.date === d) && <span className="calendar-dot" />}
                  </button>
                );
              })}
            </div>
            <Button
              variant="ghost"
              aria-label="Next week"
              onClick={() => change({ date: addDays(date, 7) })}
            >
              <ChevronRight size={16} />
            </Button>
          </div>
          {view === 'week' && (
            <div className="calendar-week-grid" role="region" aria-label="Weekly timetable">
              <div className="calendar-hour-axis" aria-hidden="true">
                <strong>Time</strong>
                <div style={{ height: finish - begin }}>
                  {Array.from({ length: (finish - begin) / 60 + 1 }, (_, i) => (
                    <span key={i} style={{ top: i * 60 }}>
                      {formatTime12h(begin + i * 60)}
                    </span>
                  ))}
                </div>
              </div>
              {Array.from({ length: 7 }, (_, i) => {
                const d = addDays(week, i);
                return (
                  <div key={d}>
                    <button
                      className="calendar-week-heading"
                      aria-pressed={d === date}
                      onClick={() => change({ date: d })}
                    >
                      {calendarDateLabel(d)}
                    </button>
                    <div className="calendar-time-track" style={{ height: finish - begin }}>
                      {weekRecords
                        .filter((o) => o.date === d)
                        .map((o) => (
                          <button
                            className="calendar-time-block"
                            key={o.id}
                            style={{
                              top: minute(o.starts_at) - begin,
                              height: (Date.parse(o.ends_at) - Date.parse(o.starts_at)) / 60000,
                            }}
                            onClick={() => setSelected(o)}
                          >
                            <span>
                              {manilaTime(o.starts_at)}–{manilaTime(o.ends_at)}
                            </span>
                            <strong>{o.subject.name}</strong>
                            <small>{o.room.name}</small>
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
      {!campus &&
        !teaching &&
        data &&
        !unpublished &&
        !error &&
        (!dashboard || agenda.length > 0 || !next) && (
        <section className="ux-agenda" aria-live="polite">
          <div className="ux-section-heading">
            <h2>{dashboard ? 'Remaining today' : calendarDateLabel(date)}</h2>
            {dashboard && <Link to={base + '/schedule'}>Full schedule</Link>}
          </div>
          {loading ? (
            <ClassSyncSkeleton rows={2} label="Loading selected day" />
          ) : agenda.length ? (
            agenda.map((o) => (
              <button className="ux-agenda-row" key={o.id} onClick={() => setSelected(o)}>
                <span className="ux-agenda-time">
                  {manilaTime(o.starts_at)}
                  <small>{manilaTime(o.ends_at)}</small>
                </span>
                <span>
                  <strong>{o.subject.name}</strong>
                  <span>
                    {o.room.name}
                    {!dashboard ? ` · ${facultyDisplayName(o.teacher.name)}` : ''}
                  </span>
                  {o.changed && <small className="ux-update">Schedule changed</small>}
                </span>
                <ChevronRight size={16} />
              </button>
            ))
          ) : (
            <EmptyStateCard
              icon={CalendarCheck}
              title={
                dashboard
                  ? records.some((o) => o.date === date)
                    ? 'Nothing else today'
                    : 'No classes today'
                  : 'No classes on this date'
              }
            />
          )}
        </section>
      )}
      {role === 'teacher' && dashboard && isSample && <TeacherRequestOverview />}
      {teacherBoard && (
        <TeacherRequestsPanel
          period={context.period}
          today={records.filter((o) => o.date === date).length}
          weekMinutes={weekRecords.reduce(
            (sum, o) => sum + (Date.parse(o.ends_at) - Date.parse(o.starts_at)) / 60000,
            0,
          )}
        />
      )}
      {currentSelection && (
        <ClassSessionDetails
          session={currentSelection}
          role={role}
          sample={isSample}
          period={context.period}
          presentation={isPresentation}
          published={context.mode === 'published'}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  );
}
