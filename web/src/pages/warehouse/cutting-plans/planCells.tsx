import type { PlanReadinessPiece } from '@/api/manufacturing/cuttingPlans';

// Texts for a cutting plan's bars on Kesim Planı Çıkışı (lengths, cuts, parts).

/** "1.250 mm". */
export function mmText(value: number | null | undefined) {
  return value != null ? `${value.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} mm` : '-';
}

/** "1,4 m": a length in metres, as the bars are ordered. */
export function mText(mm: number) {
  return `${(mm / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 3 })} m`;
}

/**
 * What the hand-out cuts from a lot's bars and what comes back: "Kesilecek 1,4 m ·
 * 4,195 m fire depoya döner". The plan holds a stock bar whole, so its length alone
 * (5,6 m) does not say how much the plan uses (user request, 2026-12-17).
 */
export function cutText(cutMm: number | undefined, remnantsMm: readonly number[] | undefined) {
  if (cutMm == null) return '';
  const remnants = remnantsMm ?? [];
  return `Kesilecek ${mText(cutMm)} · ${
    remnants.length ? `${remnants.map(mText).join(' + ')} fire depoya döner` : 'fire yok'
  }`;
}

/**
 * "14 × 180 mm": the parts a length's bars give, which is what planning asked
 * for; the bar length alone does not say it (user request, 2026-12-17). The part's
 * name follows when the bars carry more than one.
 */
export function piecesText(pieces: readonly PlanReadinessPiece[] | undefined) {
  const list = pieces ?? [];
  const named = new Set(list.map((p) => p.label)).size > 1;
  return list
    .map((p) => `${p.count} × ${mmText(p.length_mm)}${named && p.label ? ` (${p.label})` : ''}`)
    .join(', ');
}

/** "2 boy". */
export function barsText(n: number) {
  return `${n} boy`;
}
