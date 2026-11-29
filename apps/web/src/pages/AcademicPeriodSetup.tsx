import { lazy, Suspense, useCallback, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import type { AcademicKind, AcademicReadiness, AcademicSnapshot } from '../lib/academic-api';
import { academicLabel, academicPath, academicTabs } from '../lib/academic-labels';
import { periodLabel } from '../lib/workspace-context';
import { GuidedStageRail } from './GuidedStageRail';
import { AcademicRecordEditor } from './AcademicRecordEditor';
import { suppliedAcademicProgramCatalog } from '../data/academic-program-catalog';
import { appMode } from '../config/runtime-config';
import { PageHeader } from '../components/layout/PageHeader';
import { CommandBar } from '../components/layout/CommandBar';
import { MetaDetails } from '../components/layout/MetaDetails';

const PeriodLifecycleControls = lazy(() =>
  import('./PeriodLifecycleControls').then((module) => ({ default: module.PeriodLifecycleControls })),
);

const addLabels: Record<AcademicKind, string> = {
  programs: 'Add program',
  subjects: 'Add subject',
  sections: 'Add section',
  faculty: 'Add faculty',
  offerings: 'Add subject offering',
  resources: 'Add resource',
  constraints: 'Configure scheduling rules',
};

function recordSummary(record: AcademicSnapshot['records'][number]['record']): string {
  if (record.kind === 'subjects') {
    return `${record.required_weekly_minutes ?? 'Minutes missing'} weekly minutes · ${record.patterns?.length ?? 0} allowed patterns`;
  }
  if (record.kind === 'sections') {
    return `Year ${record.year_level ?? '—'} · Section ${record.section_letter ?? record.custom_label ?? '—'}`;
  }
  if (record.kind === 'faculty') {
    return `${record.subject_ids?.length ?? 0} subjects · ${record.availability?.length ?? 0} availability windows`;
  }
  if (record.kind === 'offerings') {
    return `${record.teacher_ids?.length ?? 0} faculty · ${record.room_ids?.length ?? 0} room choices`;
  }
  if (record.kind === 'resources') {
    return record.condition === 'operational' && record.type_verified
      ? 'Room type and operational status verified'
      : 'Room verification still required';
  }
  if (record.kind === 'constraints') {
    return `${record.operating_windows?.length ?? 0} operating windows`;
  }
  if (record.kind === 'programs') return record.institute;
  return '';
}

export function AcademicPeriodSetup({
  snapshot,
  readiness,
  editing,
  editingKind,
  onEdit,
  onCancel,
  onSaved,
  onReload,
  onCloned,
  note,
  periodControls,
  actions,
  notices,
}: {
  snapshot: AcademicSnapshot;
  readiness?: AcademicReadiness | null;
  editing: string | null;
  editingKind: AcademicKind;
  onEdit: (kind: AcademicKind, id: string) => void;
  onCancel: () => void;
  onSaved: (next: AcademicSnapshot) => void;
  onReload: () => void;
  onCloned?: (periodId: string) => void;
  note?: string;
  periodControls?: ReactNode;
  actions?: ReactNode;
  notices?: ReactNode;
}) {
  const [activeKind, setActiveKind] = useState<AcademicKind>('programs');
  const [progress, setProgress] = useState({ done: 0, total: 8 });
  const onProgress = useCallback((done: number, total: number) => setProgress({ done, total }), []);

  return (
    <section className="academic-setup" aria-labelledby="academic-setup-title">
      <PageHeader
        titleId="academic-setup-title"
        title={`Set up ${periodLabel(snapshot.period)}`}
        meta={
          <div className="academic-setup__progress">
            <strong role="status">
              {progress.done} of {progress.total} stages done
            </strong>
            <progress value={progress.done} max={progress.total} aria-label="Setup progress" />
          </div>
        }
        actions={actions}
      />
      {periodControls && <CommandBar label="Period selection">{periodControls}</CommandBar>}
      {notices}
      <GuidedStageRail
        snapshot={snapshot}
        checked={readiness}
        onSaved={onSaved}
        onProgress={onProgress}
      />

      {appMode === 'institutional' && onCloned && (
        <Suspense fallback={null}>
          <PeriodLifecycleControls
            key={snapshot.period.id}
            period={snapshot.period}
            onCloned={onCloned}
            onArchived={onReload}
          />
        </Suspense>
      )}

      <h2 className="academic-setup__quick">Quick record editing</h2>
      <nav className="academic-setup__jump" aria-label="Academic setup areas">
        {academicTabs.map((tab) => (
          <button
            key={tab.kind}
            type="button"
            aria-pressed={activeKind === tab.kind}
            onClick={() => setActiveKind(tab.kind)}
          >
            <span>{tab.label}</span>
            <StatusBadge tone={snapshot.records.some((entry) => entry.record.kind === tab.kind) ? 'neutral' : 'warning'}>{String(snapshot.records.filter((entry) => entry.record.kind === tab.kind).length)}</StatusBadge>
          </button>
        ))}
      </nav>

      <div className="academic-setup__grid">
        {academicTabs.filter((tab) => tab.kind === activeKind).map((tab) => {
          const entries = snapshot.records.filter((entry) => entry.record.kind === tab.kind);
          const currentEditor = editing !== null && editingKind === tab.kind;
          const allCatalogProgramsSaved =
            tab.kind === 'programs' &&
            suppliedAcademicProgramCatalog.every((program) =>
              entries.some((entry) => entry.record.id === program.id),
            );
          const existing = entries.find((entry) => entry.record.id === editing);
          return (
            <section
              className={`academic-setup-card${currentEditor ? ' academic-setup-card--editing' : ''}`}
              id={`setup-${tab.kind}`}
              key={tab.kind}
              aria-labelledby={`setup-${tab.kind}-title`}
            >
              <header className="academic-setup-card__header">
                <div>
                  <h3 id={`setup-${tab.kind}-title`}>{tab.label}</h3>
                </div>
                <StatusBadge tone={entries.length ? 'neutral' : 'warning'}>
                  {entries.length ? `${entries.length} saved` : 'Needs setup'}
                </StatusBadge>
              </header>

              {currentEditor ? (
                <AcademicRecordEditor
                  key={`${snapshot.period.id}:${tab.kind}:${editing}`}
                  kind={tab.kind}
                  snapshot={snapshot}
                  existing={existing}
                  onCancel={onCancel}
                  onReload={onReload}
                  onSaved={onSaved}
                />
              ) : (
                <>
                  {entries.length ? (
                    <ul className="academic-setup-card__records">
                      {entries.slice(0, 3).map((entry) => (
                        <li key={entry.record.id}>
                          <div>
                            <strong>
                              {academicLabel(
                                entry.record as Parameters<typeof academicLabel>[0],
                                snapshot,
                              )}
                            </strong>
                            <span>{recordSummary(entry.record)}</span>
                          </div>
                          <Button
                            variant="secondary"
                            onClick={() => onEdit(tab.kind, entry.record.id!)}
                            aria-label={`Edit ${academicLabel(entry.record as Parameters<typeof academicLabel>[0], snapshot)}`}
                          >
                            Edit
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="academic-setup-card__empty">No records saved for this area.</p>
                  )}
                  <div className="academic-setup-card__actions">
                    <Button
                      variant="secondary"
                      disabled={allCatalogProgramsSaved}
                      onClick={() =>
                        onEdit(
                          tab.kind,
                          tab.kind === 'constraints' && entries[0] ? entries[0].record.id! : 'new',
                        )
                      }
                    >
                      {allCatalogProgramsSaved
                        ? 'All supplied programs added'
                        : tab.kind === 'constraints' && entries.length
                          ? 'Edit scheduling rules'
                          : addLabels[tab.kind]}
                    </Button>
                    <Link
                      className="button button--secondary"
                      to={academicPath(tab.kind, snapshot.period.id)}
                    >
                      View all {tab.label.toLowerCase()}
                    </Link>
                  </div>
                </>
              )}
            </section>
          );
        })}
      </div>
      <MetaDetails summary="Revision and data notes">
        <p>Revision {snapshot.period.revision}</p>
        {note && <p>{note}</p>}
        <p>Stage states reflect saved records and the latest readiness check, not source accuracy.</p>
      </MetaDetails>
    </section>
  );
}
