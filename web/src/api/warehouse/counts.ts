import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch, isApiError } from '../client';
import { toPaginated } from '../types';
import { stockKeys, type WarehouseCode } from '../procurement/stock';
import { pieceKeys, type PieceKind, type PieceShape } from './pieces';

// Sayım (stock counts): backend /warehouse/stock-counts/. One count covers one
// warehouse (optionally some shelf locations) and holds both stock-card lines
// (kg / adet / metre) and plate / bar lot lines.
//
// Flow: Sayımda (draft, blind: no system quantity is sent) → Kontrolde
// (review: an approver sees system / difference / over-limit and either sends
// lines back for a recount or posts) → İşlendi (posted: each line books
// counted minus the system quantity kept when it was counted).

export type StockCountStatus = 'draft' | 'review' | 'posted' | 'cancelled';

export interface StockCountLocation {
  id: number;
  code: string;
  name: string;
}

/** One family's progress in a count (each family is counted at its own computer). */
export interface StockCountFamily {
  code: string;
  name: string;
  /** Which tab its lines are on: Stok Kartları, Sac or Boy. */
  kind: 'cards' | 'plate' | 'boy';
  /** Lines of this family on the count (0 = not added yet). */
  lines: number;
  counted: number;
  recount: number;
  /** While the count is open: stock rows of this family in the area (what filling it would add). */
  stock_rows: number;
}

export interface StockCount {
  id: number;
  number: string;
  warehouse: number;
  warehouse_code: WarehouseCode | string;
  warehouse_name: string;
  /** The shelves the count covers; none = the whole warehouse. */
  locations: StockCountLocation[];
  status: StockCountStatus | string;
  status_label: string;
  counted_on: string;
  note: string;
  created_by_name: string | null;
  created_at: string;
  submitted_by_name: string | null;
  submitted_at: string | null;
  posted_by_name: string | null;
  posted_at: string | null;
  line_count: number;
  counted_count: number;
  piece_line_count: number;
  piece_counted_count: number;
  /** Lines sent back to be counted again. */
  recount_count: number;
  /** Lines that differ; null while blind and on the list. */
  difference_count: number | null;
  /** Lines over the recount limit; null while blind and on the list. */
  over_limit_count: number | null;
  /** Counted plate / bar pieces and their kg — detail only. */
  piece_totals: { pieces: number; kg: string; pieces_without_weight: number } | null;
  /** Progress per family (Aile) — detail only. */
  families: StockCountFamily[] | null;
  /** Whether the system side (system, difference, over-limit) is visible to this user now. */
  shows_system: boolean;
  /** Whether this user may send lines back for a recount and post (approve_stock_count). */
  can_approve: boolean;
}

export interface StockCountLine {
  id: number;
  item: number;
  item_code: string;
  item_name: string;
  item_unit: string;
  /** İş Emri only; '' = the unassigned bucket. */
  job_no: string;
  location_code: string | null;
  counted_quantity: string | number | null;
  counted_at: string | null;
  counted_by_name: string | null;
  /** Sent back by the approver: count it again. */
  recount: boolean;
  /** What the system held when the line was counted; null while blind. */
  system_quantity: string | number | null;
  difference: string | number | null;
  over_limit: boolean | null;
  note: string;
}

export interface PieceCountLine {
  id: number;
  item: number;
  item_code: string;
  item_name: string;
  kind: PieceKind | null;
  /** The lot this line counts; null = pieces the system did not know. */
  piece: number | null;
  piece_code: string | null;
  location_code: string | null;
  width_mm: string | null;
  length_mm: string;
  /** Plates: the outline (width × length its bounding box). */
  shape?: PieceShape;
  /** Irregular plates only: the estimated area in m². */
  area_m2?: string | null;
  job_no: string;
  counted_quantity: number | null;
  counted_at: string | null;
  counted_by_name: string | null;
  recount: boolean;
  system_quantity: number | string | null;
  difference: number | string | null;
  over_limit: boolean | null;
  unit_kg: string | null;
  counted_kg: string | null;
  heat_number: string;
  certificate_no: string;
  note: string;
  result_piece: number | null;
}

