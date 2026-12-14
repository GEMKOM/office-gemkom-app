import type { PurchaseRequestDetail } from '@/api/procurement/purchaseRequests';
import { sizePartsText } from '@/lib/sizeParts';
import { isoDate } from '@/lib/workdays';
import { pieceShareText, type PrItem, type PrState } from '../../create/model';
import { RFQ_COMPANY, RFQ_TEXT, type RfqLang } from './rfqTemplate';

// A supplier RFQ (Teklif İsteme Formu) made from a talep or a purchase
// request. Everything the buyer edits in the dialog lives here, apart from
// the request: unticking a line or changing its quantity changes only what
// goes out to the supplier.

export interface RfqLine {
  key: string;
  selected: boolean;
  code: string;
  name: string;
  /** Size and technical specifications, as the supplier reads them. */
  specs: string;
  quantity: number;
  unit: string;
  /** 'YYYY-MM-DD' or ''. */
  neededDate: string;
  note: string;
}

export interface RfqParty {
  name: string;
  contact: string;
  phone: string;
  email: string;
}

/** A supplier the dialog offers to address the RFQ to. */
export interface RfqSupplierOption extends RfqParty {
  key: string;
  /** The supplier's backend id, to read its contact and payment terms. */
  supplierId?: number | string | null;
  paymentTermsId?: number | string | null;
}

/** What a page hands the dialog. */
export interface RfqSource {
  requestNumber?: string | null;
  draftId?: number | null;
  /** 'YYYY-MM-DD' or ''. */
  neededDate: string;
  lines: RfqLine[];
  suppliers: RfqSupplierOption[];
}

export interface RfqDoc {
  lang: RfqLang;
  number: string;
  /** 'YYYY-MM-DD'. */
  date: string;
  responseDue: string;
  neededDate: string;
  requestNumber: string;
  buyer: { name: string; email: string; phone: string };
  supplier: RfqParty;
  notes: string;
  terms: string;
  /** Only the lines that go out. */
  lines: RfqLine[];
}

function joinSpecs(...parts: (string | null | undefined)[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const text = (part ?? '').trim();
    if (text && !seen.has(text)) {
      seen.add(text);
      out.push(text);
    }
  }
  return out.join(' · ');
}

/** The talep being prepared in Talep Oluştur. Job numbers stay in-house. */
export function rfqLinesFromTalep(items: readonly PrItem[], neededDate: string): RfqLine[] {
  return items.map((item) => ({
    key: item.id,
    selected: true,
    code: item.code,
    name: item.name,
    specs: joinSpecs(pieceShareText(item), item.specifications || item.specs),
    quantity: item.quantity,
    unit: item.unit,
    neededDate,
    note: '',
  }));
}

/** A created purchase request (Talep Kayıt). */
export function rfqLinesFromRequest(request: PurchaseRequestDetail, neededDate = ''): RfqLine[] {
  return (request.request_items ?? []).map((ri) => {
    const qty = parseFloat(String(ri.quantity));
    return {
      key: String(ri.id),
      selected: true,
      code: ri.item?.code ?? '',
      name: ri.item?.name ?? '',
      specs: joinSpecs(ri.size_summary || sizePartsText(ri.size_parts), ri.specifications),
      quantity: Number.isFinite(qty) ? qty : 0,
      unit: ri.item?.unit ?? '',
      neededDate,
      note: '',
    };
  });
}

/** Talep Oluştur: its lines, needed date and suppliers (with the payment terms chosen there). */
export function rfqSourceFromTalep(state: PrState): RfqSource {
  return {
    draftId: state.savedDraft?.id ?? null,
    neededDate: state.needed_date || '',
    lines: rfqLinesFromTalep(state.items, state.needed_date || ''),
    suppliers: state.suppliers.map((s) => ({
      key: s.id,
      name: s.name,
      contact: s.contact_person || '',
      phone: s.phone || '',
      email: s.email || '',
      paymentTermsId: s.default_payment_terms || null,
    })),
  };
}

/** Talep Kayıt: a created request; its offering suppliers are read from their cards. */
export function rfqSourceFromRequest(request: PurchaseRequestDetail): RfqSource {
  const neededDate = (request.needed_date ?? '').slice(0, 10);
  const seen = new Set<string>();
  const suppliers: RfqSupplierOption[] = [];
  for (const offer of request.offers ?? []) {
    const key = String(offer.supplier.id);
    if (seen.has(key)) continue;
    seen.add(key);
    suppliers.push({
      key,
      supplierId: offer.supplier.id,
      name: offer.supplier.name,
      contact: '',
      phone: '',
      email: '',
    });
  }
  return {
    requestNumber: request.request_number || null,
    neededDate,
    lines: rfqLinesFromRequest(request, neededDate),
    suppliers,
  };
}

function yymmdd(date: Date): string {
  return isoDate(date).slice(2).replace(/-/g, '');
}

/** TI-<talep no>-YYMMDD; a draft is TI-T<draft id>-…; an unsaved talep TI-YYMMDD-HHMM. */
export function rfqNumber(
  source: Pick<RfqSource, 'requestNumber' | 'draftId'>,
  now: Date = new Date(),
): string {
  if (source.requestNumber) return `TI-${source.requestNumber}-${yymmdd(now)}`;
  if (source.draftId) return `TI-T${source.draftId}-${yymmdd(now)}`;
  const hhmm = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  return `TI-${yymmdd(now)}-${hhmm}`;
}

