import type { EquipmentLoadRow } from '@/api/equipment/equipment';
import { cellValue, Shown, type SheetCell } from '@/pages/warehouse/job-parts/countFile';

// An Excel list of tools, read by its headings: every sheet with a "Kod", an
// "Ad" and an "Adet" column. Every value is sent as text and checked by the
// backend, so nothing is decided here: a cell Excel turned into a date or a
// percent is sent marked as such, and a sheet that cannot be read is named to
// the user instead of being passed over.

/** A heading as it is compared: lower case, single spaces, no Turkish marks. */
const heading = (value: unknown) =>
  (value instanceof Shown ? value.text : String(value ?? ''))
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/\s+/g, ' ')
    .trim();

type Column = Exclude<keyof EquipmentLoadRow, 'row' | 'sheet'>;

const HEADINGS: Record<Column, (h: string) => boolean> = {
  code: (h) => h === 'kod',
  name: (h) => h === 'ad' || h === 'takim adi' || h === 'ekipman adi',
  asset_type: (h) => h === 'tip',
  category: (h) => h === 'kategori',
  location: (h) => h === 'lokasyon' || h === 'yer',
  quantity: (h) => h === 'adet',
  description: (h) => h === 'aciklama' || h === 'not',
  serial_no: (h) => h === 'seri no',
  needs_calibration: (h) => h === 'kalibrasyon gerekli',
  calibrated_on: (h) => h === 'son kalibrasyon',
  calibration_due_on: (h) => h === 'sonraki kalibrasyon',
};
const COLUMNS = Object.keys(HEADINGS) as Column[];
const NEEDED: Column[] = ['code', 'name', 'quantity'];
/** The headings as the list is to be written; shown to the user. */
export const COLUMN_NAMES: Record<Column, string> = {
  code: 'Kod',
  name: 'Ad',
  asset_type: 'Tip',
  category: 'Kategori',
  location: 'Lokasyon',
  quantity: 'Adet',
  description: 'Açıklama',
  serial_no: 'Seri No',
  needs_calibration: 'Kalibrasyon Gerekli',
  calibrated_on: 'Son Kalibrasyon',
  calibration_due_on: 'Sonraki Kalibrasyon',
};
const DATES = new Set<Column>(['calibrated_on', 'calibration_due_on']);
const HEADING_ROWS = 30;

const two = (n: number) => String(n).padStart(2, '0');

/**
 * One cell of the list: `value` as every column reads it, and `day` when Excel
 * holds a date in it, for the two date columns.
 */
export interface ListCell {
  value: unknown;
  /** 30.12.2026 */
  day?: string;
}

/** What a cell holds, as text for the backend. */
function text(cell: ListCell | undefined, column: Column): string {
  if (!cell) return '';
  if (DATES.has(column) && cell.day) return cell.day;
  const value = cell.value;
  // "001-73" in a cell that is not text shows as a date: sent marked, refused there.
  if (value instanceof Shown) return `${value.text} (${value.what})`;
  if (typeof value === 'boolean') return value ? 'Evet' : 'Hayır';
  return String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .trim();
}

/** What became of one sheet of the file. */
export interface SheetReport {
  name: string;
  /** Rows sent to be checked; null when the sheet was not read. */
  rows: number | null;
  /** Why the sheet was not read. */
  problem: string;
}

export interface EquipmentFile {
  rows: EquipmentLoadRow[];
  sheets: SheetReport[];
}

type Read = { rows: EquipmentLoadRow[] } | { problem: string } | null;

/**
 * The rows of one sheet; a problem when it cannot be read as a tool list;
 * null when it holds nothing.
 */
export function readEquipmentSheet(sheet: string, cells: ListCell[][]): Read {
  const blank = (cell: ListCell | undefined) => !cell || text(cell, 'code') === '';
  if (!cells.some((line) => (line ?? []).some((cell) => !blank(cell)))) return null;
  for (let top = 0; top < Math.min(cells.length, HEADING_ROWS); top += 1) {
    const headings = Array.from(cells[top] ?? [], (cell) => heading(cell?.value));
    const found = Object.fromEntries(
      COLUMNS.map((key) => [key, headings.flatMap((h, i) => (HEADINGS[key](h) ? [i] : []))]),
    ) as Record<Column, number[]>;
    if (NEEDED.some((key) => found[key].length === 0)) continue;
    const twice = COLUMNS.find((key) => found[key].length > 1);
    if (twice) return { problem: `iki "${COLUMN_NAMES[twice]}" sütunu var` };
    const rows: EquipmentLoadRow[] = [];
    for (let r = top + 1; r < cells.length; r += 1) {
      const line = cells[r] ?? [];
      const values = Object.fromEntries(
        COLUMNS.map((key) => [key, found[key].length ? text(line[found[key][0]!], key) : '']),
      ) as Record<Column, string>;
      // A row nobody wrote on is not a row; one with anything on it is sent.
      if (COLUMNS.every((key) => values[key] === '')) continue;
      rows.push({ row: r + 1, sheet, ...values });
    }
    return { rows };
  }
  return { problem: '"Kod", "Ad" ve "Adet" başlıkları bulunamadı' };
}

/** A cell as readEquipmentSheet takes it. */
export function listCell(
  cell: SheetCell | undefined,
  isDate: (format: string) => boolean,
): ListCell {
  const value = cellValue(cell, isDate);
  if (cell?.v instanceof Date && cell.v.getUTCFullYear() >= 1901) {
    const day = cell.v;
    return {
      value,
      day: `${two(day.getUTCDate())}.${two(day.getUTCMonth() + 1)}.${day.getUTCFullYear()}`,
    };
  }
  return { value };
}

/**
 * Every row of the file that says something, and what was done with each
 * sheet. Throws a message for the user when no sheet can be read.
 */
export async function readEquipmentFile(file: File): Promise<EquipmentFile> {
  const XLSX = await import('xlsx');
  let workbook;
  try {
    workbook = XLSX.read(new Uint8Array(await file.arrayBuffer()), {
      type: 'array',
      // Formats and stubs: to tell a date, a percent or an uncalculated
      // formula from what a person typed.
      cellNF: true,
      cellDates: true,
      sheetStubs: true,
    });
  } catch {
    throw new Error('Dosya okunamadı. Geçerli bir Excel dosyası seçin.');
  }
  const isDate = (format: string) => XLSX.SSF.is_date(format);
  const rows: EquipmentLoadRow[] = [];
  const sheets: SheetReport[] = [];
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet?.['!ref']) continue;
    const range = XLSX.utils.decode_range(sheet['!ref']);
    const cells: ListCell[][] = [];
    // From row 1, so a row's number here is its number in Excel.
    for (let r = 0; r <= range.e.r; r += 1) {
      const line: ListCell[] = [];
      for (let c = range.s.c; c <= range.e.c; c += 1) {
        line.push(
          listCell(sheet[XLSX.utils.encode_cell({ r, c })] as SheetCell | undefined, isDate),
        );
      }
      cells.push(line);
    }
    const read = readEquipmentSheet(name, cells);
    if (!read) continue;
    if ('problem' in read) {
      sheets.push({ name, rows: null, problem: read.problem });
      continue;
    }
    sheets.push({ name, rows: read.rows.length, problem: '' });
    rows.push(...read.rows);
  }
  if (!sheets.some((sheet) => sheet.rows !== null)) {
    throw new Error('Dosyada "Kod", "Ad" ve "Adet" sütunları olan bir sayfa bulunamadı.');
  }
  if (rows.length === 0) throw new Error('Dosyada okunacak satır yok.');
  return { rows, sheets };
}
