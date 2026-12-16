import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import type { RfqDoc, RfqLine } from './rfq';
import { buildRfqWorkbook, RFQ_EXCEL } from './rfqExcel';
import { defaultRfqTerms } from './rfqTemplate';

const line = (over: Partial<RfqLine> = {}): RfqLine => ({
  key: 'item_1',
  selected: true,
  code: '0000 0030 0030 000 019',
  name: '30 mm P355GH MİL',
  specs: 'Ø30',
  quantity: 3.6,
  unit: 'metre',
  neededDate: '2027-01-15',
  note: '',
  ...over,
});

const doc = (over: Partial<RfqDoc> = {}): RfqDoc => ({
  lang: 'tr',
  number: 'TI-T7-261216',
  date: '2026-12-16',
  responseDue: '2026-12-23',
  neededDate: '2027-01-15',
  requestNumber: '',
  buyer: { name: 'Ayşe Yılmaz', email: 'ayse@example.test', phone: '0262 000 00 00' },
  supplier: { name: 'Acme', contact: 'Ali', phone: '1', email: 'acme@example.test' },
  supplierKey: 'supplier_1',
  notes: 'Çizim ektedir.',
  terms: defaultRfqTerms('tr'),
  lines: [line(), line({ key: 'item_2', code: 'A2', name: 'Conta', quantity: 12, note: 'acil' })],
  ...over,
});

// A 1×1 PNG stands in for the logo.
const logo = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
).buffer;

/** The file as the supplier gets it, opened again. */
async function roundTrip(d: RfqDoc) {
  const wb = await buildRfqWorkbook(d, logo);
  const data = await wb.xlsx.writeBuffer();
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(data);
  return { data, back };
}

const H = RFQ_EXCEL.headerRow;
const C = RFQ_EXCEL.columns;

