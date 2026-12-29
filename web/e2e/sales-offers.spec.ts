import { expect, MOCK_CUSTOMERS, mockBackend, paginated, seedSession, test } from './fixtures';

// /sales/offers/ (Satış Teklifleri). Contracts used here:
//   GET  /sales/offers/[?search&status__in&created_by&customer&ordering&page&page_size]
//   GET  /sales/offers/<id>/ · items/ · files/ · consultations/ · price-history/ · approval-status/
//   POST /sales/offers/<id>/add-items/ · set-prices/ · mark-won/ …
//   GET  /sales/offer-templates/ · <id>/nodes/ · <id>/nodes/<node>/
//   GET  /users/me/table-preferences/ · PUT/DELETE /users/me/table-preferences/sales-offers/

const customer = MOCK_CUSTOMERS[0]!;

const OFFER = {
  id: 9201,
  offer_no: 'E2E-TKL-001',
  title: 'Test Teklif',
  status: 'pricing',
  status_display: 'Fiyatlandırma',
  customer: customer.id,
  customer_name: customer.name,
  customer_code: customer.code,
  customer_detail: { ...customer, phone: '', address: '' },
  total_price: '1500.00',
  item_count: 2,
  pricing_mode: 'flat',
  approval_round: 0,
  created_by_name: 'Satış Kullanıcı',
  created_at: '2026-10-01T09:00:00Z',
  offer_expiry_date: '2099-01-01',
};

const ITEMS = [
  {
    id: 1,
    parent: null,
    sequence: 1,
    template_node: 77,
    template_node_detail: { id: 77, title: 'Konveyör' },
    resolved_title: 'Konveyör',
    quantity: 2,
    unit_price: '500',
    weight_kg: '100',
    children: [
      {
        id: 2,
        parent: 1,
        sequence: 1,
        title_override: 'Motor',
        resolved_title: 'Motor',
        quantity: 1,
        children: [],
      },
    ],
  },
];

async function openPage(
  page: import('@playwright/test').Page,
  extra: Parameters<typeof mockBackend>[1] = {},
) {
  const session = await seedSession(page, { admin: true });
  const backend = await mockBackend(
    page,
    {
      ...extra,
      'GET /sales/offers/': { json: paginated([OFFER]) },
      [`GET /sales/offers/${OFFER.id}/`]: { json: OFFER },
      [`GET /sales/offers/${OFFER.id}/items/`]: { json: ITEMS },
      [`GET /sales/offers/${OFFER.id}/files/`]: { json: [] },
      [`GET /sales/offers/${OFFER.id}/price-history/`]: { json: [] },
      [`GET /sales/offers/${OFFER.id}/approval-status/`]: { status: 404, json: { detail: 'yok' } },
      [`POST /sales/offers/${OFFER.id}/set-prices/`]: { json: { offer: OFFER, items: ITEMS } },
      [`POST /sales/offers/${OFFER.id}/add-items/`]: { json: [] },
      [`GET /projects/customers/${customer.id}/`]: { json: customer },
      'GET /sales/offer-templates/': { json: [{ id: 5, name: 'Ekipman' }] },
      'GET /sales/offer-templates/5/nodes/': {
        json: [{ id: 77, title: 'Konveyör', children_count: 1 }],
      },
      'GET /sales/offer-templates/5/nodes/77/': {
        json: [{ id: 78, title: 'Bant', children_count: 0 }],
      },
    },
    { session },
  );
  await page.goto('/sales/offers/');
  return backend;
}

