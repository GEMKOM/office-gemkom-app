import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../client';
import { toPaginated, type SizeParts } from '../types';
import { planningItemKeys } from '../planning/planningItems';
import { pieceKeys } from '../warehouse/pieces';

// Port of apis/warehouse/pullRequests.js (warehouse material pull requests).

/** partial: Kısmi Verildi — part handed out, the rest still waits on the request. */
export type PullRequestStatus = 'pending' | 'partial' | 'transferred' | 'cancelled';
/** Still waiting for the warehouse (list filter value; the backend takes a comma list). */
export const OPEN_PULL_STATUSES = 'pending,partial';
export type PullRequestDestinationType = 'subcontractor' | 'team';

/** A bar line's bars picked from the job's İş Emri piece stock. */
export interface MaterialPullPiece {
  id?: number;
  piece: number;
  quantity: number;
  /** Bars of this pick handed out so far (Kısmi Verildi); missing on older backends. */
  issued?: number;
  width_mm?: string | null;
  length_mm?: string;
  heat_number?: string;
}

export interface MaterialPullRequestItem {
  id?: number;
  /** The planning line (older path); null on a line straight from the job's İş Emri stock. */
  planning_item?: number | null;
  /** The stock card handed over. */
  item?: number | null;
  item_code?: string;
  item_name?: string;
  job_no?: string;
  /** Asked for (after Kalanı Kapat: what was given; the ask is in requested_quantity). */
  quantity?: string | number | null;
  /** Handed out so far. */
  issued_quantity?: string | number | null;
  /** The original ask when Kalanı Kapat cut the line down to what was given. */
  requested_quantity?: string | number | null;
  /** Handed out (Teslim Edildi: the whole line; Kısmi Verildi: so far). */
  given_quantity?: string | number | null;
  /** Still to hand out while the request is open. */
  open_quantity?: string | number | null;
  item_unit?: string;
  /** Quantity of the planning item line itself (for the partial-delivery badge). */
  planning_quantity?: string | number | null;
  is_delivered?: boolean | null;
  delivered_quantity?: string | number | null;
  pulled_quantity?: string | number | null;
  quantity_available_to_pull?: string | number | null;
  /** A bar line: the bars picked from the job's İş Emri stock (what went out once handed over). */
  pieces?: MaterialPullPiece[];
  /** Brought back from production on İmalattan İade slips (counts back into Depoda Kalan). */
  returned_quantity?: string | number | null;
  /** Plate / bar lines: the size as one text ("1500×6000 mm × 2 adet · 1.413 kg"); '' otherwise. */
  size_summary?: string | null;
  /** The same size, pieces first (two lines); null without a size, missing on older backends. */
  size_parts?: SizeParts | null;
  [key: string]: unknown;
}

export interface MaterialPullRequest {
  id: number;
  number: string;
  status: PullRequestStatus | string;
  status_label?: string;
  destination_type?: PullRequestDestinationType | string;
  destination_name?: string;
  item_count?: number;
  job_nos?: string[];
  note?: string;
  requested_by?: number | null;
  requested_by_name?: string;
  requested_by_username?: string;
  requested_at?: string | null;
  confirmed_by?: number | null;
  confirmed_by_name?: string;
  confirmed_by_username?: string;
  confirmed_at?: string | null;
  cancelled_by?: number | null;
  cancelled_by_name?: string;
  cancelled_at?: string | null;
  /** Kalanı Kapat: who ended a partly given request with what was given. */
  closed_by?: number | null;
  closed_by_name?: string | null;
  closed_at?: string | null;
  /** Only on the detail endpoint. */
  items?: MaterialPullRequestItem[];
  /** Only on the detail endpoint: each Teslim Et (a request given in parts has several). */
  handouts?: MaterialPullHandout[];
  [key: string]: unknown;
}

/** One Teslim Et: who handed out what, when. */
export interface MaterialPullHandout {
  id: number;
  given_by?: number | null;
  given_by_name?: string | null;
  given_at?: string | null;
  lines: {
    id: number;
    /** The request line. */
    item: number;
    item_code?: string;
    item_name?: string;
    item_unit?: string;
    job_no?: string;
    quantity: string;
    bars?: { piece: number; length_mm: string; quantity: number }[];
  }[];
}

/**
 * Teslim Et in part: per request line, an amount, or for a bar line with picked lots the bars
 * per pick (hold = the pick's id). Lines left out give nothing now.
 */
export type HandOutLine =
  | { item: number; quantity: string }
  | { item: number; pieces: { hold: number; quantity: number }[] };

export type MaterialPullRequestsParams = {
  status?: string;
  destination_type?: string;
  subcontractor?: number;
  team?: number;
  requested_by?: number;
  job_no?: string;
  /** One job exactly (job_no matches any job containing the text). */
  job?: string;
  search?: string;
  requested_after?: string;
  requested_before?: string;
  ordering?: string;
  page?: number;
  page_size?: number;
};

export interface MaterialPullRequestInput {
  subcontractor?: number;
  team?: number;
  note: string;
  /**
   * A line by quantity, or a bar line by the bars picked from the job's İş Emri piece stock
   * (its quantity then follows on the backend).
   */
  items: (
    | { planning_item: number; quantity: number }
    | { planning_item: number; pieces: { piece: number; quantity: number }[] }
    // Straight from the job's İş Emri stock: a card by quantity, a bar card by its lots.
    | { item: number; job_no: string; quantity: number }
    | { item: number; job_no: string; pieces: { piece: number; quantity: number }[] }
  )[];
}