describe('the RFQ Excel', () => {
  it('puts the lines under a fixed header, keyed by a hidden column', async () => {
    const { back } = await roundTrip(doc());
    const ws = back.getWorksheet(RFQ_EXCEL.sheet)!;
    expect(ws.getCell(`${C.key}${H}`).value).toBe(RFQ_EXCEL.keyHeader);
    expect(ws.getColumn(C.key).hidden).toBe(true);
    expect(ws.getCell(`${C.unitPrice}${H}`).value).toBe('Birim Fiyat');
    expect(ws.getCell(`${C.currency}${H}`).value).toBe('Para Birimi');
    expect(ws.getCell(`${C.deliveryDays}${H}`).value).toBe('Teslim Süresi (gün)');
    expect(ws.getCell(`${C.supplierNote}${H}`).value).toBe('Firma Notu');
    expect(ws.getCell(`${C.key}${H + 1}`).value).toBe('item_1');
    expect(ws.getCell(`${C.key}${H + 2}`).value).toBe('item_2');
    expect(ws.getCell(`${C.quantity}${H + 1}`).value).toBe(3.6);
    expect(ws.getCell(`${C.name}${H + 2}`).value).toBe('Conta');
    expect(ws.getCell(`${C.note}${H + 2}`).value).toBe('acil');
    expect(ws.getCell(`${C.neededDate}${H + 1}`).value).toEqual(new Date(Date.UTC(2027, 0, 15)));
    // No merged cell reaches the table.
    for (let r = H; r <= H + 2; r++) {
      for (let c = 1; c <= 14; c++) expect(ws.getCell(r, c).isMerged).toBe(false);
    }
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: H, xSplit: 4 });
    expect(ws.getImages()).toHaveLength(1);
  });

  it('opens only the yellow cells, with checks on what goes in them', async () => {
    const { back } = await roundTrip(doc());
    const ws = back.getWorksheet(RFQ_EXCEL.sheet)!;
    const r = H + 1;
    expect((ws as unknown as { sheetProtection: unknown }).sheetProtection).toMatchObject({
      sheet: true,
    });
    for (const col of [C.unitPrice, C.currency, C.deliveryDays, C.supplierNote]) {
      expect(ws.getCell(`${col}${r}`).protection).toMatchObject({ locked: false });
    }
    expect(ws.getCell(`${C.name}${r}`).protection?.locked).not.toBe(false);
    expect(ws.getCell(`${C.unitPrice}${r}`).dataValidation).toMatchObject({
      type: 'decimal',
      operator: 'greaterThanOrEqual',
    });
    expect(ws.getCell(`${C.currency}${r}`).dataValidation).toMatchObject({
      type: 'list',
      formulae: ['"TRY,USD,EUR,GBP"'],
    });
    expect(ws.getCell(`${C.deliveryDays}${r}`).dataValidation).toMatchObject({
      type: 'whole',
      operator: 'between',
    });
    expect(ws.getCell(`${C.total}${r}`).value).toMatchObject({
      formula: `IF(${C.unitPrice}${r}="","",${C.quantity}${r}*${C.unitPrice}${r})`,
    });
  });

  it('tells a reader the RFQ, the supplier and where the quotation details are', async () => {
    const { back } = await roundTrip(doc({ lang: 'en' }));
    const meta = back.getWorksheet(RFQ_EXCEL.metaSheet)!;
    expect(meta.state).toBe('veryHidden');
    const values = Object.fromEntries(
      meta
        .getSheetValues()
        .filter(Boolean)
        .map((row) => [(row as unknown[])[1], (row as unknown[])[2]]),
    );
    expect(values).toMatchObject({
      format: 'gemkom-rfq',
      version: 1,
      number: 'TI-T7-261216',
      supplierKey: 'supplier_1',
      lang: 'en',
      headerRow: H,
      lineCount: 2,
    });
    const ws = back.getWorksheet(RFQ_EXCEL.sheet)!;
    const validUntil = ws.getCell(values.quoteValidUntilCell as string);
    expect(validUntil.protection).toMatchObject({ locked: false });
    expect(validUntil.dataValidation).toMatchObject({ type: 'date' });
    expect(ws.getCell(`${C.unitPrice}${H}`).value).toBe('Unit Price');
  });

  it('reads back what a supplier types, with SheetJS too', async () => {
    const { back } = await roundTrip(doc());
    const ws = back.getWorksheet(RFQ_EXCEL.sheet)!;
    ws.getCell(`${C.unitPrice}${H + 1}`).value = 1250.5;
    ws.getCell(`${C.currency}${H + 1}`).value = 'EUR';
    ws.getCell(`${C.deliveryDays}${H + 1}`).value = 21;
    ws.getCell(`${C.supplierNote}${H + 1}`).value = 'Stoktan';
    const filled = await back.xlsx.writeBuffer();

    const book = XLSX.read(new Uint8Array(filled as ArrayBuffer), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[RFQ_EXCEL.sheet]!, {
      header: 1,
      blankrows: true,
      defval: '',
    });
    const header = rows[H - 1]!;
    const col = (letter: string) => XLSX.utils.decode_col(letter);
    expect(header[col(C.key)]).toBe(RFQ_EXCEL.keyHeader);
    const answer = rows[H]!;
    expect(answer[col(C.key)]).toBe('item_1');
    expect(answer[col(C.unitPrice)]).toBe(1250.5);
    expect(answer[col(C.currency)]).toBe('EUR');
    expect(answer[col(C.deliveryDays)]).toBe(21);
    expect(answer[col(C.supplierNote)]).toBe('Stoktan');
    expect(rows[H + 1]![col(C.unitPrice)]).toBe('');
  });

  it('still builds without the logo', async () => {
    const wb = await buildRfqWorkbook(doc({ notes: '', terms: '' }), null);
    expect(wb.getWorksheet(RFQ_EXCEL.sheet)!.getImages()).toHaveLength(0);
  });
});
