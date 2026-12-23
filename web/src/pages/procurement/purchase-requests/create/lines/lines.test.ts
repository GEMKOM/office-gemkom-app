import type { TalepLine } from '@/api/procurement/talepLines';
import { daysBetween } from '../../../shared/dueDates';
import { exportLineColumns, lineColumns } from './lineColumns';
import { LINE_FILTER_DEFAULTS, lineParams, type LineFilters } from './linesFilters';
import { daysWaiting, overNeedText, piecesToBuy, startQty } from './lineQuantities';

const filters = (over: Partial<LineFilters>): LineFilters => ({ ...(LINE_FILTER_DEFAULTS as LineFilters), ...over });

describe('lineParams', () => {
  it('shows the lines waiting for a talep by default', () => {
    expect(lineParams(filters({}))).toEqual({ available_for_procurement: true });
  });

  it('maps Durum onto the backend filters', () => {
    expect(lineParams(filters({ status: 'not_started' }))).toEqual({ available_for_procurement: true, conversion: 'none' });
    expect(lineParams(filters({ status: 'partial' }))).toEqual({ available_for_procurement: true, conversion: 'partial' });
    expect(lineParams(filters({ status: 'in_pr' }))).toEqual({ needs_purchase: true, conversion: 'full' });
    expect(lineParams(filters({ status: 'all' }))).toEqual({ needs_purchase: true });
  });

  it('sends every filter under its backend name; ranges with one day fill both ends', () => {
    expect(
      lineParams(
        filters({
          assignee: 'none',
          planning_request_number: ' PLR-2026 ',
          item_code: '0018',
          item_name: 'civata',
          family: ['0018', '0003'],
          job_no: '254',
          created_by: '12',
          department: 'manufacturing',
          needed: { start: '2026-12-01', end: '2026-12-31' },
          created: { start: '2026-11-05', end: '' },
          ready: { start: '', end: '2026-12-02' },
          priority: 'urgent',
          critical: true,
          qty_min: '10,5',
          qty_max: 'abc',
        }),
      ),
    ).toEqual({
      available_for_procurement: true,
      procurement_assignee: 'none',
      planning_request_number: 'PLR-2026',
      item_code: '0018',
      item_name: 'civata',
      item_category: '0018,0003',
      job_no: '254',
      created_by: '12',
      department: 'manufacturing',
      needed_date_after: '2026-12-01',
      needed_date_before: '2026-12-31',
      request_created_after: '2026-11-05',
      request_created_before: '2026-11-05',
      ready_after: '2026-12-02',
      ready_before: '2026-12-02',
      request_priority: 'urgent',
      is_critical: true,
      quantity_to_purchase_min: '10.5',
    });
  });
});

describe('line quantities', () => {
  const line = (remaining: string) =>
    ({ id: 1, quantity_to_purchase: remaining, quantity_remaining_for_purchase: remaining }) as Parameters<typeof piecesToBuy>[0];

  it('counts a piece stored a little under its size, like the backend pieces_for', () => {
    // One 45 mm bar piece saved as 0.04 m when quantities had 2 decimals.
    expect(piecesToBuy(line('0.040'), 0.045)).toBe(1);
    expect(piecesToBuy(line('0.045'), 0.045)).toBe(1);
    expect(piecesToBuy(line('0.090'), 0.045)).toBe(2);
    expect(piecesToBuy(line('0.13'), 0.045)).toBe(3);
  });

  it('rounds up when the rest is more than rounding, so the need is always covered', () => {
    expect(piecesToBuy(line('24.000'), 5)).toBe(5);
    expect(piecesToBuy(line('24.000'), 6)).toBe(4);
    expect(piecesToBuy(line('4.000'), 6)).toBe(1);
    expect(piecesToBuy(line('2900.000'), 706.5)).toBe(5);
    expect(piecesToBuy(line('0.030'), 0.045)).toBe(1);
    expect(piecesToBuy(line('0.065'), 0.045)).toBe(2);
    expect(piecesToBuy(line('0'), 5)).toBe(0);
  });

  it('24 m in 5 m bars goes on the talep as 25 m, and says what was needed', () => {
    const bars = { ...line('24.000'), piece_quantity: '5', item_unit: 'metre' };
    expect(startQty(bars)).toBe(25);
    expect(overNeedText(bars)).toBe('ihtiyaç 24 metre');
    expect(overNeedText({ ...bars, piece_quantity: '6' })).toBe('');
    expect(overNeedText(line('24.000'))).toBe('');
  });

  it('a line starts with all that is left, whole pieces on a sized line', () => {
    expect(startQty(line('12.5'))).toBe(12.5);
    expect(startQty({ ...line('2900.000'), piece_quantity: '706.5' })).toBe(3532.5);
    // A bronze bar stored as 0.04 m: its one 0.045 m piece, never more than is left.
    expect(startQty({ ...line('0.040'), piece_quantity: '0.045' })).toBe(0.04);
  });

  it('days are counted on calendar days; waiting runs from release, else from the request', () => {
    const now = new Date(2026, 10, 9, 8, 30);
    expect(daysBetween('2026-11-06', now)).toBe(3);
    expect(daysWaiting({ id: 1, ready_at: '2026-11-02T23:00:00', request_created_at: '2026-10-01T09:00:00' }, now)).toBe(7);
    expect(daysWaiting({ id: 1, ready_at: null, request_created_at: '2026-11-08T09:00:00' }, now)).toBe(1);
    expect(daysWaiting({ id: 1 }, now)).toBeNull();
  });
});

describe('exportLineColumns', () => {
  const all = lineColumns({ onRequest: vi.fn(), onFiles: vi.fn(), assignees: null, onAssign: vi.fn() });
  const pick = (...keys: string[]) => keys.map((key) => all.find((column) => column.key === key)!);
  const headers = (...keys: string[]) => exportLineColumns(pick(...keys)).map((c) => c.exportHeader ?? c.header);

  it("keeps the shown columns in the user's order, the code in a column of its own once", () => {
    expect(headers('job_no', 'item_name')).toEqual(['İş No', 'Malzeme Kodu', 'Malzeme', 'Not']);
    expect(headers('item_name', 'item_code')).toEqual(['Malzeme', 'Not', 'Malzeme Kodu']);
  });

  it('writes the bars to buy as a number, a unit and pieces', () => {
    const row = {
      id: 1,
      item_name: 'IPE 140',
      item_unit: 'metre',
      quantity: '10',
      quantity_to_purchase: '10',
      quantity_remaining_for_purchase: '10',
      piece_length_mm: '6000',
      piece_quantity: '6',
      piece_count: 2,
      size_parts: { pieces: '2 adet × 6 m', total: 'toplam 12 m' },
      linear_session: 'LC-0001',
      is_critical: true,
    } as unknown as TalepLine;
    const cells = exportLineColumns(pick('item_name', 'quantity_remaining_for_purchase')).map((c) => [
      c.header,
      c.exportValue?.(row),
    ]);
    expect(Object.fromEntries(cells)).toMatchObject({
      Not: 'Kritik, Kesim planı LC-0001',
      Kalan: 12,
      Birim: 'metre',
      'Kalan (parça)': '2 boy × 6 m',
    });
  });
});
