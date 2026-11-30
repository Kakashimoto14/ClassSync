import { useUniversitySession } from '../auth/university-session-context';
import { institutionalRequest } from './institutional-api';
import { isDenied, useAppQuery, useAuthorityKey } from './app-query';
import type { UserRole } from '../types/ui';

export interface PublishedRoom {
  id: string;
  name: string;
  building: string;
  floor: string | null;
  location: string | null;
  room_type: string | null;
  capacity: number | null;
  equipment: string[];
}

export const publishedRoomsQuery = (
  authority: string,
  role: UserRole,
  period: string,
  version?: string | null,
) => ({
  queryKey: ['rooms', authority, role, period, version],
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    institutionalRequest<{ version: string; rooms: PublishedRoom[] }>(
      `timetables/rooms/${encodeURIComponent(period)}`,
      { role, signal },
    ),
});

export function usePublishedRoomDirectory(role: UserRole, period: string, version?: string | null) {
  const { state } = useUniversitySession();
  const authority = useAuthorityKey();
  const scoped =
    state.status === 'authorized' && state.membership.role === role && !!period && !!version;
  const query = useAppQuery<{ version: string; rooms: PublishedRoom[] }>({
    ...publishedRoomsQuery(authority, role, period, version),
    enabled: scoped,
  });
  const value = scoped ? query.data : undefined;
  // A transient refresh failure keeps the listed rooms; a denial removes them.
  const failure = scoped && query.error && (!value || isDenied(query.error)) ? query.error : null;
  const changed = !failure && !!value && value.version !== version;
  const error = failure
    ? failure.message
    : changed
      ? 'The timetable changed. Refresh your schedule to load current rooms.'
      : '';
  return {
    rooms: !error && value ? value.rooms : [],
    error,
    loading: scoped && !value && !failure,
    available: !!value && !error,
    retry: () => {
      if (scoped) void query.refetch();
    },
  };
}
