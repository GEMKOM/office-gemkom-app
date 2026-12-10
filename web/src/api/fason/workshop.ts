import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch, cleanParams } from '../client';
import { pullRequestKeys, type MaterialPullRequest } from '../materialTracking/pullRequests';
import { planningItemKeys } from '../planning/planningItems';
import { fasonKeys } from './jobs';

/**
 * İmalata Çıkış of fason work (Fason Sevkiyatı's Atölyeye Verilecek / Verilen):
 * a fason job's workshop-route line that came back from the supplier waits in
 * the warehouse until it is handed to the workshop. The hand-out is the usual
 * İmalata Çıkış Talebi (Teslim Edildi), so it also lists on İmalata Çıkış
 * Talepleri and the job reads "İmalata alındı".
 */

/** A request manufacturing opened for the line, waiting for the warehouse's Teslim Et. */
export interface FasonPendingPull {
  id: number;
  number: string;
  destination: string;
  quantity: string;
  requested_by: string | null;
  requested_at: string | null;
}

export interface FasonJobRef {
  id: number | null;
  /** The department request number. */
  number: string;
  title: string;
}

/** Atölyeye Verilecek: a line back from the supplier the workshop has not all got yet. */
export interface FasonToGiveLine {
  /** The planning line. */
  id: number;
  job: FasonJobRef;
  planning_request: string;
  item_code: string;
  item_name: string;
  description: string;
  job_no: string;
  unit: string;
  quantity: string;
  /** Came back from the supplier. */
  back: string;
  /** Handed to the workshop (less what came back on İmalattan İade). */
  given: string;
  /** Claimed by pending requests. */
  pending: string;
  /** Back less given (pending requests included). */
  to_give: string;
  /** What a new hand-out may take: back less every live request. */
  free: string;
  pending_requests: FasonPendingPull[];
  returned_at: string | null;
  suppliers: string[];
}

/** Atölyeye Verilen: one line of a handed-out İmalata Çıkış Talebi. */
export interface FasonGivenLine {
  id: number;
  pull_request: {
    id: number;
    number: string;
    destination_type: 'team' | 'subcontractor';
    destination: string;
    note: string;
  };
  confirmed_at: string | null;
  confirmed_by: string | null;
  requested_at: string | null;
  requested_by: string | null;
  planning_item: number;
  job: FasonJobRef;
  planning_request: string;
  item_code: string;
  item_name: string;
  description: string;
  job_no: string;
  unit: string;
  quantity: string;
  /** Brought back from production (İmalattan İade). */
  returned: string;
}

export type FasonToGiveParams = { search?: string; page?: number; page_size?: number };
export type FasonGivenParams = FasonToGiveParams & { date_from?: string; date_to?: string };

export interface FasonHandOutInput {
  team?: number;
  subcontractor?: number;
  note: string;
  lines: { planning_item: number; quantity: number }[];
}

export const fasonWorkshopKeys = {
  all: ['fason', 'workshop'] as const,
  toGive: (params: FasonToGiveParams) => ['fason', 'workshop', 'to-give', params] as const,
  given: (params: FasonGivenParams) => ['fason', 'workshop', 'given', params] as const,
  subcontractors: () => ['fason', 'workshop', 'subcontractors'] as const,
};

/** One active subcontractor for Atölyeye Ver's Taşeron choice. */
export interface FasonSubcontractor {
  id: number;
  name: string;
  short_name?: string | null;
}

/**
 * GET /fason/workshop/subcontractors/: the active subcontractors (names only)
 * under the fason permission. /subcontracting/subcontractors/ is closed to the
 * warehouse, so the fason pages read their list here.
 */
export function fasonSubcontractorsQueryOptions() {
  return queryOptions({
    queryKey: fasonWorkshopKeys.subcontractors(),
    queryFn: ({ signal }) =>
      apiFetch<{ results: FasonSubcontractor[] }>('/fason/workshop/subcontractors/', { signal }),
    staleTime: 5 * 60_000,
  });
}

export function fasonToGiveQueryOptions(params: FasonToGiveParams) {
  return queryOptions({
    queryKey: fasonWorkshopKeys.toGive(params),
    queryFn: ({ signal }) =>
      apiFetch<{ count: number; results: FasonToGiveLine[]; can_hand_out?: boolean }>(
        '/fason/workshop/to-give/',
        { params: cleanParams(params), signal },
      ),
  });
}

export function fasonGivenQueryOptions(params: FasonGivenParams) {
  return queryOptions({
    queryKey: fasonWorkshopKeys.given(params),
    queryFn: ({ signal }) =>
      apiFetch<{ count: number; results: FasonGivenLine[] }>('/fason/workshop/given/', {
        params: cleanParams(params),
        signal,
      }),
  });
}

/** The fason lists and the İmalata Çıkış ledger both change when work goes to the workshop. */
export function useInvalidateFasonWorkshop() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: fasonKeys.all }),
      queryClient.invalidateQueries({ queryKey: pullRequestKeys.all }),
      queryClient.invalidateQueries({ queryKey: planningItemKeys.all }),
    ]);
}

/**
 * The warehouse hands fason lines to the workshop: one İmalata Çıkış Talebi,
 * made and handed out at once (warehouse only; the backend checks).
 */
export function useFasonHandOut() {
  const invalidate = useInvalidateFasonWorkshop();
  return useMutation({
    mutationFn: (body: FasonHandOutInput) =>
      apiFetch<MaterialPullRequest>('/fason/workshop/hand-out/', { method: 'POST', body }),
    onSuccess: invalidate,
  });
}
