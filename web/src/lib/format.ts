// tr-TR display formatting, matching what the legacy pages do by hand
// (`toLocaleDateString('tr-TR')`, `toLocaleString('tr-TR', {...})`, ...).
// Every formatter returns '-' for null, undefined and ''.

export type DateInput = Date | string | number | null | undefined;
export type NumberInput = number | string | null | undefined;

const EMPTY = '-';
const LOCALE = 'tr-TR';

// Building an Intl formatter is the slow part of toLocaleString; tables call
// these for every cell, so keep one per option set.
const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

function numberFormat(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = JSON.stringify(options);
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(LOCALE, options);
    numberFormats.set(key, format);
  }
  return format;
}

function dateFormat(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify(options);
  let format = dateFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(LOCALE, options);
    dateFormats.set(key, format);
  }
  return format;
}

function isEmpty(value: unknown): value is null | undefined | '' {
  return value === null || value === undefined || value === '';
}

/** A Date for a Date, timestamp, ISO string or "YYYY-MM-DD"; null when unparseable. */
export function toDate(value: DateInput): Date | null {
  if (isEmpty(value)) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number') return new Date(value);
  // new Date('2026-10-30') is UTC midnight; a bare day from the API is a local day.
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  const date = ymd ? new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** A number for a number or an API decimal string ("1234.50"); null otherwise. */
export function toNumber(value: NumberInput): number | null {
  if (isEmpty(value)) return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function formatDateWith(value: DateInput, options: Intl.DateTimeFormatOptions): string {
  if (isEmpty(value)) return EMPTY;
  const date = toDate(value);
  // Legacy pages show the raw text when it is not a date; so do we.
  return date ? dateFormat(options).format(date) : String(value);
}

/** "30.10.2026" */
export function formatDate(value: DateInput, options: Intl.DateTimeFormatOptions = {}): string {
  return formatDateWith(value, options);
}

/** "30.10.2026 14:05" */
export function formatDateTime(value: DateInput, options: Intl.DateTimeFormatOptions = {}): string {
  return formatDateWith(value, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...options,
  });
}

/** "14:05" */
export function formatTime(value: DateInput, options: Intl.DateTimeFormatOptions = {}): string {
  return formatDateWith(value, { hour: '2-digit', minute: '2-digit', ...options });
}

function fractionOptions(
  decimals: number | Intl.NumberFormatOptions | undefined,
): Intl.NumberFormatOptions {
  if (decimals === undefined) return {};
  if (typeof decimals === 'number') {
    return { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
  }
  return decimals;
}

/**
 * "1.234,5". `decimals` fixes the fraction digits (2 -> "1.234,50"); pass
 * Intl options for anything else. Without it, like toLocaleString('tr-TR').
 */
export function formatNumber(
  value: NumberInput,
  decimals?: number | Intl.NumberFormatOptions,
): string {
  const n = toNumber(value);
  if (n === null) return isEmpty(value) ? EMPTY : String(value);
  return numberFormat(fractionOptions(decimals)).format(n);
}

/** "₺1.234,56", "€1.234,56" for currency 'EUR'. */
export function formatCurrency(
  value: NumberInput,
  currency = 'TRY',
  decimals: number | Intl.NumberFormatOptions = 2,
): string {
  const n = toNumber(value);
  if (n === null) return isEmpty(value) ? EMPTY : String(value);
  return numberFormat({ style: 'currency', currency, ...fractionOptions(decimals) }).format(n);
}

// --- material quantities -------------------------------------------------------------
// Material quantities (planning request, purchase request and order lines and their
// allocations, Mal Kabul and İmalata Çıkış lines, stock) keep 3 decimals on the backend:
// a bar line that needs one 45 mm piece is 0.045 m, which 2 decimals turned into 0.04.
// Prices, totals and rates are money and stay at 2.

/** The decimals a material quantity is stored with. */
export const QUANTITY_DECIMALS = 3;

/** A quantity rounded to its 3 stored decimals (0.045 * 3 → 0.135, not 0.13499999999999998). */
export function round3(n: number): number {
  // The (1 + EPSILON) nudge keeps a half that float maths left just under .5 (1.0005) rounding up.
  return Math.round(n * 1000 * (1 + Number.EPSILON)) / 1000;
}

/** A quantity as the API takes it: "0.045", "2.000". */
export function quantityString(n: number): string {
  return round3(n).toFixed(QUANTITY_DECIMALS);
}

const QUANTITY_FORMAT: Intl.NumberFormatOptions = {
  minimumFractionDigits: 0,
  maximumFractionDigits: QUANTITY_DECIMALS,
};

/** A material quantity with up to 3 decimals and no trailing zeros: "0,045", "2", "1.234,5". */
export function formatQuantity(value: NumberInput): string {
  return formatNumber(value, QUANTITY_FORMAT);
}

/** Takes percent units, like the legacy pages: 41.4 -> "41,4%". */
export function formatPercent(value: NumberInput, decimals = 1): string {
  const n = toNumber(value);
  if (n === null) return isEmpty(value) ? EMPTY : String(value);
  return `${numberFormat(fractionOptions(decimals)).format(n)}%`;
}

// --- bar lengths ----------------------------------------------------------------------
// Length materials (pipe, lama, profile, mil: cards whose category is 'boy') are
// read and typed in metres everywhere, never mm: "500 mm" next to quantities in
// metres gets read as 500 m of pipe (user, 2026-11-19). Lengths are still stored
// in mm (length_mm, piece_length_mm); plates keep mm.

/** A bar length (stored in mm) in metres: "6 m", "2,5 m", "0,75 m" (backend planning.sizes.bar_length). */
export function barMetres(lengthMm: NumberInput): string {
  const n = toNumber(lengthMm);
  if (n === null) return isEmpty(lengthMm) ? EMPTY : String(lengthMm);
  return `${String(Number((n / 1000).toFixed(3))).replace('.', ',')} m`;
}

/** A bar length in mm as the metres a bar length input shows (6000 → 6); '' when there is none. */
export function mmToMetres(lengthMm: NumberInput): number | '' {
  const n = toNumber(lengthMm);
  return n === null ? '' : Number((n / 1000).toFixed(3));
}

/**
 * What a bar length input holds (metres, "2,5" or 2.5) as whole mm for the API
 * (2500); '' when it is not a number.
 */
export function metresToMm(metres: NumberInput): number | '' {
  if (isEmpty(metres)) return '';
  const n = typeof metres === 'number' ? metres : Number(String(metres).replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 1000) : '';
}

/** No bar is longer than this (backend planning.sizes.MAX_BAR_MM). */
export const MAX_BAR_METRES = 20;
/**
 * A coil (kangal) is far longer than a bar: thin tube comes wound in coils of 50 or 100 m.
 * A coil card takes up to this (backend planning.sizes.MAX_COIL_MM).
 */
export const MAX_COIL_METRES = 200;
const COIL_HINT = 'Kangal ise stok kartının adında "KANGAL" yazmalı.';

/** The card is kept in coils, not in bars: its name says so (backend planning.sizes.is_coil). */
export const isCoilCard = (cardName: string | null | undefined) => /kangal/i.test(cardName ?? '');

/**
 * Why a bar length typed in metres can't be right, most often because it was typed in mm
 * (6000 made 4 bars of 6 km at Mal Kabul, MK-2026-0044); undefined when it can. Same text
 * as the backend's bar_length_problem. Works as a NumberInput's `error`.
 *
 * `cardName` is the name of the card the length is typed for: a coil card takes a coil's
 * length, any other card is told what a coil needs. Left out where no card is known (a
 * cutting plan's bar): the bar limit, as the backend does there.
 */
export function barMetresProblem(
  metres: NumberInput,
  cardName?: string | null,
): string | undefined {
  if (isEmpty(metres)) return undefined;
  const n = typeof metres === 'number' ? metres : Number(String(metres).replace(',', '.'));
  const limit = cardName != null && isCoilCard(cardName) ? MAX_COIL_METRES : MAX_BAR_METRES;
  if (!Number.isFinite(n) || n <= limit) return undefined;
  const text = (value: number) => String(Number(value.toFixed(5))).replace('.', ',');
  let problem = `Boy ${text(n)} m olamaz; en fazla ${limit} m girilebilir.`;
  if (n >= 100) problem += ` Boy metre girilir: ${text(n)} mm ise ${text(n / 1000)} yazın.`;
  // A real coil on a card that does not say so yet: what to do about it.
  if (cardName != null && limit === MAX_BAR_METRES && n <= MAX_COIL_METRES) {
    problem += ` ${COIL_HINT}`;
  }
  return problem;
}

/** Props for a Mantine NumberInput that takes a bar length in metres ("2,5"). */
export const BAR_METRES_INPUT = {
  decimalSeparator: ',',
  decimalScale: 3,
  min: 0,
  hideControls: true,
} as const;

/** Cuts text past `limit` characters, ending in "…" (the full text goes in a hover). */
export function clip(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit - 1).trimEnd()}…`;
}
