import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Tabs, TabPanel } from '../components/ui/Tabs';
import type { AcademicPeriod } from '../lib/academic-api';
import { loadSchedulingReport, type SchedulingReport } from '../lib/admin-operations-api';
import { downloadCsv, toCsv, type CsvValue } from '../lib/csv';
import { Button } from '../components/ui/Button';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { DataTable, type Column } from '../components/ui/DataTable';
import { Meter } from '../components/ui/Meter';
import { WorkspaceHeader, ErrorPanel } from '../components/workspace/Panels';
import { MetricStrip } from '../components/workspace/MetricStrip';
import { WorkspaceSelect } from '../components/workspace/WorkspaceSelect';
import { MetaDetails } from '../components/layout/MetaDetails';
import './admin-operations.css';
import { LiveRoomStatus } from './LiveRoomStatus';
import { fetchPeriods } from '../lib/admin-queries';
import { useAppQueryClient, useAuthorityKey } from '../lib/app-query';
import { pickPeriod, setActivePeriod } from '../lib/active-period';
import '../components/ui/tabs.css';

const hours = (minutes: number) => Math.round((minutes / 60) * 10) / 10;
/** Figures read with thousands separators: 2,460, not 2460. Exports keep the raw numbers. */
const grouped = new Intl.NumberFormat('en-US');
const n = (value: number) => grouped.format(value);
const share = (value: number | null) => (value === null ? 'Not available' : `${value}%`);
/** Stored room types are identifiers: `computer_lab` reads as "Computer Lab". */
const typeLabel = (value: string) =>
  value.replace(/(^|_)([a-z])/g, (_, gap: string, letter: string) =>
    (gap ? ' ' : '') + letter.toUpperCase(),
  );

function ReportTable({
  title,
  file,
  header,
  rows,
  empty,
}: {
  title: string;
  file: string;
  header: string[];
  rows: CsvValue[][];
  empty: string;
}) {
  const meterColumn = (name: string) => name === 'Utilization' || name === 'Load';
  const columns: Column<CsvValue[]>[] = header.map((name, column) => ({
    header: name,
    numeric: !meterColumn(name) && rows.some((row) => typeof row[column] === 'number'),
    cell: (row) => {
      const value = row[column];
      if (!meterColumn(name)) return <span>{typeof value === 'number' ? n(value) : (value ?? '—')}</span>;
      // Faculty load is over the limit above 100%; rooms are crowded above 90%.
      return (
        <Meter
          label={`${row[0]} ${name.toLowerCase()}`}
          value={typeof value === 'string' && value.endsWith('%') ? parseFloat(value) : null}
          high={name === 'Load' ? 85 : 70}
          over={name === 'Load' ? 100 : 90}
        />
      );
    },
  }));
  return (
    <section aria-label={title}>
      <div className="section-bar">
        <h2>{title}</h2>
        {rows.length > 0 && (
          <Button
            variant="secondary"
            aria-label={`Download ${title} as CSV`}
            onClick={() => downloadCsv(file, toCsv(header, rows))}
          >
            Download CSV
          </Button>
        )}
      </div>
      {rows.length ? (
        <DataTable
          label={title}
          columns={columns}
          rows={rows}
          rowKey={(_, index) => String(index)}
          // Seven or more columns wrap their headings so the last one stays on screen.
          className={header.length >= 7 ? 'table--dense' : ''}
          scroll
        />
      ) : (
        <p className="muted">{empty}</p>
      )}
    </section>
  );
}

