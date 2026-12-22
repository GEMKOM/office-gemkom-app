import type { ProcurementPlanningItem } from '@/api/procurement/purchaseRequests';
import { formatQuantity, round3 } from '@/lib/format';
import { pieceSizeLabel, piecesParts, shareSizeParts } from '@/lib/sizeParts';
import { daysBetween } from '../../../shared/dueDates';
import { onePiece } from '../model';

// What a planning line offers procurement: how much is left to put on a
// request, in whole pieces for sized plate / bar lines.

const num = (v: unknown) => Number(v) || 0;

/** What is left to put on a request. */
export const maxQty = (item: ProcurementPlanningItem) =>
  num(item.quantity_remaining_for_purchase) || num(item.quantity_to_purchase) || 0;

/**
 * The whole pieces to buy for what is left on a sized plate / bar line, rounded UP so they
 * cover it: 24 m in 5 m bars is 5 bars (25 m). Rounding down ordered 4 and left the job 4 m
 * short (GS-10432 / PR-2026-1456). Same as the backend's planning.sizes.quantity_to_request:
 * a difference within 0.01 per piece is rounding (one 0.045 m piece saved as 0.04 at 2
 * decimals), not another piece.
 */
export function piecesToBuy(item: ProcurementPlanningItem, one: number): number {
  const qty = maxQty(item);
  const nearest = Math.round(qty / one);
  if (nearest > 0 && Math.abs(nearest * one - qty) <= 0.01 * nearest + 1e-9) return nearest;
  return Math.max(0, Math.ceil(qty / one - 1e-6));
}

/** Those pieces as a quantity: what is left itself when it is them within rounding (a stored 0.04). */
function piecesQty(item: ProcurementPlanningItem, one: number): number {
  const n = piecesToBuy(item, one);
  const qty = maxQty(item);
  return Math.abs(n * one - qty) <= 0.01 * n + 1e-9 ? qty : round3(n * one);
}

/** What a line goes on the talep with: all that is left, in whole pieces on a sized line. */
export const startQty = (item: ProcurementPlanningItem) => {
  const one = onePiece(item);
  return one ? piecesQty(item, one) : maxQty(item);
};

/** Toplam İhtiyaç pieces first, when it is whole pieces of the line. */
export const toBuyParts = (item: ProcurementPlanningItem) =>
  shareSizeParts(item, item.quantity_to_purchase, {
    lineQuantity: item.quantity,
    unit: item.item_unit || 'adet',
  });

/** Kalan Miktar pieces first: the whole pieces to buy for it ("2 adet × 0,05 m"). */
export function remainingParts(item: ProcurementPlanningItem) {
  const one = onePiece(item);
  const size = pieceSizeLabel(item);
  if (!item.size_parts || !one || !size) return null;
  const count = piecesToBuy(item, one);
  return count > 0 ? piecesParts(count, size, startQty(item), item.item_unit || 'adet') : null;
}

/** "ihtiyaç 24 metre" when whole pieces come to more than what is left; '' when they don't. */
export function overNeedText(item: ProcurementPlanningItem): string {
  const left = maxQty(item);
  return startQty(item) > left + 1e-9
    ? `ihtiyaç ${formatQuantity(left)} ${item.item_unit || 'adet'}`
    : '';
}

/** Days the line has waited for procurement: since release, else since the request. */
export function daysWaiting(row: ProcurementPlanningItem, now: Date = new Date()): number | null {
  const since = row.ready_at || row.request_created_at;
  return since ? Math.max(daysBetween(since, now), 0) : null;
}
