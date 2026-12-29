import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { apiFetch } from '../client';
import type { Paginated } from '../types';

// İş Emri Parçaları (backend /job-parts/): the made-to-order parts a job has
// on hand (lazer kesim, sac kesimi, malzemeli imalat, döküm), and the count
// lists loaded from Excel. No prices. Amounts come as strings.

export type PartState = 'on_hand' | 'used' | 'not_counted';

export const STATE_LABELS: Record<PartState, string> = {
  on_hand: 'Elde',
  used: 'Yok',
  not_counted: 'Sayılmadı',
};

export const STATE_COLORS: Record<PartState, 'green' | 'grey' | 'yellow'> = {
  on_hand: 'green',
  used: 'grey',
  not_counted: 'yellow',
};

export interface JobPart {
  id: number;
  /** The planning line it came from (printed as Ref on the count list); null for a part written in by hand. */
  ref: number | null;
  job_no: string;
  job_title: string;
  kind: string;
  description: string;
  specifications: string;
  suppliers: string[];
  orders: number[];
  purchase_requests: string[];
  planning_request: string | null;
  received_quantity: string | null;
  received_at: string | null;
  handed_out_quantity: string | null;
  /** null: not counted yet. */
  quantity: string | null;
  state: PartState;
  state_label: string;
  place: string;
  note: string;
  counted_on: string | null;
  load: number | null;
  updated_at: string;
}

export interface JobPartsSummary {
  on_hand: number;
  used: number;
  not_counted: number;
  /** Parts on no request line yet. */
  unlinked: number;
  /** Jobs with a part on hand. */
  jobs: number;
}

export interface JobPartsParams {
  state?: string;
  unlinked?: string;
  job_no?: string;
  search?: string;
  ordering?: string;
  page?: number;
  page_size?: number;
}

export type JobPartsPage = Paginated<JobPart> & { summary: JobPartsSummary; can_manage: boolean };

/** One row of the filled count list, as read; the backend checks it. */
export interface CountRow {
  /** Row number in the sheet. */
  row: number;
  sheet: string;
  /** The Ref cell: a line number, or empty for a part written in by hand. */
  ref: string;
  job_no: string;
  kind: string;
  description: string;
  counted: string;
  place: string;
  note: string;
}

export type CountAction = PartState;

export interface CheckedCountRow {
  row: number;
  sheet: string;
  ref: number | null;
  job_no: string;
  job_title: string;
  kind: string;
  description: string;
  /** What the app expects on hand: received less handed out. */
  expected: string | null;
  /** The part's record now, when it has one. */
  before: { quantity: string | null; place: string; state: PartState } | null;
  quantity: string | null;
  place: string;
  note: string;
  /** What saving does; null when the row is wrong or left out. */
  action: CountAction | null;
  creates: boolean;
  errors: string[];
  warnings: string[];
  /** Why a row without an error is left out. */
  skipped: string;
}

export interface CountPreview {
  rows: CheckedCountRow[];
  ok: number;
  errors: number;
  warnings: number;
  skipped: number;
  on_hand: number;
  used: number;
  not_counted: number;
  new_parts: number;
}

export interface CountLoad {
  id: number;
  file_name: string;
  note: string;
  counted_on: string;
  created_at: string;
  created_by_name: string | null;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
  line_count: number | null;
}

export interface CountLoadLine {
  id: number;
  sheet: string;
  row: number;
  job_no: string;
  description: string;
  created_part: boolean;
  expected: string | null;
  quantity_before: string | null;
  place_before: string;
  quantity: string | null;
  state: PartState;
  state_label: string;
  place: string;
  note: string;
}

export const jobPartsKeys = {
  all: ['job-parts'] as const,
  loads: ['job-part-loads'] as const,
};

const PARTS = '/job-parts/parts/';
const LOADS = '/job-parts/loads/';

const clean = (params: JobPartsParams) =>
  Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== ''),
  );

export function fetchJobParts(params: JobPartsParams, signal?: AbortSignal) {
  return apiFetch<JobPartsPage>(PARTS, { params: clean(params), signal });
}

export function jobPartsQueryOptions(params: JobPartsParams) {
  return queryOptions({
    queryKey: [...jobPartsKeys.all, clean(params)],
    queryFn: ({ signal }) => fetchJobParts(params, signal),
    placeholderData: keepPreviousData,
  });
}

export function countLoadsQueryOptions(page: number, pageSize: number) {
  return queryOptions({
    queryKey: [...jobPartsKeys.loads, 'list', page, pageSize],
    queryFn: ({ signal }) =>
      apiFetch<Paginated<CountLoad> & { can_manage: boolean }>(LOADS, {
        params: { page, page_size: pageSize },
        signal,
      }),
    placeholderData: keepPreviousData,
  });
}

export function countLoadQueryOptions(id: number) {
  return queryOptions({
    queryKey: [...jobPartsKeys.loads, 'detail', id],
    queryFn: ({ signal }) =>
      apiFetch<CountLoad & { lines: CountLoadLine[] }>(`${LOADS}${id}/`, { signal }),
  });
}

/** Checks the rows and saves nothing. `countedOn`: to point out a part that already holds a newer count. */
export function previewCount(rows: CountRow[], countedOn: string, signal?: AbortSignal) {
  return apiFetch<CountPreview>(`${LOADS}preview/`, {
    method: 'POST',
    body: { rows, counted_on: countedOn },
    signal,
  });
}

export function saveCount(body: {
  rows: CountRow[];
  counted_on: string;
  file_name: string;
  note: string;
  skip_errors: boolean;
}) {
  return apiFetch<CountLoad & { saved: number; skipped: number }>(LOADS, { method: 'POST', body });
}

export function cancelCountLoad(id: number) {
  return apiFetch<CountLoad>(`${LOADS}${id}/cancel/`, { method: 'POST', body: {} });
}
