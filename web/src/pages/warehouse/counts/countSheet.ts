import type { PieceCountLine, StockCount, StockCountLine } from '@/api/warehouse/counts';
import { sizeLabel } from '@/api/warehouse/pieces';
import { toDate, toNumber } from '@/lib/format';
import { locationsText } from './countShared';

// One count's lines as one list (cards and lots together, by location), for
// the printed Sayım Föyü and the Excel of results.

export interface CountSheetRow {
  kind: 'card' | 'plate' | 'boy';
  location: string;
  code: string;
  name: string;
  unit: string;
  jobNo: string;
  /** Lots only: "1500 × 3000 mm", a bar "6 m". */
  size: string;
  /** Lots only; '' for a lot the system did not know. */
  pieceCode: string;
  recount: boolean;
  counted: number | null;
  countedBy: string;
  countedAt: string | null;
  /** Only when the system side is visible. */
  system: number | null;
  difference: number | null;
  overLimit: boolean;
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
      code: line.item_code,
      name: line.item_name,
      unit: line.item_unit,
      jobNo: line.job_no,
      size: '',
      pieceCode: '',
      recount: line.recount,
      counted: toNumber(line.counted_quantity),
      countedBy: line.counted_by_name || '',
      countedAt: line.counted_at,
      system: toNumber(line.system_quantity),
      difference: toNumber(line.difference),
      overLimit: Boolean(line.over_limit),
      note: line.note,
    })),
    ...pieces.map((line): CountSheetRow => ({
      kind: line.kind === 'boy' ? 'boy' : 'plate',
      location: line.location_code || '',
      code: line.item_code,
      name: line.item_name,
      unit: 'adet',
      jobNo: line.job_no,
      size: sizeLabel(line),
      pieceCode: line.piece_code || '',
      recount: line.recount,
      counted: toNumber(line.counted_quantity),
      countedBy: line.counted_by_name || '',
      countedAt: line.counted_at,
      system: toNumber(line.system_quantity),
      difference: toNumber(line.difference),
      overLimit: Boolean(line.over_limit),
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

/** The Excel: a header block, a blank row, then one row per line. Numbers stay numbers. */
export function countResultRows(
  count: StockCount,
  rows: CountSheetRow[],
): { header: Cell[][]; table: Cell[][]; widths: number[] } {
  const header: Cell[][] = [
    ['Sayım No', count.number],
    ['Depo', count.warehouse_name],
    ['Konumlar', locationsText(count)],
    ['Sayım Tarihi', toDate(count.counted_on) ?? ''],
    ['Durum', count.status_label],
  ];
  if (count.submitted_by_name) header.push(['Kontrole Gönderen', count.submitted_by_name]);
  if (count.posted_by_name) header.push(['İşleyen', count.posted_by_name]);
  if (count.note) header.push(['Not', count.note]);
  const system = count.shows_system;
  const columns = [
    'Tür',
    'Konum',
    'Stok Kodu',
    'Malzeme',
    'Birim',
    'İş No',
    'Ölçü',
    'Parça Kodu',
    'Sayılan',
    ...(system ? ['Sistem', 'Fark', 'Limit Üstü'] : []),
    'Sayan',
    'Sayım Zamanı',
    'Tekrar Sayım',
    'Not',
  ];
  const widths = [
    6,
    10,
    24,
    40,
    8,
    12,
    22,
    14,
    12,
    ...(system ? [12, 12, 10] : []),
    18,
    18,
    12,
    24,
  ];
  const table: Cell[][] = [
    columns,
    ...rows.map((row) => [
      KIND_LABELS[row.kind],
      row.location,
      row.code,
      row.name,
      row.unit,
      row.jobNo,
      row.size,
      row.pieceCode,
      row.counted ?? '',
      ...(system ? [row.system ?? '', row.difference ?? '', row.overLimit ? 'Evet' : ''] : []),
      row.countedBy,
      (row.countedAt && toDate(row.countedAt)) || '',
      row.recount ? 'Evet' : '',
      row.note,
    ]),
  ];
  return { header, table, widths };
}

export function countFileName(count: Pick<StockCount, 'number'>): string {
  return `sayim_${count.number.replace(/[^A-Za-z0-9_-]+/g, '_')}`;
}

/** One .xlsx per count: the header block, then every card and lot line. */
export async function exportCountExcel(count: StockCount, rows: CountSheetRow[]): Promise<void> {
  const { header, table, widths } = countResultRows(count, rows);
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
  XLSX.utils.book_append_sheet(wb, ws, 'Sayım');
  XLSX.writeFile(wb, `${countFileName(count)}.xlsx`);
}
