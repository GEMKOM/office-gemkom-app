import { queryOptions } from '@tanstack/react-query';
import { apiFetch } from '../client';
import { extractResults, toPaginated, type SizeParts } from '../types';

// Mal kabul (backend /warehouse/goods-receipts/): goods received against one
// purchase order, with the irsaliye. A PO line with a planning line books the
// receipt there; one without posts the stock by its job allocations. Job
// numbers for general work (1000, 5715) land in Hammadde. Cancelling undoes it.
// Plate / boy lines (piece-level stock) are received with their pieces: size,
// count, heat number, certificate; they become lots where the line lands.

/** A piece lot a receipt line brought. */
export interface ReceiptPiece {
  id: number;
  /** A plate sheet's own code (S26-00001); each sheet is a row of its own. Null for bars. */
  code?: string | null;
  width_mm: string | null;
  length_mm: string;
  /** How many arrived (the receipt movement). */
  quantity: number;
  /** What of them is still in that lot. */
  in_stock: number;
  unit_kg: string | null;
  heat_number: string;
  certificate_no: string;
}

export interface ReceiptPieceInput {
  width_mm?: string | null;
  length_mm: string;
  quantity: number;
  heat_number?: string;
  certificate_no?: string;
}

export interface GoodsReceiptLine {
  id: number;
  po_line: number;
  item_code: string;
  item_name: string;
  /** What the line is, in words (order line, else request / planning line): a
   * general card (730.06.005 …) only says what it is here. '' when none. */
  item_description?: string;
  item_unit: string;
  quantity: string | number;
  job_no: string | null;
  delivery: number | null;
  note: string;
  pieces: ReceiptPiece[];
  /** Weight of the pieces that arrived; null when none, or some weigh nothing. */
  pieces_kg: string | null;
  /** Sheets (kg) and bars (metres): the irsaliye's figure as the warehouse entered it. */
  irsaliye_quantity?: string | null;
  /** What the supplier bills; null while procurement has to confirm it, or none was entered. */
  billed_quantity?: string | null;
  billed_status?: '' | 'auto' | 'pending' | 'confirmed' | string;
}

export interface GoodsReceipt {
  id: number;
  number: string;
  purchase_order: number;
  supplier_name: string;
  pr_number: string;
  irsaliye_no: string;
  irsaliye_date: string | null;
  note: string;
  status: 'posted' | 'cancelled' | string;
  status_label: string;
  created_by_name: string | null;
  created_at: string;
  cancelled_by_name: string | null;
  cancelled_at: string | null;
  lines: GoodsReceiptLine[];
}

export interface ReceivableOrder {
  id: number;
  supplier_name: string;
  pr_number: string;
  pr_title: string;
  status: string;
  status_label: string;
  created_at: string;
  line_count: number;
}

/** One PO line as Mal kabul sees it. Quantities are decimal strings. */
export interface OrderLineState {
  po_line: number;
  item: number;
  item_code: string;
  item_name: string;
  /** What the line is, in words (order line, else request / planning line): a
   * general card (730.06.005 …) only says what it is here. '' when none. */
  item_description?: string;
  item_unit: string;
  ordered: string;
  received: string;
  outstanding: string;
  /** What this receipt may take (0 when it cannot be received; see `reason`). */
  receivable: string;
  planning_item: number | null;
  job_no: string | null;
  /** "İş Emri · 254-01", "Hammadde", or both for a split direct line. */
  destination: string;
  reason: string;
  /** Ordered above the planning line's need (rounded up): that part goes to Hammadde. */
  extra_to_hammadde?: string;
  /** Says so ("Planlama ihtiyacının üstündeki 2,4 metre Hammadde'ye girer."); '' otherwise. */
  note?: string;
  /** Plate / boy lines are received with their pieces; null for other cards. */
  piece_kind?: 'plate' | 'boy' | null;
  plate_thickness_mm?: string | null;
  kg_per_m?: string | null;
  /** What the card lacks for its pieces to weigh something ('' if nothing). */
  weight_missing?: string;
  /** Sized lines: what was ordered as one text ("1500×6000 mm × 2 adet · 1.413 kg"). */
  size_summary?: string;
  /** The same size, pieces first (two lines); null without a size, missing on older backends. */
  size_parts?: SizeParts | null;
  /** Sized lines: the pieces still to come, to start the pieces form from. */
  outstanding_pieces?: { width_mm: string | null; length_mm: string; count: number | null } | null;
  /** Plates ordered in whole sheets are received by sheet count only: one sheet's
   * kg ("1413.000"); null on other lines and older backends. */
  sheet_quantity?: string | null;
  /** The whole sheets still to come on such a line (null on other lines). */
  receivable_sheets?: number | null;
  /** Billed by what arrives: the irsaliye's kg (sheets) or metres (bars) are entered
   * too. Null on other lines, missing on older backends. */
  billed_unit?: 'kg' | 'metre' | null;
}

/** The kg of `count` sheets on a sheet-count line: the rest of the line when they
 * are all the sheets still to come (no rounding crumbs left), else count × one sheet. */
export function sheetsQuantity(
  line: Pick<OrderLineState, 'sheet_quantity' | 'receivable_sheets' | 'receivable'>,
  count: number,
): number {
  const receivable = Number(line.receivable) || 0;
  if (count > 0 && count === line.receivable_sheets) return receivable;
  const kg = Math.round(count * Number(line.sheet_quantity ?? 0) * 1000) / 1000;
  return kg > receivable && kg - receivable <= 0.01 * count ? receivable : kg;
}

