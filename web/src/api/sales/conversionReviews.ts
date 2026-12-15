import { queryOptions, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { StatusFamily } from '@/ui/StatusBadge';
import { apiFetch, cleanParams } from '../client';
import { offerKeys } from './offers';

// Teklif Dönüşüm Onayı (backend #248): planning checks the job tree an offer
// will produce before it becomes İş Emri. No prices travel here: planning
// staff cannot open Teklifler, so a kalem only says whether it carries one.

const BASE = '/sales/conversion-reviews/';
const detailPath = (offerId: number) => `${BASE}${offerId}/`;

export type ReviewStatus = 'pending' | 'changes_requested' | 'approved';

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: 'Planlama Onayı Bekliyor',
  changes_requested: 'Düzeltme Gerekli',
  approved: 'Onaylandı',
};

export const REVIEW_STATUS_COLORS: Record<ReviewStatus, StatusFamily> = {
  pending: 'yellow',
  changes_requested: 'red',
  approved: 'green',
};

export interface ReviewListRow {
  offer_id: number;
  offer_no: string;
  offer_title: string;
  customer_name: string;
  customer_code: string;
  delivery_date_requested: string | null;
  status: ReviewStatus;
  status_display: string;
  round: number;
  requested_by_name: string;
  requested_at: string | null;
  decided_by_name: string;
  decided_at: string | null;
  item_count: number;
  open_comment_count: number;
  converted_job_order: string | null;
}

export interface ReviewList {
  results: ReviewListRow[];
  counts: Partial<Record<ReviewStatus, number>>;
}

/** A kalem as sales built it. */
export interface ReviewKalem {
  id: number;
  title: string;
  quantity: number;
  catalog_title: string;
  is_custom: boolean;
  has_price: boolean;
  weight_kg: string | null;
  children: ReviewKalem[];
}

export interface PlanMerge {
  parent_item_id: number;
  child_item_id: number | null;
  child_title: string;
  allowed: boolean;
  reason: string;
}

/** A job order the conversion will create. */
export interface PlanJob {
  job_no: string;
  title: string;
  quantity: number;
  item_id: number | null;
  item_title: string;
  is_wrapper: boolean;
  has_price: boolean;
  weight_kg: string | null;
  catalog_title: string;
  merged_from: { item_id: number; title: string; quantity: number }[];
  /** Folding this job into its only child, when it has one. */
  merge: PlanMerge | null;
  children: PlanJob[];
}

export type CommentKind = 'comment' | 'requested' | 'sent_back' | 'approved' | 'undone';

export interface ReviewComment {
  id: number;
  round: number;
  kind: CommentKind;
  kind_display: string;
  item_id: number | null;
  item_title: string;
  text: string;
  resolved: boolean;
  author_name: string;
  created_at: string;
}

export interface ReviewSummary {
  id: number;
  status: ReviewStatus;
  status_display: string;
  round: number;
  requested_by_name: string;
  requested_at: string | null;
  decided_by_name: string;
  decided_at: string | null;
  open_comment_count: number;
}

export interface MergeChoice {
  parent: number;
  /** '' = the child kalem's own name. */
  title: string;
}

export interface ReviewDetail {
  offer: {
    id: number;
    offer_no: string;
    title: string;
    status: string;
    status_display: string;
    customer_name: string;
    customer_code: string;
    delivery_date_requested: string | null;
    created_by_name: string;
    converted_job_order: string | null;
  };
  review: ReviewSummary | null;
  merges: MergeChoice[];
  kalemler: ReviewKalem[];
  plan: PlanJob[];
  plan_error: string;
  merge_problems: string[];
  merge_suggestion_count: number;
  conversion_blockers: string[];
  jobs: {
    job_no: string;
    title: string;
    quantity: number;
    status: string;
    status_display: string;
    parent: string | null;
  }[];
  undo_blockers: string[];
  comments: ReviewComment[];
  can_review: boolean;
  can_request: boolean;
}

export const reviewKeys = {
  all: ['sales', 'conversion-reviews'] as const,
  list: (params: Record<string, unknown>) => [...reviewKeys.all, 'list', params] as const,
  detail: (offerId: number) => [...reviewKeys.all, 'detail', offerId] as const,
};

export function reviewListQueryOptions(params: { status?: string; search?: string }) {
  const clean = cleanParams(params);
  return queryOptions({
    queryKey: reviewKeys.list(clean),
    queryFn: ({ signal }) => apiFetch<ReviewList>(BASE, { params: clean, signal }),
  });
}

export function reviewQueryOptions(offerId: number) {
  return queryOptions({
    queryKey: reviewKeys.detail(offerId),
    queryFn: ({ signal }) => apiFetch<ReviewDetail>(detailPath(offerId), { signal }),
  });
}

/** The job tree with a set of merges that is not saved yet. */
export function previewReview(offerId: number, merges: MergeChoice[]) {
  return apiFetch<ReviewDetail>(`${detailPath(offerId)}preview/`, {
    method: 'POST',
    body: { merges },
  });
}

const post = (offerId: number, path: string, body: Record<string, unknown>) =>
  apiFetch<ReviewDetail>(`${detailPath(offerId)}${path}/`, { method: 'POST', body });

export const requestConversion = (offerId: number, note: string) =>
  post(offerId, 'request', { note });

export const addReviewComment = (offerId: number, text: string, item: number | null) =>
  post(offerId, 'comments', { text, item });

export const setCommentResolved = (offerId: number, commentId: number, resolved: boolean) =>
  apiFetch<ReviewDetail>(`${detailPath(offerId)}comments/${commentId}/`, {
    method: 'PATCH',
    body: { resolved },
  });

export const saveMerges = (offerId: number, merges: MergeChoice[]) =>
  post(offerId, 'merges', { merges });

export const sendBack = (offerId: number, note: string, merges: MergeChoice[]) =>
  post(offerId, 'send-back', { note, merges });

export const approveReview = (offerId: number, merges: MergeChoice[]) =>
  post(offerId, 'approve', { merges });

export const undoConversion = (offerId: number, reason: string) =>
  post(offerId, 'undo', { reason });

/** Reviews and offers both change when a review moves. */
export function useInvalidateReviews() {
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: reviewKeys.all }),
        queryClient.invalidateQueries({ queryKey: offerKeys.all }),
      ]),
    [queryClient],
  );
}
