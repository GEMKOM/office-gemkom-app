import type { Borders, Cell, Fill, Workbook } from 'exceljs';
import logoUrl from '@/ui/PaperForm/gemkom-logo.png';
import { rfqFileName, rfqTermsList, type RfqDoc } from './rfq';
import { RFQ_COMPANY, RFQ_TEXT } from './rfqTemplate';

// The Teklif İsteme Formu as an Excel file the supplier fills in and sends
// back. It is styled for people and laid out for the importer that will read
// the supplier's answers back into Teklif Gir:
//
// - the form is always the sheet named RFQ_EXCEL.sheet;
// - the item table's header is always on RFQ_EXCEL.headerRow, its lines
//   follow it, one per row, with no merged cells;
// - hidden column A carries each line's key (the talep line id, or the
//   request line id) and says RFQ_EXCEL.keyHeader on the header row, so a
//   reader finds the lines by key, not by position;
// - the supplier's answers are in the columns RFQ_EXCEL.columns names;
// - the very hidden sheet RFQ_EXCEL.metaSheet holds the RFQ number, the
//   supplier key, the language and the cells of the supplier's quotation
//   details, as key / value rows.

export const RFQ_EXCEL = {
  format: 'gemkom-rfq',
  version: 1,
  sheet: 'RFQ',
  metaSheet: 'gemkom',
  headerRow: 12,
  keyHeader: 'KEY',
  /** Column letters on RFQ_EXCEL.sheet. */
  columns: {
    key: 'A',
    no: 'B',
    code: 'C',
    name: 'D',
    specs: 'E',
    quantity: 'F',
    unit: 'G',
    neededDate: 'H',
    note: 'I',
    unitPrice: 'J',
    currency: 'K',
    deliveryDays: 'L',
    supplierNote: 'M',
    total: 'N',
  },
  currencies: ['TRY', 'USD', 'EUR', 'GBP'],
} as const;

/** The meta sheet's keys, one per row: column A the key, column B its value. */
export type RfqExcelMetaKey =
  | 'format'
  | 'version'
  | 'number'
  | 'supplierKey'
  | 'supplier'
  | 'lang'
  | 'headerRow'
  | 'lineCount'
  | 'quoteNumberCell'
  | 'quoteValidUntilCell'
  | 'paymentTermsCell'
  | 'generalNoteCell';

const COLS = RFQ_EXCEL.columns;
const COLUMN_WIDTHS: Record<keyof typeof COLS, number> = {
  key: 4,
  no: 9,
  code: 22,
  name: 34,
  specs: 34,
  quantity: 10,
  unit: 9,
  neededDate: 13,
  note: 22,
  unitPrice: 15,
  currency: 12,
  deliveryDays: 13,
  supplierNote: 30,
  total: 16,
};

// GEMKOM red for our parts; yellow, the usual "fill this in" colour, for the supplier's.
const RED = 'FF8B0000';
const RED_TINT = 'FFFBEAEA';
const INK = 'FF1F2328';
const MUTED = 'FF6B7280';
const LINE = 'FFD0D5DD';
const HEAD_BG = 'FFF3F4F6';
const ZEBRA = 'FFFAFAFB';
const AMBER = 'FFF5B800';
const AMBER_DARK = 'FF7A5A00';
const INPUT = 'FFFFF6CC';
const INPUT_LINE = 'FFE0B000';

const solid = (argb: string): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const box = (argb: string, style: 'thin' | 'medium' = 'thin'): Partial<Borders> => ({
  top: { style, color: { argb } },
  left: { style, color: { argb } },
  bottom: { style, color: { argb } },
  right: { style, color: { argb } },
});

/** 'YYYY-MM-DD' → a date Excel shows as that day; anything else as it is. */
function excelDate(value: string): Date | string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!)) : value;
}

function quantityFormat(value: number): string {
  return Number.isInteger(value) ? '#,##0' : '#,##0.###';
}

function inputCell(cell: Cell) {
  cell.fill = solid(INPUT);
  cell.border = box(INPUT_LINE);
  cell.protection = { locked: false };
}

