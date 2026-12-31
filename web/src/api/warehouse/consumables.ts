import { queryOptions } from '@tanstack/react-query';
import { apiFetch } from '../client';
import { toPaginated } from '../types';

// Sarf Çıkışı (backend /warehouse/consumable-slips/): consumables handed straight
// to a team or a subcontractor out of Hammadde, with no request and no job.
// Posted when saved. A hand-out over the stock answers 409 with the shortages
// until it is sent again with allow_negative (transferShortages reads them).
// İade brings part of a line back; cancelling puts back everything still out.

export interface ConsumableLine {
  id: number;
  item: number;
  item_code: string;
  item_name: string;
  item_unit: string;
  quantity: string;
  returned_quantity: string;
}

export interface ConsumableSlip {
  id: number;
  number: string;
  team: number | null;
  subcontractor: number | null;
  destination_type: 'team' | 'subcontractor';
  destination_name: string;
  note: string;
  went_negative: boolean;
  status: 'posted' | 'cancelled' | string;
  status_label: string;
  created_by_name: string | null;
  created_at: string;
  cancelled_by_name: string | null;
  cancelled_at: string | null;
  lines: ConsumableLine[];
}

export interface ConsumablesParams {
  page?: number;
  page_size?: number;
  status?: string;
  team?: string;
  subcontractor?: string;
  search?: string;
  /** YYYY-MM-DD, days in Turkey. */
  date_from?: string;
  date_to?: string;
}

export interface ConsumableInput {
  team: number | null;
  subcontractor: number | null;
  note: string;
  /** One per opened form: the same form saved twice is one hand-out. */
  request_key: string;
  allow_negative?: boolean;
  lines: { item: number; quantity: string }[];
}

export interface ConsumableReturnInput {
  lines: { line: number; quantity: string }[];
  /** What the form showed as already returned, per line id. */
  seen: Record<string, string>;
}

/** Who can take sarf: names only (the subcontractors endpoint is closed to the warehouse). */
export interface ConsumableDestinations {
  teams: { id: number; name: string; is_active: boolean }[];
  subcontractors: { id: number; name: string; is_active: boolean }[];
}

const BASE = '/warehouse/consumable-slips/';

export const consumableKeys = {
  all: ['consumableSlips'] as const,
  list: (params: ConsumablesParams) => ['consumableSlips', 'list', params] as const,
  detail: (id: number) => ['consumableSlips', 'detail', id] as const,
};

export function consumablesQueryOptions(params: ConsumablesParams) {
  return queryOptions({
    queryKey: consumableKeys.list(params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(BASE, { params: { ...params }, signal }).then((data) =>
        toPaginated<ConsumableSlip>(data),
      ),
  });
}

export function consumableDestinationsQueryOptions() {
  return queryOptions({
    queryKey: ['consumableSlips', 'destinations'] as const,
    queryFn: ({ signal }) => apiFetch<ConsumableDestinations>(`${BASE}destinations/`, { signal }),
  });
}

export function consumableQueryOptions(id: number) {
  return queryOptions({
    queryKey: consumableKeys.detail(id),
    queryFn: ({ signal }) => apiFetch<ConsumableSlip>(`${BASE}${id}/`, { signal }),
  });
}

export function handOutConsumables(data: ConsumableInput) {
  return apiFetch<ConsumableSlip>(BASE, { method: 'POST', body: data });
}

export function cancelConsumables(id: number) {
  return apiFetch<ConsumableSlip>(`${BASE}${id}/cancel/`, { method: 'POST' });
}

export function returnConsumables(id: number, data: ConsumableReturnInput) {
  return apiFetch<ConsumableSlip>(`${BASE}${id}/return/`, { method: 'POST', body: data });
}
