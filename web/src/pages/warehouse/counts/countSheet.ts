import type {
  PieceCountLine,
  ReviewKind,
  ReviewRow,
  StockCount,
  StockCountLine,
} from '@/api/warehouse/counts';
import { shapeLabel, sizeLabel } from '@/api/warehouse/pieces';
import { toDate, toNumber } from '@/lib/format';
import { REVIEW_STATUS_LABELS, scopeText } from './countShared';

// A count as Excel: every line as entered (cards and lots together, by
// location; blind, never the system side), and the Kontrol rows of one kind
// (counted against the system). The İş Emri print sheet uses the lines too.

export interface CountSheetRow {
  kind: 'card' | 'plate' | 'boy';
  location: string;
  /** The föy it was typed in from; null for card lines. */
  sheet: number | null;
  code: string;
  name: string;
  unit: string;
  jobNo: string;
  /** Lots only: "1500 × 3000 mm", a bar "6 m". */
  size: string;
  /** Plates: the sheet's code (its own, or the one reserved on the föy). */
  pieceCode: string;
  heatNumber: string;
  recount: boolean;
  counted: number | null;
  countedBy: string;
  countedAt: string | null;
  note: string;
}

export const KIND_LABELS: Record<CountSheetRow['kind'], string> = {
  card: 'Kart',
  plate: 'Sac',
  boy: 'Boy',
};

// Lines on no location are walked last, like the backend's order.
const locationKey = (location: string) => location || '￿';

/** Cards and lots in one list: by location, then code (cards before lots on a shelf). */
export function countSheetRows(cards: StockCountLine[], pieces: PieceCountLine[]): CountSheetRow[] {
  const rows: CountSheetRow[] = [
    ...cards.map((line): CountSheetRow => ({
      kind: 'card',
      location: line.location_code || '',
      sheet: null,
      code: line.item_code,
      name: line.item_name,
      unit: line.item_unit,
      jobNo: line.job_no,
      size: '',
      pieceCode: '',
      heatNumber: '',
      recount: line.recount,
      counted: toNumber(line.counted_quantity),
      countedBy: line.counted_by_name || '',
      countedAt: line.counted_at,
      note: line.note,
    })),
    ...pieces.map((line): CountSheetRow => ({
      kind: line.kind === 'boy' ? 'boy' : 'plate',
      location: line.location_code || '',
      sheet: line.sheet_number,
      code: line.item_code,
      name: line.item_name,
      unit: 'adet',
      jobNo: line.job_no,
      size: sizeLabel(line),
      pieceCode: line.code || line.piece_code || '',
      heatNumber: line.heat_number,
      recount: line.recount,
      counted: toNumber(line.counted_quantity),
      countedBy: line.counted_by_name || '',
      countedAt: line.counted_at,
      note: line.note,
    })),
  ];
  // A stable sort keeps each kind's own backend order inside a location and code.
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const byLocation = locationKey(a.row.location).localeCompare(locationKey(b.row.location));
      if (byLocation) return byLocation;
      if (a.row.kind === 'card' && b.row.kind !== 'card') return -1;
      if (a.row.kind !== 'card' && b.row.kind === 'card') return 1;
      return a.index - b.index;
    })
    .map(({ row }) => row);
}

type Cell = string | number | Date;

function countHeader(count: StockCount): Cell[][] {
  const header: Cell[][] = [
    ['Sayım No', count.number],
    ['Depo', count.warehouse_name],
    ['Kapsam', scopeText(count)],
    ['Sayım Tarihi', toDate(count.counted_on) ?? ''],
    ['Durum', count.status_label],
  ];
  if (count.submitted_by_name) header.push(['Kontrole Gönderen', count.submitted_by_name]);
  if (count.posted_by_name) header.push(['İşleyen', count.posted_by_name]);
  if (count.note) header.push(['Not', count.note]);
  return header;
}

/** The lines Excel: a header block, a blank row, then one row per line. Numbers stay numbers. */
export function countResultRows(
  count: StockCount,
  rows: CountSheetRow[],
): { header: Cell[][]; table: Cell[][]; widths: number[] } {
  const columns = [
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
  ];
  const widths = [6, 10, 6, 24, 40, 8, 12, 22, 14, 14, 12, 18, 18, 12, 24];
  const table: Cell[][] = [
    columns,
    ...rows.map((row) => [
      KIND_LABELS[row.kind],
      row.location,
      row.sheet ?? '',
      row.code,
      row.name,
      row.unit,
      row.jobNo,
      row.size,
      row.pieceCode,
      row.heatNumber,
      row.counted ?? '',
      row.countedBy,
      (row.countedAt && toDate(row.countedAt)) || '',
      row.recount ? 'Evet' : '',
      row.note,
    ]),
  ];
  return { header: countHeader(count), table, widths };
}

const num = (v: string | number | null | undefined): Cell => toNumber(v) ?? '';

/** "R-01: 6 (Ayşe), R-02: 3". */
function placesText(row: Extract<ReviewRow, { locations: unknown }>): string {
  return row.locations
    .map((p) => {
      const qty = toNumber(p.quantity);
      const who = p.counted_by ? ` (${p.counted_by})` : '';
      return `${p.code ?? 'Konumsuz'}${qty === null ? '' : `: ${qty}`}${who}`;
    })
    .join(', ');
}

const statusText = (row: ReviewRow) => REVIEW_STATUS_LABELS[row.status] ?? row.status;

