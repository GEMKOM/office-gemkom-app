import { expect, mockBackend, paginated, seedSession, test } from './fixtures';

// The three purchase-request pages (React since this port). Contracts:
//   GET  /procurement/purchase-requests/pending_approval/ and approved_by_me/   pending lists
//   GET  /procurement/purchase-requests/?request_number=<talep>                  ?talep= deep link
//   GET  /procurement/purchase-requests/<id>/                                    the details modal
//   POST /procurement/purchase-requests/<id>/approve/                            Onayla
//   POST /procurement/purchase-requests/ + <id>/submit/                          create → Gönder
//   GET  /users/me/table-preferences/ · PUT <key>/                               column widths per user

const ROW = {
  id: 5,
  request_number: 'SAT-5',
  title: 'e2e Konveyör',
  requestor_username: 'e2e',
  status: 'submitted',
  status_label: 'Gönderildi',
  priority: 'normal',
  created_at: '2026-10-30T10:00:00Z',
};
const DETAIL = {
  ...ROW,
  request_items: [{ id: 51, quantity: '4.00', item: { code: 'A1', name: 'e2e Flanş', unit: 'adet' } }],
  offers: [
    {
      currency: 'TRY',
      supplier: { id: 3, name: 'e2e Tedarikçi' },
      item_offers: [{ id: 501, purchase_request_item: 51, unit_price: '10.00', is_recommended: true }],
    },
  ],
  approval: { stage_instances: [] },
};

test('pending: ?talep= opens the request and Onayla approves it', async ({ page, consoleErrors }) => {
  const session = await seedSession(page, { admin: true });
  const backend = await mockBackend(
    page,
    {
      'GET /procurement/purchase-requests/pending_approval/': { json: paginated([ROW]) },
      'GET /procurement/purchase-requests/approved_by_me/': { json: paginated([]) },
      'GET /procurement/purchase-requests/': { json: paginated([ROW]) },
      'GET /procurement/purchase-requests/5/': { json: DETAIL },
      'GET /currency-rates/': { json: { rates: { TRY: 1, EUR: 0.025 } } },
      'POST /procurement/purchase-requests/5/approve/': { json: { ok: true } },
    },
    { session },
  );

  await page.goto('/procurement/purchase-requests/pending/?talep=SAT-5');
  const dialog = page.getByRole('dialog', { name: 'Talep Detayları - SAT-5' });
  await expect(dialog.getByText('e2e Tedarikçi')).toBeVisible();
  const lookup = backend.callsTo('/procurement/purchase-requests/', 'GET')[0]!;
  expect(new URLSearchParams(lookup.query).get('request_number')).toBe('SAT-5');

  await dialog.getByRole('button', { name: 'Onayla' }).click();
  await page.getByRole('button', { name: 'Evet, Onayla' }).click();
  await expect.poll(() => backend.callsTo('/procurement/purchase-requests/5/approve/', 'POST').length).toBe(1);
  await expect(page).not.toHaveURL(/talep=/);
  consoleErrors.expectNone();
});

test('registry: lists the requests and keeps filters in the URL', async ({ page, consoleErrors }) => {
  const session = await seedSession(page, { admin: true });
  const backend = await mockBackend(
    page,
    {
      'GET /procurement/purchase-requests/': { json: paginated([ROW]) },
      'GET /procurement/status-choices/': { json: [{ value: 'submitted', label: 'Gönderildi' }] },
      'GET /procurement/purchase-requests/suppliers/': {
        json: [{ id: 3, name: 'e2e Tedarikçi', count: 1 }],
      },
    },
    { session },
  );
  await page.goto('/procurement/purchase-requests/registry/?priority=urgent');
  await expect(page.getByRole('heading', { name: 'Satın Alma Talepleri Kayıt Defteri' })).toBeVisible();
  await expect(page.locator('tr[data-row-id="5"]')).toContainText('e2e Konveyör');
  const list = backend.callsTo('/procurement/purchase-requests/', 'GET').at(-1)!;
  expect(new URLSearchParams(list.query).get('priority')).toBe('urgent');

  // One search box: a job no (or supplier, item …) finds requests of every user.
  await page.getByLabel('Arama').fill('293-05');
  await expect(page).toHaveURL(/q=293-05/);
  await expect
    .poll(() => {
      const query = new URLSearchParams(backend.callsTo('/procurement/purchase-requests/', 'GET').at(-1)!.query);
      return [query.get('q'), query.get('requestor'), query.get('priority')];
    })
    .toEqual(['293-05', null, 'urgent']);
  consoleErrors.expectNone();
});

