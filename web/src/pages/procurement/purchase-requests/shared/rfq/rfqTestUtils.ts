import ExcelJS from 'exceljs';
import type { RfqDoc, RfqLine } from './rfq';
import { buildRfqWorkbook, RFQ_EXCEL } from './rfqExcel';

// Test helpers: an RFQ and the Excel a supplier sends back filled in.

export const line = (over: Partial<RfqLine> = {}): RfqLine => ({
  key: 'item_1',
  selected: true,
  code: 'A1',
  name: 'Flanş',
  specs: '',
  quantity: 4,
  unit: 'adet',
  neededDate: '2027-01-15',
  note: '',
  ...over,
});

export const rfqDoc = (over: Partial<RfqDoc> = {}): RfqDoc => ({
  lang: 'tr',
  number: 'TI-T7-261216',
  date: '2026-12-16',
  responseDue: '2026-12-23',
  neededDate: '2027-01-15',
  requestNumber: '',
  buyer: { name: 'Ayşe', email: '', phone: '' },
  supplier: { name: 'Acme', contact: '', phone: '', email: '' },
  supplierKey: 'supplier_1',
  notes: '',
  terms: '',
  lines: [
    line(),
    line({ key: 'item_2', code: 'A2', name: 'Conta', quantity: 10 }),
    line({ key: 'item_3', code: 'A3', name: 'Cıvata', quantity: 50 }),
  ],
  ...over,
});

/** The form as the supplier returns it: `fill` types into the sheet. */
export async function filledRfq(
  fill: (ws: ExcelJS.Worksheet, row: (i: number) => number) => void,
  doc: RfqDoc = rfqDoc(),
): Promise<ArrayBuffer> {
  const wb = await buildRfqWorkbook(doc, null);
  const sent = new ExcelJS.Workbook();
  await sent.xlsx.load(await wb.xlsx.writeBuffer());
  fill(sent.getWorksheet(RFQ_EXCEL.sheet)!, (i) => RFQ_EXCEL.headerRow + 1 + i);
  return (await sent.xlsx.writeBuffer()) as ArrayBuffer;
}
