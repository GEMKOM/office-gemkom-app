import type { WorkBook } from 'xlsx';
import type { PieceCountLine, StockCount, StockCountLine } from '@/api/warehouse/counts';
import { countResultRows, countSheetRows, exportCountExcel } from './countSheet';

const writeFile = vi.fn<(book: WorkBook, name: string) => void>();
vi.mock('xlsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('xlsx')>();
  return { ...actual, writeFile: (book: WorkBook, name: string) => writeFile(book, name) };
});

const COUNT: StockCount = {
  id: 5,
  number: 'SAY-2026-0005',
  warehouse: 1,
  warehouse_code: 'HAMMADDE',
  warehouse_name: 'Hammadde Deposu',
  locations: [
    { id: 4, code: 'R-01', name: 'Raf 1' },
    { id: 6, code: 'R-02', name: '' },
  ],
  status: 'posted',
  status_label: 'İşlendi',
  counted_on: '2026-12-04',
  note: '',
  created_by_name: 'Depo',
  created_at: '2026-12-04T08:00:00Z',
  submitted_by_name: 'Depo',
  submitted_at: '2026-12-04T09:00:00Z',
  posted_by_name: 'Müdür',
  posted_at: '2026-12-04T10:00:00Z',
  line_count: 2,
  counted_count: 2,
  piece_line_count: 1,
  piece_counted_count: 1,
  recount_count: 0,
  difference_count: 1,
  over_limit_count: 1,
  piece_totals: null,
  families: null,
  shows_system: true,
  can_approve: true,
};

const card = (over: Partial<StockCountLine>): StockCountLine => ({
  id: 1,
  item: 1,
  item_code: 'C',
  item_name: 'Kart',
  item_unit: 'adet',
  job_no: '',
  location_code: null,
  counted_quantity: null,
  counted_at: null,
  counted_by_name: null,
  recount: false,
  system_quantity: null,
  difference: null,
  over_limit: null,
  note: '',
  ...over,
});

const CARDS = [
  card({
    id: 31,
    item_code: 'BOLT',
    item_name: 'CIVATA M12x40',
    location_code: 'R-02',
    counted_quantity: '5.000',
    counted_at: '2026-12-04T08:30:00Z',
    counted_by_name: 'Ayşe',
    system_quantity: '2.000',
    difference: '3.000',
    over_limit: true,
  }),
  card({
    id: 32,
    item_code: 'NUT',
    item_name: 'SOMUN M12',
    location_code: null,
    counted_quantity: '12.125',
    system_quantity: '12.125',
    difference: '0.000',
    over_limit: false,
  }),
];

const PIECES: PieceCountLine[] = [
  {
    id: 11,
    item: 10,
    item_code: 'PLATE',
    item_name: '10 mm SAC',
    kind: 'plate',
    piece: 1,
    piece_code: 'S26-00001',
    location_code: 'R-01',
    width_mm: '1500.0',
    length_mm: '3000.0',
    shape: 'rectangle',
    area_m2: null,
    job_no: '',
    counted_quantity: 4,
    counted_at: null,
    counted_by_name: 'Ali',
    recount: false,
    system_quantity: 4,
    difference: 0,
    over_limit: false,
    unit_kg: '353.250',
    counted_kg: '1413.000',
    heat_number: '',
    certificate_no: '',
    note: '',
    result_piece: null,
  },
];

beforeEach(() => writeFile.mockReset());

it('puts cards and lots in one list by location, lines on no location last', () => {
  const rows = countSheetRows(CARDS, PIECES);
  expect(rows.map((r) => [r.location, r.code, r.kind])).toEqual([
    ['R-01', 'PLATE', 'plate'],
    ['R-02', 'BOLT', 'card'],
    ['', 'NUT', 'card'],
  ]);
  expect(rows[0]).toMatchObject({ size: '1500 × 3000 mm', pieceCode: 'S26-00001', unit: 'adet' });
});

it('writes the results with system and difference when they are visible, numbers as numbers', () => {
  const { header, table } = countResultRows(COUNT, countSheetRows(CARDS, PIECES));
  expect(header.map((row) => row[0])).toEqual([
    'Sayım No',
    'Depo',
    'Konumlar',
    'Sayım Tarihi',
    'Durum',
    'Kontrole Gönderen',
    'İşleyen',
  ]);
  expect(header[2]).toEqual(['Konumlar', 'R-01, R-02']);
  expect(header[3]![1]).toEqual(new Date(2026, 11, 4));
  expect(table[0]).toEqual([
    'Tür',
    'Konum',
    'Stok Kodu',
    'Malzeme',
    'Birim',
    'İş No',
    'Ölçü',
    'Parça Kodu',
    'Sayılan',
    'Sistem',
    'Fark',
    'Limit Üstü',
    'Sayan',
    'Sayım Zamanı',
    'Tekrar Sayım',
    'Not',
  ]);
  expect(table[1]!.slice(0, 13)).toEqual([
    'Sac',
    'R-01',
    'PLATE',
    '10 mm SAC',
    'adet',
    '',
    '1500 × 3000 mm',
    'S26-00001',
    4,
    4,
    0,
    '',
    'Ali',
  ]);
  expect(table[2]!.slice(0, 13)).toEqual([
    'Kart',
    'R-02',
    'BOLT',
    'CIVATA M12x40',
    'adet',
    '',
    '',
    '',
    5,
    2,
    3,
    'Evet',
    'Ayşe',
  ]);
  expect(table[2]![13]).toBeInstanceOf(Date);
  expect(table[3]![8]).toBe(12.125);
});

it('leaves the system side out of a blind count', () => {
  const blind = { ...COUNT, status: 'draft', status_label: 'Sayımda', shows_system: false };
  const { table } = countResultRows(blind, countSheetRows(CARDS, PIECES));
  expect(table[0]).not.toContain('Sistem');
  expect(table[0]).not.toContain('Fark');
  expect(table.every((row) => row.length === 13)).toBe(true);
});

it('saves one .xlsx named after the count', async () => {
  await exportCountExcel(COUNT, countSheetRows(CARDS, PIECES));
  expect(writeFile).toHaveBeenCalledTimes(1);
  const [book, name] = writeFile.mock.calls[0]!;
  expect(name).toBe('sayim_SAY-2026-0005.xlsx');
  const ws = book.Sheets['Sayım']!;
  expect(ws['A1']?.v).toBe('Sayım No');
  expect(ws['B1']?.v).toBe('SAY-2026-0005');
  // 7 header rows, a blank one, the column row: the lines start on row 10.
  expect(ws['A9']?.v).toBe('Tür');
  expect([ws['C10']?.v, ws['I10']?.v]).toEqual(['PLATE', 4]);
  expect([ws['C11']?.v, ws['I11']?.v, ws['K11']?.v]).toEqual(['BOLT', 5, 3]);
});
