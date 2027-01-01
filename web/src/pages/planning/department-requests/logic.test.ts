import type { DepartmentRequest } from '@/api/general/departmentRequests';
import type { PlanningRequest } from '@/api/planning/planningRequests';
import type { Item } from '@/api/procurement/items';
import {
  attachmentsFromDepartmentRequest,
  attachmentsFromPlanningRequest,
  buildFiles,
  buildItems,
  sizeOf,
  changedFields,
  csvFileName,
  detectColumnMapping,
  isClearProtected,
  itemRow,
  itemsCsv,
  lockReason,
  missingRequired,
  newAttachment,
  normalizePriority,
  normalizeTurkish,
  originalData,
  parseCsv,
  processRows,
  rejectionComments,
  rowsFromDepartmentRequest,
  rowsFromPlanningRequest,
  unresolvedCardCodes,
  withResolvedCards,
} from './logic';

const PLANNING: PlanningRequest = {
  id: 7,
  title: 'Rulman',
  description: '',
  priority: 'normal',
  needed_date: '2026-12-01',
  check_inventory: false,
  files: [{ id: 1, asset_id: 10, file_name: 'u/teklif.pdf', file_url: 'https://f/teklif.pdf' }],
  items: [
    {
      id: 101,
      item_code: 'K-1',
      item_name: 'Rulman',
      item_unit: 'adet',
      job_no: '254-01',
      quantity: '4.00',
      specifications: 'SKF',
      quantity_from_inventory: '2',
      files: [{ id: 2, asset_id: 10, file_name: 'u/teklif.pdf', file_url: 'https://f/teklif.pdf' }],
    },
    {
      id: 102,
      item_code: 'K-2',
      item_unit: 'adet',
      job_no: '254-02',
      quantity: 1,
      is_converted: true,
      quantity_in_active_prs: '1',
      is_deletable: false,
    },
  ],
};

it('normalizes priorities to what the backend takes', () => {
  expect(normalizePriority('HIGH')).toBe('urgent');
  expect(normalizePriority('low')).toBe('normal');
  expect(normalizePriority('critical')).toBe('critical');
  expect(normalizePriority(null)).toBe('normal');
});

it('reads department request items in every shape and keeps the source index', () => {
  const rows = rowsFromDepartmentRequest({
    id: 3,
    items: [
      { code: 'A', name: 'Vida', unit: 'kg', quantity: 2, job_no: 'J1', specifications: 'M8' },
      { item_code: 'B', item_name: 'Somun', item_unit: 'adet' },
    ],
  } as DepartmentRequest);
  expect(
    rows.map((r) => [r.item_code, r.item_name, r.item_unit, r.quantity, r.job_no, r.sourceIndex]),
  ).toEqual([
    ['A', 'Vida', 'kg', 2, 'J1', 0],
    ['B', 'Somun', 'adet', 1, null, 1],
  ]);
  expect(rows[0]!.specifications).toBe('M8');
});

