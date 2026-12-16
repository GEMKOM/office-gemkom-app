import { queryOptions } from '@tanstack/react-query';
import { apiFetch } from '../client';
import { extractResults, toPaginated } from '../types';

// Bakım Deposu (backend /maintenance-stock/): the maintenance department's own
// small stock (bolts, cables, bearings...), kept apart from the main
// warehouse. Items are its own list; quantities move only by slips: Giriş,
// Verildi (to a subcontractor, a manufacturing team or own use), İade and
// Sayım. Quantities may go below zero; a write says which items did.

export type SlipKind = 'in' | 'out' | 'return' | 'count';
export type DestinationType = 'subcontractor' | 'team' | 'own_use';

export const KIND_LABELS: Record<SlipKind, string> = {
  in: 'Giriş',
  out: 'Verildi',
  return: 'İade',
  count: 'Sayım',
};

export const DESTINATION_LABELS: Record<DestinationType, string> = {
  subcontractor: 'Taşeron',
  team: 'İmalat ekibi',
  own_use: 'Bakım (kendi kullanımı)',
};

export const KIND_OPTIONS = (Object.keys(KIND_LABELS) as SlipKind[]).map((value) => ({
  value,
  label: KIND_LABELS[value],
}));

export const DESTINATION_OPTIONS = (Object.keys(DESTINATION_LABELS) as DestinationType[]).map(
  (value) => ({ value, label: DESTINATION_LABELS[value] }),
);

export interface MaintenanceItem {
  id: number;
  name: string;
  group: string;
  unit: string;
  place: string;
  min_quantity: string | null;
  quantity: string;
  is_low: boolean;
  stock_item: number | null;
  stock_item_code: string | null;
  stock_item_name: string | null;
  note: string;
  is_active: boolean;
  last_counted_at: string | null;
  created_by_username: string | null;
  created_at: string;
  updated_at: string;
}

export interface MaintenanceItemInput {
  name?: string;
  /** A main stock card, for reference only (null unlinks). */
  stock_item?: number | null;
  group?: string;
  unit?: string;
  place?: string;
  min_quantity?: string | null;
  note?: string;
  is_active?: boolean;
  /** Create only: what is on the shelf now (recorded as a Sayım). */
  initial_quantity?: string | null;
}

export interface SlipHeader {
  kind: SlipKind;
  kind_label: string;
  status: 'posted' | 'cancelled';
  status_label: string;
  destination_type: DestinationType | '';
  destination_type_label: string;
  destination_name: string;
  subcontractor: number | null;
  team: number | null;
  machine: number | null;
  machine_name: string | null;
  job_no: string;
  supplier: string;
  note: string;
  created_by_username: string | null;
  created_by_name: string | null;
  created_at: string;
  cancelled_by_username: string | null;
  cancelled_at: string | null;
}

export interface SlipLine {
  id: number;
  item: number;
  item_name: string;
  item_unit: string;
  item_group: string;
  quantity: string;
  change: string;
  balance_after: string;
}

export interface MaintenanceSlip extends SlipHeader {
  id: number;
  lines: SlipLine[];
}

/** A slip line with its slip's header: one Hareketler row. */
export interface MovementRow extends SlipHeader, SlipLine {
  slip: number;
}

export interface NegativeItem {
  id: number;
  name: string;
  quantity: string;
  unit: string;
}

export interface SlipInput {
  kind: SlipKind;
  lines: { item: number; quantity: string }[];
  destination_type?: DestinationType | '';
  subcontractor?: number | null;
  team?: number | null;
  machine?: number | null;
  job_no?: string;
  supplier?: string;
  note?: string;
}

/** A main stock card from the Bakım Deposu stock-code search. */
export interface StockCardHit {
  id: number;
  code: string;
  name: string;
  /** In maintenance's spelling (m, lt, adet…). */
  unit: string;
  category_code: string | null;
  category_name: string | null;
  /** The family's name, as the item's group starts. */
  group: string;
  is_active: boolean;
  /** The maintenance item already linked to this card (one item per card). */
  maintenance_item: { id: number; name: string } | null;
}

export interface Destinations {
  subcontractors: { id: number; name: string; short_name: string }[];
  teams: { id: number; name: string }[];
  machines: { id: number; name: string; code: string | null }[];
}

export interface ItemsParams {
  page?: number;
  page_size?: number;
  search?: string;
  group?: string;
  low?: 'true';
  negative?: 'true';
  is_active?: 'true' | 'false' | 'all';
  ordering?: string;
}

export interface MovementsParams {
  page?: number;
  page_size?: number;
  search?: string;
  kind?: string;
  status?: string;
  destination_type?: string;
  subcontractor?: number;
  team?: number;
  item?: number;
  date_from?: string;
  date_to?: string;
}

const BASE = '/maintenance-stock';

