import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { apiFetch, type QueryParams } from '../client';
import { toPaginated } from '../types';
import type { ProcurementPlanningItem } from './purchaseRequests';

// Satın Alma → Talep Oluştur: planning lines as the page's rows, who in
// procurement handles each line, and supplier suggestions for the talep.

/** A planning line row with the assignee and the request context the list shows. */
export interface TalepLine extends ProcurementPlanningItem {
  procurement_assignee?: number | null;
  procurement_assignee_name?: string | null;
  procurement_assigned_by_name?: string | null;
  procurement_assigned_at?: string | null;
  /** From the line filters PR (Departman Talepleri); missing on older backends. */
  item_category_code?: string | null;
  item_category_name?: string | null;
  created_by_name?: string | null;
  requestor_name?: string | null;
  quantity_in_active_prs?: string | number | null;
  purchase_request_number?: string | null;
  /** The Lineer Kesim cutting plan that made the line (whole bars; its cut list explains them). */
  linear_session?: string | null;
}

export const talepLineKeys = {
  all: ['planningItems', 'talepLines'] as const,
  list: (params: QueryParams) => ['planningItems', 'talepLines', params] as const,
  assignees: ['planningItems', 'procurementAssignees'] as const,
  suggestions: (codes: readonly string[]) => ['procurement', 'supplierSuggestions', codes] as const,
};

export function talepLinesQueryOptions(params: QueryParams) {
  return queryOptions({
    queryKey: talepLineKeys.list(params),
    queryFn: async ({ signal }) =>
      toPaginated<TalepLine>(await apiFetch<unknown>('/planning/items/', { params, signal })),
    placeholderData: keepPreviousData,
  });
}

export interface ProcurementAssignee {
  id: number;
  username: string;
  full_name: string;
}

/** The procurement team: who a line can be given to. */
export function procurementAssigneesQueryOptions() {
  return queryOptions({
    queryKey: talepLineKeys.assignees,
    queryFn: ({ signal }) =>
      apiFetch<ProcurementAssignee[]>('/planning/items/procurement_assignees/', { signal }),
    staleTime: 10 * 60 * 1000,
  });
}

/** Give lines to a procurement user; null takes the assignment off. */
export function assignTalepLines(
  itemIds: readonly number[],
  assignee: number | null,
): Promise<{ updated: number; assignee: number | null; assignee_name: string | null }> {
  return apiFetch('/planning/items/assign_procurement/', {
    method: 'POST',
    body: { item_ids: itemIds, assignee },
  });
}

// ------------------------------------------------------- supplier suggestions

export type SuggestionTier = 'code' | 'similar' | 'family';

export interface SuggestionOffer {
  item_code: string | null;
  item_name: string | null;
  unit_price: string | number;
  currency: string;
  delivery_days: number | null;
  date: string | null;
  pr_id: number;
  pr_number: string;
  pr_status: string;
  pr_status_label: string;
  recommended: boolean;
  ordered: boolean;
}

export interface SupplierSuggestion {
  supplier: {
    id: number;
    name: string;
    contact_person: string;
    phone: string;
    email: string;
    default_currency: string;
    default_payment_terms: number | null;
    default_tax_rate: string | number | null;
    status: string | null;
    status_label: string | null;
    rating_score: string | number | null;
    rating_count: number | null;
    is_active: boolean;
  };
  tier: SuggestionTier;
  tier_label: string;
  /** Selected cards this supplier matches at its tier. */
  matched_items: number;
  times_used: number;
  times_recommended: number;
  times_ordered: number;
  last: SuggestionOffer;
  /** The latest offer per selected card it matches (item_id = the selected card). */
  matches: (SuggestionOffer & { item_id: number })[];
}

export interface SupplierSuggestions {
  items: {
    id: number;
    code: string;
    name: string;
    family_code: string | null;
    family_name: string | null;
    similar_prefix: string | null;
  }[];
  suppliers: SupplierSuggestion[];
  total: number;
}

/** Suppliers that quoted the same or similar stock cards before (cards by code, in talep order). */
export function supplierSuggestionsQueryOptions(codes: readonly string[], limit = 0) {
  const unique = [...new Set(codes.filter(Boolean))];
  return queryOptions({
    queryKey: [...talepLineKeys.suggestions(unique), limit] as const,
    queryFn: ({ signal }) =>
      apiFetch<SupplierSuggestions>('/procurement/supplier-suggestions/', {
        params: { code: unique, limit },
        signal,
      }),
    enabled: unique.length > 0,
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
}