it('resolves the stock cards of department request rows, except "Kart yok" ones', () => {
  const rows = rowsFromDepartmentRequest({
    id: 3,
    items: [
      { item_code: 'SAC-10', item_id: 12, item_name: '10 mm sac', item_unit: 'kg' },
      { item_code: 'BORU', item_name: 'Boru', item_unit: 'adet' },
      { item_code: 'VIDA', item_name: 'Vida', item_unit: 'adet' },
      { item_code: 'YOK', item_name: 'Kartsız', item_unit: 'adet' },
      { item_code: null, item_name: 'Özel conta', item_unit: 'adet', no_card: true },
    ],
  } as DepartmentRequest);
  expect(rows[0]).toMatchObject({ item_id: 12 });
  expect(rows[4]).toMatchObject({ no_card: true });
  expect(unresolvedCardCodes(rows)).toEqual(['SAC-10', 'BORU', 'VIDA', 'YOK']);

  const card = (id: number, code: string, material_class: string, unit: string) =>
    ({ id, code, name: code, unit, material_class }) as Item;
  const cards = new Map([
    ['SAC-10', card(12, 'SAC-10', 'plate', 'KG')],
    ['BORU', card(13, 'BORU', 'boy', 'Metre')],
    ['VIDA', card(14, 'VIDA', 'normal', 'Adet')],
  ]);
  const resolved = withResolvedCards(rows, cards);
  expect(resolved.map((r) => [r.item_id, r.kind, r.size_mode, r.item_unit])).toEqual([
    [12, 'plate', 'standard', 'kg'],
    [13, 'boy', 'custom', 'metre'],
    [14, null, '', 'adet'],
    [undefined, undefined, undefined, 'adet'],
    [undefined, undefined, undefined, 'adet'],
  ]);
  // The department request's own wording stays.
  expect(resolved[0]!.item_name).toBe('10 mm sac');
  expect(unresolvedCardCodes(resolved)).toEqual(['YOK']);
  // A row the planner picked again (kind set) is not overwritten.
  const picked = { ...rows[1]!, kind: null };
  expect(withResolvedCards([picked], cards)[0]).toBe(picked);
});

it('marks planning rows locked by inventory, purchase requests or conversion', () => {
  const [first, second] = rowsFromPlanningRequest(PLANNING);
  expect(first).toMatchObject({
    id: 101,
    inventoryLocked: true,
    deletable: true,
    converted: false,
  });
  expect(second).toMatchObject({ converted: true, deletable: false, prLocked: true });
  expect(lockReason(second!)).toBe('Satın alma talebine bağlı; silmek için önce talebi iptal edin');
  expect(lockReason(first!)).toBe('Ürünü Kaldır');
  expect(isClearProtected(first!)).toBe(true);
  expect(isClearProtected(second!)).toBe(true);
  expect(isClearProtected(itemRow({ item_code: 'K-9', job_no: 'J' }))).toBe(false);
});

it('builds items with legacy checks; a numeric code is still a code', () => {
  expect(buildItems([itemRow({ item_code: 'X' })])).toEqual({
    ok: false,
    error: 'Tüm ürünler için iş no gereklidir',
  });
  expect(buildItems([itemRow({ item_code: 'X', job_no: 'J', quantity: 0 })])).toEqual({
    ok: false,
    error: 'Tüm ürünler için geçerli miktar gereklidir',
  });
  expect(buildItems([itemRow({ job_no: 'J' })])).toEqual({
    ok: false,
    error: 'Tüm ürünler için ürün kodu/ID gereklidir',
  });
  const built = buildItems(
    [
      itemRow({ item_code: '42', job_no: 'J', quantity: '2.5', sourceIndex: 0, id: 9 }),
      itemRow({ item_code: 'K-1', item_name: ' Vida ', job_no: 'J', specifications: 'M8' }),
    ],
    { fromDepartmentRequest: true, editing: true },
  );
  expect(built).toEqual({
    ok: true,
    value: [
      {
        job_no: 'J',
        quantity: 2.5,
        item_code: '42',
        item_unit: 'adet',
        source_item_index: 0,
        id: 9,
      },
      {
        job_no: 'J',
        quantity: 1,
        item_code: 'K-1',
        item_name: 'Vida',
        item_unit: 'adet',
        specifications: 'M8',
      },
    ],
  });
});

it('checks file targets and sends new uploads or asset ids', () => {
  const upload = {
    ...newAttachment(new File(['x'], 'a.pdf')),
    attachTo: [1, 'request' as const, 0],
  };
  expect(buildFiles([upload], 1)).toEqual({
    ok: false,
    error: '"a.pdf" dosyası için geçersiz ürün indeksi',
  });
  expect(buildFiles([{ ...upload, attachTo: [] }], 2)).toEqual({
    ok: false,
    error: '"a.pdf" dosyası için en az bir hedef seçilmelidir (Talep veya ürün)',
  });
  const built = buildFiles([upload], 2, { sort: true });
  expect(built.ok && built.value[0]).toEqual({
    description: '',
    attach_to: [0, 1, 'request'],
    file: upload.file,
  });
});

