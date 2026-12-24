import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { apiFetch, cleanParams, type QueryParams } from '../client';
import { extractResults, toPaginated, type Paginated, type SizeParts } from '../types';
import type { Supplier } from './suppliers';

// Port of apis/purchaseOrders.js and the DBS-payment / evaluation calls of
// apis/procurement.js, as finance/purchase-orders (Finans İşlemleri) uses them.

/** Decimals arrive as strings. */
type Decimal = string | number | null | undefined;

export interface PaymentSchedule {
  id: number;
  purchase_order?: number;
  sequence?: number;
  label?: string;
  basis?: string;
  offset_days?: number;
  percentage?: Decimal;
  amount?: Decimal;
  currency?: string;
  due_date?: string | null;
  is_paid?: boolean;
  paid_at?: string | null;
  paid_by?: number | null;
  paid_with_tax?: boolean;
  base_tax?: Decimal;
  effective_tax_due?: Decimal;
  /** "Teslimat farkı": what was delivered above what had already been paid. */
  is_delivery_difference?: boolean;
}

export interface PurchaseOrderAllocation {
  id?: number;
  job_no?: string;
  quantity?: Decimal;
  amount?: Decimal;
}

export interface PurchaseOrderLine {
  id: number;
  item_code?: string;
  item_name?: string;
  item_unit?: string | null;
  item_description?: string;
  quantity?: Decimal;
  /** Plate / bar lines: the size as one text ("1500×6000 mm × 2 adet · 1.413 kg"); '' otherwise. */
  size_summary?: string | null;
  /** The same size, pieces first (two lines); null without a size, missing on older backends. */
  size_parts?: SizeParts | null;
  unit_price?: Decimal;
  total_price?: Decimal;
  /** Sheets / bars: billed minus ordered kg or metres (the irsaliye); total_price counts it. */
  billed_difference?: Decimal;
  /** quantity × unit price, before the delivery difference. */
  ordered_total?: Decimal;
  delivery_days?: number | null;
  notes?: string | null;
  allocations?: PurchaseOrderAllocation[];
}

export interface PurchaseOrder {
  id: number;
  pr?: number | null;
  purchase_request_number?: string | null;
  purchase_request_title?: string | null;
  /** The jobs the order's lines are allocated to, sorted. */
  job_nos?: string[];
  supplier?: number;
  supplier_name?: string | null;
  currency?: string;
  total_amount?: Decimal;
  tax_rate?: Decimal;
  total_tax_amount?: Decimal;
  status?: string;
  status_label?: string | null;
  priority?: string;
  created_at?: string;
  line_count?: number;
  payment_schedules?: PaymentSchedule[];
  tax_outstanding?: Decimal;
  next_unpaid_due?: string | null;
  /** What the deliveries changed: ordered total = total_amount − delivery_difference (net). */
  delivery_difference?: Decimal;
  /** Paid for more than what came: still to get back from the supplier (net). */
  refund_due?: Decimal;
  refund_received?: Decimal;
  refund_received_at?: string | null;
  refund_note?: string | null;
  /** Detail only. */
  lines?: PurchaseOrderLine[];
}

/**
 * The backend's PurchaseOrderFilter. `q` matches every word against the order
 * no (#123 / PO-123 = only that order), supplier, PR number and title, planning
 * request (GS) number, item code / name and job no. `supplier`, `job_no`,
 * `status` and `currency` take comma-separated lists; a job also matches its
 * sub-jobs. Ordering: id, created_at, total_amount, supplier__name, currency.
 */
export type PurchaseOrdersParams = {
  q?: string;
  status?: string;
  supplier?: string;
  job_no?: string;
  item?: string;
  /** YYYY-MM-DD, inclusive. */
  created_after?: string;
  created_before?: string;
  currency?: string;
  amount_min?: string;
  amount_max?: string;
  ordering?: string;
  page?: number;
  page_size?: number;
};

/** A supplier that has orders, for the list's Tedarikçi filter. */
export interface PurchaseOrderSupplier {
  id: number;
  name: string;
  count: number;
}

export interface DbsPayment {
  id: number;
  supplier?: number;
  amount?: Decimal;
  currency?: string;
  note?: string | null;
  paid_at?: string | null;
  created_at?: string | null;
  paid_by_username?: string | null;
}