test('create: builds a request and sends it', async ({ page, consoleErrors }) => {
  const session = await seedSession(page, { admin: true });
  const backend = await mockBackend(
    page,
    {
      'GET /currency-rates/': { json: { rates: { TRY: 1, EUR: 0.025 } } },
      'GET /planning/items/available_count/': { json: { count: 0 } },
      'GET /planning/items/': { json: paginated([]) },
      'GET /planning/items/procurement_assignees/': { json: [] },
      'GET /procurement/supplier-suggestions/': { json: { items: [], suppliers: [], total: 0 } },
      'GET /procurement/payment-terms/': { json: [{ id: 3, name: '30 gün' }] },
      'PUT /procurement/purchase-request-draft/autosave/': { json: { id: 1 } },
      'POST /procurement/purchase-requests/': { json: { id: 77 } },
      'POST /procurement/purchase-requests/77/submit/': { json: { ok: true } },
    },
    { session },
  );
  // A page restored from the browser's autosave copy (legacy localStorage shape).
  await page.addInitScript(() => {
    const supplier = (id: string, name: string) => ({
      id,
      name,
      contact_person: '',
      phone: '',
      email: '',
      default_currency: 'TRY',
      default_payment_terms: '3',
      default_tax_rate: 20,
    });
    const offer = (p: number) => ({ unitPrice: p, totalPrice: p * 4, deliveryDays: 5, notes: '' });
    if (sessionStorage.getItem('e2e-seeded')) return;
    sessionStorage.setItem('e2e-seeded', '1');
    localStorage.setItem(
      'purchaseRequestDraft',
      JSON.stringify({
        title: 'e2e talep',
        description: '',
        priority: 'normal',
        needed_date: '2026-11-20',
        items: [
          // Rows come only from planning lines (the PR create rule since 2026-11-09).
          { id: 'i1', code: 'A1', name: 'e2e Flanş', job_no: '254-01', quantity: 4, unit: 'adet', specs: '', specifications: '', item_description: '', source_planning_request_item_id: 21 },
        ],
        planning_request_item_ids: [21],
        suppliers: [supplier('s1', 'Acme'), supplier('s2', 'Beta')],
        offers: { s1: { 0: offer(10) }, s2: { 0: offer(12) } },
        itemRecommendations: {},
        timestamp: new Date().toISOString(),
      }),
    );
  });
  await page.goto('/procurement/purchase-requests/create/');
  await expect(page.getByRole('heading', { name: 'Satın Alma Talebi Oluştur' })).toBeVisible();
  // The restored talep is docked beside the planning lines.
  const panel = page.getByRole('complementary', { name: 'Talep Oluştur' });
  await expect(panel.getByLabel('Talep Başlığı')).toHaveValue('e2e talep');

  // On a short window the panel's own body scrolls under the mouse wheel.
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 1440, height: 520 });
  const panelBody = panel.getByTestId('talep-panel-body');
  await expect.poll(() => panelBody.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await panelBody.hover();
  await page.mouse.wheel(0, 400);
  await expect.poll(() => panelBody.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  if (viewport) await page.setViewportSize(viewport);

  // No recommendation yet: Gönder is refused, nothing is posted, and the full view opens on the comparison.
  await panel.getByRole('button', { name: 'Gönder' }).click();
  await expect(page.getByText('Malzeme 1: Bu malzeme için tedarikçi önerisi seçmelisiniz').first()).toBeVisible();
  expect(backend.callsTo('/procurement/purchase-requests/', 'POST')).toHaveLength(0);

  const full = page.getByRole('dialog');
  await full.getByRole('button', { name: 'Acme öner' }).click();
  await full.getByRole('button', { name: 'Gönder' }).click();
  await expect.poll(() => backend.callsTo('/procurement/purchase-requests/77/submit/', 'POST').length).toBe(1);
  const body = backend.callsTo('/procurement/purchase-requests/', 'POST')[0]!.body as Record<string, unknown>;
  expect(body.recommendations).toEqual({ 0: 's1' });
  expect(body.items).toEqual([
    expect.objectContaining({
      code: 'A1',
      quantity: '4.000',
      allocations: [{ job_no: '254-01', quantity: '4.000' }],
      planning_request_item_id: 21,
    }),
  ]);
  expect(body.planning_request_item_ids).toEqual([21]);
  // Sent: the talep is cleared and the panel closes.
  await expect(page.getByRole('complementary', { name: 'Talep Oluştur' })).toHaveCount(0);
  consoleErrors.expectNone();
});