it('merges a planning request file used on the request and an item into one card', () => {
  const [card, ...rest] = attachmentsFromPlanningRequest(PLANNING);
  expect(rest).toHaveLength(0);
  expect(card).toMatchObject({
    name: 'teklif.pdf',
    isExisting: true,
    assetId: 10,
    attachTo: ['request', 0],
  });
});

it('attaches department files to their mapped items, else to the request', () => {
  const cards = attachmentsFromDepartmentRequest({
    id: 3,
    items: [{ file_asset_ids: [5] }, { file_asset_ids: [5] }],
    files: [
      { id: 1, asset_id: 5, file_name: 'x/a.pdf' },
      { id: 2, asset_id: 6, file_name: 'x/b.pdf' },
    ],
  } as DepartmentRequest);
  expect(cards.map((c) => c.attachTo)).toEqual([[0, 1], ['request']]);
});

describe('changedFields', () => {
  const original = originalData(PLANNING);
  const items = buildItems(rowsFromPlanningRequest(PLANNING), { editing: true });
  const base = {
    title: 'Rulman',
    description: '',
    priority: 'normal',
    needed_date: '2026-12-01',
    check_inventory: false,
    items: items.ok ? items.value : [],
  };

  it('is empty when nothing changed', () => {
    expect(changedFields(original, base)).toEqual({});
  });

  it('sends only the changed fields, and the whole item list when one item changed', () => {
    expect(changedFields(original, { ...base, title: 'Yeni' })).toEqual({ title: 'Yeni' });
    const changedItems = base.items.map((item, i) => (i === 0 ? { ...item, quantity: 5 } : item));
    expect(changedFields(original, { ...base, items: changedItems })).toEqual({
      items: changedItems,
    });
  });

  it('sees the same files as unchanged, a new upload as changed', () => {
    // A request file that is also on an item compares as that item's (legacy).
    const same = [{ asset_id: 10, attach_to: [0], description: '' }];
    expect(changedFields(original, { ...base, files: same })).toEqual({});
    const upload = [...same, { file: new File(['x'], 'b.pdf'), attach_to: ['request' as const] }];
    expect(changedFields(original, { ...base, files: upload })).toEqual({ files: upload });
  });

  it('sends the item list when only a plate / bar size changed', () => {
    // Adet lines keep quantity = piece_count, so a size-only edit used to
    // look unchanged and Kaydet either no-op'd or dropped the new ölçüler.
    const request: PlanningRequest = {
      ...PLANNING,
      items: [
        {
          id: 201,
          item_code: '0100 0000 0010 000 000',
          item_name: 'Sac',
          item_unit: 'adet',
          job_no: '254-01',
          quantity: 4,
          item_material_class: 'plate',
          size_mode: 'standard',
          piece_width_mm: '1500.0',
          piece_length_mm: '6000.0',
          piece_count: 4,
        },
      ],
    };
    const sizedOriginal = originalData(request);
    const header = {
      title: 'Rulman',
      description: '',
      priority: 'normal',
      needed_date: '2026-12-01',
      check_inventory: false,
    };
    const same = buildItems(rowsFromPlanningRequest(request), { editing: true });
    expect(same.ok).toBe(true);
    if (!same.ok) return;
    expect(changedFields(sizedOriginal, { ...header, items: same.value })).toEqual({});

    const resized = buildItems(
      rowsFromPlanningRequest(request).map((row) => ({
        ...row,
        piece_width: 2000,
        piece_length: 12000,
      })),
      { editing: true },
    );
    expect(resized.ok).toBe(true);
    if (!resized.ok) return;
    expect(changedFields(sizedOriginal, { ...header, items: resized.value })).toEqual({
      items: resized.value,
    });
  });
});