export interface GoodsReceiptsParams {
  page?: number;
  page_size?: number;
  status?: string;
  search?: string;
}

export interface GoodsReceiptInput {
  purchase_order: number;
  irsaliye_no: string;
  irsaliye_date: string | null;
  note?: string;
  lines: {
    po_line: number;
    quantity: string;
    pieces?: ReceiptPieceInput[];
    /** What the irsaliye says, on lines with a `billed_unit`. */
    irsaliye_quantity?: string;
  }[];
}

/** Bekleyen Siparişler: a PO line still to arrive. Quantities are decimal strings. */
export interface PendingLine {
  po_line: number;
  purchase_order: number;
  supplier: number;
  supplier_name: string;
  pr_number: string;
  /** Order date (YYYY-MM-DD). */
  ordered_at: string;
  item: number;
  item_code: string;
  item_name: string;
  /** What the line is, in words (order line, else request / planning line): a
   * general card (730.06.005 …) only says what it is here. '' when none. */
  item_description?: string;
  item_unit: string;
  ordered: string;
  received: string;
  remaining: string;
  delivery_days: number | null;
  /** Order date + delivery days (YYYY-MM-DD), null without delivery days. */
  expected_date: string | null;
  overdue: boolean;
  job_no: string;
  destination: string;
  piece_kind: 'plate' | 'boy' | null;
  size_summary?: string;
  /** The same size, pieces first (two lines); null without a size, missing on older backends. */
  size_parts?: SizeParts | null;
  /** Satırı kapat: when, by whom and why the line was closed by hand (closed lists). */
  closed_at?: string | null;
  closed_by?: string | null;
  close_reason?: string;
}

export interface PendingSupplier {
  id: number;
  name: string;
  lines: number;
}

export interface PendingLinesPage {
  count: number;
  results: PendingLine[];
  overdue_count: number;
  suppliers: PendingSupplier[];
}

export interface PendingLinesParams {
  page?: number;
  page_size?: number;
  supplier?: number;
  search?: string;
  overdue?: 'true' | 'false';
  /** Orders placed on or after this day (YYYY-MM-DD). */
  ordered_since?: string;
  /** The lines closed by hand ("Satırı kapat") instead of the open ones. */
  closed?: 'true';
}

const BASE = '/warehouse/goods-receipts/';

export const receiptKeys = {
  all: ['goodsReceipts'] as const,
  list: (params: GoodsReceiptsParams) => ['goodsReceipts', 'list', params] as const,
  detail: (id: number) => ['goodsReceipts', 'detail', id] as const,
  orders: ['goodsReceipts', 'orders'] as const,
  orderLines: (po: number) => ['goodsReceipts', 'orderLines', po] as const,
  pending: (params: PendingLinesParams) => ['goodsReceipts', 'pending', params] as const,
};

export function pendingLinesQueryOptions(params: PendingLinesParams) {
  return queryOptions({
    queryKey: receiptKeys.pending(params),
    queryFn: ({ signal }) =>
      apiFetch<PendingLinesPage>(`${BASE}pending-lines/`, { params: { ...params }, signal }),
  });
}

export function goodsReceiptsQueryOptions(params: GoodsReceiptsParams) {
  return queryOptions({
    queryKey: receiptKeys.list(params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(BASE, { params: { ...params }, signal }).then((data) =>
        toPaginated<GoodsReceipt>(data),
      ),
  });
}

export function goodsReceiptQueryOptions(id: number) {
  return queryOptions({
    queryKey: receiptKeys.detail(id),
    queryFn: ({ signal }) => apiFetch<GoodsReceipt>(`${BASE}${id}/`, { signal }),
  });
}

export function orderLinesQueryOptions(purchaseOrder: number) {
  return queryOptions({
    queryKey: receiptKeys.orderLines(purchaseOrder),
    queryFn: ({ signal }) =>
      apiFetch<OrderLineState[]>(`${BASE}order-lines/`, {
        params: { purchase_order: purchaseOrder },
        signal,
      }),
  });
}

export function orderLabel(order: ReceivableOrder): string {
  return `#${order.id} · ${order.supplier_name} · ${order.pr_number} ${order.pr_title}`.trim();
}

/** SelectRemote search over the purchase orders to receive against. */
export async function searchReceivableOrders(term: string, signal?: AbortSignal) {
  const data = await apiFetch<unknown>(`${BASE}orders/`, {
    params: { search: term, page_size: 20 },
    signal,
  });
  return extractResults<ReceivableOrder>(data).map((order) => ({
    value: String(order.id),
    label: orderLabel(order),
  }));
}

export function createGoodsReceipt(data: GoodsReceiptInput) {
  return apiFetch<GoodsReceipt>(BASE, { method: 'POST', body: data });
}

export function cancelGoodsReceipt(id: number) {
  return apiFetch<GoodsReceipt>(`${BASE}${id}/cancel/`, { method: 'POST' });
}

/**
 * Satırı kapat: stop waiting for an order line (it came outside Mal Kabul, or
 * never will). Nothing is posted to stock; the reason is required.
 */
export function closeOrderLine(poLine: number, reason: string) {
  return apiFetch<unknown>(`${BASE}close-line/`, {
    method: 'POST',
    body: { po_line: poLine, reason },
  });
}

/** Undo Satırı kapat: the line is waited for again on Bekleyen Siparişler. */
export function reopenOrderLine(poLine: number) {
  return apiFetch<unknown>(`${BASE}reopen-line/`, { method: 'POST', body: { po_line: poLine } });
}
