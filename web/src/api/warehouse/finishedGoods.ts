import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { apiFetch } from '../client';
import type { Paginated } from '../types';

// Mamul (backend /finished-goods/): the finished goods standing in the yard,
// loaded as a list from Excel. A list, not stock: no price, and nothing here
// moves a stock balance. Amounts come as strings; an empty weight is null
// ("not weighed"), never zero.

export type GoodsState = 'in_yard' | 'shipped' | 'all';

export interface FinishedGood {
  id: number;
  load: number;
  counted_on: string;
  /** Row number in the sheet it was loaded from. */
  row: number;
  /** The file (and its row) the list took this from. */
  source: string;
  customer: string;
  section: string;
  /** As written; the app may not have a job with this number. */
  job_no: string;
  job_known: boolean;
  job_title: string;
  job_status: string;
  description: string;
  packages: string | null;
  quantity: string;
  unit_weight_kg: string | null;
  total_weight_kg: string | null;
  place: string;
  note: string;
  /** null: still in the yard. */
  shipped_on: string | null;
  shipped_note: string;
  shipped_by_name: string | null;
  updated_at: string;
}

export interface GoodsTotals {
  rows: number;
  pieces: string;
  total_weight_kg: string;
  /** Rows with no weight written; they add nothing to the weight total. */
  without_weight: number;
}

export interface FinishedGoodsParams {
  state?: string;
  customer?: string;
  job_no?: string;
  job_known?: string;
  load?: string;
  search?: string;
  ordering?: string;
  page?: number;
  page_size?: number;
}

export type FinishedGoodsPage = Paginated<FinishedGood> & {
  /** The rows the filters leave. */
  summary: GoodsTotals;
  /** Everything in the yard now, whatever the filters. */
  yard: GoodsTotals;
  customers: string[];
  can_manage: boolean;
};

/** One row of the list, as read from the Excel; the backend checks it. */
export interface ListRow {
  /** Row number in the sheet. */
  row: number;
  source: string;
  customer: string;
  section: string;
  job_no: string;
  description: string;
  packages: string;
  quantity: string;
  unit_weight_kg: string;
  total_weight_kg: string;
  place: string;
  note: string;
}

export interface CheckedListRow {
  row: number;
  source: string;
  customer: string;
  section: string;
  job_no: string;
  job_known: boolean;
  job_title: string;
  description: string;
  packages: string | null;
  quantity: string | null;
  unit_weight_kg: string | null;
  total_weight_kg: string | null;
  place: string;
  note: string;
  /** How many rows already in the yard say the same thing. */
  repeats: number;
  errors: string[];
  warnings: string[];
}

export interface ListPreview {
  rows: CheckedListRow[];
  rows_total: number;
  errors: number;
  warnings: number;
  repeats: number;
  unknown_jobs: number;
  without_job: number;
  without_weight: number;
  pieces: string;
  total_weight_kg: string;
  /** The load that already holds this very list. */
  already_loaded: { id: number; created_at: string } | null;
}

export interface GoodsLoad {
  id: number;
  file_name: string;
  note: string;
  counted_on: string;
  row_count: number;
  shipped_count: number;
  created_at: string;
  created_by_name: string | null;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
}

export const finishedGoodsKeys = {
  all: ['finished-goods'] as const,
  loads: ['finished-good-loads'] as const,
};

const ITEMS = '/finished-goods/items/';
const LOADS = '/finished-goods/loads/';

const clean = (params: FinishedGoodsParams) =>
  Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== ''),
  );

export function fetchFinishedGoods(params: FinishedGoodsParams, signal?: AbortSignal) {
  return apiFetch<FinishedGoodsPage>(ITEMS, { params: clean(params), signal });
}

export function finishedGoodsQueryOptions(params: FinishedGoodsParams) {
  return queryOptions({
    queryKey: [...finishedGoodsKeys.all, clean(params)],
    queryFn: ({ signal }) => fetchFinishedGoods(params, signal),
    placeholderData: keepPreviousData,
  });
}

const EXPORT_PAGE = 1000;

/** Every row the filters leave, for the Excel file. */
export async function fetchAllFinishedGoods(params: FinishedGoodsParams): Promise<FinishedGood[]> {
  const rows: FinishedGood[] = [];
  for (let page = 1; ; page += 1) {
    const data = await fetchFinishedGoods({ ...params, page, page_size: EXPORT_PAGE });
    rows.push(...data.results);
    if (data.results.length === 0 || rows.length >= data.count) return rows;
  }
}

export function goodsLoadsQueryOptions(page: number, pageSize: number) {
  return queryOptions({
    queryKey: [...finishedGoodsKeys.loads, 'list', page, pageSize],
    queryFn: ({ signal }) =>
      apiFetch<Paginated<GoodsLoad> & { can_manage: boolean }>(LOADS, {
        params: { page, page_size: pageSize },
        signal,
      }),
    placeholderData: keepPreviousData,
  });
}

/** Checks the rows and saves nothing. */
export function previewList(rows: ListRow[], signal?: AbortSignal) {
  return apiFetch<ListPreview>(`${LOADS}preview/`, { method: 'POST', body: { rows }, signal });
}

export function saveList(body: {
  rows: ListRow[];
  counted_on: string;
  file_name: string;
  note: string;
  confirm_repeats: boolean;
}) {
  return apiFetch<GoodsLoad>(LOADS, { method: 'POST', body });
}

export function cancelGoodsLoad(id: number) {
  return apiFetch<GoodsLoad>(`${LOADS}${id}/cancel/`, { method: 'POST', body: {} });
}

export function editFinishedGood(
  id: number,
  body: Partial<Pick<FinishedGood, 'place' | 'note' | 'job_no'>>,
) {
  return apiFetch<FinishedGood>(`${ITEMS}${id}/`, { method: 'PATCH', body });
}

export function shipFinishedGoods(body: { ids: number[]; shipped_on: string; note: string }) {
  return apiFetch<{ changed: number }>(`${ITEMS}ship/`, { method: 'POST', body });
}

export function unshipFinishedGoods(ids: number[]) {
  return apiFetch<{ changed: number }>(`${ITEMS}unship/`, { method: 'POST', body: { ids } });
}
