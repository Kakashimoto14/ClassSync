import { useState } from 'react';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import {
  type AcademicRecord,
  type CurriculumCatalog,
} from '../lib/academic-api';
import { Button } from '../components/ui/Button';
import { AlertBanner } from '../components/ui/AlertBanner';
import { describeFailure } from '../lib/failure';
import { useAppQuery, useAuthorityKey } from '../lib/app-query';
import { curriculumQuery } from '../lib/admin-queries';

export function CurriculumSelection({
  record,
  onChange,
}: {
  record: AcademicRecord;
  onChange: (value: AcademicRecord) => void;
}) {
  const query = useAppQuery<CurriculumCatalog>(curriculumQuery(useAuthorityKey()));
  const catalog = query.data ?? null;
  const failure = query.error && !query.data ? describeFailure(query.error) : null;
  const [selected, setSelected] = useState(
    record.kind === 'subjects' || record.kind === 'sections'
      ? (record.curriculum_version_id ?? '')
      : '',
  );
  const [institute, setInstitute] = useState('');
  if (record.kind !== 'subjects' && record.kind !== 'sections') return null;
  const source = catalog?.versions.find((v) => v.id === selected);
  return (
    <fieldset className="curriculum-review">
      <legend>Versioned curriculum review</legend>
      {failure && (
        <AlertBanner
          title={failure.title}
          action={
            <Button type="button" onClick={() => void query.refetch()}>
              Retry curriculum catalog
            </Button>
          }
        >
          {failure.message}
        </AlertBanner>
      )}
      {!catalog && !failure && <ClassSyncSkeleton rows={2} label="Loading curriculum sources" />}
      {catalog && (
        <>
          <label>
            Institute filter
            <select value={institute} onChange={(e) => setInstitute(e.target.value)}>
              <option value="">All institutes</option>
              {['ICS', 'IBE', 'ITE'].map((i) => (
                <option key={i}>{i}</option>
              ))}
            </select>
          </label>
          <label>
            Curriculum source
            <select
              value={selected}
              onChange={(e) => {
                setSelected(e.target.value);
                if (record.kind === 'sections') {
                  const v = catalog.versions.find((v) => v.id === e.target.value);
                  onChange({
                    ...record,
                    curriculum_version_id: v?.id ?? null,
                    entry_cohort_year: v ? Number(v.entry_cohort) : null,
                    program_id: v ? catalog.program_ids[v.program] : record.program_id,
                  });
                }
              }}
            >
              <option value="">Select an explicit source</option>
              {catalog.versions
                .filter((v) => !institute || v.institute === institute || v.id === selected)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.institute} · {v.program} · cohort {v.entry_cohort} · {v.source_pdf}
                  </option>
                ))}
            </select>
          </label>
          {record.kind === 'subjects' && (
            <label>
              Exact curriculum course
              <select
                value={record.curriculum_course_id ?? ''}
                onChange={(e) => {
                  const c = catalog.courses.find((c) => c.id === e.target.value);
                  if (c)
                    onChange({
                      ...record,
                      code: c.subject_code,
                      name: c.subject_title,
                      year_level: Number(c.year_level),
                      semester: c.semester === '1' ? 'first' : c.semester === '2' ? 'second' : null,
                      program_ids: [catalog.program_ids[c.program]],
                      curriculum_version_id: c.curriculum_version_id,
                      curriculum_course_id: c.id,
                      provenance: 'source-supplied',
                      required_weekly_minutes: null,
                      patterns: [],
                      curriculum_review_verified: false,
                      contact_minutes_verified: false,
                    });
                }}
              >
                <option value="">Select a source course</option>
                {catalog.courses
                  .filter((c) => c.curriculum_version_id === selected)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.subject_code} · {c.subject_title} · Year {c.year_level} / semester{' '}
                      {c.semester} · p.{c.pdf_page} · Lec {c.lec_hours_printed} / Lab{' '}
                      {c.lab_hours_printed} / Units {c.units_printed}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {record.kind === 'subjects' && (
            <p>Printed hours are evidence only. Enter approved weekly minutes and patterns.</p>
          )}
          <details className="curriculum-provenance">
            <summary>Curriculum provenance details</summary>
            <p>
              39 sources · 8 programs. Extracted courses require review. Entry cohort stays assigned
              when year level changes. Puray sources remain separate.
            </p>
            {source && (
              <p>
                Printed curriculum: {source.printed_curriculum_ay}. Source:{' '}
                {source.source_archive_member}. SHA-256: {source.source_sha256}. Applicability needs
                Registrar review.
              </p>
            )}
            {record.kind === 'sections' && (
              <p>
                Entry cohort: {record.entry_cohort_year ?? 'Not assigned'}. This selection does not
                confirm that the section exists.
              </p>
            )}
          </details>
        </>
      )}
    </fieldset>
  );
}
