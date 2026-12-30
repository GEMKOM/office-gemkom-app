import type { Item } from '@/api/procurement/items';
import { exportColumns, itemColumnsWith, stockMeasure } from './columns';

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

  it('Toplam stands after İş Emri and is not sorted by the backend', () => {
    const columns = itemColumnsWith();
    const keys = columns.map((column) => column.key);
    expect(keys.indexOf('total_quantity')).toBe(keys.indexOf('job_area_quantity') + 1);
    expect(columns.find((column) => column.key === 'total_quantity')?.sortable).toBe(false);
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

describe('exportColumns', () => {
  const keysOf = (keys: string[]) =>
    exportColumns(itemColumnsWith().filter((column) => keys.includes(column.key))).map(
      (column) => column.key,
    );

  it('writes the columns on screen and says what the quantities are counted in', () => {
    // Excel cells are bare numbers: a bar card's are metres whatever its Birim says.
    expect(keysOf(['code', 'name', 'stock_quantity', 'job_area_quantity', 'created_at'])).toEqual([
      'code',
      'name',
      'stock_quantity',
      'job_area_quantity',
      'stock_measure',
      'created_at',
    ]);
    const measure = exportColumns(itemColumnsWith()).find((c) => c.key === 'stock_measure');
    expect(measure?.exportValue).toBe(stockMeasure);
  });

  it('the file does not depend on the page that is open: Fasonda and the piece count follow its rows', () => {
    const shown = itemColumnsWith().filter((column) =>
      ['code', 'stock_quantity', 'total_quantity', 'created_at'].includes(column.key),
    );
    const piece = (places: object) =>
      ({ id: 1, code: 'X', piece_stock: { kind: 'plate', places } }) as unknown as Item;
    const sheet = { lots: 1, pieces: 1, length_m: null, kg: '0.000', kg_unknown: true };
    const keys = (rows: Item[]) => exportColumns(shown, rows).map((column) => column.key);

    // No sac / boy card in the file: only what the quantities are counted in.
    expect(keys([{ id: 2, code: 'Y', piece_stock: null } as unknown as Item])).toEqual([
      'code',
      'stock_quantity',
      'total_quantity',
      'stock_measure',
      'created_at',
    ]);
    // A sheet somewhere in the file, on whatever page: its count is written.
    expect(keys([piece({ HAMMADDE: sheet })])).toEqual([
      'code',
      'stock_quantity',
      'total_quantity',
      'stock_measure',
      'piece_count',
      'created_at',
    ]);
    // One at a supplier: Fasonda too, or the row would read as holding nothing.
    expect(keys([piece({ FASON: sheet })])).toEqual([
      'code',
      'stock_quantity',
      'total_quantity',
      'fason_quantity',
      'stock_measure',
      'piece_count',
      'created_at',
    ]);
    // A sheet without a weight has no kg to write: its count stands for it.
    const count = exportColumns(shown, [piece({ HAMMADDE: sheet })]).find(
      (column) => column.key === 'piece_count',
    )!;
    expect(count.exportValue!(piece({ HAMMADDE: sheet, IS_EMRI: { ...sheet, pieces: 2 } }))).toBe(
      3,
    );
    expect(count.exportValue!({ id: 2, code: 'Y', piece_stock: null } as unknown as Item)).toBe('');
  });

  it('adds up without float dust', () => {
    const column = itemColumnsWith().find((c) => c.key === 'total_quantity')!;
    const card = { id: 3, stock_quantity: '0.1', job_area_quantity: '0.2' } as unknown as Item;
    expect(column.exportValue!(card)).toBe(0.3);
  });

  it('adds nothing when no quantity column is on screen', () => {
    expect(keysOf(['code', 'name'])).toEqual(['code', 'name']);
  });

  it('exports numbers and words, not what the screen draws', () => {
    const column = (key: string) => itemColumnsWith().find((c) => c.key === key)!;
    const bar = {
      id: 1,
      code: 'X',
      name: 'X',
      is_active: false,
      category_code: '0900',
      category_name: 'Deneme',
      latest_unit_price_eur: '7.75',
      latest_unit_price_source: 'po_line',
      stock_quantity: '0.00',
      job_area_quantity: '0.000',
      piece_stock: {
        kind: 'boy',
        places: {
          HAMMADDE: { lots: 1, pieces: 1, length_m: '2.500', kg: '25.000', kg_unknown: false },
          IS_EMRI: { lots: 2, pieces: 12, length_m: '66.000', kg: '660.000', kg_unknown: false },
        },
      },
    } as unknown as Item;
    expect(column('total_quantity').exportValue!(bar)).toBe(68.5);
    expect(column('stock_quantity').exportValue!(bar)).toBe(2.5);
    expect(column('is_active').exportValue!(bar)).toBe('Pasif');
    expect(column('category_code').exportValue!(bar)).toBe('0900 Deneme');
    expect(column('latest_unit_price_eur').exportValue!(bar)).toBe(7.75);
    expect(column('latest_unit_price_source').exportValue!(bar)).toBe('PO');
    const bolt = { id: 2, stock_quantity: '12.00', job_area_quantity: '3.000' } as unknown as Item;
    expect(column('total_quantity').exportValue!(bolt)).toBe(15);
  });
});