it('writes the ERP CSV: G for expense codes, the quantity to purchase, DD.MM.YYYY', () => {
  expect(
    itemsCsv(
      [
        { item_code: '730.06.004', quantity: 3, item_description: 'Bakım', specifications: 'Acil' },
        { item_code: 'K-1', quantity: 4, quantity_to_purchase: '1.5' },
      ],
      '2026-12-01',
    ),
  ).toBe('G;730.06.004;3,00;01.12.2026;Bakım|Acil\nS;K-1;1,50;01.12.2026;');
  // A third decimal is kept: one 45 mm bar piece is 0.045 m.
  expect(itemsCsv([{ item_code: 'B-40', quantity_to_purchase: '0.045' }], '2026-12-01')).toBe(
    'S;B-40;0,045;01.12.2026;',
  );
  expect(csvFileName(12)).toBe('planlama_talebi_urunleri_12.csv');
  expect(csvFileName(null, new Date('2026-11-03T10:00:00Z'))).toBe(
    'planlama_talebi_urunleri_2026-11-03.csv',
  );
});

describe('Excel import', () => {
  it('detects the ERP export headers', () => {
    expect(normalizeTurkish('Srm.Mrk. İsmi')).toBe('srmmrkismi');
    const mapping = detectColumnMapping([
      'Kodu',
      'İsmi',
      'Srm.Mrk.',
      'Miktar',
      'Birim',
      'Açıklama 1',
      'Açıklama 2',
    ]);
    expect(mapping).toEqual({
      item_code: 0,
      item_name: 1,
      job_no: 2,
      quantity: 3,
      unit: 4,
      item_description: 5,
      specifications: 6,
    });
    expect(missingRequired(detectColumnMapping(['Kodu', 'Miktar']))).toEqual([
      'item_name',
      'job_no',
      'unit',
    ]);
  });

  it('parses ; and , CSV with quotes', () => {
    expect(parseCsv('a;"b;c";"say ""hi"""\r\n\r\n1;2;3')).toEqual([
      ['a', 'b;c', 'say "hi"'],
      ['1', '2', '3'],
    ]);
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('skips invalid rows with a message per problem', () => {
    const mapping = detectColumnMapping(['Kodu', 'İsmi', 'Srm.Mrk.', 'Miktar', 'Birim']);
    const result = processRows(
      [['K-1', 'Vida', 'J1', '2,5', 'KG'], ['K-2', '', 'J1', '0', 'adet'], []],
      mapping,
    );
    expect(result.items).toEqual([
      {
        line: 2,
        item_code: 'K-1',
        item_name: 'Vida',
        job_no: 'J1',
        quantity: 2.5,
        unit: 'kg',
        item_description: '',
        specifications: '',
      },
    ]);
    expect(result.errors).toEqual([
      'Satır 3: Ürün adı eksik - satır atlandı',
      'Satır 3: Geçersiz miktar değeri - satır atlandı',
    ]);
    expect(result.skipped).toBe(3);
  });
});

it('collects rejection comments from the latest approval', () => {
  expect(
    rejectionComments({
      id: 1,
      approvals: [
        {
          stage_instances: [
            {
              name: 'Müdür',
              decisions: [
                {
                  decision: 'rejected',
                  comment: 'Bütçe yok',
                  approver_name: 'Ali',
                  decision_date: '2026-01-01',
                },
                { decision: 'approved', comment: 'ok' },
              ],
            },
          ],
        },
      ],
    } as DepartmentRequest),
  ).toEqual([{ approver: 'Ali', stage: 'Müdür', comment: 'Bütçe yok', date: '2026-01-01' }]);
});

describe('plate / boy sizes', () => {
  const plate = (fill: Partial<ReturnType<typeof itemRow>> = {}) =>
    itemRow({
      item_code: '0100 0000 0010 000 000',
      job_no: '254-01',
      quantity: 1,
      kind: 'plate',
      ...fill,
    });

  it('a new plate line must say its size; an older line without one is left alone', () => {
    expect(sizeOf(plate())).toEqual({
      ok: false,
      error: '0100 0000 0010 000 000: ölçü (standart ya da özel) ve adet girin',
    });
    expect(sizeOf(plate({ id: 5 }))).toEqual({ ok: true, value: {} });
    // "Any size" is retired: refused on a new line, left alone on an old one.
    expect(sizeOf(plate({ size_mode: 'any' })).ok).toBe(false);
    expect(sizeOf(plate({ id: 5, size_mode: 'any' }))).toEqual({ ok: true, value: {} });
  });

  it('sends the size and checks it', () => {
    expect(
      sizeOf(
        plate({ size_mode: 'standard', piece_width: 1500, piece_length: 6000, piece_count: 4 }),
      ),
    ).toEqual({
      ok: true,
      value: {
        size_mode: 'standard',
        piece_width_mm: '1500',
        piece_length_mm: '6000',
        piece_count: 4,
      },
    });
    expect(sizeOf(plate({ size_mode: 'custom', piece_length: 3000, piece_count: 1 })).ok).toBe(
      false,
    );
    expect(
      sizeOf(plate({ size_mode: 'custom', piece_width: 1000, piece_length: 2000, piece_count: '' }))
        .ok,
    ).toBe(false);
    const bar = sizeOf(
      itemRow({
        item_code: 'B',
        kind: 'boy',
        size_mode: 'standard',
        piece_length: 6000,
        piece_count: 3,
      }),
    );
    // An older "standard" bar line goes as a custom length (bars are typed).
    expect(bar).toEqual({
      ok: true,
      value: {
        size_mode: 'custom',
        piece_width_mm: null,
        piece_length_mm: '6000',
        piece_count: 3,
      },
    });
    expect(buildItems([plate({ size_mode: 'any', quantity: 600 })]).ok).toBe(false);
    expect(buildItems([plate()]).ok).toBe(false);
  });
});

describe('bar rows in metres', () => {
  it('refuses a bar longer than 20 m unless the card name says KANGAL', () => {
    const tooLong = itemRow({
      item_code: 'B',
      item_name: '114,3*15 BORU',
      kind: 'boy',
      size_mode: 'custom',
      piece_length: 100000,
      piece_count: 1,
    });
    expect(sizeOf(tooLong)).toEqual({
      ok: false,
      error:
        'B: Boy 100 m olamaz; en fazla 20 m girilebilir. Boy metre girilir: 100 mm ise 0,1 yazın. ' +
        'Kangal ise stok kartının adında "KANGAL" yazmalı.',
    });
    expect(
      sizeOf(
        itemRow({
          item_code: 'C',
          item_name: '8*1 BORU (KANGAL)',
          kind: 'boy',
          size_mode: 'custom',
          piece_length: 100000,
          piece_count: 1,
        }),
      ).ok,
    ).toBe(true);
  });

  it('names a missing bar length in metres, before the quantity a size would give', () => {
    const bar = itemRow({
      item_code: '0010 0114 0015 000 000',
      job_no: '254-01',
      kind: 'boy',
      size_mode: 'standard',
      quantity: '',
      piece_length: '',
      piece_count: '',
    });
    expect(buildItems([bar])).toEqual({
      ok: false,
      error: '0010 0114 0015 000 000: boy (m) girilmeli',
    });
  });
});

describe('Excel import of plate / bar rows', () => {
  it('names the refused rows by their line in the file', async () => {
    const { pieceRowsText } = await import('./ExcelImportModal');
    expect(
      pieceRowsText([
        { line: 4, item_code: '0100 0000 0010 000 000' } as never,
        { line: 7, item_code: '0010 0114 0015 000 000' } as never,
      ]),
    ).toBe('Satır 4 (0100 0000 0010 000 000), Satır 7 (0010 0114 0015 000 000)');
  });
});
