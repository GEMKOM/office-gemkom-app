import { RFQ_EXCEL, type RfqExcelMetaKey } from './rfqExcel';

// Reads a Teklif İsteme Formu the supplier filled in and sent back (the Excel
// rfqExcel.ts writes): which RFQ and supplier it was made for, and each
// line's answer. Lines are found by the hidden key column, not by position.

export interface RfqAnswer {
  /** The line's key: the talep line id (or the request line id). */
  key: string;
  code: string;
  name: string;
  quantity: number | null;
  unit: string;
  /** Null when the supplier left it empty or wrote something that is not a number. */
  unitPrice: number | null;
  /** What was in the price cell when it is not a number ('' when empty). */
  priceText: string;
  /** 'TRY' | 'USD' | 'EUR' | 'GBP', or '' when empty; anything else as written. */
  currency: string;
  deliveryDays: number | null;
  daysText: string;
  note: string;
}

export interface RfqQuote {
  number: string;
  /** 'dd.mm.yyyy', or the text written. */
  validUntil: string;
  paymentTerms: string;
  note: string;
}

export interface ParsedRfq {
  rfqNumber: string;
  /** The Talep Oluştur supplier the RFQ was addressed to ('' when it was not). */
  supplierKey: string;
  supplierName: string;
  lang: string;
  answers: RfqAnswer[];
  quote: RfqQuote;
}

export type RfqParseResult = { ok: true; rfq: ParsedRfq } | { ok: false; error: string };

type XlsxModule = typeof import('xlsx');
type Sheet = import('xlsx').WorkSheet;

const CURRENCY_ALIASES: Record<string, string> = {
  TL: 'TRY',
  YTL: 'TRY',
  '₺': 'TRY',
  '€': 'EUR',
  EURO: 'EUR',
  $: 'USD',
  '£': 'GBP',
};

export function normalizeCurrency(value: unknown): string {
  const text = String(value ?? '')
    .trim()
    .toUpperCase();
  return CURRENCY_ALIASES[text] ?? text;
}

/**
 * A number as a supplier types it: 1250.5, "1.250,50", "1,250.50", "₺ 1.250",
 * "12 gün". Null when there is none.
 */
export function parseSupplierNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let text = String(value ?? '')
    .replace(/[^\d.,-]/g, '')
    .trim();
  if (!text || !/\d/.test(text)) return null;
  const comma = text.lastIndexOf(',');
  const dot = text.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    // The later separator is the decimal one.
    text = comma > dot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (comma >= 0) {
    // "1,5" is a decimal; "1,250" (three digits after a single comma) a thousand.
    text = /^-?\d{1,3}(,\d{3})+$/.test(text) ? text.replace(/,/g, '') : text.replace(',', '.');
  } else if (dot >= 0 && /^-?\d{1,3}(\.\d{3})+$/.test(text) && text.split('.').length > 2) {
    text = text.replace(/\./g, '');
  }
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function text(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return dateText(value);
  return String(value).trim();
}

function dateText(date: Date): string {
  const d = String(date.getUTCDate()).padStart(2, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${d}.${m}.${date.getUTCFullYear()}`;
}

function cellValue(XLSX: XlsxModule, sheet: Sheet | undefined, address: string): unknown {
  if (!sheet || !address) return undefined;
  const cell = sheet[address] as import('xlsx').CellObject | undefined;
  if (!cell) return undefined;
  if (cell.t === 'd' && cell.v instanceof Date) return cell.v;
  if (cell.t === 'n' && cell.z && /d|y/i.test(String(cell.z)) && typeof cell.v === 'number') {
    const parsed = XLSX.SSF.parse_date_code(cell.v);
    if (parsed) return new Date(Date.UTC(parsed.y, parsed.m - 1, parsed.d));
  }
  return cell.v;
}

/** The filled form's answers; refuses a file that is not a GEMKOM RFQ. */
export async function parseRfqWorkbook(data: ArrayBuffer): Promise<RfqParseResult> {
  const XLSX = await import('xlsx');
  let book: import('xlsx').WorkBook;
  try {
    book = XLSX.read(new Uint8Array(data), { type: 'array', cellNF: true });
  } catch {
    return { ok: false, error: 'Dosya okunamadı. Excel (.xlsx) dosyası olduğundan emin olun.' };
  }
  const metaSheet = book.Sheets[RFQ_EXCEL.metaSheet];
  const sheet = book.Sheets[RFQ_EXCEL.sheet];
  if (!metaSheet || !sheet) {
    return {
      ok: false,
      error:
        'Bu dosya GEMKOM Teklif İsteme Formu değil. Teklif İste ekranından indirilen Excel dosyasını, firmanın doldurduğu haliyle yükleyin.',
    };
  }
  const meta = new Map<string, unknown>();
  for (const row of XLSX.utils.sheet_to_json<unknown[]>(metaSheet, { header: 1 })) {
    if (row[0] !== undefined) meta.set(String(row[0]), row[1]);
  }
  const metaText = (key: RfqExcelMetaKey) => text(meta.get(key));
  if (metaText('format') !== RFQ_EXCEL.format) {
    return { ok: false, error: 'Bu dosya GEMKOM Teklif İsteme Formu değil.' };
  }
  if (Number(meta.get('version')) > RFQ_EXCEL.version) {
    return {
      ok: false,
      error:
        'Bu form uygulamanın daha yeni bir sürümüyle oluşturulmuş. Sayfayı yenileyip tekrar deneyin.',
    };
  }

  const col = (letter: string) => XLSX.utils.decode_col(letter);
  const C = RFQ_EXCEL.columns;
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    blankrows: true,
    defval: '',
  });
  const headerIndex = rows.findIndex((r) => text(r[col(C.key)]) === RFQ_EXCEL.keyHeader);
  if (headerIndex < 0) {
    return {
      ok: false,
      error: 'Formun kalem tablosu bulunamadı: dosyada satır veya sütun silinmiş olabilir.',
    };
  }
  const answers: RfqAnswer[] = [];
  for (const row of rows.slice(headerIndex + 1)) {
    const key = text(row[col(C.key)]);
    if (!key) break;
    const priceCell = row[col(C.unitPrice)];
    const daysCell = row[col(C.deliveryDays)];
    const unitPrice = parseSupplierNumber(priceCell);
    const deliveryDays = parseSupplierNumber(daysCell);
    answers.push({
      key,
      code: text(row[col(C.code)]),
      name: text(row[col(C.name)]),
      quantity: parseSupplierNumber(row[col(C.quantity)]),
      unit: text(row[col(C.unit)]),
      unitPrice,
      priceText: unitPrice === null ? text(priceCell) : '',
      currency: normalizeCurrency(row[col(C.currency)]),
      deliveryDays: deliveryDays === null ? null : Math.round(deliveryDays),
      daysText: deliveryDays === null ? text(daysCell) : '',
      note: text(row[col(C.supplierNote)]),
    });
  }
  const quoteCell = (key: RfqExcelMetaKey) => text(cellValue(XLSX, sheet, metaText(key)));
  return {
    ok: true,
    rfq: {
      rfqNumber: metaText('number'),
      supplierKey: metaText('supplierKey'),
      supplierName: metaText('supplier'),
      lang: metaText('lang'),
      answers,
      quote: {
        number: quoteCell('quoteNumberCell'),
        validUntil: quoteCell('quoteValidUntilCell'),
        paymentTerms: quoteCell('paymentTermsCell'),
        note: quoteCell('generalNoteCell'),
      },
    },
  };
}
