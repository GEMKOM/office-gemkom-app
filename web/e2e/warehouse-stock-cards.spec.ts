import { expect, mockBackend, paginated, seedSession, test } from './fixtures';

// /warehouse/stock/ (Stok Kartları) and its place in Depo › Stoklar. A plate / bar
// card keeps its stock as pieces: the list shows what they add up to per warehouse
// (bars in metres, plates in kg) and opens the sizes behind the total. Contracts:
//   GET /procurement/items/                       DRF page; piece_stock on plate / bar cards
//   GET /warehouse/pieces/?item=                  the card's lots in stock
//   GET /warehouse/pieces/card-stock/?item=       its pieces per place
//   GET /warehouse/pieces/card-movements/?item=   the ledger of all its lots

const place = (pieces: number, length_m: string | null, kg: string, kg_unknown = false) => ({
  lots: pieces,
  pieces,
  length_m,
  kg,
  kg_unknown,
});
const card = (id: number, code: string, name: string, extra: Record<string, unknown>) => ({
  id,
  code,
  name,
  item_type: 'stock',
  item_type_label: 'Stok',
  is_active: true,
  stock_quantity: '0.00',
  job_area_quantity: '0.000',
  finished_quantity: '0.000',
  latest_unit_price_eur: null,
  latest_unit_price_source: null,
  created_at: null,
  created_by_name: null,
  piece_stock: null,
  ...extra,
});

const ITEMS = [
  card(
    1,
    'E2E 0001 0000 000 001',
    'E2E FLANŞ DN 25 PN 16 KAYNAK BOYUNLU EN 1092-1 TİP 11 B1 P245GH UZUN BİR ÜRÜN ADI',
    {
      unit: 'adet',
      unit_label: 'Adet',
      category_code: 'E2E1',
      category_name: 'Flanş',
      stock_quantity: '10.00',
      job_area_quantity: '4.000',
      latest_unit_price_eur: '7.75',
      latest_unit_price_source: 'po_line',
      created_at: '2026-12-07T09:30:00Z',
      created_by_name: 'E2E Kullanıcı',
    },
  ),
  card(2, 'E2E 0005 0100 000 000', 'E2E PROFİL 100', {
    unit: 'metre',
    unit_label: 'Metre',
    category_code: 'E2E5',
    category_name: 'Profil',
    material_class: 'boy',
    piece_stock: {
      kind: 'boy',
      places: { HAMMADDE: place(1, '2.500', '25.000'), IS_EMRI: place(12, '66.000', '660.000') },
    },
  }),
  card(3, 'E2E 0100 0010 000 000', 'E2E 10 mm SAC', {
    unit: 'kg',
    unit_label: 'KG',
    category_code: 'E2E9',
    category_name: 'Sac',
    material_class: 'plate',
    piece_stock: { kind: 'plate', places: { HAMMADDE: place(2, null, '706.500') } },
  }),
];

const LOTS = [
  {
    id: 51,
    code: null,
    item: 2,
    kind: 'boy',
    width_mm: null,
    length_mm: '6000.0',
    quantity: 11,
    unit_kg: '60.000',
    total_kg: '660.000',
    heat_number: 'E2E-H1',
    warehouse_code: 'IS_EMRI',
    job_no: 'E2E-01',
    supplier: null,
    supplier_name: null,
    location_code: 'E2E-B3',
  },
  {
    id: 52,
    code: null,
    item: 2,
    kind: 'boy',
    width_mm: null,
    length_mm: '2500.0',
    quantity: 1,
    unit_kg: '25.000',
    total_kg: '25.000',
    heat_number: '',
    warehouse_code: 'HAMMADDE',
    job_no: '',
    supplier: null,
    supplier_name: null,
    location_code: null,
  },
];

const handlers = {
  'GET /procurement/items/': { json: paginated(ITEMS) },
  'GET /procurement/item-categories/': { json: [] },
  'GET /warehouse/pieces/': { json: paginated(LOTS) },
  'GET /warehouse/pieces/card-stock/': {
    json: {
      kind: 'boy',
      missing: '',
      places: [
        {
          warehouse_code: 'HAMMADDE',
          job_no: '',
          supplier: null,
          supplier_name: null,
          ...place(1, '2.500', '25.000'),
        },
        {
          warehouse_code: 'IS_EMRI',
          job_no: 'E2E-01',
          supplier: null,
          supplier_name: null,
          ...place(12, '66.000', '660.000'),
        },
      ],
    },
  },
  'GET /warehouse/pieces/card-movements/': {
    json: paginated([
      {
        id: 900,
        piece: 51,
        movement_type: 'opening',
        movement_type_label: 'Açılış (sayım)',
        quantity: 11,
        unit_kg: '60.000',
        from_warehouse_code: null,
        from_job_no: '',
        from_supplier: null,
        from_supplier_name: null,
        to_warehouse_code: 'IS_EMRI',
        to_job_no: 'E2E-01',
        to_supplier: null,
        to_supplier_name: null,
        related_piece: null,
        note: '',
        created_by_username: 'e2e.user',
        created_by_name: 'E2E Kullanıcı',
        created_at: '2026-12-10T08:00:00Z',
        piece_code: null,
        width_mm: null,
        length_mm: '6000.0',
        shape: 'rectangle',
        area_m2: null,
      },
    ]),
  },
};

