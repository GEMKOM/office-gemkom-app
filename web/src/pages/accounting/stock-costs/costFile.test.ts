import type { StockValueRow } from '@/api/warehouse/stockValue';
import { COST_LIST_COLUMNS, costListRows, costText, dateText, readCostSheet } from './costFile';

const FIRST_LIST = [
  ['Sarı sütunları muhasebe doldurur.'],
  [
    'Stok Kodu',
    'Stok Adı',
    'Tür',
    'Stok kartı birimi',
    'Eldeki miktar (sayım öncesi)',
    'Miktarın birimi',
    'Birim maliyet (KDV hariç)',
    'Para birimi',
    'Hangi birim için',
    'Maliyet tarihi',
    'Kaynak',
    'Not',
  ],
  [
    '0001',
    'FLANŞ',
    'Kart',
    'adet',
    1,
    'adet',
    42.5,
    'TRY',
    'adet',
    46309,
    'Mikro ortalama maliyet',
    ' eski ',
  ],
  ['0002', 'SOMUN', 'Kart', 'adet', 1, 'adet'],
  undefined,
  ['0003', 'PUL', 'Kart', 'adet', 1, 'adet', null, null, null, null, 'Maliyetsiz'],
] as unknown[][];

describe('costFile', () => {
  it("reads the filled rows of accounting's first list by its headings", () => {
    expect(readCostSheet('Maliyeti olmayanlar', FIRST_LIST)).toEqual([
      {
        row: 3,
        sheet: 'Maliyeti olmayanlar',
        code: '0001',
        unit_cost: '42.5',
        currency: 'TRY',
        unit: 'adet',
        cost_date: '2026-10-14',
        source: 'Mikro ortalama maliyet',
        note: 'eski',
      },
      {
        row: 6,
        sheet: 'Maliyeti olmayanlar',
        code: '0003',
        unit_cost: '0',
        currency: '',
        unit: '',
        cost_date: undefined,
        source: 'Maliyetsiz',
        note: '',
      },
    ]);
  });

  it('reads the corrected cost of a priced card, not the price beside it', () => {
    const rows = readCostSheet('Fiyatı olanlar', [
      ['Stok Kodu', 'Uygulamadaki son fiyat (€)', 'Doğru maliyet (farklıysa)', 'Para birimi'],
      ['0001', 3.78, '1.234,56', 'EUR'],
      ['0002', 5.18],
    ]);
    expect(rows).toHaveLength(1);
    expect(rows![0]).toMatchObject({ code: '0001', unit_cost: '1234.56', currency: 'EUR' });
  });

  it('leaves out sheets without a cost list', () => {
    expect(
      readCostSheet('Mamul listesi', [
        ['İş No', 'Tanım'],
        ['094-177-01', 'COPPER PANEL'],
      ]),
    ).toBeNull();
  });

  it('reads Turkish numbers and refuses to guess what 1.234 means', () => {
    expect([costText('42,50'), costText('12.345,6 ₺'), costText('42.5'), costText(0.0042)]).toEqual(
      ['42.50', '12345.6', '42.5', '0.0042'],
    );
    expect(Number.isNaN(Number(costText('1.234')))).toBe(true);
    expect(Number.isNaN(Number(costText('1,2,3')))).toBe(true);
  });

  it('reads dates written as text or as an Excel day', () => {
    expect([dateText('5.1.2027'), dateText(46309), dateText('dün'), dateText('')]).toEqual([
      '2027-01-05',
      '2026-10-14',
      'dün',
      undefined,
    ]);
  });

  it('lists a card once, with headings the upload reads back', () => {
    const row = (place: string, quantity: string, basis = 'none') =>
      ({
        code: '0100',
        name: 'SAC',
        kind: 'plate',
        place,
        quantity,
        unit: 'kg',
        cost_units: ['kg', 'm2'],
        basis,
      }) as StockValueRow;
    const rows = costListRows([row('HAMMADDE', '10'), row('FASON', '5')]);
    expect(rows).toMatchObject([{ quantity: 15, costUnit: 'kg', reason: 'Maliyet yok' }]);
    const headings = COST_LIST_COLUMNS.map((c) => c.header as string);
    const filled = headings.map(
      (h) =>
        ({ 'Stok Kodu': '0100', 'Birim maliyet (KDV hariç)': 30, 'Hangi birim için': 'kg' })[h] ??
        '',
    );
    expect(readCostSheet('x', [headings, filled])).toMatchObject([
      { code: '0100', unit_cost: '30', unit: 'kg' },
    ]);
  });
});
