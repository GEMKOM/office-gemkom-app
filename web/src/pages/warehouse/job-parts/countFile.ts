import type { CountRow } from '@/api/warehouse/jobParts';

// The filled count list, read by its headings: every sheet with a "Ref", an
// "İş no" and a "SAYILAN" column. A row with a Ref is a line the app knows and
// is always sent (an empty count means "not looked at", which the backend
// keeps apart from zero). A row without one ("YENİ") is a part written in by
// hand and is sent only when something was written on it.

const lower = (value: unknown) =>
  String(value ?? '')
    .trim()
    .toLocaleLowerCase('tr-TR');

const HEADINGS: Record<string, (heading: string) => boolean> = {
  ref: (h) => h === 'ref',
  job: (h) => h === 'iş no',
  kind: (h) => h === 'tür',
  description: (h) => h.startsWith('parça'),
  counted: (h) => h.startsWith('sayılan'),
  place: (h) => h === 'yer',
  note: (h) => h === 'not',
};

/** The sheet that explains the list; its example row is not a count. */
const LEGEND_SHEETS = new Set(['açıklama']);
const NEW_WORDS = new Set(['', 'yeni', 'new', '-']);

/**
 * A count cell as the backend reads it. Text follows Turkish writing ("2,5");
 * "1.234" could be either 1234 or 1,234, so it is left unreadable on purpose.
 */
export function countText(value: unknown): string {
  if (typeof value === 'number') return String(value);
  // Spaces inside stay: "1 2" must not turn into 12.
  const text = String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .trim();
  if (text.includes(',')) {
    return /^-?(\d+|\d{1,3}(\.\d{3})+),\d+$/.test(text)
      ? text.replace(/\./g, '').replace(',', '.')
      : `${text}?`;
  }
  return /^-?\d{1,3}(\.\d{3})+$/.test(text) ? `${text}?` : text;
}

/** The rows of one sheet, or null when it is not a count list. */
export function readCountSheet(sheet: string, cells: unknown[][]): CountRow[] | null {
  if (LEGEND_SHEETS.has(lower(sheet))) return null;
  for (let top = 0; top < Math.min(cells.length, 10); top += 1) {
    const headings = Array.from(cells[top] ?? [], lower);
    const at = Object.fromEntries(
      Object.entries(HEADINGS).map(([key, is]) => [key, headings.findIndex(is)]),
    ) as Record<keyof typeof HEADINGS, number>;
    if (at.ref! < 0 || at.job! < 0 || at.counted! < 0) continue;
    const rows: CountRow[] = [];
    for (let r = top + 1; r < cells.length; r += 1) {
      const line = cells[r] ?? [];
      const cell = (key: string) => (at[key]! < 0 ? '' : (line[at[key]!] ?? ''));
      const text = (key: string) => String(cell(key)).trim();
      const isNew = NEW_WORDS.has(lower(cell('ref')));
      const written = ['description', 'counted', 'place', 'note'].some((key) => text(key) !== '');
      if (isNew && !written) continue;
      rows.push({
        row: r + 1,
        sheet,
        ref: isNew ? '' : text('ref'),
        job_no: text('job'),
        kind: text('kind'),
        description: text('description'),
        counted: text('counted') === '' ? '' : countText(cell('counted')),
        place: text('place'),
        note: text('note'),
      });
    }
    return rows;
  }
  return null;
}

/** Every row of the file that says something. Throws a message for the user when there is none. */
export async function readCountFile(file: File): Promise<CountRow[]> {
  const XLSX = await import('xlsx');
  let workbook;
  try {
    workbook = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
  } catch {
    throw new Error('Dosya okunamadı. Geçerli bir Excel dosyası seçin.');
  }
  let lists = 0;
  const rows: CountRow[] = [];
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;
    const found = readCountSheet(
      name,
      XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: true }),
    );
    if (!found) continue;
    lists += 1;
    rows.push(...found);
  }
  if (lists === 0) {
    throw new Error('Dosyada "Ref", "İş no" ve "SAYILAN" sütunları bulunamadı.');
  }
  if (rows.length === 0) throw new Error('Dosyada okunacak satır yok.');
  return rows;
}