export interface StockCountsParams {
  page?: number;
  page_size?: number;
  status?: string;
  /** Comma-separated statuses, e.g. 'draft,review'. */
  status__in?: string;
  warehouse__code?: string;
  ordering?: string;
}

export interface StockCountLinesParams {
  page?: number;
  page_size?: number;
  /** One family (Aile) code: the lines of that family's computer. */
  family?: string;
  /** Lot lines only: Sac (plate) or Boy (boy), each its own tab. */
  kind?: 'plate' | 'boy';
  search?: string;
  uncounted?: 'true';
  recount?: 'true';
  /** Only while the system side is visible. */
  over_limit?: 'true';
}

export interface StockCountLineInput {
  item: number;
  job_no?: string;
  counted_quantity?: string | null;
  note?: string;
}

export interface PieceCountLineInput {
  id?: number;
  item?: number;
  width_mm?: string | null;
  length_mm?: string;
  shape?: PieceShape;
  area_m2?: string | null;
  job_no?: string;
  counted_quantity?: number | null;
  heat_number?: string;
  certificate_no?: string;
  note?: string;
}

export interface CreateStockCountInput {
  warehouse_code: WarehouseCode;
  counted_on?: string;
  note?: string;
  location_ids?: number[];
}

export interface UpdateStockCountInput {
  counted_on?: string;
  note?: string;
  location_ids?: number[];
}

export interface PrefillInput {
  /** Omitted: the count's own locations; []: the whole warehouse. */
  location_ids?: number[];
  category_code?: string;
  code_prefix?: string;
  job_no?: string;
  cards?: boolean;
  pieces?: boolean;
}

export interface PrefillResult {
  added: { cards: number; pieces: number };
}

const BASE = '/warehouse/stock-counts/';
const detail = (id: number) => `${BASE}${id}/`;
/** The largest page the lines endpoints serve. */
export const MAX_LINES_PAGE = 1000;

export const countKeys = {
  all: ['stockCounts'] as const,
  list: (params: StockCountsParams) => ['stockCounts', 'list', params] as const,
  detail: (id: number) => ['stockCounts', 'detail', id] as const,
  lines: (id: number, params: StockCountLinesParams) =>
    ['stockCounts', 'lines', id, params] as const,
  pieceLines: (id: number, params: StockCountLinesParams) =>
    ['stockCounts', 'piece-lines', id, params] as const,
};

