import type { SizeParts } from '@/api/types';
import { barMetres, formatQuantity, toNumber, type NumberInput } from './format';

// Plate / bar lines read pieces first: "3 adet × 0,05 m" over "toplam 0,15 m · 2,3 kg"
// (user, 2026-12-04). The backend sends the parts for a line's own quantity
// (size_parts); a column that shows only a share of the line (Satın Alınacak,
// Envanterden) works out the share's pieces here.

/** Just enough of a sized line to name one piece and count a share in pieces. */
export interface SizedLine {
  size_parts?: SizeParts | null;
  piece_width_mm?: NumberInput;
  piece_length_mm?: NumberInput;
  /** One piece in the card's unit; only when the line's quantity is its pieces. */
  piece_quantity?: NumberInput;
}

/** One piece: "1500×6000 mm" for a plate, "0,05 m" for a bar (bars read in metres); null without a size. */
export function pieceSizeLabel(
  line: Pick<SizedLine, 'piece_width_mm' | 'piece_length_mm'>,
): string | null {
  const length = toNumber(line.piece_length_mm);
  if (!length) return null;
  const width = toNumber(line.piece_width_mm);
  return width ? `${width}×${length} mm` : barMetres(length);
}

/** Pieces-first parts worked out on the page: "2 adet × 1500×6000 mm" / "toplam 1.413 kg". */
export function piecesParts(
  count: number,
  size: string,
  quantity: NumberInput,
  unit: string,
): SizeParts {
  const total = toNumber(quantity);
  return {
    pieces: `${count} adet × ${size}`,
    total: total === null ? '' : `toplam ${formatQuantity(total)}${unit ? ` ${unit}` : ''}`,
  };
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/**
 * The parts for `share` of a sized line: the line's own size_parts when the share is all
 * of it (`lineQuantity`), else the share counted in whole pieces of `piece_quantity`.
 * null when the backend sent no size_parts (the page shows what it showed before) or the
 * share isn't whole pieces.
 */
export function shareSizeParts(
  line: SizedLine,
  share: NumberInput,
  { lineQuantity, unit }: { lineQuantity?: NumberInput; unit: string },
): SizeParts | null {
  if (!line.size_parts) return null;
  const qty = toNumber(share);
  if (qty === null || qty <= 0) return null;
  const whole = toNumber(lineQuantity);
  if (whole !== null && same(qty, whole)) return line.size_parts;
  const one = toNumber(line.piece_quantity);
  const size = pieceSizeLabel(line);
  if (!one || one <= 0 || !size) return null;
  const count = qty / one;
  if (!same(count, Math.round(count)) || Math.round(count) < 1) return null;
  return piecesParts(Math.round(count), size, qty, unit);
}

/**
 * A cutting plan's bar line buys whole bars: its pieces read "3 boy × 6 m", not
 * "3 adet × 6 m" (planning lines with linear_session).
 */
export function wholeBarParts(parts: SizeParts | null): SizeParts | null {
  if (!parts) return parts;
  return { ...parts, pieces: parts.pieces.replace(/^(\d+) adet ×/, '$1 boy ×') };
}

/** The parts as one line, for Excel and CSV: "3 adet × 0,05 m (toplam 0,15 m · 2,3 kg)". */
export function sizePartsText(parts: SizeParts | null | undefined): string {
  if (!parts) return '';
  return parts.total ? `${parts.pieces} (${parts.total})` : parts.pieces;
}