test('create: both tables resize by dragging a header edge, saved per user', async ({
  page,
  consoleErrors,
}) => {
  const session = await seedSession(page, { admin: true });
  const LINES = '/users/me/table-preferences/procurement-talep-lines/';
  const ITEMS = '/users/me/table-preferences/procurement-talep-items/';
  const backend = await mockBackend(
    page,
    {
      'GET /currency-rates/': { json: { rates: { TRY: 1, EUR: 0.025 } } },
      'GET /planning/items/available_count/': { json: { count: 1 } },
      'GET /planning/items/': {
        json: paginated([
          {
            id: 21,
            item_code: 'A1',
            item_name: 'e2e Flanş',
            job_no: '254-01',
            quantity: '4.00',
            quantity_to_purchase: '4.00',
            unit: 'adet',
            status: 'ready',
            is_available_for_purchase: true,
          },
        ]),
      },
      'GET /planning/items/procurement_assignees/': { json: [] },
      'GET /procurement/supplier-suggestions/': { json: { items: [], suppliers: [], total: 0 } },
      'GET /procurement/payment-terms/': { json: [] },
      'PUT /procurement/purchase-request-draft/autosave/': { json: { id: 1 } },
      // Saved earlier by this user: Malzeme 300 px wide in the planning lines.
      'GET /users/me/table-preferences/': {
        json: { 'procurement-talep-lines': { columns: [{ key: 'item_name', width: 300 }] } },
      },
      [`PUT ${LINES}`]: { json: {} },
      [`PUT ${ITEMS}`]: { json: {} },
    },
    { session },
  );
  await page.addInitScript(() => {
    if (sessionStorage.getItem('e2e-seeded')) return;
    sessionStorage.setItem('e2e-seeded', '1');
    localStorage.setItem(
      'purchaseRequestDraft',
      JSON.stringify({
        title: 'e2e talep',
        description: '',
        priority: 'normal',
        needed_date: '2026-12-20',
        items: [
          {
            id: 'i1',
            code: 'A1',
            name: 'e2e Flanş',
            job_no: '254-01',
            quantity: 4,
            unit: 'adet',
            specs: '',
            specifications: '',
            item_description: '',
            source_planning_request_item_id: 21,
          },
        ],
        planning_request_item_ids: [21],
        suppliers: [],
        offers: {},
        itemRecommendations: {},
        timestamp: new Date().toISOString(),
      }),
    );
  });
  await page.goto('/procurement/purchase-requests/create/');

  /** Drags the right edge of `header` in `table` by `dx` px. */
  async function dragEdge(table: import('@playwright/test').Locator, header: string, dx: number) {
    const box = (await table.locator(`[data-resize-handle="${header}"]`).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx / 2, box.y + box.height / 2, { steps: 4 });
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
  }
  const widthOf = async (table: import('@playwright/test').Locator, header: string) =>
    Math.round((await table.getByRole('columnheader', { name: header, exact: true }).boundingBox())!.width);

  // The planning lines open with the user's saved width.
  const lines = page
    .locator('table')
    .filter({ has: page.getByRole('columnheader', { name: 'Planlama Talebi' }) });
  await expect(lines.getByRole('cell', { name: 'A1' }).first()).toBeVisible();
  await expect.poll(() => widthOf(lines, 'Malzeme')).toBe(300);

  // Drag Malzeme 80 px narrower: on screen at once, then saved to the account.
  await dragEdge(lines, 'Malzeme', -80);
  await expect.poll(() => widthOf(lines, 'Malzeme')).toBe(220);
  await expect.poll(() => backend.callsTo(LINES, 'PUT').length).toBe(1);
  const saved = (backend.callsTo(LINES, 'PUT')[0]!.body as { columns: object[] }).columns;
  expect(saved).toContainEqual({ key: 'item_name', width: 220 });
  await page.screenshot({ path: 'test-results/pr-create-lines-resized.png' });

  // Malzeme Listesi in the full view resizes and saves under its own key.
  await page
    .getByRole('complementary', { name: 'Talep Oluştur' })
    .getByRole('button', { name: 'Talebi genişlet' })
    .click();
  const items = page
    .getByRole('dialog')
    .locator('table')
    .filter({ has: page.getByRole('columnheader', { name: 'Malzeme Açıklaması' }) });
  const before = await widthOf(items, 'Malzeme Adı');
  await dragEdge(items, 'Malzeme Adı', 120);
  await expect.poll(() => widthOf(items, 'Malzeme Adı')).toBe(before + 120);
  await expect.poll(() => backend.callsTo(ITEMS, 'PUT').length).toBe(1);
  expect((backend.callsTo(ITEMS, 'PUT')[0]!.body as { columns: object[] }).columns).toContainEqual({
    key: 'name',
    width: before + 120,
  });
  await page.screenshot({ path: 'test-results/pr-create-items-resized.png' });

  // Double-clicking the edge gives the column its own width back.
  await items.locator('[data-resize-handle="Malzeme Adı"]').dblclick();
  await expect.poll(() => widthOf(items, 'Malzeme Adı')).toBe(before);
  consoleErrors.expectNone();
});
