import ExcelJS from 'exceljs';
import { RFQ_EXCEL } from './rfqExcel';
import { normalizeCurrency, parseRfqWorkbook, parseSupplierNumber } from './rfqImport';
import { filledRfq } from './rfqTestUtils';

const C = RFQ_EXCEL.columns;

describe('reading a filled RFQ', () => {
  it('reads each line by its key, with the quotation details', async () => {
    const data = await filledRfq((ws, row) => {
      ws.getCell(`${C.unitPrice}${row(0)}`).value = 1250.5;
      ws.getCell(`${C.currency}${row(0)}`).value = 'EUR';
      ws.getCell(`${C.deliveryDays}${row(0)}`).value = 21;
      ws.getCell(`${C.supplierNote}${row(0)}`).value = 'Stoktan';
      ws.getCell(`${C.unitPrice}${row(2)}`).value = '1.250,75 TL';
      ws.getCell(`${C.currency}${row(2)}`).value = '€';
      ws.getCell(`${C.deliveryDays}${row(2)}`).value = '14 gün';
      // The quotation block's first cells: number, validity date, payment terms.
      const first = row(2) + 3;
      ws.getCell(`D${first}`).value = 'Q-2026-118';
      ws.getCell(`D${first + 1}`).value = new Date(Date.UTC(2027, 0, 31));
      ws.getCell(`D${first + 2}`).value = '60 gün vadeli';
    });
    const result = await parseRfqWorkbook(data);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { rfq } = result;
    expect(rfq).toMatchObject({
      rfqNumber: 'TI-T7-261216',
      supplierKey: 'supplier_1',
      supplierName: 'Acme',
      quote: {
        number: 'Q-2026-118',
        validUntil: '31.01.2027',
        paymentTerms: '60 gün vadeli',
        note: '',
      },
    });
    expect(rfq.answers.map((a) => a.key)).toEqual(['item_1', 'item_2', 'item_3']);
    expect(rfq.answers[0]).toMatchObject({
      code: 'A1',
      quantity: 4,
      unitPrice: 1250.5,
      currency: 'EUR',
      deliveryDays: 21,
      note: 'Stoktan',
    });
    expect(rfq.answers[1]).toMatchObject({
      unitPrice: null,
      priceText: '',
      currency: '',
      deliveryDays: null,
    });
    expect(rfq.answers[2]).toMatchObject({ unitPrice: 1250.75, currency: 'EUR', deliveryDays: 14 });
  });

  it('keeps what it could not read as a price', async () => {
    const data = await filledRfq((ws, row) => {
      ws.getCell(`${C.unitPrice}${row(1)}`).value = 'stokta yok';
    });
    const result = await parseRfqWorkbook(data);
    expect(result.ok && result.rfq.answers[1]).toMatchObject({
      unitPrice: null,
      priceText: 'stokta yok',
    });
  });

  it('refuses a workbook that is not the GEMKOM form', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Sheet1').getCell('A1').value = 'Fiyat listesi';
    const result = await parseRfqWorkbook((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    expect(result).toEqual({
      ok: false,
      error: expect.stringMatching(/Teklif İsteme Formu değil/),
    });
    const junk = await parseRfqWorkbook(new TextEncoder().encode('not a workbook').buffer);
    expect(junk.ok).toBe(false);
  });

  it('refuses the form when its item table is gone', async () => {
    const data = await filledRfq((ws) => {
      ws.getCell(`${C.key}${RFQ_EXCEL.headerRow}`).value = null;
    });
    const result = await parseRfqWorkbook(data);
    expect(result).toEqual({ ok: false, error: expect.stringMatching(/kalem tablosu bulunamadı/) });
  });
});

describe('numbers and currencies as suppliers write them', () => {
  it.each([
    [1250.5, 1250.5],
    ['1.250,50', 1250.5],
    ['1,250.50', 1250.5],
    ['1250,5', 1250.5],
    ['1,250', 1250],
    ['1.250.000', 1250000],
    ['₺ 12,40', 12.4],
    ['14 gün', 14],
    ['', null],
    ['yok', null],
  ])('%s → %s', (input, expected) => {
    expect(parseSupplierNumber(input)).toBe(expected);
  });

  it('names a currency by its code', () => {
    expect(['tl', '₺', 'TRY', ' eur ', '€', '$', '£', ''].map(normalizeCurrency)).toEqual([
      'TRY',
      'TRY',
      'TRY',
      'EUR',
      'EUR',
      'USD',
      'GBP',
      '',
    ]);
  });
});
