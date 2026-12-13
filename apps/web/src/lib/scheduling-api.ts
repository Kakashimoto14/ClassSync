import type {
  Assignment,
  GenerationInput,
  GenerationResult,
  ReadinessResult,
  ValidationResult,
  SaveDraftRequest,
  DraftDetail,
  DraftList,
} from '../../../../packages/shared-types/src/scheduling';
import { env } from './env';
import { appMode, requireLiveCapability } from '../config/runtime-config';
import { institutionalRequest } from './institutional-api';
import { markAcademicWrite } from './app-query';

export type { GenerationInput, GenerationResult, ValidationResult };
export type { Assignment };
export type { DraftDetail, DraftList, SaveDraftRequest };
export const schedulingSandboxEnabled = appMode === 'sandbox';

/** Advice may take two 30-second Gemini attempts; the gateway waits up to 90 seconds for it. */
const ADVICE_TIMEOUT_MS = 100_000;

/** Saving a draft or a revision changes the list every page shows. */
const savesDraft = (operation: string) => /^(academic\/)?drafts$|\/revisions$/.test(operation);

async function request<T>(
  operation: string,
  body?: unknown,
  options: { timeout?: number; retryUnavailable?: boolean } = {},
): Promise<T> {
  if (appMode === 'institutional') {
    const target = operation.startsWith('academic/drafts')
      ? operation.slice('academic/'.length)
      : operation;
    const result = await institutionalRequest<T>(`scheduling/${target}`, {
      body,
      method: body === undefined ? 'GET' : 'POST',
      role: 'administrator',
      timeout: options.timeout ?? 50000,
      retryUnavailable: options.retryUnavailable,
    });
    if (body !== undefined && savesDraft(operation)) markAcademicWrite();
    return result;
  }
  requireLiveCapability();
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), options.timeout ?? 50000);
  try {
    const response = await fetch(`${env.apiBaseUrl}/scheduling/sandbox/${operation}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: controller.signal,
    });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error('Scheduling service unavailable. No server confirmation was received.');
    }
    const payload = await response.json();
    if (!response.ok) {
      const detail = payload.error?.message ?? payload.detail ?? 'Scheduling request failed.';
      throw new Error(
        Array.isArray(detail)
          ? detail
              .map(
                (d: { loc?: string[]; msg?: string }) => `${d.loc?.join('.') ?? 'input'}: ${d.msg}`,
              )
              .join('; ')
          : String(detail),
      );
    }
    return payload.data as T;
  } catch (error) {
    if (error instanceof TypeError)
      throw new Error(
        'Could not reach the scheduling service. No server confirmation was received.',
      );
    if (error instanceof Error && error.name === 'AbortError')
      throw new Error(
        'The request timed out without confirmation. If saving, check Saved Drafts before retrying.',
      );
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

export const loadSchedulingScenario = (infeasible = false) =>
  request<GenerationInput>(`scenario?infeasible=${infeasible}`);
export const generateWeeklySchedule = (input: GenerationInput) =>
  request<GenerationResult>('generate', input);
export const checkSchedulingInputs = (input: unknown) =>
  request<ReadinessResult>('readiness', input);
export const validateWeeklySchedule = (
  input: GenerationInput,
  assignments: GenerationResult['assignments'],
) => request<ValidationResult>('validate', { inputs: input, assignments });

export const saveSchedulingDraft = (
  body: SaveDraftRequest,
  source: 'synthetic' | 'academic' = 'synthetic',
) => request<DraftDetail>(`${source === 'academic' ? 'academic/' : ''}drafts`, body);
export const listSchedulingDrafts = (offset = 0, source: 'synthetic' | 'academic' = 'synthetic') =>
  request<DraftList>(`${source === 'academic' ? 'academic/' : ''}drafts?limit=25&offset=${offset}`);
export const loadSchedulingDraft = (id: string, source: 'synthetic' | 'academic' = 'synthetic') =>
  request<DraftDetail>(
    `${source === 'academic' ? 'academic/' : ''}drafts/${encodeURIComponent(id)}`,
  );

export const saveDraftRevision = (
  id: string,
  body: {
    assignments: Assignment[];
    title: string;
    idempotency_key: string;
    sync_locks_from_academic?: boolean;
  },
) => request<DraftDetail>(`drafts/${encodeURIComponent(id)}/revisions`, body);

export const saveRunRevision = (
  runId: string,
  body: {
    assignments: Assignment[];
    title: string;
    idempotency_key: string;
    sync_locks_from_academic?: boolean;
  },
) => request<DraftDetail>(`runs/${encodeURIComponent(runId)}/revisions`, body);

/** Whether Gemini produced a result, or the deterministic fallback did and why. */
export interface AiRun {
  source: 'gemini' | 'deterministic';
  model?: string | null;
  latency_ms?: number | null;
  reason_code?: string | null;
}
/** The kind of finding a move is meant to fix: it decides which moves are tried first. */
export type AdviceIssue = 'conflict' | 'room' | 'faculty' | 'gap';
export interface MoveSuggestion {
  assignment: Assignment;
  reason: string;
  also_moves?: Assignment | null;
}
export interface MoveAdvice {
  available: boolean;
  message: string;
  ai: AiRun;
  suggestions: MoveSuggestion[];
}
export interface ScheduleAnalysis {
  available: boolean;
  message: string;
  ai: AiRun;
  metrics: Record<string, number>;
  findings: Array<{
    id: string;
    kind: string;
    title: string;
    detail: string;
    assignment_id?: string | null;
    rationale?: string | null;
  }>;
}

export function requestDraftAdvice(
  id: string,
  kind: 'health',
  body?: undefined,
): Promise<ScheduleAnalysis>;
export function requestDraftAdvice(
  id: string,
  kind: 'conflict',
  body: { assignment_id: string; addresses?: AdviceIssue },
): Promise<MoveAdvice>;
export function requestDraftAdvice(
  id: string,
  kind: 'health' | 'conflict',
  body?: { assignment_id: string; addresses?: AdviceIssue },
) {
  return request<never>(`drafts/${encodeURIComponent(id)}/advisor/${kind}`, body ?? {}, {
    timeout: ADVICE_TIMEOUT_MS,
    retryUnavailable: true,
  });
}