/** The Kontrol Excel of one kind: counted against the system, one row per card / sheet / bar group. */
export function reviewResultRows(
  count: StockCount,
  kind: ReviewKind,
  rows: ReviewRow[],
): { header: Cell[][]; table: Cell[][]; widths: number[] } {
  const perJob = count.warehouse_code === 'IS_EMRI';
  const job = (row: ReviewRow): Cell[] => (perJob && 'job_no' in row ? [row.job_no] : []);
  const jobColumn = perJob ? ['İş No'] : [];
  const jobWidth = perJob ? [12] : [];
  let columns: string[];
  let widths: number[];
  let body: Cell[][];
  if (kind === 'plate') {
    columns = [
      'Kod',
      'Föy',
      'Stok Kodu',
      'Malzeme',
      'Şekil',
      'Ölçü',
      'Konum',
      'Sistem Kartı',
      'Sistem Ölçü',
      'Sistem Konum',
      'Düzeltilecek',
      'Sayılan',
      'Sistem',
      'Durum',
      'Ayrılmış',
    ];
    widths = [12, 6, 24, 34, 12, 22, 10, 24, 22, 12, 18, 8, 8, 14, 8];
    body = rows.flatMap((row) =>
      row.kind === 'plate'
        ? [
            [
              row.code ?? '',
              row.sheet_number ?? '',
              row.item_code,
              row.item_name,
              shapeLabel(row.shape),
              sizeLabel(row),
              row.location_code ?? '',
              row.system_item_code ?? '',
              row.system_length_mm
                ? sizeLabel({ width_mm: row.system_width_mm, length_mm: row.system_length_mm })
                : '',
              row.system_location_code ?? '',
              row.changes.map((c) => CHANGE_LABELS[c]).join(', '),
              num(row.counted),
              num(row.system),
              statusText(row),
              row.held || '',
            ],
          ]
        : [],
    );
  } else if (kind === 'boy') {
    columns = [
      'Stok Kodu',
      'Malzeme',
      ...jobColumn,
      'Boy (m)',
      'Raflar',
      'Sayılan',
      'Sistem',
      'Fark',
      'Durum',
      'Ayrılmış',
    ];
    widths = [24, 34, ...jobWidth, 10, 36, 10, 10, 10, 14, 8];
    body = rows.flatMap((row) =>
      row.kind === 'boy'
        ? [
            [
              row.item_code,
              row.item_name,
              ...job(row),
              (toNumber(row.length_mm) ?? 0) / 1000,
              placesText(row),
              num(row.counted),
              num(row.system),
              num(row.difference),
              statusText(row),
              row.held || '',
            ],
          ]
        : [],
    );
  } else {
    columns = [
      'Stok Kodu',
      'Malzeme',
      'Birim',
      ...jobColumn,
      'Raflar',
      'Sayılan',
      'Sistem',
      'Fark',
      'Limit Üstü',
      'Durum',
    ];
    widths = [24, 40, 8, ...jobWidth, 36, 12, 12, 12, 10, 14];
    body = rows.flatMap((row) =>
      row.kind === 'cards'
        ? [
            [
              row.item_code,
              row.item_name,
              row.item_unit,
              ...job(row),
              placesText(row),
              num(row.counted),
              num(row.system),
              num(row.difference),
              row.over_limit ? 'Evet' : '',
              statusText(row),
            ],
          ]
        : [],
    );
  }
  return { header: countHeader(count), table: [columns, ...body], widths };
}

export const CHANGE_LABELS: Record<'card' | 'size' | 'location', string> = {
  card: 'Kart',
  size: 'Ölçü',
  location: 'Konum',
};

export function countFileName(count: Pick<StockCount, 'number'>, suffix = ''): string {
  return `sayim_${count.number.replace(/[^A-Za-z0-9_-]+/g, '_')}${suffix}`;
}

async function writeSheet(
  name: string,
  sheetName: string,
  { header, table, widths }: { header: Cell[][]; table: Cell[][]; widths: number[] },
) {
  // SheetJS stays out of the page bundle until the first export.
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet([...header, [], ...table], { cellDates: true });
  ws['!cols'] = widths.map((wch) => ({ wch }));
  ws['!merges'] = header.map((_, r) => ({ s: { r, c: 1 }, e: { r, c: 5 } }));
  const sayimZamani = table[0]!.indexOf('Sayım Zamanı');
  for (const addr of Object.keys(ws)) {
    if (addr.startsWith('!')) continue;
    const cell = ws[addr] as { v?: unknown; z?: string } | undefined;
    if (!(cell && cell.v instanceof Date)) continue;
    const { c } = XLSX.utils.decode_cell(addr);
    cell.z = c === sayimZamani ? 'dd.mm.yyyy hh:mm' : 'dd.mm.yyyy';
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, `${name}.xlsx`);
}

/** One .xlsx per count: the header block, then every card and lot line. */
export function exportCountExcel(count: StockCount, rows: CountSheetRow[]): Promise<void> {
  return writeSheet(countFileName(count), 'Sayım', countResultRows(count, rows));
}

const REVIEW_SHEET: Record<ReviewKind, string> = { cards: 'Kartlar', plate: 'Sac', boy: 'Boy' };

/** The Kontrol rows of one kind as .xlsx. */
export function exportReviewExcel(
  count: StockCount,
  kind: ReviewKind,
  rows: ReviewRow[],
): Promise<void> {
  return writeSheet(
    countFileName(count, `_kontrol_${kind}`),
    `Kontrol ${REVIEW_SHEET[kind]}`,
    reviewResultRows(count, kind, rows),
  );
}