/** 'YYYY-MM-DD' → '17.12.2026'; anything else as it is. */
export function rfqDate(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : value;
}

export function formatRfqQuantity(value: number, lang: RfqLang): string {
  return new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'tr-TR', {
    maximumFractionDigits: 3,
  }).format(value);
}

/** Why the RFQ cannot go out yet; empty when it can. */
export function rfqProblems(lines: readonly RfqLine[]): string[] {
  const selected = lines.filter((l) => l.selected);
  if (!selected.length) return ['Teklif istenecek en az bir kalem seçin.'];
  const problems: string[] = [];
  for (const line of selected) {
    if (!line.name.trim()) problems.push(`${line.code || 'Kalem'}: malzeme adı boş.`);
    if (!(line.quantity > 0))
      problems.push(`${line.code || line.name}: miktar sıfırdan büyük olmalı.`);
  }
  return problems;
}

export function rfqTermsList(terms: string): string[] {
  return terms
    .split('\n')
    .map((t) => t.trim())
    .filter(Boolean);
}

export function rfqFileName(doc: Pick<RfqDoc, 'number' | 'supplier'>): string {
  const base = doc.supplier.name.trim() ? `${doc.number} ${doc.supplier.name.trim()}` : doc.number;
  return base
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

type Cell = string | number;

export interface RfqSheet {
  rows: Cell[][];
  /** Row index of the item table header. */
  tableHeaderRow: number;
  columns: number;
}

/** The form as sheet rows: company block, RFQ details, supplier, items, notes, terms. */
export function rfqSheet(doc: RfqDoc): RfqSheet {
  const t = RFQ_TEXT[doc.lang];
  const upper = (text: string) => text.toLocaleUpperCase(doc.lang === 'en' ? 'en' : 'tr');
  const rows: Cell[][] = [
    [RFQ_COMPANY.legalName],
    [RFQ_COMPANY.addressLines.join(' ')],
    [`${RFQ_COMPANY.web} · ${RFQ_COMPANY.email}`],
    [],
    [upper(t.title)],
    [t.intro],
    [],
    [t.number, doc.number],
    [t.date, rfqDate(doc.date)],
    [t.responseDue, rfqDate(doc.responseDue)],
    [t.neededDate, rfqDate(doc.neededDate)],
  ];
  if (doc.requestNumber) rows.push([t.requestNumber, doc.requestNumber]);
  rows.push(
    [t.buyer, doc.buyer.name],
    [t.email, doc.buyer.email],
    [t.phone, doc.buyer.phone],
    [],
    [t.supplier, doc.supplier.name],
    [t.contact, doc.supplier.contact],
    [t.phone, doc.supplier.phone],
    [t.email, doc.supplier.email],
    [],
  );
  const header = [
    t.no,
    t.code,
    t.name,
    t.specs,
    t.quantity,
    t.unit,
    t.lineNeeded,
    t.note,
    t.unitPrice,
    t.currency,
    t.deliveryDays,
    t.supplierNote,
  ];
  // The empty columns are marked over their header: the community build of
  // SheetJS cannot colour them.
  rows.push(['', '', '', '', '', '', '', '', t.supplierFills]);
  const tableHeaderRow = rows.length;
  rows.push(header);
  doc.lines.forEach((line, i) => {
    rows.push([
      i + 1,
      line.code,
      line.name,
      line.specs,
      line.quantity,
      line.unit,
      rfqDate(line.neededDate),
      line.note,
      '',
      '',
      '',
      '',
    ]);
  });
  rows.push([]);
  if (doc.notes.trim()) rows.push([upper(t.notesSection)], [doc.notes.trim()], []);
  const terms = rfqTermsList(doc.terms);
  if (terms.length) {
    rows.push([upper(t.termsSection)]);
    terms.forEach((term, i) => rows.push([`${i + 1}. ${term}`]));
    rows.push([]);
  }
  rows.push([t.stamp]);
  return { rows, tableHeaderRow, columns: header.length };
}

const COLUMN_WIDTHS = [6, 16, 34, 40, 10, 8, 14, 24, 14, 12, 16, 28];

export async function exportRfqExcel(doc: RfqDoc): Promise<void> {
  const sheet = rfqSheet(doc);
  // SheetJS stays out of the page bundle until the first export.
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet(sheet.rows);
  ws['!cols'] = COLUMN_WIDTHS.map((wch) => ({ wch }));
  const last = sheet.columns - 1;
  const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];
  sheet.rows.forEach((row, r) => {
    const single = row.length === 1;
    const pair = row.length === 2 && r < sheet.tableHeaderRow - 1;
    if (single) merges.push({ s: { r, c: 0 }, e: { r, c: last } });
    else if (pair) merges.push({ s: { r, c: 1 }, e: { r, c: 4 } });
  });
  // "To be filled in by the supplier" spans the four empty columns.
  merges.push({
    s: { r: sheet.tableHeaderRow - 1, c: 8 },
    e: { r: sheet.tableHeaderRow - 1, c: last },
  });
  ws['!merges'] = merges;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, doc.lang === 'en' ? 'RFQ' : 'Teklif İsteme');
  XLSX.writeFile(wb, `${rfqFileName(doc)}.xlsx`);
}
