import type { ParsedRfq, RfqAnswer, RfqQuote } from '../shared/rfq/rfqImport';
import type { PrItem, PrOffer, PrState, PrSupplier } from './model';

// Teklif Yükle: a supplier's filled Teklif İsteme Formu (Excel) into Teklif
// Gir. The plan says, line by line, what the file will change before anything
// does; applying it writes only the lines the supplier priced.

export const QUOTE_CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP'] as const;

export type QuoteLineStatus =
  /** Priced: becomes the supplier's offer for the line. */
  | 'fill'
  /** Priced, over an offer already entered. */
  | 'overwrite'
  /** Left empty by the supplier: the line keeps what it has. */
  | 'not-quoted'
  /** A price that is not a number: skipped. */
  | 'invalid'
  /** The file's line is no longer in the talep: skipped. */
  | 'unknown';

export interface QuoteLinePlan {
  answer: RfqAnswer;
  /** The talep line it fills; null when it is not in the talep. */
  item: PrItem | null;
  /** Matched by item code because the key was not found. */
  byCode: boolean;
  status: QuoteLineStatus;
  existing: PrOffer | null;
  /** The supplier's line quantity differs from the talep's (it changed after the RFQ went out). */
  quantityChanged: boolean;
  /** Priced without a lead time. */
  missingDays: boolean;
}

export interface DroppedOffer {
  item: PrItem;
  existing: PrOffer;
}

export interface QuoteImportPlan {
  supplier: PrSupplier;
  lines: QuoteLinePlan[];
  /** Talep lines the file does not have (added after the RFQ went out). */
  missing: PrItem[];
  /**
   * Offers already on the supplier that the file does not price, when the
   * import also switches that supplier's currency. They cannot stay: Teklif
   * Gir is one currency per supplier, so a leftover TRY amount would be
   * submitted as EUR (or the other way) at the same number.
   */
  dropped: DroppedOffer[];
  /** The priced lines' currencies, empty ones left out. */
  currencies: string[];
  /** One currency for every priced line, or null when they differ or a currency is unknown. */
  currency: string | null;
  /** Why it cannot be applied as it is; empty when it can. */
  blockers: string[];
  /** Lines that will be written. */
  fillCount: number;
}

/** The supplier the file was made for: by its key, then by name. */
export function supplierForRfq(
  rfq: ParsedRfq,
  suppliers: readonly PrSupplier[],
): PrSupplier | null {
  const byKey = rfq.supplierKey ? suppliers.find((s) => s.id === rfq.supplierKey) : undefined;
  if (byKey) return byKey;
  const name = rfq.supplierName.trim().toLocaleLowerCase('tr');
  if (!name) return null;
  return suppliers.find((s) => s.name.trim().toLocaleLowerCase('tr') === name) ?? null;
}