test('lists offers and opens one on the tab its status is about', async ({
  page,
  consoleErrors,
}) => {
  const backend = await openPage(page);
  const row = page.locator('tr').filter({ hasText: OFFER.offer_no });
  await expect(row).toBeVisible();
  await page.screenshot({ path: 'test-results/offers-list.png' });

  // The status badge opens Fiyatlandırma and puts the offer in the URL.
  await row.getByTitle('Fiyatlandırma sekmesini aç').click();
  const dialog = page.getByRole('dialog', { name: `${OFFER.offer_no} — ${OFFER.title}` });
  await expect(dialog.getByRole('tab', { name: 'Fiyatlandırma' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page).toHaveURL(/offer_no=E2E-TKL-001/);
  await expect(page).toHaveURL(/tab=pricing/);
  await expect(dialog.getByTestId('pricing-items-total')).toHaveText(/1\.000/);
  await page.screenshot({ path: 'test-results/offers-pricing.png' });

  // A price change: the totals follow, then one set-prices POST.
  await dialog.getByRole('textbox', { name: 'Birim fiyat' }).fill('750');
  await expect(dialog.getByTestId('pricing-items-total')).toHaveText(/1\.500/);
  await dialog.getByRole('button', { name: 'Fiyatları Kaydet' }).click();
  await expect
    .poll(() => backend.callsTo(`/sales/offers/${OFFER.id}/set-prices/`, 'POST').length)
    .toBe(1);
  const [save] = backend.callsTo(`/sales/offers/${OFFER.id}/set-prices/`, 'POST');
  expect(save!.body).toMatchObject({
    pricing_mode: 'flat',
    items: expect.arrayContaining([expect.objectContaining({ id: 1, unit_price: 750 })]),
  });

  // Genel: the customer edit opens the React customer form.
  await dialog.getByRole('tab', { name: 'Genel' }).click();
  await dialog.getByRole('button', { name: 'Düzenle' }).first().click();
  const customerForm = page.getByRole('dialog', { name: 'Müşteri Düzenle' });
  await expect(customerForm.getByLabel(/Müşteri Kodu/)).toHaveValue(customer.code);
  await customerForm.getByRole('button', { name: 'İptal' }).click();

  // Kalemler: a catalog node opens lazily and stages under the offer.
  await dialog.getByRole('tab', { name: 'Kalemler' }).click();
  await dialog.getByRole('button', { name: 'Ekipman' }).click();
  await dialog.getByRole('button', { name: 'Konveyör genişlet' }).click();
  await dialog.getByRole('button', { name: 'Bant teklife ekle' }).click();
  await expect(dialog.getByTestId('staged-count')).toHaveText('+1');
  await page.screenshot({ path: 'test-results/offers-kalemler.png' });
  await dialog.getByRole('button', { name: 'Değişiklikleri Kaydet' }).click();
  await expect
    .poll(() => backend.callsTo(`/sales/offers/${OFFER.id}/add-items/`, 'POST').length)
    .toBe(1);
  expect(backend.callsTo(`/sales/offers/${OFFER.id}/add-items/`, 'POST')[0]!.body).toEqual({
    items: [{ _ref: 'item-1', quantity: 1, template_node: 78 }],
  });

  // Closing drops the offer from the URL.
  await dialog.getByRole('button', { name: 'Kapat' }).last().click();
  await expect(page).not.toHaveURL(/offer_no=/);
  consoleErrors.expectNone();
});

test('a file dropped on Dosya Yükle is uploaded with its type', async ({ page, consoleErrors }) => {
  const backend = await openPage(page);
  await page
    .locator('tr')
    .filter({ hasText: OFFER.offer_no })
    .getByTitle('Fiyatlandırma sekmesini aç')
    .click();
  const dialog = page.getByRole('dialog', { name: `${OFFER.offer_no} — ${OFFER.title}` });
  await dialog.getByRole('tab', { name: 'Dosyalar' }).click();
  await dialog.getByRole('button', { name: 'Dosya Yükle' }).click();

  const upload = page.getByRole('dialog', { name: 'Dosya Yükle' });
  const target = upload.getByTestId('file-drop-target');
  await expect(
    upload.getByText('Dosyaları buraya sürükleyin veya seçmek için tıklayın'),
  ).toBeVisible();

  // A real DataTransfer with a file, as the OS hands one to the page.
  const files = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(['%PDF-1.4 e2e'], 'cizim.pdf', { type: 'application/pdf' }));
    return data;
  });
  await target.dispatchEvent('dragenter', { dataTransfer: files });
  await target.dispatchEvent('dragover', { dataTransfer: files });
  await expect(target).toHaveAttribute('data-over', 'true');
  await expect(upload.getByText('Dosyaları buraya bırakın')).toBeVisible();
  await page.screenshot({ path: 'test-results/offers-file-drag-over.png' });
  await target.dispatchEvent('drop', { dataTransfer: files });

  await expect(target).not.toHaveAttribute('data-over');
  await expect(upload.getByText('Seçilen dosyalar (1):')).toBeVisible();
  await expect(upload.getByText('cizim.pdf').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/offers-file-dropped.png' });

  await upload.getByRole('combobox', { name: 'Dosya Türü' }).click();
  await page.getByRole('option', { name: 'Çizim' }).click();
  await upload.getByRole('button', { name: 'Kaydet' }).click();

  await expect
    .poll(() => backend.callsTo(`/sales/offers/${OFFER.id}/files/`, 'POST').length)
    .toBe(1);
  const [sent] = backend.callsTo(`/sales/offers/${OFFER.id}/files/`, 'POST');
  expect(String(sent!.body)).toContain('filename="cizim.pdf"');
  expect(String(sent!.body)).toContain('drawing');
  consoleErrors.expectNone();
});

