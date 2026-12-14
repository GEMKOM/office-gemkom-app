import type { ProcurementPlanningItem } from '@/api/procurement/purchaseRequests';
import { round3 } from '@/lib/format';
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
 * The whole pieces left on a sized plate / bar line (the backend refuses part of one).
 * A stored quantity may be a little under its pieces (one 0.045 m piece saved as 0.04 at
 * 2 decimals), so like the backend's planning.sizes.pieces_for the nearest count is taken
 * when it is within 0.01 per piece; otherwise the pieces that fit.
 */
export function maxPieces(item: ProcurementPlanningItem, one: number): number {
  const qty = maxQty(item);
  const nearest = Math.round(qty / one);
  if (nearest > 0 && Math.abs(nearest * one - qty) <= 0.01 * nearest + 1e-9) return nearest;
  return Math.floor(qty / one + 1e-6);
}

/** n pieces as a quantity, never more than is left (all of a stored 0.04 for one 0.045 m piece). */
export const piecesQty = (item: ProcurementPlanningItem, one: number, n: number) =>
  Math.min(round3(n * one), maxQty(item));

/** What a line goes on the talep with: all that is left, in whole pieces on a sized line. */
export const startQty = (item: ProcurementPlanningItem) => {
  const one = onePiece(item);
  return one ? piecesQty(item, one, maxPieces(item, one)) : maxQty(item);
};

/** Toplam İhtiyaç pieces first, when it is whole pieces of the line. */
export const toBuyParts = (item: ProcurementPlanningItem) =>
  shareSizeParts(item, item.quantity_to_purchase, {
    lineQuantity: item.quantity,
    unit: item.item_unit || 'adet',
  });

/** Kalan Miktar pieces first: the whole pieces left ("2 adet × 0,05 m"). */
export function remainingParts(item: ProcurementPlanningItem) {
  const one = onePiece(item);
  const size = pieceSizeLabel(item);
  if (!item.size_parts || !one || !size) return null;
  const most = maxPieces(item, one);
  return most > 0 ? piecesParts(most, size, maxQty(item), item.item_unit || 'adet') : null;
}

/** Days the line has waited for procurement: since release, else since the request. */
export function daysWaiting(row: ProcurementPlanningItem, now: Date = new Date()): number | null {
  const since = row.ready_at || row.request_created_at;
  return since ? Math.max(daysBetween(since, now), 0) : null;
}
