import type { CountRow } from '@/api/warehouse/jobParts';

// The filled count list, read by its headings: every sheet with a "Ref", an
// "İş no" and a "SAYILAN" column. A row with a Ref is a line the app knows and
// is always sent (an empty count means "not looked at", which the backend
// keeps apart from zero). A row without one ("YENİ") is a part written in by
// hand and is sent only when something was written on it.
//
// Nothing is guessed: a count Excel turned into a date, a percent or a formula
// is sent as text the backend refuses, and a sheet that cannot be read is
// named to the user instead of being passed over.

/**
 * A cell that shows something other than a plain value: Excel made a date of
 * "2.5" or "1-2", or it is a percent, an error, a formula nobody calculated.
 */
export class Shown {
  constructor(
    /** What the cell shows. */
    readonly text: string,
    readonly what: 'tarih' | 'saat' | 'yüzde' | 'hata' | 'formül, değeri yok',
  ) {}
}

const plain = (value: unknown) => (value instanceof Shown ? value.text : String(value ?? ''));

/** A heading as it is compared: lower case, single spaces, no Turkish marks. */
const heading = (value: unknown) =>
  plain(value)
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/\s+/g, ' ')
    .trim();

const HEADINGS = {
  ref: (h: string) => h === 'ref',
  job: (h: string) => h === 'is no',
  kind: (h: string) => h === 'tur',
  description: (h: string) => h.startsWith('parca'),
  counted: (h: string) => h.startsWith('sayilan'),
  place: (h: string) => h === 'yer',
  note: (h: string) => h === 'not',
};
type Column = keyof typeof HEADINGS;
const COLUMNS = Object.keys(HEADINGS) as Column[];
const NEEDED: Column[] = ['ref', 'job', 'counted'];
const NAMES: Record<Column, string> = {
  ref: 'Ref',
  job: 'İş no',
  kind: 'Tür',
  description: 'Parça / resim no',
  counted: 'SAYILAN',
  place: 'YER',
  note: 'NOT',
};

/** The sheet that explains the list; its example row is not a count. */
const LEGEND_SHEETS = new Set(['aciklama']);
const NEW_WORDS = new Set(['', 'yeni', 'new', '-']);
const HEADING_ROWS = 30;

/**
 * A count cell as the backend reads it. Text follows Turkish writing ("2,5");
 * "1.234" could be either 1234 or 1,234, and a date or a formula is not a
 * count at all: those are sent as text the backend refuses, saying why.
 */
export function countText(value: unknown): string {
  if (typeof value === 'number') return String(value);
  if (value instanceof Shown) return `${value.text} (${value.what})`;
  // Spaces inside stay: "1 2" must not turn into 12.
  const text = String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .trim();
  if (/^-?(\d+|\d{1,3}(\.\d{3})+),\d+$/.test(text)) {
    return text.replace(/\./g, '').replace(',', '.');
  }
  return /^-?\d{1,3}(\.\d{3})+$/.test(text) ? `${text} (bin mi ondalık mı?)` : text;
}

/** What became of one sheet of the file. */
export interface SheetReport {
  name: string;
  /** Rows sent to be checked; null when the sheet was not read. */
  rows: number | null;
  /** Rows with something in the count column. */
  counted: number;
  /** Why the sheet was not read. */
  problem: string;
}

export interface CountFile {
  rows: CountRow[];
  sheets: SheetReport[];
}

type Read = { rows: CountRow[] } | { problem: string } | null;

/**
 * The rows of one sheet; a problem when it cannot be read as a count list;
 * null when it is the legend or holds nothing.
 */
