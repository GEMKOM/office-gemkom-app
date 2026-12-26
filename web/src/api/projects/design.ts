import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch, cleanParams } from '../client';
import { toPaginated } from '../types';

// apis/projects/design.js and apis/projects/departmentTasks.js, as much as the
// design hub and the release review page need.

export const DESIGN_STALE_TIME = 60_000;

/**
 * How many drawing releases wait for a peer review (listPendingApprovalReleases),
 * from a one-row page.
 */
export function pendingReleaseCountQueryOptions() {
  const params = { page_size: 1 };
  return queryOptions({
    queryKey: ['drawingReleases', 'pendingApprovals', params] as const,
    queryFn: async ({ signal }) =>
      toPaginated<unknown>(
        await apiFetch<unknown>('/projects/drawing-releases/pending_approvals/', {
          params,
          signal,
        }),
      ),
    staleTime: DESIGN_STALE_TIME,
    select: (page) => page.count,
  });
}

/**
 * How many department tasks match (listDepartmentTasks), from a one-row page.
 * The revision requests page asks for { department: 'design', has_pending_revision: true }.
 */
export function departmentTaskCountQueryOptions(filter: {
  department?: string;
  has_pending_revision?: boolean;
}) {
  const params = { ...filter, page_size: 1 };
  return queryOptions({
    queryKey: ['departmentTasks', 'list', cleanParams(params)] as const,
    queryFn: async ({ signal }) =>
      toPaginated<unknown>(
        await apiFetch<unknown>('/projects/department-tasks/', { params, signal }),
      ),
    staleTime: DESIGN_STALE_TIME,
    select: (page) => page.count,
  });
}

// ---- drawing release peer review (design/release-approvals) ----

/** What a vote counts as: one of the two design approvals, or the external review. */
export type VoteRole = 'design' | 'external';
export type ChecklistAnswer = 'checked' | 'na';
/** The approval checklist: one answer per item (drawing-review/checklist.ts). */
export type ApprovalChecklist = Record<string, ChecklistAnswer>;

export interface ReleaseApproval {
  id?: number;
  approver?: number | null;
  approver_name?: string;
  decision?: string;
  decision_display?: string;
  comment?: string | null;
  created_at?: string;
  review_round?: number;
  role?: VoteRole;
  role_display?: string;
  checklist?: ApprovalChecklist | null;
  /** Seconds between the round's submission and this vote; null when not known. */
  seconds_from_submission?: number | null;
}

/** One submission of a release to review, with the votes it collected. */
export interface ReviewRound {
  round: number;
  is_current?: boolean;
  submitted_at?: string | null;
  /** False for an old release that was sent again before submission times were kept. */
  submitted_at_reliable?: boolean;
  submitted_by_name?: string;
  approvals: ReleaseApproval[];
}

export interface ExternalReviewLogEntry {
  id: number;
  action: 'set' | 'removed' | 'waived' | string;
  action_display?: string;
  reasons?: string[];
  actor_name?: string;
  note?: string;
  created_at?: string;
}

/** A drawing that came back: a revision request, a review rejection or a revision the designer started. */
export interface DrawingReturn {
  id: number;
  release: number;
  job_order_no?: string;
  revision?: string;
  released_by_name?: string;
  kind?: string;
  kind_display?: string;
  /** Of a revision request: pending, in_progress, resolved or rejected. */
  request_status?: string | null;
  review_round?: number | null;
  reason?: string;
  cause?: string;
  cause_display?: string;
  error_type?: string;
  error_type_display?: string;
  severity?: string;
  severity_display?: string;
  caught_at?: string;
  caught_at_display?: string;
  estimated_cost_eur?: string | null;
  hours_lost?: string | null;
  is_confirmed?: boolean;
  confirmed_by_name?: string;
  confirmed_at?: string | null;
  /** The confirmed value when there is one, otherwise what the returner chose. */
  effective_cause?: string;
  effective_cause_display?: string;
  effective_error_type?: string;
  effective_error_type_display?: string;
  created_by_name?: string;
  created_at?: string;
  changes?: {
    id: number;
    old_cause_display?: string;
    old_error_type_display?: string;
    new_cause_display?: string;
    new_error_type_display?: string;
    note?: string;
    changed_by_name?: string;
    changed_at?: string;
  }[];
}

