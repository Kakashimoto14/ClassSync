import { LinkTabs } from '../components/ui/Tabs';

export type SetupTab =
  | 'overview'
  | 'programs'
  | 'subjects'
  | 'sections'
  | 'faculty'
  | 'offerings'
  | 'roster'
  | 'rules';

const TABS: { id: SetupTab; label: string; path: string }[] = [
  { id: 'overview', label: 'Overview & Stages', path: '/admin/academic' },
  { id: 'programs', label: 'Programs', path: '/admin/programs' },
  { id: 'subjects', label: 'Subjects', path: '/admin/subjects' },
  { id: 'sections', label: 'Sections', path: '/admin/sections' },
  { id: 'faculty', label: 'Faculty', path: '/admin/teachers' },
  { id: 'offerings', label: 'Subject Offerings', path: '/admin/offerings' },
  { id: 'roster', label: 'Student Roster', path: '/admin/students' },
  { id: 'rules', label: 'Rules & Constraints', path: '/admin/academic/rules' },
];

/** The Academic Setup workspace's one tab row; each tab keeps the chosen academic period. */
export function AcademicSetupTabs({
  current,
  period,
  counts,
}: {
  current: SetupTab | '';
  period?: string;
  /** Saved records per tab, when the page already knows them. */
  counts?: Partial<Record<SetupTab, number>>;
}) {
  const query = period ? `?period=${encodeURIComponent(period)}` : '';
  return (
    <LinkTabs
      label="Academic setup sections"
      current={current}
      items={TABS.map((tab) => ({
        id: tab.id,
        label: tab.label,
        to: `${tab.path}${query}`,
        badge: counts?.[tab.id],
      }))}
    />
  );
}
