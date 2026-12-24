import type { CostRow, StockValueRow } from '@/api/warehouse/stockValue';
import { unitLabel } from '@/api/warehouse/stockValue';
import type { DataTableColumn } from '@/ui';

// Accounting's Excel, read by its headings: any sheet with a "Stok Kodu" and a
// cost column ("Birim maliyet …" or, on the list of priced cards, "Doğru
// maliyet …"). Only rows with a cost are taken; the backend checks them.

const lower = (value: unknown) =>
  String(value ?? '')
    .trim()
    .toLocaleLowerCase('tr-TR');

const HEADINGS: Record<string, (heading: string) => boolean> = {
  code: (h) => h === 'stok kodu',
  cost: (h) => h.startsWith('birim maliyet') || h.startsWith('doğru maliyet'),
  currency: (h) => h === 'para birimi',
  unit: (h) => h === 'hangi birim için',
  date: (h) => h === 'maliyet tarihi',
  source: (h) => h === 'kaynak',
  note: (h) => h === 'not',
};

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * A cost cell as the backend reads it. Text follows Turkish writing ("1.234,56");
 * "1.234" could be either 1234 or 1,234, so it is left unreadable on purpose.
 */
export function costText(value: unknown): string {
  if (typeof value === 'number') return String(value);
  const text = String(value ?? '').replace(/[\s\u00a0₺€$]/g, '');
  if (text.includes(',')) {
    return /^-?(\d+|\d{1,3}(\.\d{3})+),\d+$/.test(text)
      ? text.replace(/\./g, '').replace(',', '.')
      : `${text}?`;
  }
  return /^-?\d{1,3}(\.\d{3})+$/.test(text) ? `${text}?` : text;
}

/** An Excel date (serial number) or "14.10.2026" as YYYY-MM-DD; anything else as it is. */
export function dateText(value: unknown): string | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'number') {
    const day = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000);
    return Number.isNaN(day.getTime()) ? String(value) : day.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  const match = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text);
  return match ? `${match[3]}-${pad(Number(match[2]))}-${pad(Number(match[1]))}` : text;
}

/** The filled rows of one sheet, or null when it has no cost list. */
export function readCostSheet(sheet: string, cells: unknown[][]): CostRow[] | null {
  for (let top = 0; top < Math.min(cells.length, 10); top += 1) {
    const headings = Array.from(cells[top] ?? [], lower);
    const at = Object.fromEntries(
      Object.entries(HEADINGS).map(([key, is]) => [key, headings.findIndex(is)]),
    ) as Record<keyof typeof HEADINGS, number>;
    if (at.code! < 0 || at.cost! < 0) continue;
    const rows: CostRow[] = [];
    for (let r = top + 1; r < cells.length; r += 1) {
      const line = cells[r] ?? [];
      const cell = (key: string) => (at[key]! < 0 ? '' : (line[at[key]!] ?? ''));
      const text = (key: string) => String(cell(key)).trim();
      const free = lower(cell('source')) === 'maliyetsiz';
      if (text('cost') === '' && !free) continue;
      rows.push({
        row: r + 1,
        sheet,
        code: text('code'),
        unit_cost: text('cost') === '' ? '0' : costText(cell('cost')),
        currency: text('currency'),
        unit: text('unit'),
        cost_date: dateText(cell('date')),
        source: text('source'),
        note: text('note'),
      });
    }
    return rows;
  }
  return null;
}

/** Every filled cost row of the file. Throws a message for the user when there is none. */
export async function readCostFile(file: File): Promise<CostRow[]> {
  const XLSX = await import('xlsx');
  let workbook;
  try {
    workbook = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
  } catch {
    throw new Error('Dosya okunamadı. Geçerli bir Excel dosyası seçin.');
  }
  let lists = 0;
  const rows: CostRow[] = [];
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;
    const found = readCostSheet(
      name,
      XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: true }),
    );
    if (!found) continue;
    lists += 1;
    rows.push(...found);
  }
  if (lists === 0) {
    throw new Error('Dosyada "Stok Kodu" ve "Birim maliyet" sütunları bulunamadı.');
  }
  if (rows.length === 0) throw new Error('Dosyada maliyeti yazılmış satır yok.');
  return rows;
}

// ---- the list to fill in -------------------------------------------------------

export interface ListRow {
  code: string;
  name: string;
  kind: string;
  quantity: number;
  unit: string;
  costUnit: string;
  reason: string;
}

const KIND: Record<string, string> = { card: 'Kart', plate: 'Sac', boy: 'Boy' };

/** One line per card that needs a cost (it can be in several places). */
export function costListRows(rows: readonly StockValueRow[]): ListRow[] {
  const byCode = new Map<string, ListRow>();
  for (const row of rows) {
    const known = byCode.get(row.code);
    if (known) {
      known.quantity += Number(row.quantity);
      continue;
    }
    byCode.set(row.code, {
      code: row.code,
      name: row.name,
      kind: KIND[row.kind] ?? '',
      quantity: Number(row.quantity),
      unit: unitLabel(row.unit),
      costUnit: unitLabel(row.cost_units[0] ?? row.unit),
      reason: row.basis === 'none' ? 'Maliyet yok' : 'Fiyat şüpheli',
    });
  }
  return [...byCode.values()];
}

const empty = () => '';

/** The same headings accounting's first list had, so either file can be loaded. */
export const COST_LIST_COLUMNS: DataTableColumn<ListRow>[] = [
  { key: 'code', header: 'Stok Kodu' },
  { key: 'name', header: 'Stok Adı' },
  { key: 'kind', header: 'Tür' },
  { key: 'quantity', header: 'Eldeki miktar', exportFormat: '#,##0.###' },
  { key: 'unit', header: 'Miktarın birimi' },
  { key: 'reason', header: 'Neden' },
  { key: 'cost', header: 'Birim maliyet (KDV hariç)', exportValue: empty },
  { key: 'currency', header: 'Para birimi', exportValue: empty },
  { key: 'costUnit', header: 'Hangi birim için' },
  { key: 'date', header: 'Maliyet tarihi', exportValue: empty },
  { key: 'source', header: 'Kaynak', exportValue: empty },
  { key: 'note', header: 'Not', exportValue: empty },
];