/** A stock card in a job's İş Emri stock (GET /warehouse/pull-requests/job-stock/). */
export interface JobStockCard {
  item: number;
  item_code: string;
  item_name: string;
  item_unit: string;
  material_class: string | null;
  on_hand: string;
  /** Claimed by open İmalata Çıkış Talepleri (what is not handed out yet). */
  held: string;
  /** Still requestable: on hand less held (never below 0). */
  available: string;
}

export const pullRequestKeys = {
  all: ['materialTracking', 'pullRequests'] as const,
  list: (params: MaterialPullRequestsParams = {}) =>
    ['materialTracking', 'pullRequests', 'list', params] as const,
  detail: (id: number | string) =>
    ['materialTracking', 'pullRequests', 'detail', String(id)] as const,
  jobStock: (jobNo: string) => ['materialTracking', 'pullRequests', 'job-stock', jobNo] as const,
};

/** A job's İş Emri stock cards with what pending requests hold (bars and plates: pieces). */
export function jobStockQueryOptions(jobNo: string) {
  return queryOptions({
    queryKey: pullRequestKeys.jobStock(jobNo),
    queryFn: ({ signal }) =>
      // Anything but a list (an older backend, a mock) reads as no cards.
      apiFetch<unknown>('/warehouse/pull-requests/job-stock/', {
        params: { job_no: jobNo },
        signal,
      }).then((data) => (Array.isArray(data) ? (data as JobStockCard[]) : [])),
  });
}

/** Legacy getMaterialPullRequests. */
export function fetchMaterialPullRequests(
  params: MaterialPullRequestsParams = {},
  signal?: AbortSignal,
) {
  return apiFetch<unknown>('/warehouse/pull-requests/', { params, signal }).then((data) =>
    toPaginated<MaterialPullRequest>(data),
  );
}

export function materialPullRequestsQueryOptions(params: MaterialPullRequestsParams = {}) {
  return queryOptions({
    queryKey: pullRequestKeys.list(params),
    queryFn: ({ signal }) => fetchMaterialPullRequests(params, signal),
  });
}

/** Legacy getMaterialPullRequest (includes items). */
export function fetchMaterialPullRequest(id: number | string, signal?: AbortSignal) {
  return apiFetch<MaterialPullRequest>(`/warehouse/pull-requests/${id}/`, { signal });
}

export function materialPullRequestQueryOptions(id: number | string) {
  return queryOptions({
    queryKey: pullRequestKeys.detail(id),
    queryFn: ({ signal }) => fetchMaterialPullRequest(id, signal),
  });
}

/** Legacy createMaterialPullRequest: exactly one of subcontractor / team. */
export function createMaterialPullRequest(
  data: MaterialPullRequestInput,
): Promise<MaterialPullRequest> {
  return apiFetch<MaterialPullRequest>('/warehouse/pull-requests/', { method: 'POST', body: data });
}

/**
 * The warehouse hands the material out: the stock leaves İş Emri to production. Without
 * lines everything still left goes (Teslim Edildi); with lines only those amounts, and the rest
 * stays on the request (Kısmi Verildi). Warehouse grant only (the backend checks).
 */
export function markPullRequestTransferred(
  id: number | string,
  lines?: HandOutLine[],
): Promise<MaterialPullRequest> {
  return apiFetch<MaterialPullRequest>(`/warehouse/pull-requests/${id}/mark_transferred/`, {
    method: 'POST',
    ...(lines ? { body: { lines } } : {}),
  });
}

/** Kalanı Kapat: a partly given request ends with what was given (requester or warehouse). */
export function closePullRequestRemainder(id: number | string): Promise<MaterialPullRequest> {
  return apiFetch<MaterialPullRequest>(`/warehouse/pull-requests/${id}/close-remainder/`, {
    method: 'POST',
  });
}

/** Legacy cancelMaterialPullRequest (requester or staff, pending only). */
export function cancelMaterialPullRequest(id: number | string): Promise<MaterialPullRequest> {
  return apiFetch<MaterialPullRequest>(`/warehouse/pull-requests/${id}/cancel/`, {
    method: 'POST',
  });
}

// A pull request changes the planning item ledger (pulled / available) and the
// bars it holds (pieces) too.
function useInvalidatePullRequests() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: pullRequestKeys.all }),
      queryClient.invalidateQueries({ queryKey: planningItemKeys.all }),
      queryClient.invalidateQueries({ queryKey: pieceKeys.all }),
    ]);
}

export function useCreateMaterialPullRequest() {
  const invalidate = useInvalidatePullRequests();
  return useMutation({ mutationFn: createMaterialPullRequest, onSuccess: invalidate });
}

export function useMarkPullRequestTransferred() {
  const invalidate = useInvalidatePullRequests();
  return useMutation({
    mutationFn: ({ id, lines }: { id: number | string; lines?: HandOutLine[] }) =>
      markPullRequestTransferred(id, lines),
    onSuccess: invalidate,
  });
}

export function useClosePullRequestRemainder() {
  const invalidate = useInvalidatePullRequests();
  return useMutation({
    mutationFn: (id: number | string) => closePullRequestRemainder(id),
    onSuccess: invalidate,
  });
}

export function useCancelMaterialPullRequest() {
  const invalidate = useInvalidatePullRequests();
  return useMutation({
    mutationFn: (id: number | string) => cancelMaterialPullRequest(id),
    onSuccess: invalidate,
  });
}
