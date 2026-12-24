import { queryOptions } from '@tanstack/react-query';
import { apiFetch } from '../client';

// Teslimat Farkları (backend /procurement/delivery-differences/): sheets are billed by
// the weighed kg and bars by the delivered metres, not by the calculated amount on the
// order. Mal Kabul takes the irsaliye's figure; more than 10% off waits for procurement.
// Quantities and amounts are decimal strings; amounts are net (without KDV).

export type DifferenceState = 'pending' | 'different' | 'all';

export interface DeliveryDifference {
  /** The Mal Kabul line. */
  id: number;
  receipt: number;
  receipt_no: string;
  irsaliye_no: string;
  received_at: string;
  purchase_order: number;
  order_status: string;
  order_status_label: string;
  supplier_name: string;
  pr_number: string;
  item_code: string;
  item_name: string;
  item_unit: string;
  /** What went into stock: the calculated kg / metres. */
  booked_quantity: string;
  /** What the warehouse read on the irsaliye; null when it was not entered. */
  irsaliye_quantity: string | null;
  /** What the supplier bills (while waiting: what the irsaliye would bill). */
  billed_quantity: string;
  difference_percent: string;
  unit_price: string;
  currency: string;
  ordered_amount: string;
  billed_amount: string;
  /** '' = received without an irsaliye amount: the booked quantity counts. */
  status: '' | 'auto' | 'pending' | 'confirmed';
  status_label: string;
  decided_by: string | null;
  decided_at: string | null;
  note: string;
}

export interface DeliveryDifferencePage {
  count: number;
  results: DeliveryDifference[];
  pending_count: number;
  refund_count: number;
  /** Procurement confirms; finance only corrects what is already confirmed. */
  can_confirm: boolean;
}

export interface DeliveryDifferencesParams {
  state: DifferenceState;
  search?: string;
  page?: number;
  page_size?: number;
}

/** An order that was paid for more than what came. */
export interface DeliveryRefund {
  purchase_order: number;
  supplier_name: string;
  pr_number: string;
  currency: string;
  ordered: string;
  billed: string;
  tax_rate: string;
  refund_due: string;
  /** With KDV. */
  refund_due_gross: string;
  refund_received: string;
  refund_received_at: string | null;
  refund_received_by: string | null;
  note: string;
}

const BASE = '/procurement/delivery-differences/';

export const deliveryDifferenceKeys = {
  all: ['deliveryDifferences'] as const,
  list: (params: DeliveryDifferencesParams) => ['deliveryDifferences', 'list', params] as const,
  refunds: ['deliveryDifferences', 'refunds'] as const,
};

export function deliveryDifferencesQueryOptions(params: DeliveryDifferencesParams) {
  return queryOptions({
    queryKey: deliveryDifferenceKeys.list(params),
    queryFn: ({ signal }) =>
      apiFetch<DeliveryDifferencePage>(BASE, { params: { ...params }, signal }),
  });
}

/** How many differences wait for procurement (the hub's queue). */
export function pendingDifferenceCountQueryOptions() {
  return queryOptions({
    ...deliveryDifferencesQueryOptions({ state: 'pending', page: 1, page_size: 1 }),
    select: (page: DeliveryDifferencePage) => page.pending_count,
  });
}

export function deliveryRefundsQueryOptions() {
  return queryOptions({
    queryKey: deliveryDifferenceKeys.refunds,
    queryFn: ({ signal }) => apiFetch<DeliveryRefund[]>(`${BASE}refunds/`, { signal }),
  });
}

/** Without a quantity the irsaliye's own figure is confirmed. */
export function setBilledQuantity(id: number, body: { quantity?: string; note?: string }) {
  return apiFetch<DeliveryDifference>(`${BASE}${id}/set-billed/`, { method: 'POST', body });
}

export function recordRefund(body: {
  purchase_order: number;
  amount?: string;
  note?: string;
  undo?: boolean;
}) {
  return apiFetch<DeliveryRefund>(`${BASE}refund/`, { method: 'POST', body });
}