test('each user picks and orders the list columns, saved to their account', async ({
  page,
  consoleErrors,
}) => {
  const PREFS = '/users/me/table-preferences/sales-offers/';
  const backend = await openPage(page, {
    // Saved earlier: Başlık first, Kalem hidden.
    'GET /users/me/table-preferences/': {
      json: {
        'sales-offers': {
          columns: [
            { key: 'title' },
            { key: 'offer_no' },
            { key: 'customer_name' },
            { key: 'status_display' },
            { key: 'total_price' },
            { key: 'item_count', visible: false },
            { key: 'delivery_date_requested' },
            { key: 'offer_expiry_date' },
            { key: 'created_by_name' },
            { key: 'created_at' },
          ],
          updated_at: '2026-11-20T08:00:00Z',
        },
      },
    },
    [`PUT ${PREFS}`]: { json: {} },
    [`DELETE ${PREFS}`]: { status: 204 },
  });
  const headers = page.locator('thead th');
  await expect(headers.first()).toHaveText('Başlık');
  await expect(headers.nth(1)).toHaveText('Teklif No');
  await expect(page.locator('thead th', { hasText: 'Kalem' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Sütunlar (1 gizli)' }).click();
  const menu = page.getByRole('group', { name: 'Görünen sütunlar' });
  await expect(menu.getByRole('checkbox', { name: 'Kalem' })).not.toBeChecked();
  await page.screenshot({ path: 'test-results/offers-columns-menu.png' });

  // Drag Durum above Başlık with the grip.
  const item = (key: string) => menu.locator(`[data-column-item="${key}"]`);
  await item('status_display')
    .locator('[draggable="true"]')
    .dragTo(item('title'), { targetPosition: { x: 40, y: 2 } });
  await expect(headers.first()).toHaveText('Durum');
  await expect(headers.nth(1)).toHaveText('Başlık');

  // Hide Oluşturan; the layout is saved whole after each burst of changes.
  await menu.getByRole('checkbox', { name: 'Oluşturan' }).click();
  await expect(page.locator('thead th', { hasText: 'Oluşturan' })).toHaveCount(0);
  const lastSaved = () =>
    (backend.callsTo(PREFS, 'PUT').at(-1)?.body as { columns: object[] } | undefined)?.columns ??
    [];
  await expect
    .poll(() => lastSaved().some((c) => JSON.stringify(c).includes('created_by_name')))
    .toBe(true);
  const columns = lastSaved();
  expect(columns.slice(0, 3)).toEqual([
    { key: 'status_display' },
    { key: 'title' },
    { key: 'offer_no' },
  ]);
  expect(columns).toContainEqual({ key: 'item_count', visible: false });
  expect(columns).toContainEqual({ key: 'created_by_name', visible: false });
  await page.screenshot({ path: 'test-results/offers-columns-reordered.png' });

  // Keyboard path: move Durum back down one place.
  await menu.getByRole('button', { name: 'Durum sütununu aşağı taşı' }).click();
  await expect(headers.first()).toHaveText('Başlık');

  // Varsayılana dön: the page's own order, and the saved layout is deleted.
  await page.getByRole('button', { name: 'Varsayılana dön' }).click();
  await expect(headers.first()).toHaveText('Teklif No');
  await expect(page.locator('thead th', { hasText: 'Kalem' })).toHaveCount(1);
  await expect.poll(() => backend.callsTo(PREFS, 'DELETE').length).toBe(1);
  consoleErrors.expectNone();
});

// Danışmalar. Contracts used here:
//   GET  /sales/offers/<id>/consultations/ · consultations/<task>/
//   GET  /projects/discussion-topics/<topic>/comments/
const consultFile = (id: number, filename: string) => ({
  id,
  filename,
  name: '',
  file_url: `http://127.0.0.1:8001/media/${filename}`,
  file_size: 180_000,
  uploaded_at: '2026-10-02T08:00:00Z',
});

const CONSULT_TASK = {
  id: 501,
  title: 'Konveyör gövdesi için ön değerlendirme ve malzeme ihtiyacı',
  department: 'design',
  department_display: 'Dizayn',
  status: 'completed',
  status_display: 'Tamamlandı',
  assigned_to_name: 'Dizayn Kullanıcı',
  target_completion_date: '2026-10-05',
  started_at: '2026-10-02T09:00:00Z',
  completed_at: '2026-10-03T14:30:00Z',
  completed_by_name: 'Dizayn Kullanıcı',
  description:
    'Müşterinin gönderdiği teknik şartname ve çizimler ektedir. Gövde kaynaklı imalat olacak, ' +
    'boya şartnamesi ikinci dosyadadır.\nTermin için ayrıca bilgi verilecektir; lütfen ağırlık ' +
    'tahmini ile birlikte dönüş yapın.',
  notes:
    'Çizimler incelendi. Gövde için tahmini ağırlık ve malzeme listesi yanıt dosyalarındadır, ' +
    'boya şartnamesinde belirsiz bir madde var, yorumlarda sordum.',
  shared_files: [
    consultFile(1, 'musteri-teknik-sartname-rev-03-onayli.pdf'),
    consultFile(2, 'boya-sartnamesi-ve-yuzey-hazirlik-talimati.pdf'),
    consultFile(3, 'govde-genel-yerlesim-cizimi.dwg'),
  ],
  completion_files: [
    consultFile(4, 'on-degerlendirme-malzeme-listesi.xlsx'),
    consultFile(5, 'agirlik-tahmini.pdf'),
    consultFile(6, 'on-tasarim-gorunus.png'),
  ],
};

// The widest a row gets: a long department, the longest status and a long name.
const CONSULT_PENDING = {
  ...CONSULT_TASK,
  id: 502,
  department: 'procurement',
  department_display: 'Satın Alma ve Tedarik',
  status: 'in_progress',
  status_display: 'Devam Ediyor',
  assigned_to_name: 'Satın Alma Sorumlusu Kullanıcı',
  started_at: null,
  completed_at: null,
  completed_by_name: '',
  notes: '',
  completion_files: [],
};

test('Danışmalar keeps each consultation on one short row and opens it whole in one window', async ({
  page,
  consoleErrors,
}) => {
  await openPage(page, {
    [`GET /sales/offers/${OFFER.id}/consultations/`]: {
      json: [
        { department: 'design', department_display: 'Dizayn', tasks: [CONSULT_TASK] },
        {
          department: 'procurement',
          department_display: 'Satın Alma ve Tedarik',
          tasks: [CONSULT_PENDING],
        },
      ],
    },
    [`GET /sales/offers/${OFFER.id}/consultations/501/`]: {
      json: { ...CONSULT_TASK, discussion_topic: { id: 77 } },
    },
    'GET /projects/discussion-topics/77/comments/': {
      json: [
        {
          id: 1,
          content: 'Boya şartnamesinde 4. madde hangi standarda göre?',
          created_by_name: 'Dizayn Kullanıcı',
          created_at: '2026-10-03T10:00:00Z',
        },
      ],
    },
  });
  await page.goto(`/sales/offers/?offer_no=${OFFER.offer_no}&tab=consultations`);
  const offer = page.getByRole('dialog', { name: `${OFFER.offer_no} — ${OFFER.title}` });
  const row = offer.locator('tbody tr').filter({ hasText: 'Dizayn' });
  const wide = offer.locator('tbody tr').filter({ hasText: 'Devam Ediyor' });
  await expect(row).toBeVisible();

  // Six files and two long notes, yet the row is one line and the table needs no sideways
  // scroll, from a large desktop screen down to a small laptop.
  const table = offer.locator('table');
  for (const width of [1920, 1440, 1366, 1280, 1200]) {
    await page.setViewportSize({ width, height: 900 });
    expect((await row.boundingBox())!.height).toBeLessThan(56);
    expect((await wide.boundingBox())!.height).toBeLessThan(56);
    const overflow = await table.evaluate((el) => {
      const box = el.parentElement!;
      return box.scrollWidth - box.clientWidth;
    });
    expect(overflow, `sideways scroll at ${width}px`).toBeLessThanOrEqual(0);
    await expect(wide.getByRole('button', { name: 'Düzenle' })).toBeInViewport();
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(row.getByRole('link')).toHaveCount(2);
  await expect(row.getByLabel('ve 2 dosya daha')).toHaveCount(2);
  await page.screenshot({ path: 'test-results/offers-consultations.png' });

  // The button opens everything about the consultation.
  await row.getByRole('button', { name: 'Detay ve Yorumlar' }).click();
  const detail = page.getByRole('dialog', { name: `${CONSULT_TASK.title} - Danışma Detayı` });
  await expect(detail.getByRole('region', { name: 'Danışma Notu' })).toContainText(
    'lütfen ağırlık tahmini ile birlikte dönüş yapın.',
  );
  await expect(detail.getByRole('region', { name: 'Yanıt Notu' })).toContainText(
    'yorumlarda sordum.',
  );
  for (const f of [...CONSULT_TASK.shared_files, ...CONSULT_TASK.completion_files]) {
    await expect(detail.getByRole('button', { name: f.filename, exact: true })).toBeVisible();
  }
  await expect(detail.getByText('Boya şartnamesinde 4. madde hangi standarda göre?')).toBeVisible();
  await page.screenshot({ path: 'test-results/offers-consultation-detail.png' });
  consoleErrors.expectNone();
});

test('a comment notification opens the consultation at its discussion, clear of the header', async ({
  page,
  consoleErrors,
}) => {
  const comments = Array.from({ length: 12 }, (_, i) => ({
    id: i + 1,
    content: `Yorum ${i + 1}: şartnamedeki madde için açıklama bekleniyor.`,
    created_by_name: 'Dizayn Kullanıcı',
    created_at: '2026-10-03T10:00:00Z',
  }));
  await openPage(page, {
    [`GET /sales/offers/${OFFER.id}/consultations/`]: {
      json: [{ department: 'design', department_display: 'Dizayn', tasks: [CONSULT_TASK] }],
    },
    [`GET /sales/offers/${OFFER.id}/consultations/501/`]: {
      json: { ...CONSULT_TASK, discussion_topic: { id: 77 } },
    },
    'GET /projects/discussion-topics/77/comments/': { json: comments },
  });
  await page.goto(`/sales/offers/?offer_no=${OFFER.offer_no}&tab=consultations&consult_task=501`);

  const detail = page.getByRole('dialog', { name: `${CONSULT_TASK.title} - Danışma Detayı` });
  const heading = detail.getByRole('heading', { name: 'Yorumlar (12)' });
  await expect(heading).toBeInViewport();
  // The window's own header stays on top while it scrolls: the heading and the
  // first comment must land below it, not behind it.
  const headerBottom = await detail
    .getByRole('heading', { name: `${CONSULT_TASK.title} - Danışma Detayı` })
    .evaluate((el) => el.parentElement!.parentElement!.getBoundingClientRect().bottom);
  await expect
    .poll(async () => (await heading.boundingBox())!.y)
    .toBeGreaterThanOrEqual(headerBottom);
  await expect(
    detail.getByText('Yorum 1: şartnamedeki madde için açıklama bekleniyor.'),
  ).toBeInViewport();
  await page.screenshot({ path: 'test-results/offers-consultation-from-link.png' });
  consoleErrors.expectNone();
});