export function readCountSheet(sheet: string, cells: unknown[][]): Read {
  if (LEGEND_SHEETS.has(heading(sheet))) return null;
  if (!cells.some((line) => (line ?? []).some((cell) => plain(cell).trim() !== ''))) return null;
  for (let top = 0; top < Math.min(cells.length, HEADING_ROWS); top += 1) {
    const headings = Array.from(cells[top] ?? [], heading);
    const found = Object.fromEntries(
      COLUMNS.map((key) => [key, headings.flatMap((h, i) => (HEADINGS[key](h) ? [i] : []))]),
    ) as Record<Column, number[]>;
    if (NEEDED.some((key) => found[key].length === 0)) continue;
    const twice = COLUMNS.find((key) => found[key].length > 1);
    if (twice) return { problem: `iki "${NAMES[twice]}" sütunu var` };
    const rows: CountRow[] = [];
    for (let r = top + 1; r < cells.length; r += 1) {
      const line = cells[r] ?? [];
      const cell = (key: Column) => (found[key].length ? (line[found[key][0]!] ?? '') : '');
      const text = (key: Column) => plain(cell(key)).trim();
      // A job no or a part no Excel turned into a date ("001-73" shows as
      // "Oca.73") is marked like a count, so the backend refuses it instead
      // of saving what the cell shows.
      const typed = (key: Column) => {
        const value = cell(key);
        return value instanceof Shown ? `${value.text} (${value.what})` : text(key);
      };
      const isNew = NEW_WORDS.has(heading(cell('ref')));
      const written = (['kind', 'description', 'counted', 'place', 'note'] as const).some(
        (key) => text(key) !== '',
      );
      if (isNew && !written) continue;
      rows.push({
        row: r + 1,
        sheet,
        ref: isNew ? '' : text('ref'),
        job_no: typed('job'),
        kind: text('kind'),
        description: typed('description'),
        counted: text('counted') === '' ? '' : countText(cell('counted')),
        place: text('place'),
        note: text('note'),
      });
    }
    return { rows };
  }
  return { problem: '"Ref", "İş no" ve "SAYILAN" başlıkları bulunamadı' };
}

const two = (n: number) => String(n).padStart(2, '0');

export interface SheetCell {
  t?: string;
  v?: unknown;
  w?: string;
  z?: string | number;
  f?: string;
}

/** One cell as readCountSheet takes it: its value, or what it shows when that is not a plain value. */
export function cellValue(
  cell: SheetCell | undefined,
  isDate: (format: string) => boolean,
): unknown {
  if (!cell) return '';
  const format = String(cell.z ?? 'General');
  if (cell.t === 'e') return new Shown(cell.w ?? '#HATA', 'hata');
  if (cell.t === 'z') {
    return cell.f === undefined ? '' : new Shown(`=${cell.f}`, 'formül, değeri yok');
  }
  if (cell.v instanceof Date) {
    const day = cell.v;
    const clock = day.getUTCFullYear() < 1901;
    const shown =
      cell.w ??
      (clock
        ? `${day.getUTCHours()}:${two(day.getUTCMinutes())}`
        : `${two(day.getUTCDate())}.${two(day.getUTCMonth() + 1)}.${day.getUTCFullYear()}`);
    return new Shown(shown, clock ? 'saat' : 'tarih');
  }
  if (cell.t === 'n' && isDate(format)) return new Shown(cell.w ?? String(cell.v), 'tarih');
  if (cell.t === 'n' && format.includes('%')) return new Shown(cell.w ?? String(cell.v), 'yüzde');
  return cell.v ?? '';
}

/**
 * Every row of the file that says something, and what was done with each
 * sheet. Throws a message for the user when no sheet can be read.
 */
export async function readCountFile(file: File): Promise<CountFile> {
  const XLSX = await import('xlsx');
  let workbook;
  try {
    workbook = XLSX.read(new Uint8Array(await file.arrayBuffer()), {
      type: 'array',
      // Formats and stubs: to tell a date, a percent or an uncalculated
      // formula from the number a person typed.
      cellNF: true,
      cellDates: true,
      sheetStubs: true,
    });
  } catch {
    throw new Error('Dosya okunamadı. Geçerli bir Excel dosyası seçin.');
  }
  const isDate = (format: string) => XLSX.SSF.is_date(format);
  const rows: CountRow[] = [];
  const sheets: SheetReport[] = [];
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet?.['!ref']) continue;
    const range = XLSX.utils.decode_range(sheet['!ref']);
    const cells: unknown[][] = [];
    // From row 1, so a row's number here is its number in Excel.
    for (let r = 0; r <= range.e.r; r += 1) {
      const line: unknown[] = [];
      for (let c = range.s.c; c <= range.e.c; c += 1) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })] as SheetCell | undefined;
        line.push(cellValue(cell, isDate));
      }
      cells.push(line);
    }
    const read = readCountSheet(name, cells);
    if (!read) continue;
    if ('problem' in read) {
      sheets.push({ name, rows: null, counted: 0, problem: read.problem });
      continue;
    }
    sheets.push({
      name,
      rows: read.rows.length,
      counted: read.rows.filter((row) => row.counted !== '').length,
      problem: '',
    });
    rows.push(...read.rows);
  }
  if (!sheets.some((sheet) => sheet.rows !== null)) {
    throw new Error('Dosyada "Ref", "İş no" ve "SAYILAN" sütunları olan bir sayfa bulunamadı.');
  }
  if (rows.length === 0) throw new Error('Dosyada okunacak satır yok.');
  return { rows, sheets };
}
