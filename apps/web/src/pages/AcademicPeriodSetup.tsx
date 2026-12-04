import { lazy, Suspense, useCallback, useState, type ReactNode } from 'react';
import { Button } from '../components/ui/Button';
import type { AcademicKind, AcademicReadiness, AcademicSnapshot } from '../lib/academic-api';
import { periodLabel } from '../lib/workspace-context';
import { GuidedStageRail } from './GuidedStageRail';
import { AcademicSetupTabs } from './AcademicSetupTabs';
import { AcademicRecordEditor } from './AcademicRecordEditor';
import { appMode } from '../config/runtime-config';
import { PageHeader } from '../components/layout/PageHeader';
import { CommandBar } from '../components/layout/CommandBar';
import { MetaDetails } from '../components/layout/MetaDetails';
import { useToast } from '../components/workspace/Toast';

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

const quickLabels = {
  programs: 'New program',
  subjects: 'New subject',
  offerings: 'New subject offering',
} as const;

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
  const [toast, toaster] = useToast();
  const counts = Object.fromEntries(
    (['programs', 'subjects', 'sections', 'faculty', 'offerings'] as const).map((kind) => [
      kind,
      snapshot.records.filter((entry) => entry.record.kind === kind).length,
    ]),
  );
  const editingExisting = snapshot.records.find(
    (entry) => entry.record.kind === editingKind && entry.record.id === editing,
  );
  // Unknown until the stages have been checked, so no false "5 of 8" or "Locked" flashes.
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const onProgress = useCallback(
    (done: number | null, total: number) => setProgress(done === null ? null : { done, total }),
    [],
  );

  return (
    <section className="academic-setup" aria-labelledby="academic-setup-title">
      <PageHeader
        titleId="academic-setup-title"
        title={`Set up ${periodLabel(snapshot.period)}`}
        meta={
          <div className="academic-setup__progress">
            {progress ? (
              <>
                <strong role="status">
                  {progress.done} of {progress.total} stages done
                </strong>
                <progress value={progress.done} max={progress.total} aria-label="Setup progress" />
              </>
            ) : (
              <strong role="status" className="muted">
                Checking setup…
              </strong>
            )}
          </div>
        }
        actions={actions}
      />
      {periodControls && <CommandBar label="Period selection">{periodControls}</CommandBar>}
      <AcademicSetupTabs current="overview" period={snapshot.period.id} counts={counts} />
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

      <section className="academic-setup__add" aria-label="Add to this academic year">
        <div>
          <h2 className="academic-setup__quick">Build this academic year</h2>
          <p className="muted">
            Add programs, subjects and subject offerings here. New records appear in the lists
            and menus below as soon as they are saved.
          </p>
        </div>
        <div className="academic-setup__add-actions">
          {(['programs', 'subjects', 'offerings'] as const).map((kind) => (
            <Button key={kind} variant="secondary" onClick={() => {
              onEdit(kind, 'new');
            }}>
              {quickLabels[kind]}
            </Button>
          ))}
        </div>
      </section>
      {editing !== null && (
        <AcademicRecordEditor
          key={`${snapshot.period.id}:${editingKind}:${editing}`}
          drawer
          kind={editingKind}
          snapshot={snapshot}
          existing={editingExisting}
          onCancel={onCancel}
          onReload={onReload}
          onSaved={(next) => {
            onSaved(next);
            toast({
              title: editingExisting ? 'Record updated' : `${addLabels[editingKind].replace(/^Add /, '')} added`,
              detail: 'It is available in the lists and menus on this page.',
            });
          }}
        />
      )}
      {toaster}
      <MetaDetails summary="Revision and data notes">
        <p>Revision {snapshot.period.revision}</p>
        {note && <p>{note}</p>}
        <p>Stage states reflect saved records and the latest readiness check, not source accuracy.</p>
      </MetaDetails>
    </section>
  );
}