export function ReportsPage({
  utilization: startLive = false,
  title = 'Reports',
}: {
  /** The old Room Utilization address opens on the Live now tab. */
  utilization?: boolean;
  title?: string;
}) {
  const [search, setSearch] = useSearchParams();
  const [tab, setTab] = useState<'reports' | 'live'>(() =>
    startLive || search.get('tab') === 'live' ? 'live' : 'reports',
  );
  const utilization = tab === 'live';
  const chooseTab = (next: string) => {
    setTab(next as 'reports' | 'live');
    setSearch(
      (current) => {
        const copy = new URLSearchParams(current);
        if (next === 'live') copy.set('tab', 'live');
        else copy.delete('tab');
        return copy;
      },
      { replace: true },
    );
  };
  const [periods, setPeriods] = useState<AcademicPeriod[]>([]);
  const [periodId, setPeriodId] = useState('');
  const [report, setReport] = useState<SchedulingReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<'rooms' | 'faculty' | 'programs'>('rooms');

  const client = useAppQueryClient();
  const authority = useAuthorityKey();
  useEffect(() => {
    let ignore = false;
    fetchPeriods(client, authority, true)
      .then((result) => {
        if (ignore) return;
        setPeriods(result.periods);
        setPeriodId((current) => current || pickPeriod(result.periods.map((item) => item.id), '', result.periods[0]?.id ?? ''));
        if (!result.periods.length) setLoading(false);
      })
      .catch((cause: unknown) => {
        if (ignore) return;
        setError(cause instanceof Error ? cause.message : 'Periods could not be loaded.');
        setLoading(false);
      });
    return () => { ignore = true; };
  }, [attempt, client, authority]);

  useEffect(() => {
    if (!periodId) return;
    let ignore = false;
    setLoading(true);
    setError('');
    setReport(null);
    loadSchedulingReport(periodId)
      .then((value) => { if (!ignore) setReport(value); })
      .catch((cause: unknown) => {
        if (!ignore) setError(cause instanceof Error ? cause.message : 'The report could not be loaded.');
      })
      .finally(() => { if (!ignore) setLoading(false); });
    return () => { ignore = true; };
  }, [periodId, attempt]);

  const available = report?.rooms.reduce((sum, room) => sum + room.available_minutes, 0) ?? 0;
  const booked = report?.rooms.reduce((sum, room) => sum + room.booked_minutes, 0) ?? 0;
  const groupRows = (items: SchedulingReport['buildings']) =>
    items.map((item) => [
      item.name,
      item.rooms,
      hours(item.booked_minutes),
      hours(item.available_minutes),
      hours(item.restricted_minutes),
      share(item.utilization),
    ]);
  const groupHeader = ['Rooms', 'Booked hours', 'Available hours', 'Restricted hours', 'Utilization'];
  const slug = report?.period.id.slice(0, 8) ?? 'period';

  return (
    <div className="ws-page admin-ops">
      <WorkspaceHeader
        title={title}
        description={
          report ? (
            <span role="status">
              {report.published
                ? `Published revision ${report.published.revision} of this period.`
                : 'This period has no published timetable, so its faculty loads and class counts are empty.'}
            </span>
          ) : (
            'Room use, faculty load and program distribution for one academic period.'
          )
        }
        actions={
          <>
            <WorkspaceSelect
              label="Academic period"
              value={periodId}
              options={periods.map((period) => ({
                value: period.id,
                label: `${period.title}${period.archived_at ? ' (Archived)' : ''}`,
              }))}
              placeholder={periods.length ? 'Choose a period' : 'No periods saved'}
              disabled={!periods.length}
              onChange={(value) => {
                setPeriodId(value);
                setActivePeriod(value);
              }}
            />
            <Button variant="secondary" disabled={loading} onClick={() => setAttempt((value) => value + 1)}>
              Refresh report
            </Button>
          </>
        }
      />
      <Tabs
        label="Report sections"
        idPrefix="reports"
        value={tab}
        onChange={chooseTab}
        items={[
          { id: 'reports', label: 'Reports' },
          { id: 'live', label: 'Live now' },
        ]}
      />
      <TabPanel idPrefix="reports" id={tab} active>
      {loading && <ClassSyncSkeleton label="Loading report" />}
      {error && (
        <ErrorPanel
          title={periodId ? "Couldn't load the report" : "Couldn't load academic periods"}
          message={error}
          fix="Nothing was changed. Retry to load the current figures."
          onRetry={() => {
            setError('');
            setAttempt((value) => value + 1);
          }}
        />
      )}
      {report && utilization && <LiveRoomStatus key={report.period.id} report={report} />}
      {report && (
        <>
          <MetricStrip
            label="Report summary"
            items={[
              { label: 'Schedulable rooms', value: n(report.rooms.length), hint: `${report.buildings.length} buildings` },
              {
                label: 'Overall room utilization',
                value: share(available ? Math.round((booked * 1000) / available) / 10 : null),
                hint: `${n(hours(booked))} of ${n(hours(available))} hours`,
              },
              { label: 'Instructors', value: n(report.faculty.length), hint: 'With a record this period' },
              { label: 'Scheduled sections', value: n(report.sections.length), hint: 'With a published class' },
            ]}
          />
          <MetaDetails summary="How utilization is calculated">
            {report.basis ? (
              <p>
                Utilization covers {report.basis.instructional_dates} instructional dates,{' '}
                {report.basis.effective_start} to {report.basis.effective_end}: published class time
                divided by operating hours less active room restrictions. Rooms are shared, so every
                published timetable dated in this range counts.
              </p>
            ) : (
              <p>Save a period calendar to calculate room utilization.</p>
            )}
          </MetaDetails>
        </>
      )}
      {report && !utilization && (
        <div className="segmented" role="group" aria-label="Report view">
          {([['rooms', 'Rooms'], ['faculty', 'Faculty'], ['programs', 'Programs and sections']] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {report && (
        <>
          {(utilization || view === 'rooms') && <>
          <ReportTable
            title="Utilization by building"
            file={`utilization-buildings-${slug}.csv`}
            header={['Building', ...groupHeader]}
            rows={groupRows(report.buildings)}
            empty="No rooms to summarize."
          />
          <ReportTable
            title="Utilization by room type"
            file={`utilization-room-types-${slug}.csv`}
            header={['Room type', ...groupHeader]}
            rows={groupRows(report.room_types).map(([type, ...rest]) => [
              typeLabel(String(type)),
              ...rest,
            ])}
            empty="No rooms to summarize."
          />
          <ReportTable
            title="Room utilization"
            file={`utilization-rooms-${slug}.csv`}
            header={['Room', 'Building', 'Type', 'Booked hours', 'Available hours', 'Restricted hours', 'Utilization']}
            rows={report.rooms.map((room) => [
              room.name, room.building, typeLabel(room.room_type), hours(room.booked_minutes),
              hours(room.available_minutes), hours(room.restricted_minutes), share(room.utilization),
            ])}
            empty="No rooms to summarize."
          />
          </>}
          {!utilization && (
            <>
              {view === 'faculty' && <ReportTable
                title="Faculty weekly load"
                file={`faculty-load-${slug}.csv`}
                header={['Instructor', 'Status', 'Weekly hours', 'Maximum hours', 'Load', 'Sessions']}
                rows={report.faculty.map((member) => [
                  member.name,
                  member.active ? 'Active' : 'Inactive',
                  hours(member.weekly_minutes),
                  member.max_weekly_minutes === null ? 'Not set' : hours(member.max_weekly_minutes),
                  share(member.load),
                  member.sessions,
                ])}
                empty="No faculty records in this period."
              />}
              {view === 'programs' && <>
              <ReportTable
                title="Institute distribution"
                file={`institutes-${slug}.csv`}
                header={['Institute', 'Programs', 'Sections', 'Offerings', 'Students', 'Sessions', 'Weekly hours']}
                rows={report.institutes.map((item) => [
                  item.institute, item.programs, item.sections, item.offerings, item.students,
                  item.sessions, hours(item.weekly_minutes),
                ])}
                empty="No sections or offerings in this period."
              />
              <ReportTable
                title="Program distribution"
                file={`programs-${slug}.csv`}
                header={['Program', 'Institute', 'Sections', 'Offerings', 'Students', 'Sessions', 'Weekly hours']}
                rows={report.programs.map((item) => [
                  item.program, item.institute, item.sections, item.offerings, item.students,
                  item.sessions, hours(item.weekly_minutes),
                ])}
                empty="No sections or offerings in this period."
              />
              <ReportTable
                title="Section daily shape"
                file={`section-days-${slug}.csv`}
                header={['Section', 'Program', 'Class days', 'Sessions', 'One-class days', 'Most classes in a day', 'Longest day (hours)', 'Idle hours']}
                rows={report.sections.map((item) => [
                  item.label, item.program, item.active_days, item.sessions, item.one_class_days,
                  item.max_sessions_per_day, hours(item.longest_span_minutes), hours(item.idle_minutes),
                ])}
                empty="Publish a timetable to see section days."
              />
              </>}
            </>
          )}
        </>
      )}
      </TabPanel>
    </div>
  );
}
