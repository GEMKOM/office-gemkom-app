import type { PlanReadinessItem, PlanRemnantClaim } from '@/api/manufacturing/cuttingPlans';
import { checkRows, missingText } from './PlanDetailModal';

const item = (over: Partial<PlanReadinessItem> = {}): PlanReadinessItem =>
  ({
    item_id: 5,
    item_code: 'BR-40',
    item_name: 'Boru 40x40',
    length_mm: 2580,
    length_label: '2,58 m',
    needed: 1,
    ready: 0,
    missing: 1,
    from_stock: 1,
    from_stock_ready: 0,
    to_buy: 0,
    to_buy_received: 0,
    lots: [],
    pieces: [{ label: 'Kiriş', length_mm: 1000, count: 2 }],
    purchase: [],
    ...over,
  }) as PlanReadinessItem;

const claim = (over: Partial<PlanRemnantClaim> = {}): PlanRemnantClaim => ({
  source_session: 'LC-0036',
  bar_index: 1,
  item_code: 'BR-40',
  length_mm: 2580,
  length_label: '2,58 m',
  needed_mm: 2006,
  status: 'waiting',
  reason: '',
  ...over,
});

describe('checkRows with other plans’ remnants', () => {
  it('lists a remnant still to come as awaited, not as missing stock', () => {
    const rows = checkRows([item()], [claim()]);
    expect(rows.map((r) => r.source)).toEqual(['LC-0036 firesi (LC-0036 imalata verilince gelir)']);
    expect(rows[0]!.selectable).toBe(false);
  });

  it('says why a broken one will not do', () => {
    const rows = checkRows([item()], [claim({ status: 'broken', reason: 'firesi gelmeyecek: hurda' })]);
    expect(rows[0]!.source).toBe('LC-0036 firesi: firesi gelmeyecek: hurda');
  });

  it('a held one is a lot like any other (no extra row)', () => {
    const rows = checkRows([item({ from_stock_ready: 1, ready: 1, missing: 0 })], [claim({ status: 'held' })]);
    expect(rows).toEqual([]);
  });
});

describe('checkRows: only bars in hand can be ticked (LC-0033, 2026-12-21)', () => {
  const lot = {
    piece_id: 1622,
    length_mm: 330,
    warehouse: 'Hammadde',
    location: null,
    heat_number: null,
    source: 'stock' as const,
    count: 1,
  };

  it('a held lot can be ticked; bars to buy or not found cannot', () => {
    const rows = checkRows([
      item({ from_stock: 2, from_stock_ready: 1, lots: [lot] }),
      item({
        item_id: 6,
        item_code: 'BR-50',
        length_mm: 600,
        length_label: '0,6 m',
        from_stock: 0,
        to_buy: 1,
        purchase: [{ status: 'to_buy', label: 'Satın Alma Bekliyor', bars: 1 }],
      }),
    ]);
    expect(rows.map((r) => [r.source, r.selectable])).toEqual([
      ['Stoktan', true],
      ['Stoktan (bulunamadı)', false],
      ['Satın alınacak · Satın Alma Bekliyor', false],
    ]);
  });

  it('bars already given show as given, not as missing', () => {
    const rows = checkRows([item({ needed: 2, from_stock: 2, from_stock_ready: 2, given: 1, lots: [lot] })]);
    expect(rows.map((r) => [r.source, r.count, r.selectable])).toEqual([
      ['Stoktan', 1, true],
      ['İmalata verildi', 1, false],
    ]);
  });

  it('missingText names what is not in hand yet', () => {
    const items = [
      item({ missing: 1 }),
      item({ item_code: 'BR-50', length_label: '0,6 m', missing: 2 }),
      item({ item_code: 'BR-60', missing: 0 }),
    ];
    expect(missingText(items)).toBe('BR-40 2,58 m × 1, BR-50 0,6 m × 2');
    expect(missingText(items, 1)).toBe('BR-40 2,58 m × 1 ve 2 boy daha');
  });
});