export const purchaseOrderKeys = {
  all: ['purchaseOrders'] as const,
  list: (params: PurchaseOrdersParams) =>
    ['purchaseOrders', 'list', cleanParams(params as QueryParams)] as const,
  detail: (id: number | string) => ['purchaseOrders', 'detail', String(id)] as const,
  suppliers: ['purchaseOrders', 'suppliers'] as const,
  dbsSuppliers: ['dbsSuppliers'] as const,
  dbsPayments: (supplierId: number) => ['dbsPayments', supplierId] as const,
};

const BASE = '/procurement/purchase-orders/';

// ---- purchase orders ---------------------------------------------------------------

export function getPurchaseOrders(
  params: PurchaseOrdersParams = {},
  signal?: AbortSignal,
): Promise<Paginated<PurchaseOrder>> {
  return apiFetch<unknown>(BASE, { params: params as QueryParams, signal }).then((data) =>
    toPaginated<PurchaseOrder>(data),
  );
}

export function purchaseOrdersQueryOptions(params: PurchaseOrdersParams) {
  return queryOptions({
    queryKey: purchaseOrderKeys.list(params),
    queryFn: ({ signal }) => getPurchaseOrders(params, signal),
    placeholderData: keepPreviousData,
  });
}

/** GET /procurement/purchase-orders/suppliers/: the suppliers that have orders, by name. */
export function purchaseOrderSuppliersQueryOptions() {
  return queryOptions({
    queryKey: purchaseOrderKeys.suppliers,
    queryFn: ({ signal }) =>
      apiFetch<PurchaseOrderSupplier[]>(`${BASE}suppliers/`, { signal }).then((rows) =>
        Array.isArray(rows) ? rows : [],
      ),
    staleTime: 5 * 60_000,
  });
}

export function getPurchaseOrder(
  id: number | string,
  signal?: AbortSignal,
): Promise<PurchaseOrder> {
  return apiFetch<PurchaseOrder>(`${BASE}${id}/`, { signal });
}

export function purchaseOrderQueryOptions(id: number | string) {
  return queryOptions({
    queryKey: purchaseOrderKeys.detail(id),
    queryFn: ({ signal }) => getPurchaseOrder(id, signal),
  });
}

/** Admin only on the backend; it also cancels the order's purchase request. */
export function deletePurchaseOrder(id: number): Promise<void> {
  return apiFetch<void>(`${BASE}${id}/`, { method: 'DELETE' });
}

export function markSchedulePaid(
  orderId: number,
  scheduleId: number,
  paidWithTax: boolean,
): Promise<PurchaseOrder> {
  return apiFetch<PurchaseOrder>(`${BASE}${orderId}/mark_schedule_paid/`, {
    method: 'POST',
    body: { schedule_id: scheduleId, paid_with_tax: paidWithTax },
  });
}

/** GET /procurement/supplier-evaluations/?purchase_order=: the order's evaluation, if any. */
export async function listOrderEvaluations(orderId: number): Promise<unknown[]> {
  return extractResults<unknown>(
    await apiFetch<unknown>('/procurement/supplier-evaluations/', {
      params: { purchase_order: orderId },
    }),
  );
}

// ---- DBS (direct debit) suppliers ----------------------------------------------------

/** Legacy getSuppliers({ has_dbs: true }), which always asked for 1000 rows. */
export function dbsSuppliersQueryOptions() {
  return queryOptions({
    queryKey: purchaseOrderKeys.dbsSuppliers,
    queryFn: async ({ signal }) =>
      extractResults<Supplier>(
        await apiFetch<unknown>('/procurement/suppliers/', {
          params: { has_dbs: true, page_size: 1000 },
          signal,
        }),
      ),
  });
}

export function dbsPaymentsQueryOptions(supplierId: number) {
  return queryOptions({
    queryKey: purchaseOrderKeys.dbsPayments(supplierId),
    queryFn: async ({ signal }) =>
      extractResults<DbsPayment>(
        await apiFetch<unknown>('/procurement/dbs-payments/', {
          params: { supplier: supplierId },
          signal,
        }),
      ),
    staleTime: 0,
  });
}

export function createDbsPayment(payload: {
  supplier: number;
  amount: string;
  note?: string;
}): Promise<DbsPayment> {
  return apiFetch<DbsPayment>('/procurement/dbs-payments/', { method: 'POST', body: payload });
}

/** Cancels a payment; the backend gives the amount back to the supplier's used credit. */
export function deleteDbsPayment(paymentId: number): Promise<void> {
  return apiFetch<void>(`/procurement/dbs-payments/${paymentId}/`, { method: 'DELETE' });
}
