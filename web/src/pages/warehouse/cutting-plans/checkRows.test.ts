import type { PlanReadinessItem, PlanRemnantClaim } from '@/api/manufacturing/cuttingPlans';
import { checkRows } from './PlanDetailModal';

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
    expect(rows.map((r) => r.source)).toEqual(['LC-0036 artığı (kesimden sonra gelir)']);
  });

  it('says why a broken one will not do', () => {
    const rows = checkRows([item()], [claim({ status: 'broken', reason: 'artığı gelmeyecek: hurda' })]);
    expect(rows[0]!.source).toBe('LC-0036 artığı: artığı gelmeyecek: hurda');
  });

  it('a held one is a lot like any other (no extra row)', () => {
    const rows = checkRows([item({ from_stock_ready: 1, ready: 1, missing: 0 })], [claim({ status: 'held' })]);
    expect(rows).toEqual([]);
  });
});
