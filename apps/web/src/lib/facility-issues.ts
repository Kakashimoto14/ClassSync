// Imported only by lazy pages so none of it joins the main entry.
import { institutionalRequest } from './institutional-api';
import { provisionalCdmRooms } from '../data/cdm-room-inventory';

export const issueCategories = {
  equipment: 'Equipment',
  electrical: 'Electrical or lighting',
  furniture: 'Furniture',
  cleanliness: 'Cleanliness',
  safety: 'Safety',
  other: 'Other',
} as const;
export const issueStatusLabel = {
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
  dismissed: 'Dismissed',
} as const;
export type IssueCategory = keyof typeof issueCategories;
export type IssueStatus = keyof typeof issueStatusLabel;

export interface FacilityIssue {
  id: string;
  room_id: string;
  occurrence_id: string | null;
  occurrence_date: string | null;
  category: IssueCategory;
  description: string;
  status: IssueStatus;
  revision: number;
  resolution_note: string | null;
  linked_restriction_id: string | null;
  created_at: string;
  updated_at: string;
  history?: Array<{
    revision: number;
    to_status: IssueStatus;
    note: string | null;
    created_at: string;
  }>;
}

export const schedulableRooms = provisionalCdmRooms.filter((room) => room.schedulable);
export const issueRoom = (id: string) => provisionalCdmRooms.find((room) => room.id === id);
export const issueTime = (value: string) =>
  new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Manila',
  }).format(new Date(value));

export const listIssues = (role: 'teacher' | 'administrator', signal?: AbortSignal) =>
  institutionalRequest<{ issues: FacilityIssue[] }>('timetables/issues', { role, signal });
export const reportIssue = (body: Record<string, string>) =>
  institutionalRequest<FacilityIssue>('timetables/issues', {
    role: 'teacher',
    method: 'POST',
    body,
  });
export const transitionIssue = (
  id: string,
  body: {
    expected_revision: number;
    status: Exclude<IssueStatus, 'open'>;
    note?: string;
    linked_restriction_id?: string;
  },
) =>
  institutionalRequest<FacilityIssue>(`timetables/issues/${encodeURIComponent(id)}/transition`, {
    role: 'administrator',
    method: 'POST',
    body,
  });

// Reads behind the Alerts tab, shared with tab prefetching.
export interface Notice {
  id: string;
  title: string;
  body: string;
  audience: string[];
  updated_at: string;
}

export interface DecidedRequest {
  id: string;
  status: 'pending' | 'approved' | 'fulfilled' | 'rejected';
  decision_note?: string | null;
  updated_at?: string;
  context: {
    class: { date: string; subject: { code: string }; room: { name: string } };
    proposed_room: { name: string };
  };
}

export const announcementsQuery = (authority: string, role: 'student' | 'teacher') => ({
  queryKey: ['alerts', authority, role],
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    institutionalRequest<{ announcements?: Notice[] }>('community/announcements', {
      role,
      signal,
    }).then((value) => (value.announcements ?? []).filter((item) => item.audience.includes(role))),
});

export const requestDecisionsQuery = (authority: string) => ({
  queryKey: ['teacher', authority, 'requests'],
  staleTime: 0,
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    institutionalRequest<{ requests: DecidedRequest[] }>('timetables/requests', {
      role: 'teacher',
      signal,
    }).then((data) =>
      data.requests
        .filter((item) => item.status !== 'pending')
        .sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))
        .slice(0, 10),
    ),
});

export const issueUpdatesQuery = (authority: string) => ({
  queryKey: ['teacher', authority, 'issues'],
  staleTime: 0,
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    listIssues('teacher', signal).then((data) =>
      (data.issues ?? [])
        .filter((item) => item.status !== 'open')
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .slice(0, 10),
    ),
});
