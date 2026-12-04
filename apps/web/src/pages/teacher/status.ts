import type { StatusTone } from '../../types/ui';
import type { IssueStatus } from '../../lib/facility-issues';

export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'fulfilled';

export const requestLabel: Record<RequestStatus, string> = {
  pending: 'Pending Review',
  approved: 'Approved · awaiting republish',
  fulfilled: 'Approved & Republished',
  rejected: 'Declined',
};
export const requestTone: Record<RequestStatus, StatusTone> = {
  pending: 'warning',
  approved: 'info',
  fulfilled: 'success',
  rejected: 'neutral',
};
export const issueTone: Record<IssueStatus, StatusTone> = {
  open: 'warning',
  in_progress: 'info',
  resolved: 'success',
  dismissed: 'neutral',
};

/** Filter buckets for the requests list: an approved request is Approved until it is republished. */
export const requestBuckets = {
  all: () => true,
  pending: (status: RequestStatus) => status === 'pending',
  approved: (status: RequestStatus) => status === 'approved' || status === 'fulfilled',
  declined: (status: RequestStatus) => status === 'rejected',
} as const;
export type RequestBucket = keyof typeof requestBuckets;