/** The workbook; `logo` is the GEMKOM mark as PNG, left out when it cannot be read. */
export async function buildRfqWorkbook(doc: RfqDoc, logo?: ArrayBuffer | null): Promise<Workbook> {
  // ExcelJS stays out of the page bundle until the first export.
  const { default: ExcelJS } = await import('exceljs');
  const t = RFQ_TEXT[doc.lang];
  const x = t.excel;
  const upper = (text: string) => text.toLocaleUpperCase(doc.lang === 'en' ? 'en' : 'tr');

  const wb = new ExcelJS.Workbook();
  wb.creator = 'GEMKOM';
  wb.title = `${t.title} ${doc.number}`;
  const ws = wb.addWorksheet(RFQ_EXCEL.sheet, {
    properties: { defaultRowHeight: 18 },
    views: [{ state: 'frozen', xSplit: 4, ySplit: RFQ_EXCEL.headerRow, showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: `${RFQ_EXCEL.headerRow}:${RFQ_EXCEL.headerRow}`,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    },
    headerFooter: { oddFooter: `&L${doc.number}&R&P / &N` },
  });
  ws.columns = (Object.keys(COLS) as (keyof typeof COLS)[]).map((key) => ({
    key,
    width: COLUMN_WIDTHS[key],
    style: { font: { name: 'Calibri', size: 10, color: { argb: INK } } },
  }));
  ws.getColumn(COLS.key).hidden = true;
  const at = (col: keyof typeof COLS, row: number) => ws.getCell(`${COLS[col]}${row}`);
  const merge = (from: string, to: string, row: number) => {
    if (from !== to) ws.mergeCells(`${from}${row}:${to}${row}`);
    return ws.getCell(`${from}${row}`);
  };

  // Title band: the logo, the form's name and the company.
  ws.getRow(1).height = 28;
  ws.getRow(2).height = 17;
  ws.getRow(3).height = 17;
  if (logo) {
    const imageId = wb.addImage({ base64: toBase64(logo), extension: 'png' });
    ws.addImage(imageId, { tl: { col: 1.08, row: 0.12 }, ext: { width: 50, height: 50 } });
  }
  const title = merge('C', 'H', 1);
  title.value = upper(t.title);
  title.font = { name: 'Calibri', size: 18, bold: true, color: { argb: RED } };
  title.alignment = { vertical: 'middle' };
  const sub = merge('C', 'H', 2);
  sub.value = t.org;
  sub.font = { name: 'Calibri', size: 10, bold: true, color: { argb: MUTED } };
  const num = merge('C', 'H', 3);
  num.value = doc.number;
  num.font = { name: 'Consolas', size: 10, color: { argb: MUTED } };
  const company = [
    RFQ_COMPANY.legalName,
    RFQ_COMPANY.addressLines.join(' '),
    `${RFQ_COMPANY.web} · ${RFQ_COMPANY.email}`,
  ];
  company.forEach((text, i) => {
    const cell = merge('I', 'N', i + 1);
    cell.value = text;
    cell.alignment = { horizontal: 'right', vertical: 'middle' };
    cell.font =
      i === 0
        ? { name: 'Calibri', size: 11, bold: true, color: { argb: INK } }
        : { name: 'Calibri', size: 9, color: { argb: MUTED } };
  });
  for (let c = 2; c <= 14; c++) {
    ws.getCell(3, c).border = { bottom: { style: 'medium', color: { argb: RED } } };
  }
  ws.getRow(4).height = 8;

  // Details in three groups: the RFQ, the buyer, the supplier.
  const groups: { label: [string, string]; value: [string, string]; rows: [string, unknown][] }[] =
    [
      {
        label: ['B', 'C'],
        value: ['D', 'D'],
        rows: [
          [t.number, doc.number],
          [t.date, excelDate(doc.date)],
          [t.responseDue, excelDate(doc.responseDue) || '—'],
          [t.neededDate, excelDate(doc.neededDate) || '—'],
          [t.requestNumber, doc.requestNumber || '—'],
        ],
      },
      {
        label: ['E', 'E'],
        value: ['F', 'I'],
        rows: [
          [t.buyer, doc.buyer.name || '—'],
          [t.email, doc.buyer.email || '—'],
          [t.phone, doc.buyer.phone || '—'],
        ],
      },
      {
        label: ['J', 'K'],
        value: ['L', 'N'],
        rows: [
          [t.supplier, doc.supplier.name || '—'],
          [t.contact, doc.supplier.contact || '—'],
          [t.phone, doc.supplier.phone || '—'],
          [t.email, doc.supplier.email || '—'],
        ],
      },
    ];
  for (const group of groups) {
    group.rows.forEach(([label, value], i) => {
      const row = 5 + i;
      const l = merge(group.label[0], group.label[1], row);
      l.value = label;
      l.font = { name: 'Calibri', size: 9, bold: true, color: { argb: MUTED } };
      l.fill = solid(HEAD_BG);
      l.border = box(LINE);
      l.alignment = { vertical: 'middle' };
      const v = merge(group.value[0], group.value[1], row);
      v.value = value as string;
      v.font = { name: 'Calibri', size: 10, bold: true, color: { argb: INK } };
      v.border = box(LINE);
      v.alignment = { vertical: 'middle', horizontal: 'left' };
      if (value instanceof Date) v.numFmt = 'dd.mm.yyyy';
    });
  }

  // How to fill it in, beside a yellow swatch.
  const howTo = merge('B', 'N', 10);
  howTo.value = {
    richText: [
      { text: '✎  ', font: { name: 'Calibri', size: 11, bold: true, color: { argb: AMBER_DARK } } },
      ...x.howTo.flatMap((sentence, i) => [
        {
          text: `${i + 1}. `,
          font: { name: 'Calibri', size: 10, bold: true, color: { argb: AMBER_DARK } },
        },
        {
          text: `${sentence}${i < x.howTo.length - 1 ? '   ' : ''}`,
          font: { name: 'Calibri', size: 10, color: { argb: INK } },
        },
      ]),
    ],
  };
  howTo.alignment = { wrapText: true, vertical: 'middle' };
  howTo.fill = solid(INPUT);
  howTo.border = { left: { style: 'thick', color: { argb: AMBER } } };
  ws.getRow(10).height = 34;

  // The item table: who fills which columns, then the header.
  const bandRow = RFQ_EXCEL.headerRow - 1;
  const ours = merge('B', 'I', bandRow);
  ours.value = upper(x.requested);
  ours.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
  ours.fill = solid(RED);
  ours.alignment = { horizontal: 'center', vertical: 'middle' };
  const theirs = merge('J', 'M', bandRow);
  theirs.value = `✎  ${upper(t.supplierFills)}`;
  theirs.font = { name: 'Calibri', size: 10, bold: true, color: { argb: INK } };
  theirs.fill = solid(AMBER);
  theirs.alignment = { horizontal: 'center', vertical: 'middle' };
  const calc = at('total', bandRow);
  calc.value = upper(x.calculated);
  calc.font = { name: 'Calibri', size: 9, bold: true, color: { argb: MUTED } };
  calc.fill = solid(HEAD_BG);
  calc.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(bandRow).height = 20;

  const header = ws.getRow(RFQ_EXCEL.headerRow);
  header.values = {
    key: RFQ_EXCEL.keyHeader,
    no: t.no,
    code: t.code,
    name: t.name,
    specs: t.specs,
    quantity: t.quantity,
    unit: t.unit,
    neededDate: t.lineNeeded,
    note: t.note,
    unitPrice: t.unitPrice,
    currency: t.currency,
    deliveryDays: t.deliveryDays,
    supplierNote: t.supplierNote,
    total: x.total,
  };
  header.height = 30;
  header.eachCell({ includeEmpty: true }, (cell, col) => {
    const supplier = col >= 10 && col <= 13;
    cell.font = {
      name: 'Calibri',
      size: 10,
      bold: true,
      color: { argb: supplier ? INK : 'FFFFFFFF' },
    };
    cell.fill = solid(supplier ? AMBER : col === 14 ? MUTED : 'FF3A3F45');
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = box(supplier ? INPUT_LINE : LINE);
  });

  const first = RFQ_EXCEL.headerRow + 1;
  doc.lines.forEach((line, i) => {
    const r = first + i;
    const row = ws.getRow(r);
    row.values = {
      key: line.key,
      no: i + 1,
      code: line.code,
      name: line.name,
      specs: line.specs,
      quantity: line.quantity,
      unit: line.unit,
      neededDate: excelDate(line.neededDate),
      note: line.note,
    };
    row.height = 22;
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      if (col > 9) return;
      cell.border = box(LINE);
      cell.alignment = { vertical: 'top', wrapText: col === 4 || col === 5 || col === 9 };
      if (i % 2) cell.fill = solid(ZEBRA);
    });
    at('no', r).alignment = { vertical: 'top', horizontal: 'center' };
    at('code', r).font = { name: 'Consolas', size: 9, color: { argb: INK } };
    at('quantity', r).numFmt = quantityFormat(line.quantity);
    at('quantity', r).font = { name: 'Calibri', size: 10, bold: true, color: { argb: INK } };
    at('neededDate', r).numFmt = 'dd.mm.yyyy';
    at('neededDate', r).alignment = { vertical: 'top', horizontal: 'center' };

    const price = at('unitPrice', r);
    inputCell(price);
    price.numFmt = '#,##0.00';
    price.dataValidation = {
      type: 'decimal',
      operator: 'greaterThanOrEqual',
      formulae: [0],
      allowBlank: true,
      showErrorMessage: true,
      errorTitle: t.unitPrice,
      error: x.priceError,
      showInputMessage: true,
      promptTitle: t.unitPrice,
      prompt: x.priceHint,
    };
    const currency = at('currency', r);
    inputCell(currency);
    currency.alignment = { horizontal: 'center', vertical: 'top' };
    currency.dataValidation = {
      type: 'list',
      formulae: [`"${RFQ_EXCEL.currencies.join(',')}"`],
      allowBlank: true,
      showErrorMessage: true,
      errorTitle: t.currency,
      error: x.currencyError,
      showInputMessage: true,
      promptTitle: t.currency,
      prompt: x.currencyHint,
    };
    const days = at('deliveryDays', r);
    inputCell(days);
    days.numFmt = '0';
    days.alignment = { horizontal: 'center', vertical: 'top' };
    days.dataValidation = {
      type: 'whole',
      operator: 'between',
      formulae: [0, 3650],
      allowBlank: true,
      showErrorMessage: true,
      errorTitle: t.deliveryDays,
      error: x.daysError,
      showInputMessage: true,
      promptTitle: t.deliveryDays,
      prompt: x.daysHint,
    };
    const note = at('supplierNote', r);
    inputCell(note);
    note.alignment = { vertical: 'top', wrapText: true };

    const total = at('total', r);
    const q = `${COLS.quantity}${r}`;
    const p = `${COLS.unitPrice}${r}`;
    total.value = { formula: `IF(${p}="","",${q}*${p})` };
    total.numFmt = '#,##0.00';
    total.font = { name: 'Calibri', size: 10, italic: true, color: { argb: MUTED } };
    total.fill = solid(HEAD_BG);
    total.border = box(LINE);
  });
  const last = first + doc.lines.length - 1;

  // The supplier's quotation details.
  let r = last + 2;
  const section = (text: string, color: string, fill: string) => {
    const cell = merge('B', 'N', r);
    cell.value = upper(text);
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: color } };
    cell.fill = solid(fill);
    cell.border = { bottom: { style: 'thin', color: { argb: color } } };
    ws.getRow(r).height = 20;
    r += 1;
  };
  section(x.quoteSection, AMBER_DARK, INPUT);
  const quoteCells: Partial<Record<RfqExcelMetaKey, string>> = {};
  const quoteFields: [RfqExcelMetaKey, string, 'date' | 'text'][] = [
    ['quoteNumberCell', x.quoteNumber, 'text'],
    ['quoteValidUntilCell', x.quoteValidUntil, 'date'],
    ['paymentTermsCell', x.paymentTerms, 'text'],
    ['generalNoteCell', x.generalNote, 'text'],
  ];
  for (const [metaKey, label, kind] of quoteFields) {
    const l = merge('B', 'C', r);
    l.value = label;
    l.font = { name: 'Calibri', size: 10, bold: true, color: { argb: INK } };
    l.fill = solid(HEAD_BG);
    l.border = box(LINE);
    l.alignment = { vertical: 'middle' };
    const v = merge('D', kind === 'date' ? 'D' : 'I', r);
    inputCell(v);
    v.alignment = { vertical: 'middle', wrapText: true };
    if (kind === 'date') {
      v.numFmt = 'dd.mm.yyyy';
      v.dataValidation = {
        type: 'date',
        operator: 'greaterThanOrEqual',
        formulae: [excelDate(doc.date)],
        allowBlank: true,
        showErrorMessage: true,
        errorTitle: label,
        error: x.dateError,
      };
    }
    // The merged range is styled cell by cell, so its border shows all round.
    if (kind !== 'date') {
      for (let c = 5; c <= 9; c++) inputCell(ws.getCell(r, c));
    }
    quoteCells[metaKey] = `D${r}`;
    ws.getRow(r).height = metaKey === 'generalNoteCell' ? 36 : 20;
    r += 1;
  }

  if (doc.notes.trim()) {
    r += 1;
    section(t.notesSection, RED, RED_TINT);
    const notes = merge('B', 'N', r);
    notes.value = doc.notes.trim();
    notes.alignment = { wrapText: true, vertical: 'top' };
    ws.getRow(r).height = Math.min(120, 16 * (doc.notes.trim().split('\n').length + 1));
    r += 1;
  }
  const terms = rfqTermsList(doc.terms);
  if (terms.length) {
    r += 1;
    section(t.termsSection, RED, RED_TINT);
    terms.forEach((term, i) => {
      const cell = merge('B', 'N', r);
      cell.value = `${i + 1}. ${term}`;
      cell.font = { name: 'Calibri', size: 10, color: { argb: INK } };
      cell.alignment = { wrapText: true, vertical: 'top' };
      r += 1;
    });
  }

  // Stamp and signature.
  r += 1;
  const stampLabel = merge('J', 'N', r);
  stampLabel.value = t.stamp;
  stampLabel.font = { name: 'Calibri', size: 10, bold: true, color: { argb: INK } };
  stampLabel.alignment = { horizontal: 'center' };
  const buyerLabel = merge('B', 'E', r);
  buyerLabel.value = `${t.buyer}: ${doc.buyer.name || '—'}`;
  buyerLabel.font = { name: 'Calibri', size: 10, bold: true, color: { argb: INK } };
  r += 1;
  ws.mergeCells(`J${r}:N${r + 3}`);
  for (let row = r; row <= r + 3; row++) {
    for (let c = 10; c <= 14; c++) inputCell(ws.getCell(row, c));
  }
  r += 5;
  const generated = merge('B', 'N', r);
  generated.value = t.generated;
  generated.font = { name: 'Calibri', size: 8, italic: true, color: { argb: MUTED } };

  // Only the yellow cells take input; the sheet has no password.
  await ws.protect('', {
    selectLockedCells: true,
    selectUnlockedCells: true,
    formatColumns: true,
    formatRows: true,
  });

  // What an importer needs, out of sight.
  const meta = wb.addWorksheet(RFQ_EXCEL.metaSheet, { state: 'veryHidden' });
  const metaRows: [RfqExcelMetaKey, string | number][] = [
    ['format', RFQ_EXCEL.format],
    ['version', RFQ_EXCEL.version],
    ['number', doc.number],
    ['supplierKey', doc.supplierKey ?? ''],
    ['supplier', doc.supplier.name],
    ['lang', doc.lang],
    ['headerRow', RFQ_EXCEL.headerRow],
    ['lineCount', doc.lines.length],
    ...(Object.entries(quoteCells) as [RfqExcelMetaKey, string][]),
  ];
  metaRows.forEach((row) => meta.addRow(row));

  return wb;
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function loadLogo(): Promise<ArrayBuffer | null> {
  try {
    const response = await fetch(logoUrl);
    return response.ok ? await response.arrayBuffer() : null;
  } catch {
    return null;
  }
}

export async function exportRfqExcel(doc: RfqDoc): Promise<void> {
  const wb = await buildRfqWorkbook(doc, await loadLogo());
  const data = await wb.xlsx.writeBuffer();
  const blob = new Blob([data], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = `${rfqFileName(doc)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