test('Depo: Stok Kartları heads the four inventories, each still a link', async ({ page }) => {
  const session = await seedSession(page, { admin: true });
  await mockBackend(page, handlers, { session });

  await page.goto('/warehouse/');
  const stoklar = page.getByRole('article').filter({ hasText: 'Stoklar' }).first();
  const parent = stoklar.getByRole('listitem').filter({ hasText: 'Stok Kartları' }).first();
  await expect(parent.getByRole('link')).toHaveText([
    'Stok Kartları',
    'Hammadde',
    'İş Emri',
    'Sac',
    'Boy',
  ]);
  await expect(stoklar.getByRole('link', { name: 'Tüm Stok Kartları' })).toHaveCount(0);

  await parent.getByRole('link', { name: 'Sac', exact: true }).click();
  await expect(page).toHaveURL(/\/warehouse\/plate-stock\/?$/);
  await page.goBack();
  await stoklar.getByRole('link', { name: 'Stok Kartları', exact: true }).click();
  await expect(page).toHaveURL(/\/warehouse\/stock\/?$/);
});

test('Stok Kartları: a bar card in metres, a plate card in kg, and the sizes behind them', async ({
  page,
  consoleErrors,
}) => {
  const session = await seedSession(page, { admin: true });
  const backend = await mockBackend(page, handlers, { session });

  await page.goto('/warehouse/stock/');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'Stok Kartları' })).toBeVisible();

  const bar = main.getByRole('row').filter({ hasText: 'E2E PROFİL 100' });
  await expect(bar).toContainText('2,5 m');
  await expect(bar).toContainText('66 m');
  await expect(main.getByRole('row').filter({ hasText: 'E2E 10 mm SAC' })).toContainText(
    '706,5 kg',
  );
  await expect(main.getByRole('row').filter({ hasText: 'E2E FLANŞ' })).toContainText('10,00');
  // Toplam: Hammadde + İş Emri, in the card's measure.
  await expect(bar.locator('td[data-col="total_quantity"]')).toHaveText('68,5 m');

  // The whole row is on screen on a laptop, with the menu open beside it too:
  // the long name is cut with "…", not the buttons at the end of the row.
  const overflow = () =>
    main
      .locator('table')
      .first()
      .evaluate((table) => {
        const box = table.parentElement!;
        return box.scrollWidth - box.clientWidth;
      });
  await page.setViewportSize({ width: 1536, height: 730 });
  expect(await overflow()).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Menüyü Genişlet' }).click();
  await expect(page.getByRole('button', { name: 'Menüyü Daralt' })).toBeVisible();
  await expect.poll(overflow).toBeLessThanOrEqual(1);
  await expect(bar.getByRole('button', { name: 'Stok Hareketleri' })).toBeInViewport();

  await bar.getByRole('button', { name: 'Boylar ve Adetler' }).click();
  const sizes = page.getByRole('dialog', { name: /Boylar ve Adetler - E2E PROFİL 100/ });
  await expect(sizes.getByRole('row').filter({ hasText: 'İş Emri · E2E-01' })).toContainText('6 m');
  await expect(sizes.getByRole('row').filter({ hasText: 'İş Emri · E2E-01' })).toContainText(
    '66 m',
  );
  expect(backend.callsTo('/warehouse/pieces/', 'GET').at(-1)?.query).toContain('item=2');
  await sizes.getByRole('button', { name: 'Kapat' }).last().click();
  await expect(sizes).toBeHidden();

  await bar.getByRole('button', { name: 'Stok Hareketleri' }).click();
  const movements = page.getByRole('dialog', { name: 'Stok Hareketleri - E2E PROFİL 100' });
  await expect(movements.getByRole('row').filter({ hasText: 'Açılış (sayım)' })).toContainText(
    '+11',
  );
  await expect(movements.getByRole('row').filter({ hasText: '12 boy' })).toContainText('66 m');
  expect(backend.callsTo('/warehouse/stock-balances/')).toHaveLength(0);

  await movements.getByRole('button', { name: 'Kapat' }).last().click();
  await expect(movements).toBeHidden();

  // Dışa Aktar asks for every matching card (1000 a page), not the 20 on screen.
  const download = page.waitForEvent('download');
  await main.getByRole('button', { name: 'Dışa Aktar' }).click();
  expect((await download).suggestedFilename()).toMatch(/^stok-kartlari-\d{4}-\d{2}-\d{2}\.xlsx$/);
  expect(backend.callsTo('/procurement/items/', 'GET').at(-1)?.query).toContain('page_size=1000');

  // "Stokta olanlar" is the backend's filter, so it holds over every page.
  await main.getByRole('checkbox', { name: 'Stokta olanlar' }).click();
  await expect
    .poll(() => backend.callsTo('/procurement/items/', 'GET').at(-1)?.query)
    .toContain('in_stock=true');

  consoleErrors.expectNone();
});
