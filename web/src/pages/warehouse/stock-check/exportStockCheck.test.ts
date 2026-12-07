import type { WorkBook } from 'xlsx';
import {
  buildStockCheckSheet,
  exportStockCheckExcel,
  stockCheckRows,
  type StockCheckLine,
} from './exportStockCheck';

const writeFile = vi.fn<(book: WorkBook, name: string) => void>();
vi.mock('xlsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('xlsx')>();
  return { ...actual, writeFile: (book: WorkBook, name: string) => writeFile(book, name) };
});

const REQUEST = {
  id: 1613,
  request_number: 'GS-1613/A',
  title: '304-01 bağlantı malzemesi',
  needed_date: '2026-11-30',
  status: 'pending_inventory',
  status_label: 'Depo Kontrolü Bekliyor',
  created_by_full_name: 'Ayşe Planlama',
};

const LINES: StockCheckLine[] = [
  {
    code: 'BOLT',
    name: 'CIVATA M12x40',
    jobNo: '304-01',
    requested: 20,
    unit: 'adet',
    hammadde: 12.125,
    found: 12.125,
    note: '',
  },
  {
    code: 'PLATE',
    name: '10 MM SAC',
    jobNo: '305-02',
    requested: 400.5,
    unit: 'kg',
    hammadde: null,
    found: 0,
    note: 'Sac stoktan karşılanmaz',
  },
  {
    code: 'NUT',
    name: 'SOMUN M12',
    jobNo: '304-01',
    requested: 10,
    unit: 'adet',
    hammadde: 50,
    found: 6,
    note: '',
  },
];

beforeEach(() => writeFile.mockReset());

it('builds the header and one row per line, numbers as numbers', () => {
  const sheet = buildStockCheckSheet(REQUEST, LINES, 'Acil');
  expect(sheet.jobNos).toEqual(['304-01', '305-02']);
  const { header, table } = stockCheckRows(sheet);
  expect(header.map((row) => row[0])).toEqual([
    'Talep No',
    'Başlık',
    'İş No',
    'Talep Eden',
    'İhtiyaç Tarihi',
    'Öncelik',
    'Durum',
  ]);
  expect(header[2]).toEqual(['İş No', '304-01, 305-02']);
  expect(header[4]![1]).toEqual(new Date(2026, 10, 30));
  expect(table[0]).toEqual([
    '#',
    'Stok Kodu',
    'Malzeme',
    'İş No',
    'Talep',
    'Birim',
    'Hammadde',
    'Stoktan Bulunan',
    'Not',
  ]);
  expect(table[1]).toEqual([1, 'BOLT', 'CIVATA M12x40', '304-01', 20, 'adet', 12.125, 12.125, '']);
  // A plate line has no Hammadde figure: blank, not 0.
  expect(table[2]).toEqual([
    2,
    'PLATE',
    '10 MM SAC',
    '305-02',
    400.5,
    'kg',
    '',
    0,
    'Sac stoktan karşılanmaz',
  ]);
});

it('writes one .xlsx named after the request', async () => {
  await exportStockCheckExcel(buildStockCheckSheet(REQUEST, LINES, 'Acil'));
  expect(writeFile).toHaveBeenCalledTimes(1);
  const [book, name] = writeFile.mock.calls[0]!;
  expect(name).toBe('stok-kontrolu_GS-1613_A.xlsx');
  const ws = book.Sheets['Stok Kontrolü']!;
  expect(ws['B1']?.v).toBe('GS-1613/A');
  expect(ws['B5']).toMatchObject({ z: 'dd.mm.yyyy' });
  // 7 header rows, a blank row, then the table header on row 9.
  expect(ws['A9']?.v).toBe('#');
  expect(ws['G10']).toMatchObject({ t: 'n', v: 12.125 });
  expect(ws['H12']).toMatchObject({ t: 'n', v: 6 });
});
