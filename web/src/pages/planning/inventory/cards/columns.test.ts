import type { Item } from '@/api/procurement/items';
import { itemColumnsWith, stockMeasure } from './columns';

const hiddenBelow = (columns: ReturnType<typeof itemColumnsWith>, key: string) =>
  columns.find((column) => column.key === key)?.hideBelow;

describe('itemColumnsWith', () => {
  it('a laptop does without Durum and Mamul while the list is not filtered on them', () => {
    const columns = itemColumnsWith();
    expect(hiddenBelow(columns, 'is_active')).toBe(1700);
    expect(hiddenBelow(columns, 'finished_quantity')).toBe(1700);
  });

  it('a column the list is filtered on stays on screen at any width', () => {
    // Durum = Tümü / Pasif: which card is inactive has to be readable.
    const durum = itemColumnsWith({ keep: ['is_active'] });
    expect(hiddenBelow(durum, 'is_active')).toBeUndefined();
    expect(hiddenBelow(durum, 'finished_quantity')).toBe(1700);
    // Depo = Mamul: the amount filtered on.
    const mamul = itemColumnsWith({ keep: ['finished_quantity'], fason: true });
    expect(hiddenBelow(mamul, 'finished_quantity')).toBeUndefined();
    expect(hiddenBelow(mamul, 'is_active')).toBe(1700);
  });

  it('Fasonda sits after Mamul when it is asked for', () => {
    const keys = itemColumnsWith({ fason: true }).map((column) => column.key);
    expect(keys.indexOf('fason_quantity')).toBe(keys.indexOf('finished_quantity') + 1);
    expect(itemColumnsWith().map((column) => column.key)).not.toContain('fason_quantity');
  });

  it('Excel gets what the quantities are counted in, since its cells are bare numbers', () => {
    for (const options of [{}, { fason: true }, { keep: ['is_active'] }]) {
      const measure = itemColumnsWith(options).find((column) => column.key === 'stock_measure');
      expect(measure?.exportOnly).toBe(true);
      expect(measure?.exportValue).toBe(stockMeasure);
    }
  });
});

describe('stockMeasure', () => {
  const card = (over: Partial<Item>) => ({ id: 1, code: 'X', name: 'X', ...over }) as Item;

  it('a bar card is totalled in metres and a plate card in kg, whatever the card unit says', () => {
    expect(stockMeasure(card({ unit_label: 'KG', piece_stock: { kind: 'boy', places: {} } }))).toBe(
      'm',
    );
    expect(
      stockMeasure(card({ unit_label: 'Adet', piece_stock: { kind: 'plate', places: {} } })),
    ).toBe('kg');
  });

  it('any other card is counted in its own unit', () => {
    expect(stockMeasure(card({ unit_label: 'Adet', piece_stock: null }))).toBe('Adet');
    expect(stockMeasure(card({ unit: 'kg' }))).toBe('kg');
    expect(stockMeasure(card({}))).toBe('');
  });
});
