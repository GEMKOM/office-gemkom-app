import type { PlanningRequest } from '@/api/planning/planningRequests';
import type { SizeParts } from '@/api/types';
import { toDate } from '@/lib/format';
import { sizePartsText } from '@/lib/sizeParts';

/** One line of the check as the modal shows it. */
export interface StockCheckLine {
  code: string;
  name: string;
  jobNo: string;
  requested: number;
  /** A plate / bar line's size, pieces first ("3 adet × 0,05 m" / "toplam 0,15 m"); null otherwise. */
  size?: SizeParts | null;
  unit: string;
  /** What Hammadde holds; null for plate / bar lines (stocked as pieces). */
  hammadde: number | null;
  /** Typed so far while the check is open, recorded once it is done. */
  found: number;
  /** Why a line has no Hammadde figure (plate / bar). */
  note: string;
}

export interface StockCheckSheet {
  number: string;
  title: string;
  /** The jobs the lines are for, in order of first appearance. */
  jobNos: string[];
  requestedBy: string;
  neededDate: string | null;
  priority: string;
  status: string;
  description: string;
  lines: StockCheckLine[];
}

/** The request's header plus its lines, shared by the Excel and the print copy. */
export function buildStockCheckSheet(
  request: PlanningRequest,
  lines: StockCheckLine[],
  priority: string,
): StockCheckSheet {
  const jobNos = [...new Set(lines.map((line) => line.jobNo).filter(Boolean))];
  return {
    number: request.request_number || String(request.id),
    title: request.title || '',
    jobNos,
    requestedBy: request.created_by_full_name || request.created_by_username || '',
    neededDate: request.needed_date || null,
    priority,
    status: request.status_label || request.status || '',
    description: (request.description || '').trim(),
    lines,
  };
}

export const STOCK_CHECK_COLUMNS = [
  '#',
  'Stok Kodu',
  'Malzeme',
  'İş No',
  'Adet × Ölçü',
  'Talep',
  'Birim',
  'Hammadde',
  'Stoktan Bulunan',
  'Not',
] as const;

type Cell = string | number | Date;

/** The sheet as rows: a header block, a blank row, then the table. Numbers stay numbers. */
export function stockCheckRows(sheet: StockCheckSheet): { header: Cell[][]; table: Cell[][] } {
  const header: Cell[][] = [
    ['Talep No', sheet.number],
    ['Başlık', sheet.title],
    ['İş No', sheet.jobNos.join(', ')],
    ['Talep Eden', sheet.requestedBy],
    ['İhtiyaç Tarihi', toDate(sheet.neededDate) ?? ''],
    ['Öncelik', sheet.priority],
    ['Durum', sheet.status],
  ];
  if (sheet.description) header.push(['Açıklama', sheet.description]);
  const table: Cell[][] = [
    [...STOCK_CHECK_COLUMNS],
    ...sheet.lines.map((line, i) => [
      i + 1,
      line.code,
      line.name,
      line.jobNo,
      sizePartsText(line.size),
      line.requested,
      line.unit,
      line.hammadde ?? '',
      line.found,
      line.note,
    ]),
  ];
  return { header, table };
}

export function stockCheckFileName(sheet: StockCheckSheet): string {
  return `stok-kontrolu_${sheet.number.replace(/[^A-Za-z0-9_-]+/g, '_')}`;
}

/** One .xlsx per request: the header block, then one row per line. */
export async function exportStockCheckExcel(sheet: StockCheckSheet): Promise<void> {
  const { header, table } = stockCheckRows(sheet);
  // SheetJS stays out of the page bundle until the first export.
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet([...header, [], ...table], { cellDates: true });
  ws['!cols'] = [6, 18, 40, 12, 36, 12, 8, 12, 16, 28].map((wch) => ({ wch }));
  ws['!merges'] = header.map((_, r) => ({ s: { r, c: 1 }, e: { r, c: 6 } }));
  for (const addr of Object.keys(ws)) {
    if (addr.startsWith('!')) continue;
    const cell = ws[addr] as { v?: unknown; z?: string } | undefined;
    if (cell && cell.v instanceof Date) cell.z = 'dd.mm.yyyy';
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Stok Kontrolü');
  XLSX.writeFile(wb, `${stockCheckFileName(sheet)}.xlsx`);
}
