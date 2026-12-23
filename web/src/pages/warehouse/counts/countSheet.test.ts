import type { WorkBook } from 'xlsx';
import type { PieceCountLine, StockCount, StockCountLine } from '@/api/warehouse/counts';
import type { ReviewRow } from '@/api/warehouse/counts';
import {
  countResultRows,
  countSheetRows,
  exportCountExcel,
  exportReviewExcel,
  reviewResultRows,
} from './countSheet';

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
  zero_uncounted: true,
  trial: false,
  trial_result: null,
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
  locations_progress: null,
  jobs_progress: null,
  parts: null,
  sheets: null,
  review: null,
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
  location: null,
  location_code: null,
  counted_quantity: null,
  counted_at: null,
  counted_by_name: null,
  recount: false,
  auto_zero: false,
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
    code: '',
    location: 3,
    location_code: 'R-01',
    sheet: 9,
    sheet_number: 2,
    auto_zero: false,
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
    heat_number: 'H-7',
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

it('writes every line blind: location, föy, code, size, şarj no, numbers as numbers', () => {
  const { header, table } = countResultRows(COUNT, countSheetRows(CARDS, PIECES));
  expect(header.map((row) => row[0])).toEqual([
    'Sayım No',
    'Depo',
    'Kapsam',
    'Sayım Tarihi',
    'Durum',
    'Kontrole Gönderen',
    'İşleyen',
  ]);
  expect(header[2]).toEqual(['Kapsam', 'Tam sayım']);
  expect(header[3]![1]).toEqual(new Date(2026, 11, 4));
  expect(table[0]).toEqual([
    'Tür',
    'Konum',
    'Föy',
    'Stok Kodu',
    'Malzeme',
    'Birim',
    'İş No',
    'Ölçü',
    'Parça Kodu',
    'Şarj No',
    'Sayılan',
    'Sayan',
    'Sayım Zamanı',
    'Tekrar Sayım',
    'Not',
  ]);
  expect(table[0]).not.toContain('Sistem');
  expect(table[1]!.slice(0, 12)).toEqual([
    'Sac',
    'R-01',
    2,
    'PLATE',
    '10 mm SAC',
    'adet',
    '',
    '1500 × 3000 mm',
    'S26-00001',
    'H-7',
    4,
    'Ali',
  ]);
  expect(table[2]!.slice(0, 12)).toEqual([
    'Kart',
    'R-02',
    '',
    'BOLT',
    'CIVATA M12x40',
    'adet',
    '',
    '',
    '',
    '',
    5,
    'Ayşe',
  ]);
  expect(table[2]![12]).toBeInstanceOf(Date);
  expect(table[3]![10]).toBe(12.125);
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
  expect([ws['D10']?.v, ws['K10']?.v]).toEqual(['PLATE', 4]);
  expect([ws['D11']?.v, ws['K11']?.v]).toEqual(['BOLT', 5]);
});

const CARD_REVIEW: ReviewRow = {
  key: 'c7:',
  kind: 'cards',
  item: 7,
  item_code: 'BOLT',
  item_name: 'CIVATA M12x40',
  item_unit: 'adet',
  job_no: '',
  counted: '9.000',
  system: '10.000',
  difference: '-1.000',
  over_limit: false,
  status: 'differs',
  recount: false,
  locations: [
    { code: 'R-01', quantity: '6.000', counted_by: 'Ayşe' },
    { code: 'R-02', quantity: '3.000', counted_by: null },
  ],
  line_ids: [31, 32],
  held: 0,
};

const BAR_REVIEW: ReviewRow = {
  key: 'b9:3000.0:',
  kind: 'boy',
  item: 9,
  item_code: 'KUTU',
  item_name: 'KUTU 80*50*5',
  length_mm: '3000.0',
  job_no: '',
  counted: null,
  system: 2,
  difference: -2,
  over_limit: true,
  status: 'missing',
  recount: false,
  locations: [{ code: 'B-01', quantity: null, counted_by: null }],
  line_ids: [],
  held: 1,
};

it('writes the Kontrol rows of a kind: shelves, counted, system, difference, status', async () => {
  const cards = reviewResultRows(COUNT, 'cards', [CARD_REVIEW]).table;
  expect(cards[0]).toEqual([
    'Stok Kodu',
    'Malzeme',
    'Birim',
    'Raflar',
    'Sayılan',
    'Sistem',
    'Fark',
    'Limit Üstü',
    'Durum',
  ]);
  expect(cards[1]).toEqual([
    'BOLT',
    'CIVATA M12x40',
    'adet',
    'R-01: 6 (Ayşe), R-02: 3',
    9,
    10,
    -1,
    '',
    'Farklı',
  ]);
  const bars = reviewResultRows(COUNT, 'boy', [BAR_REVIEW]).table;
  expect(bars[1]).toEqual(['KUTU', 'KUTU 80*50*5', 3, 'B-01', '', 2, -2, 'Sayılmadı', 1]);

  await exportReviewExcel(COUNT, 'boy', [BAR_REVIEW]);
  const [book, name] = writeFile.mock.calls[0]!;
  expect(name).toBe('sayim_SAY-2026-0005_kontrol_boy.xlsx');
  expect(Object.keys(book.Sheets)).toEqual(['Kontrol Boy']);
});
