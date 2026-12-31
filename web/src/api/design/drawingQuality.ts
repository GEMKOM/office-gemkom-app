import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch, cleanParams } from '../client';
import { toPaginated } from '../types';
import { releaseKeys, type DrawingReturn } from '../projects/design';

// Çizim Kalite Raporu: why drawings come back, who released and approved them
// and how fast they were approved. Superusers and holders of the external
// reviewer permission only; the API refuses everyone else.

export interface ReportFilters {
  date_from?: string;
  date_to?: string;
  job_order?: string;
}

export interface BreakdownRow {
  code: string;
  label: string;
  count: number;
  confirmed: number;
  unconfirmed: number;
}

export interface ReleaserRow {
  user_id: number | null;
  name: string;
  releases: number;
  returns: number;
  design_errors: number;
  design_errors_unconfirmed: number;
}

export interface ApproverRow {
  user_id: number | null;
  name: string;
  approvals: number;
  without_checklist: number;
  design_errors: number;
  design_errors_unconfirmed: number;
  timed_approvals: number;
  median_seconds: number | null;
  fastest_seconds: number | null;
  within_5_minutes: number;
}

export interface FastApproval {
  approval_id: number;
  release_id: number;
  job_order_no: string;
  revision: string;
  approver_id: number | null;
  approver_name: string;
  role: string;
  review_round: number;
  seconds: number;
  approved_at: string;
  has_checklist: boolean;
}

export interface WaitingRelease {
  release_id: number;
  job_order_no: string;
  job_order_title?: string;
  revision: string;
  released_by_name?: string;
  submitted_at?: string | null;
  reasons?: string[];
  design_approvals_done?: boolean;
  has_external_approval?: boolean;
  /** False when nobody can give the external review: it then publishes without it. */
  waits_for_external_review?: boolean;
}

export interface DrawingQualityReport {
  totals: {
    returns: number;
    design_errors: number;
    unconfirmed_returns: number;
    uncategorized_returns: number;
    unrecorded_revisions: number;
    requests_pending: number;
    requests_refused: number;
    estimated_cost_eur: string | number;
    hours_lost: string | number;
    releases: number;
    approvals: number;
    approvals_without_checklist: number;
    timed_approvals: number;
    median_seconds: number | null;
    within_5_minutes: number;
  };
  by_kind: BreakdownRow[];
  by_cause: BreakdownRow[];
  by_error_type: BreakdownRow[];
  by_severity: BreakdownRow[];
  by_caught_at: BreakdownRow[];
  by_releaser: ReleaserRow[];
  by_approver: ApproverRow[];
  fastest_approvals: FastApproval[];
  waiting_external_review: WaitingRelease[];
  external_reviewers: string[];
  sample_percent: number;
}

/** A drill-down of the report: the report's filters plus one of these. */
export interface ReturnListParams extends ReportFilters {
  cause?: string;
  error_type?: string;
  severity?: string;
  caught_at?: string;
  kind?: string;
  released_by?: string;
  approver?: string;
  page?: number;
  page_size?: number;
}

export interface ReviewSettings {
  external_sample_percent: number;
  updated_by_name?: string;
  updated_at?: string | null;
  can_edit?: boolean;
}

export const drawingQualityKeys = {
  all: ['drawingQuality'] as const,
  report: (filters: ReportFilters) =>
    ['drawingQuality', 'report', cleanParams({ ...filters })] as const,
  returns: (params: ReturnListParams) =>
    ['drawingQuality', 'returns', cleanParams({ ...params })] as const,
  settings: ['drawingQuality', 'settings'] as const,
};

export function drawingQualityReportQueryOptions(filters: ReportFilters) {
  return queryOptions({
    queryKey: drawingQualityKeys.report(filters),
    queryFn: ({ signal }) =>
      apiFetch<DrawingQualityReport>('/projects/drawing-quality/report/', {
        params: { ...filters },
        signal,
      }),
    staleTime: 30_000,
  });
}

export function drawingReturnsQueryOptions(params: ReturnListParams) {
  return queryOptions({
    queryKey: drawingQualityKeys.returns(params),
    queryFn: async ({ signal }) =>
      toPaginated<DrawingReturn>(
        await apiFetch<unknown>('/projects/drawing-returns/', { params: { ...params }, signal }),
      ),
    staleTime: 30_000,
  });
}

export function reviewSettingsQueryOptions() {
  return queryOptions({
    queryKey: drawingQualityKeys.settings,
    queryFn: ({ signal }) =>
      apiFetch<ReviewSettings>('/projects/drawing-quality/settings/', { signal }),
    staleTime: 60_000,
  });
}

/** The random sample's share, 0 to 100. Superusers only. */
export function useUpdateSamplePercent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (external_sample_percent: number) =>
      apiFetch<ReviewSettings>('/projects/drawing-quality/settings/', {
        method: 'PATCH',
        body: { external_sample_percent },
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: drawingQualityKeys.all }),
  });
}

export interface ConfirmReturnInput {
  id: number;
  cause: string;
  error_type?: string;
  note?: string;
}

/**
 * Confirms a return's cause and error type, or corrects them. What the person
 * returning the drawing chose is kept beside it, with who changed it and when.
 */
export function useConfirmReturn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: ConfirmReturnInput) =>
      apiFetch<DrawingReturn>(`/projects/drawing-returns/${id}/confirm/`, {
        method: 'POST',
        body,
      }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: drawingQualityKeys.all }),
        queryClient.invalidateQueries({ queryKey: releaseKeys.all }),
      ]),
  });
}