export interface ReleaseApprovalState {
  approval_count?: number;
  required_count?: number;
  has_lead_approval?: boolean;
  review_round?: number;
  external_review_required?: boolean;
  /** Required, but nobody can give it, so the design approvals publish it. */
  external_review_waived?: boolean;
  has_external_approval?: boolean;
}

export interface DrawingRelease {
  id: number;
  job_order_no?: string;
  job_order_title?: string;
  revision_code?: string | null;
  revision_number?: number | string;
  released_by_name?: string;
  folder_path?: string | null;
  changelog?: string | null;
  status?: string;
  status_display?: string;
  approval_state?: ReleaseApprovalState | null;
  released_at?: string | null;
  review_completed_at?: string | null;
  reviewers_summary?: string | null;
  /** The signed-in user is one of the reviewers who has not decided yet. */
  can_approve?: boolean;
  /** The current round's votes. */
  approvals?: ReleaseApproval[];
  /** The discussion topic reviewers talk in. */
  release_topic_id?: number | null;
  review_round?: number;
  /** Every round with its votes, the oldest first. */
  review_rounds?: ReviewRound[];
  high_risk?: boolean;
  external_review_required?: boolean;
  external_review_reasons?: { code: string; label: string }[];
  external_review_log?: ExternalReviewLogEntry[];
  /** What the signed-in user's vote may count as, the default first. */
  vote_roles?: VoteRole[];
  can_set_external_review?: boolean;
  can_confirm_returns?: boolean;
  /** Returns of this release. */
  returns?: DrawingReturn[];
  /** The returns of the release this one replaces: why it was revised. */
  origin_returns?: DrawingReturn[];
  [key: string]: unknown;
}

/** Why a drawing comes back, as the forms send it (drawing-review/returnCategories.ts). */
export interface ReturnCategoryInput {
  cause?: string;
  error_type?: string;
  severity?: string;
  caught_at?: string;
  estimated_cost_eur?: string;
  hours_lost?: string;
}

export interface CompletedReviewParams {
  status__in?: string;
  job_order?: string;
  released_by?: string;
  reviewer?: string;
  completed_at_after?: string;
  completed_at_before?: string;
  search?: string;
  ordering?: string;
  page?: number;
  page_size?: number;
}

export const releaseKeys = {
  all: ['drawingReleases'] as const,
  pending: ['drawingReleases', 'pendingApprovals', 'all'] as const,
  completed: (params: CompletedReviewParams) =>
    ['drawingReleases', 'completedReviews', cleanParams({ ...params })] as const,
  detail: (id: number | string) => ['drawingReleases', 'detail', String(id)] as const,
};

/** Port of listPendingApprovalReleases: every release waiting for a review, unpaged. */
export function pendingReleasesQueryOptions() {
  return queryOptions({
    queryKey: releaseKeys.pending,
    queryFn: async ({ signal }) =>
      toPaginated<DrawingRelease>(
        await apiFetch<unknown>('/projects/drawing-releases/pending_approvals/', { signal }),
      ).results,
    staleTime: 30_000,
  });
}

/** Port of listCompletedReviewReleases. */
export function completedReviewsQueryOptions(params: CompletedReviewParams) {
  return queryOptions({
    queryKey: releaseKeys.completed(params),
    queryFn: async ({ signal }) =>
      toPaginated<DrawingRelease>(
        await apiFetch<unknown>('/projects/drawing-releases/completed_reviews/', {
          params: { ...params },
          signal,
        }),
      ),
    staleTime: 30_000,
  });
}

/** Port of getDrawingRelease. */
export function drawingReleaseQueryOptions(id: number | string) {
  return queryOptions({
    queryKey: releaseKeys.detail(id),
    queryFn: ({ signal }) =>
      apiFetch<DrawingRelease>(`/projects/drawing-releases/${id}/`, { signal }),
    staleTime: 0,
  });
}

export interface ApproveReleaseInput {
  id: number;
  checklist: ApprovalChecklist;
  /** Only sent when the voter can choose (a superuser on a release that needs external review). */
  role?: VoteRole;
}