export const maintenanceStockKeys = {
  all: ['maintenance-stock'] as const,
  items: (params: ItemsParams) => ['maintenance-stock', 'items', params] as const,
  itemOptions: ['maintenance-stock', 'item-options'] as const,
  groups: ['maintenance-stock', 'groups'] as const,
  movements: (params: MovementsParams) => ['maintenance-stock', 'movements', params] as const,
  destinations: ['maintenance-stock', 'destinations'] as const,
};

export function itemsQueryOptions(params: ItemsParams) {
  return queryOptions({
    queryKey: maintenanceStockKeys.items(params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(`${BASE}/items/`, { params: { ...params }, signal }).then((data) =>
        toPaginated<MaintenanceItem>(data),
      ),
  });
}

/** Every active item, for the pickers on Giriş / Ver / İade / Sayım. */
export function itemOptionsQueryOptions() {
  return queryOptions({
    queryKey: maintenanceStockKeys.itemOptions,
    queryFn: ({ signal }) =>
      apiFetch<unknown>(`${BASE}/items/`, { params: { page_size: 1000 }, signal }).then((data) =>
        extractResults<MaintenanceItem>(data),
      ),
    staleTime: 30_000,
  });
}

export function groupsQueryOptions() {
  return queryOptions({
    queryKey: maintenanceStockKeys.groups,
    // A plain list of names; anything else (an error page, a stub) reads as none.
    queryFn: ({ signal }) =>
      apiFetch<unknown>(`${BASE}/items/groups/`, { signal }).then((data) =>
        Array.isArray(data) ? data.filter((g): g is string => typeof g === 'string') : [],
      ),
    staleTime: 60_000,
  });
}

export function movementsQueryOptions(params: MovementsParams) {
  return queryOptions({
    queryKey: maintenanceStockKeys.movements(params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(`${BASE}/lines/`, { params: { ...params }, signal }).then((data) =>
        toPaginated<MovementRow>(data),
      ),
  });
}

export function destinationsQueryOptions() {
  return queryOptions({
    queryKey: maintenanceStockKeys.destinations,
    queryFn: ({ signal }) => apiFetch<Destinations>(`${BASE}/destinations/`, { signal }),
    staleTime: 5 * 60_000,
  });
}

/**
 * Main stock cards for linking an item (reference only). The search forgives
 * Turkish letters, case, spacing ("m10x40" finds "M10 X 40") and word order,
 * and also matches the code family's name.
 */
export function searchStockCards(term: string, signal?: AbortSignal) {
  return apiFetch<unknown>(`${BASE}/stock-cards/`, { params: { search: term }, signal }).then(
    (data) => (Array.isArray(data) ? (data as StockCardHit[]) : []),
  );
}

/** "0018 0010 0040 — CİVATA M10x40 • adet", plus who already uses it. */
export function stockCardLabel(card: StockCardHit, ownItemId?: number): string {
  const linked =
    card.maintenance_item && card.maintenance_item.id !== ownItemId
      ? ` (zaten: ${card.maintenance_item.name})`
      : '';
  return `${card.code} — ${card.name} • ${card.unit}${card.is_active ? '' : ' (Pasif)'}${linked}`;
}

export function createItem(data: MaintenanceItemInput) {
  return apiFetch<MaintenanceItem>(`${BASE}/items/`, { method: 'POST', body: data });
}

export function updateItem(id: number, data: MaintenanceItemInput) {
  return apiFetch<MaintenanceItem>(`${BASE}/items/${id}/`, { method: 'PATCH', body: data });
}

export function deleteItem(id: number) {
  return apiFetch<void>(`${BASE}/items/${id}/`, { method: 'DELETE' });
}

export function createSlip(data: SlipInput) {
  return apiFetch<MaintenanceSlip & { went_negative: NegativeItem[] }>(`${BASE}/slips/`, {
    method: 'POST',
    body: data,
  });
}

export function cancelSlip(id: number) {
  return apiFetch<MaintenanceSlip & { went_negative: NegativeItem[] }>(
    `${BASE}/slips/${id}/cancel/`,
    { method: 'POST', body: {} },
  );
}

/** '12', '12,5', '-3': quantities without trailing zeros, Turkish decimals. */
export function formatQty(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '–';
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(n)) return String(value);
  return n.toLocaleString('tr-TR', { maximumFractionDigits: 3 });
}

/** "Taşeron A", "Kaynak 1", "Bakım · Torna S1". */
export function destinationText(row: SlipHeader): string {
  if (!row.destination_type) return row.kind === 'in' ? row.supplier || '' : '';
  if (row.destination_type === 'own_use') {
    return row.machine_name ? `Bakım · ${row.machine_name}` : 'Bakım';
  }
  return row.destination_name;
}

/** "M10 cıvata (-4 adet)" list for the went-below-zero warning. */
export function negativeText(items: NegativeItem[]): string {
  return items.map((i) => `${i.name} (${formatQty(i.quantity)} ${i.unit})`).join(', ');
}