/** The backend's `detail` message, else the fallback. */
export function countErrorMessage(error: unknown, fallback: string): string {
  if (isApiError(error)) {
    const data = error.data as { detail?: unknown } | unknown[] | undefined;
    if (data && !Array.isArray(data) && typeof data.detail === 'string') return data.detail;
    if (Array.isArray(data)) return JSON.stringify(data);
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function getStockCounts(params: StockCountsParams, signal?: AbortSignal) {
  return apiFetch<unknown>(BASE, { params: { ...params }, signal }).then((data) =>
    toPaginated<StockCount>(data),
  );
}

export function stockCountsQueryOptions(params: StockCountsParams) {
  return queryOptions({
    queryKey: countKeys.list(params),
    queryFn: ({ signal }) => getStockCounts(params, signal),
  });
}

export function stockCountQueryOptions(id: number) {
  return queryOptions({
    queryKey: countKeys.detail(id),
    queryFn: ({ signal }) => apiFetch<StockCount>(detail(id), { signal }),
  });
}

export function stockCountLinesQueryOptions(id: number, params: StockCountLinesParams) {
  return queryOptions({
    queryKey: countKeys.lines(id, params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(`${detail(id)}lines/`, { params: { ...params }, signal }).then((data) =>
        toPaginated<StockCountLine>(data),
      ),
  });
}

export function stockCountPieceLinesQueryOptions(id: number, params: StockCountLinesParams) {
  return queryOptions({
    queryKey: countKeys.pieceLines(id, params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(`${detail(id)}piece-lines/`, { params: { ...params }, signal }).then(
        (data) => toPaginated<PieceCountLine>(data),
      ),
  });
}

/** Every row of a lines endpoint, a page of 1000 at a time (the print sheet, Excel). */
async function fetchAll<T>(url: string, signal?: AbortSignal, family?: string): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 1; ; page += 1) {
    const data = toPaginated<T>(
      await apiFetch<unknown>(url, {
        params: { page, page_size: MAX_LINES_PAGE, ...(family ? { family } : {}) },
        signal,
      }),
    );
    rows.push(...data.results);
    if (!data.next || data.results.length === 0 || rows.length >= data.count) return rows;
  }
}

/** All card and lot lines of a count (or of one family), in the backend's order (location, then code). */
export async function fetchAllCountLines(id: number, signal?: AbortSignal, family?: string) {
  const [cards, pieces] = await Promise.all([
    fetchAll<StockCountLine>(`${detail(id)}lines/`, signal, family),
    fetchAll<PieceCountLine>(`${detail(id)}piece-lines/`, signal, family),
  ]);
  return { cards, pieces };
}

export function createStockCount(data: CreateStockCountInput) {
  return apiFetch<StockCount>(BASE, { method: 'POST', body: data });
}

export function updateStockCount(id: number, data: UpdateStockCountInput) {
  return apiFetch<StockCount>(detail(id), { method: 'PATCH', body: data });
}

/** Upserts card lines by (item, job_no); a counted_quantity records the system snapshot. */
export function setStockCountLines(id: number, lines: StockCountLineInput[]) {
  return apiFetch<StockCount>(`${detail(id)}lines/`, { method: 'POST', body: lines });
}

/** Lot lines by id, or new ones (a lot the system did not know) by card and size. */
export function setStockCountPieceLines(id: number, lines: PieceCountLineInput[]) {
  return apiFetch<StockCount>(`${detail(id)}piece-lines/`, { method: 'POST', body: lines });
}

export function removeStockCountLines(id: number, ids: number[]) {
  return apiFetch<{ removed: number }>(`${detail(id)}remove-lines/`, {
    method: 'POST',
    body: { ids },
  });
}

export function removeStockCountPieceLines(id: number, ids: number[]) {
  return apiFetch<{ removed: number }>(`${detail(id)}remove-piece-lines/`, {
    method: 'POST',
    body: { ids },
  });
}

export function prefillStockCount(id: number, data: PrefillInput) {
  return apiFetch<PrefillResult>(`${detail(id)}prefill/`, { method: 'POST', body: data });
}

/** Sayımda → Kontrolde; 400 with a `detail` while a line is uncounted. */
export function submitStockCount(id: number) {
  return apiFetch<StockCount>(`${detail(id)}submit/`, { method: 'POST' });
}

/** Kontrolde → Sayımda with the chosen lines emptied (approver only). */
export function recountStockCount(
  id: number,
  data: { line_ids?: number[]; piece_line_ids?: number[] },
) {
  return apiFetch<StockCount>(`${detail(id)}recount/`, { method: 'POST', body: data });
}

/** Kontrolde → İşlendi (approver only). */
export function postStockCount(id: number) {
  return apiFetch<StockCount>(`${detail(id)}post/`, { method: 'POST' });
}

export function cancelStockCount(id: number) {
  return apiFetch<StockCount>(`${detail(id)}cancel/`, { method: 'POST' });
}

/** Every count mutation refreshes the counts; posting also moves stock and lots. */
export function useCountMutation<TArgs, TResult>(
  fn: (args: TArgs) => Promise<TResult>,
  options: { movesStock?: boolean } = {},
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: countKeys.all });
      if (options.movesStock) {
        void queryClient.invalidateQueries({ queryKey: stockKeys.all });
        void queryClient.invalidateQueries({ queryKey: pieceKeys.all });
        void queryClient.invalidateQueries({ queryKey: ['procurementItems'] });
      }
    },
  });
}
