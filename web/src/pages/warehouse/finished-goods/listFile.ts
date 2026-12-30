import type { ListRow } from '@/api/warehouse/finishedGoods';
import { cellValue, countText, Shown, type SheetCell } from '../job-parts/countFile';

// The Mamul list, read by its headings: every sheet with an "İş no", an
// "Açıklama" and an "Adet" column is a list. Other sheets (a summary, a page
// of questions) are named to the user and not read.
//
// Nothing is guessed: an amount Excel turned into a date, a percent or a
// formula is sent as text the backend refuses, and so is a job no that shows
// as a date. The user is told which sheet was read, how many rows it gave and
// which sheets were left out.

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
  customer: (h: string) => h.startsWith('musteri'),
  section: (h: string) => h.startsWith('ekipman'),
  job: (h: string) => h === 'is no',
  description: (h: string) => h === 'aciklama',
  packages: (h: string) => h === 'paket',
  quantity: (h: string) => h === 'adet',
  unit: (h: string) => h === 'birim kg',
  total: (h: string) => h === 'toplam kg',
  place: (h: string) => h === 'yer',
  note: (h: string) => h === 'not',
  source: (h: string) => h === 'kaynak dosya',
  sourceRow: (h: string) => h === 'kaynak satiri',
};
type Column = keyof typeof HEADINGS;
const COLUMNS = Object.keys(HEADINGS) as Column[];
const NEEDED: Column[] = ['job', 'description', 'quantity'];
const NAMES: Record<Column, string> = {
  customer: 'Müşteri',
  section: 'Ekipman',
  job: 'İş no',
  description: 'Açıklama',
  packages: 'Paket',
  quantity: 'Adet',
  unit: 'Birim kg',
  total: 'Toplam kg',
  place: 'Yer',
  note: 'Not',
  source: 'Kaynak dosya',
  sourceRow: 'Kaynak satırı',
};
type Amount = 'packages' | 'quantity' | 'unit' | 'total';
/** What makes a row a row: a line with none of these written is not sent. */
const WRITTEN: Column[] = [
  'customer',
  'section',
  'job',
  'description',
  'packages',
  'quantity',
  'unit',
  'total',
  'place',
  'note',
];
/** Headings the list may have for the reader's use; the app works both out itself. */
const NOT_NEEDED = new Set(['sira', 'sira no', 'is uygulamada var mi']);
const HEADING_ROWS = 30;

/** What became of one sheet of the file. */
export interface ListSheet {
  name: string;
  /** Rows sent to be checked; null when the sheet was not read. */
  rows: number | null;
  /** Columns with something in them under a heading the app does not know: not sent. */
  unread: string[];
}

export interface ListFile {
  rows: ListRow[];
  sheets: ListSheet[];
}

type Read = { rows: ListRow[]; unread: string[] } | { problem: string } | null;

/**
 * The rows of one sheet; a problem when its headings cannot be told apart;
 * null when it is not a list (none of its first rows holds the three needed
 * headings).
 */
export function readListSheet(cells: unknown[][]): Read {
  for (let top = 0; top < Math.min(cells.length, HEADING_ROWS); top += 1) {
    const headings = Array.from(cells[top] ?? [], heading);
    const found = Object.fromEntries(
      COLUMNS.map((key) => [key, headings.flatMap((h, i) => (HEADINGS[key](h) ? [i] : []))]),
    ) as Record<Column, number[]>;
    if (NEEDED.some((key) => found[key].length === 0)) continue;
    const twice = COLUMNS.find((key) => found[key].length > 1);
    if (twice) return { problem: `iki "${NAMES[twice]}" sütunu var` };
    const rows: ListRow[] = [];
    for (let r = top + 1; r < cells.length; r += 1) {
      const line = cells[r] ?? [];
      const cell = (key: Column) => (found[key].length ? (line[found[key][0]!] ?? '') : '');
      const text = (key: Column) => plain(cell(key)).trim();
      if (!WRITTEN.some((key) => text(key) !== '')) continue;
      // A job no Excel turned into a date ("001-73" shows as "Oca.73") is
      // marked, so the backend refuses it instead of saving what the cell shows.
      // So is any other text cell: "1-2" as a place would be kept as "2-Jan".
      const typed = (key: Column) => {
        const value = cell(key);
        return value instanceof Shown ? `${value.text} (${value.what})` : text(key);
      };
      const amount = (key: Amount) => (text(key) === '' ? '' : countText(cell(key)));
      const from = text('source');
      const fromRow = text('sourceRow');
      rows.push({
        row: r + 1,
        source: [from, fromRow ? `satır ${fromRow}` : ''].filter(Boolean).join(' '),
        customer: typed('customer'),
        section: typed('section'),
        job_no: typed('job'),
        description: typed('description'),
        packages: amount('packages'),
        quantity: amount('quantity'),
        unit_weight_kg: amount('unit'),
        total_weight_kg: amount('total'),
        place: typed('place'),
        note: typed('note'),
      });
    }
    const known = new Set(COLUMNS.flatMap((key) => found[key]));
    // Not Math.max(...): a sheet formatted to its last row has a million lines.
    const width = cells.reduce((most, line) => Math.max(most, line?.length ?? 0), 0);
    const unread: string[] = [];
    for (let i = 0; i < width; i += 1) {
      if (known.has(i) || NOT_NEEDED.has(headings[i] ?? '')) continue;
      if (!cells.slice(top + 1).some((line) => plain(line?.[i]).trim() !== '')) continue;
      unread.push(plain(cells[top]?.[i]).trim() || `başlıksız ${i + 1}. sütun`);
    }
    return { rows, unread };
  }
  return null;
}

/**
 * Every row of the file that says something, and what was done with each
 * sheet. Throws a message for the user when no sheet can be read.
 */
export async function readListFile(file: File): Promise<ListFile> {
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
  const rows: ListRow[] = [];
  const sheets: ListSheet[] = [];
  for (const [index, tab] of workbook.SheetNames.entries()) {
    const sheet = workbook.Sheets[tab];
    // A hidden sheet is read like any other; the user has to know it is there.
    const name = workbook.Workbook?.Sheets?.[index]?.Hidden ? `${tab} (gizli)` : tab;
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
    const read = readListSheet(cells);
    if (!read) {
      sheets.push({ name, rows: null, unread: [] });
    } else if ('problem' in read) {
      // Never passed over while another sheet is saved: it is a list too.
      throw new Error(`"${name}" sayfası okunamadı: ${read.problem}.`);
    } else {
      sheets.push({ name, rows: read.rows.length, unread: read.unread });
      rows.push(...read.rows);
    }
  }
  const lists = sheets.filter((sheet) => sheet.rows !== null);
  if (lists.length === 0) {
    throw new Error('Dosyada "İş no", "Açıklama" ve "Adet" sütunları olan bir sayfa bulunamadı.');
  }
  // Two list sheets would be added together; a list and its copy on a second
  // sheet would then be in twice. One list per file, said plainly.
  if (lists.length > 1) {
    throw new Error(
      `Dosyada birden çok liste sayfası var (${lists.map((sheet) => sheet.name).join(', ')}). ` +
        'Tek bir liste sayfası bırakıp yeniden seçin.',
    );
  }
  if (rows.length === 0) throw new Error('Dosyada okunacak satır yok.');
  return { rows, sheets };
}
