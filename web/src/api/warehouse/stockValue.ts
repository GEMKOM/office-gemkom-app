import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { apiFetch } from '../client';
import type { Paginated } from '../types';

// Stok Değer Raporu (backend /warehouse/stock-value/) and Stok Maliyetleri
// (/warehouse/stock-costs/): what stock was there on a day, what it was worth,
// and the unit costs accounting loads from Excel. Money comes as strings.

export type StockKind = 'card' | 'plate' | 'boy';
export type CostBasis = 'accounting' | 'purchase' | 'offer' | 'none';
export type ValueProblem = 'no_cost' | 'no_weight' | 'no_rate' | 'negative';

export const KIND_LABELS: Record<StockKind, string> = {
  card: 'Stok kartı',
  plate: 'Sac',
  boy: 'Boy',
};

export const PLACE_LABELS: Record<string, string> = {
  HAMMADDE: 'Hammadde',
  IS_EMRI: 'İş Emri',
  MAMUL: 'Mamul',
  FASON: 'Fasonda',
};

export const BASIS_LABELS: Record<CostBasis, string> = {
  accounting: 'Muhasebe',
  purchase: 'Son sipariş',
  offer: 'Teklif (tahmin)',
  none: 'Maliyet yok',
};

export const BASIS_HELP: Record<CostBasis, string> = {
  accounting: 'Stok Maliyetleri sayfasından yüklenen maliyet',
  purchase: 'Muhasebe maliyeti yok; son siparişin fiyatı kullanıldı',
  offer: 'Sipariş de yok; tedarikçi teklifi kullanıldı, tahmindir',
  none: 'Fiyat bulunamadı; toplama girmez',
};

export const PROBLEM_LABELS: Record<ValueProblem, string> = {
  no_cost: 'Maliyet yok',
  no_weight: 'Ağırlık bilinmiyor',
  no_rate: 'Kur yok',
  negative: 'Eksi stok',
};

const UNIT_LABELS: Record<string, string> = { set: 'takım', m2: 'm²' };
export const unitLabel = (unit: string) => UNIT_LABELS[unit] ?? unit;

export interface UnitCost {
  basis: CostBasis;
  unit: string;
  amount: string;
  currency: string;
  /** The day the price is from. */
  date: string;
  try: string | null;
  eur: string | null;
  source: string;
  detail: string;
}

export interface StockValueRow {
  key: string;
  item: number;
  code: string;
  name: string;
  kind: StockKind;
  place: string;
  card_unit: string;
  /** What `quantity` is in: the card's unit, kg for sheets, metre for bars. */
  unit: string;
  /** Units accounting may give the cost in, the usual one first. */
  cost_units: string[];
  quantity: string;
  pieces: number | null;
  kg: string | null;
  unvalued_quantity: string;
  basis: CostBasis;
  cost: UnitCost | null;
  /** The price looks given for another unit. */
  doubtful: boolean;
  problems: ValueProblem[];
  value_try: string | null;
  value_eur: string | null;
}

export interface ValueSlot {
  cards: number;
  value_try: string;
  value_eur: string;
  unvalued_cards: number;
  pieces: number;
  kg: string;
}

export interface StockValueReport {
  date: string;
  first_date: string | null;
  summary: {
    total: ValueSlot;
    groups: (ValueSlot & { kind: StockKind; place: string })[];
    bases: (ValueSlot & { basis: CostBasis })[];
    doubtful_cards: number;
    negative_cards: number;
  };
  /** Totals of the rows the filters leave. */
  filtered: ValueSlot;
  can_manage: boolean;
  count: number;
  results: StockValueRow[];
}

export interface StockValueParams {
  date?: string;
  kind?: string;
  place?: string;
  basis?: string;
  problem?: string;
  search?: string;
  ordering?: string;
  page?: number;
  page_size?: number | 'all';
}

export const stockValueKeys = {
  all: ['stock-value'] as const,
  uploads: ['stock-costs'] as const,
};

const clean = (params: StockValueParams) =>
  Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== ''),
  );

export function fetchStockValue(params: StockValueParams, signal?: AbortSignal) {
  return apiFetch<StockValueReport>('/warehouse/stock-value/', { params: clean(params), signal });
}

export function stockValueQueryOptions(params: StockValueParams) {
  return queryOptions({
    queryKey: [...stockValueKeys.all, clean(params)],
    queryFn: ({ signal }) => fetchStockValue(params, signal),
    placeholderData: keepPreviousData,
  });
}

// ---- costs -------------------------------------------------------------------

/** One filled row of accounting's Excel, as read; the backend checks it. */
export interface CostRow {
  /** Row number in the sheet. */
  row: number;
  sheet: string;
  code: string;
  unit_cost: string;
  currency: string;
  unit: string;
  cost_date?: string;
  source: string;
  note: string;
}

export interface CheckedRow {
  row: number;
  sheet: string;
  code: string;
  name: string;
  kind: StockKind | null;
  cost: UnitCost | null;
  /** What the reports use for the card now. */
  current: UnitCost | null;
  errors: string[];
  warnings: string[];
}

export interface CostPreview {
  rows: CheckedRow[];
  ok: number;
  errors: number;
  warnings: number;
}

export interface CostUpload {
  id: number;
  file_name: string;
  note: string;
  created_at: string;
  created_by_name: string | null;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
  cost_count: number;
}

export interface UploadedCost {
  code: string;
  name: string;
  unit_cost: string;
  currency: string;
  unit: string;
  cost_date: string;
  source: string;
  note: string;
}

const COSTS = '/warehouse/stock-costs/';

export function costUploadsQueryOptions(page: number, pageSize: number) {
  return queryOptions({
    queryKey: [...stockValueKeys.uploads, 'list', page, pageSize],
    queryFn: ({ signal }) =>
      apiFetch<Paginated<CostUpload> & { can_manage: boolean }>(COSTS, {
        params: { page, page_size: pageSize },
        signal,
      }),
    placeholderData: keepPreviousData,
  });
}

export function costUploadQueryOptions(id: number) {
  return queryOptions({
    queryKey: [...stockValueKeys.uploads, 'detail', id],
    queryFn: ({ signal }) =>
      apiFetch<CostUpload & { costs: UploadedCost[] }>(`${COSTS}${id}/`, { signal }),
  });
}

export function previewCosts(rows: CostRow[], defaultDate: string, signal?: AbortSignal) {
  return apiFetch<CostPreview>(`${COSTS}preview/`, {
    method: 'POST',
    body: { rows, default_date: defaultDate },
    signal,
  });
}

export function saveCosts(body: {
  rows: CostRow[];
  default_date: string;
  file_name: string;
  note: string;
  skip_errors: boolean;
}) {
  return apiFetch<CostUpload & { saved: number; skipped: number }>(COSTS, { method: 'POST', body });
}

export function cancelCostUpload(id: number) {
  return apiFetch<CostUpload>(`${COSTS}${id}/cancel/`, { method: 'POST', body: {} });
}