export function planQuoteImport(
  rfq: ParsedRfq,
  state: Pick<PrState, 'items' | 'offers'>,
  supplier: PrSupplier,
): QuoteImportPlan {
  const byId = new Map(state.items.map((i) => [i.id, i]));
  // A code stands in for a lost key only when it names one talep line and one file line.
  const codeCount = (codes: string[]) =>
    codes.reduce((m, c) => m.set(c, (m.get(c) ?? 0) + 1), new Map<string, number>());
  const talepCodes = codeCount(state.items.map((i) => i.code.trim()).filter(Boolean));
  const fileCodes = codeCount(rfq.answers.map((a) => a.code.trim()).filter(Boolean));
  const offers = state.offers[supplier.id] ?? {};
  const used = new Set<string>();

  const lines = rfq.answers.map((answer): QuoteLinePlan => {
    let item = byId.get(answer.key) ?? null;
    let byCode = false;
    const code = answer.code.trim();
    if (!item && code && talepCodes.get(code) === 1 && fileCodes.get(code) === 1) {
      item = state.items.find((i) => i.code.trim() === code) ?? null;
      byCode = !!item;
    }
    if (item && used.has(item.id)) item = null;
    if (item) used.add(item.id);
    const existingOffer = item ? offers[item.id] : undefined;
    const existing = existingOffer && existingOffer.unitPrice > 0 ? existingOffer : null;
    let status: QuoteLineStatus;
    if (!item) status = 'unknown';
    else if (answer.unitPrice === null) status = answer.priceText ? 'invalid' : 'not-quoted';
    else if (answer.unitPrice < 0) status = 'invalid';
    else if (answer.unitPrice === 0) status = 'not-quoted';
    else status = existing ? 'overwrite' : 'fill';
    const priced = status === 'fill' || status === 'overwrite';
    return {
      answer,
      item,
      byCode,
      status,
      existing,
      quantityChanged:
        !!item && answer.quantity !== null && Math.abs(answer.quantity - item.quantity) > 1e-9,
      missingDays: priced && !(answer.deliveryDays && answer.deliveryDays > 0),
    };
  });

  const priced = lines.filter((l) => l.status === 'fill' || l.status === 'overwrite');
  const currencies = [...new Set(priced.map((l) => l.answer.currency).filter(Boolean))];
  const unknown = currencies.filter((c) => !(QUOTE_CURRENCIES as readonly string[]).includes(c));
  const blockers: string[] = [];
  if (!priced.length) blockers.push('Dosyada fiyat girilmiş, talepte bulunan bir kalem yok.');
  if (unknown.length) {
    blockers.push(`Tanınmayan para birimi: ${unknown.join(', ')}. TRY, USD, EUR ya da GBP olmalı.`);
  }
  if (currencies.length > 1) {
    blockers.push(
      `Kalemler farklı para birimlerinde (${currencies.join(', ')}). Teklif Gir tedarikçi başına tek para birimi tutar: dosyayı tek para birimine çevirin ya da fiyatları elle girin.`,
    );
  }
  const currency =
    currencies.length === 1 && !unknown.length
      ? currencies[0]!
      : currencies.length === 0
        ? supplier.default_currency || 'TRY'
        : null;
  const pricedIds = new Set(priced.map((l) => l.item!.id));
  const switching = !!currency && currency !== (supplier.default_currency || 'TRY');
  const dropped: DroppedOffer[] = switching
    ? state.items
        .filter((i) => !pricedIds.has(i.id))
        .flatMap((item) => {
          const existingOffer = offers[item.id];
          const existing = existingOffer && existingOffer.unitPrice > 0 ? existingOffer : null;
          return existing ? [{ item, existing }] : [];
        })
    : [];
  return {
    supplier,
    lines,
    missing: state.items.filter((i) => !used.has(i.id)),
    dropped,
    currencies,
    currency,
    blockers,
    fillCount: priced.length,
  };
}

/** "Teklif No: Q-118 · Geçerlilik: 15.01.2027 · Ödeme: 60 gün" (empty parts left out). */
export function quoteSummary(quote: RfqQuote): string {
  return [
    quote.number && `Teklif No: ${quote.number}`,
    quote.validUntil && `Geçerlilik: ${quote.validUntil}`,
    quote.paymentTerms && `Ödeme: ${quote.paymentTerms}`,
    quote.note,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The talep with the file's prices as the supplier's offers. Lines the
 * supplier did not price keep what they had unless the import switches
 * currency, in which case those leftover amounts are dropped (they would
 * otherwise be submitted in the new currency at the old number). The
 * supplier takes the file's currency. With `withQuote`, the quotation
 * details follow each line's note.
 */
export function applyQuoteImport(
  state: PrState,
  plan: QuoteImportPlan,
  { withQuote = true, quote }: { withQuote?: boolean; quote?: RfqQuote } = {},
): PrState {
  if (plan.blockers.length) return state;
  const summary = withQuote && quote ? quoteSummary(quote) : '';
  const offers: Record<string, PrOffer> = { ...(state.offers[plan.supplier.id] ?? {}) };
  for (const line of plan.lines) {
    if (!line.item || (line.status !== 'fill' && line.status !== 'overwrite')) continue;
    const unitPrice = line.answer.unitPrice!;
    offers[line.item.id] = {
      unitPrice,
      totalPrice: unitPrice * line.item.quantity,
      deliveryDays:
        line.answer.deliveryDays && line.answer.deliveryDays > 0 ? line.answer.deliveryDays : 0,
      notes: [line.answer.note, summary].filter(Boolean).join(' — '),
    };
  }
  const droppedIds = new Set(plan.dropped.map((d) => d.item.id));
  for (const id of droppedIds) delete offers[id];
  const currency = plan.currency ?? plan.supplier.default_currency;
  const recommendations = Object.fromEntries(
    Object.entries(state.recommendations).map(([itemId, supplierId]) => [
      itemId,
      supplierId === plan.supplier.id && droppedIds.has(itemId) ? null : supplierId,
    ]),
  );
  return {
    ...state,
    suppliers: state.suppliers.map((s) =>
      s.id === plan.supplier.id && currency && s.default_currency !== currency
        ? { ...s, default_currency: currency }
        : s,
    ),
    offers: { ...state.offers, [plan.supplier.id]: offers },
    recommendations,
  };
}