/** Port of approveRelease: one reviewer's yes; `published` once the last one is in. */
export function useApproveRelease() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, checklist, role }: ApproveReleaseInput) =>
      apiFetch<{ message?: string; published?: boolean }>(
        `/projects/drawing-releases/${id}/approve/`,
        {
          method: 'POST',
          body: { checklist, ...(role ? { role } : {}) },
        },
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: releaseKeys.all }),
  });
}

export interface RejectReleaseInput extends ReturnCategoryInput {
  id: number;
  reason: string;
  role?: VoteRole;
}

/** Port of rejectRelease. */
export function useRejectRelease() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: RejectReleaseInput) =>
      apiFetch<unknown>(`/projects/drawing-releases/${id}/reject/`, {
        method: 'POST',
        body,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: releaseKeys.all }),
  });
}

/** Adds or removes a waiting release's "external review required" mark. */
export function useSetExternalReview() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, required, note }: { id: number; required: boolean; note?: string }) =>
      apiFetch<{ message?: string; published?: boolean }>(
        `/projects/drawing-releases/${id}/set_external_review/`,
        { method: 'POST', body: { required, ...(note ? { note } : {}) } },
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: releaseKeys.all }),
  });
}

// ---- release writes the department task pages make ----

export interface ReleaseInput {
  job_order: string;
  folder_path: string;
  changelog: string;
  revision_code: string;
  hardcopy_count?: number;
  auto_complete_design_task?: boolean;
  /** "Yüksek riskli": the release then needs the external review as well. */
  high_risk?: boolean;
}

/** Port of createRelease. */
export function createRelease(data: ReleaseInput) {
  return apiFetch<DrawingRelease>('/projects/drawing-releases/', { method: 'POST', body: data });
}

/** Port of resubmitRelease: edits a rejected release and sends it back to review. */
export function resubmitRelease(id: number, data: ReleaseInput) {
  return apiFetch<unknown>(`/projects/drawing-releases/${id}/resubmit/`, {
    method: 'POST',
    body: data,
  });
}

export interface CompleteRevisionInput {
  folder_path: string;
  revision_code: string;
  changelog: string;
  hardcopy_count?: number;
  topic_content?: string;
  high_risk?: boolean;
}

/** Port of completeRevision. */
export function completeRevision(releaseId: number, data: CompleteRevisionInput) {
  return apiFetch<unknown>(`/projects/drawing-releases/${releaseId}/complete_revision/`, {
    method: 'POST',
    body: data,
  });
}

/** Port of selfStartRevision: the reason and why the drawing is revised. */
export function selfStartRevision(
  releaseId: number,
  data: { reason: string } & ReturnCategoryInput,
) {
  return apiFetch<unknown>(`/projects/drawing-releases/${releaseId}/self_revision/`, {
    method: 'POST',
    body: data,
  });
}

/** Port of getDrawingRelease as a plain call (the resubmit form's values). */
export function getDrawingRelease(id: number | string) {
  return apiFetch<DrawingRelease>(`/projects/drawing-releases/${id}/`);
}

// ---- a job order's releases (Proje Takibi detail modal, Dizayn tab) ----

/** Port of listDrawingReleases(jobOrder): every release of one job order. */
export function jobOrderReleasesQueryOptions(jobNo: string) {
  return queryOptions({
    queryKey: [...releaseKeys.all, 'jobOrder', jobNo] as const,
    queryFn: async ({ signal }) =>
      toPaginated<DrawingRelease>(
        await apiFetch<unknown>('/projects/drawing-releases/', {
          params: { job_order: jobNo },
          signal,
        }),
      ).results,
    staleTime: 30_000,
  });
}

/** Port of getCurrentRelease(jobOrder): the job's active release, null on 404. */
export function currentReleaseQueryOptions(jobNo: string) {
  return queryOptions({
    queryKey: [...releaseKeys.all, 'current', jobNo] as const,
    queryFn: async ({ signal }) => {
      try {
        return await apiFetch<DrawingRelease | null>('/projects/drawing-releases/current/', {
          params: { job_order: jobNo },
          signal,
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    staleTime: 30_000,
  });
}

/** Port of requestRevision: ask design to revise a released drawing set. */
export function requestReleaseRevision(
  releaseId: number,
  data: { reason: string } & ReturnCategoryInput,
) {
  return apiFetch<unknown>(`/projects/drawing-releases/${releaseId}/request_revision/`, {
    method: 'POST',
    body: data,
  });
}
