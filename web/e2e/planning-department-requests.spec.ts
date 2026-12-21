import { expect, mockBackend, paginated, seedSession, test } from './fixtures';

// Departman Talepleri (/planning/department-requests/): one tab per list, a
// bubble on the lists waiting on planning, Planlama Talepleri line by line,
// and Transfer Et opens the planning request form filled from the department
// request, with one job-order request for all of its rows.

const APPROVED = [
  {
    id: 31,
    requestor_username: 'ayse',
    department: 'maintenance',
    priority: 'urgent',
    needed_date: '2026-12-01',
    status: 'approved',
    status_label: 'Onaylandı',
    items_count: 2,
  },
];

const DEPARTMENT_DETAIL = {
  ...APPROVED[0],
  title: 'Hat 2 bakım malzemesi',
  items: [
    { item_code: 'K-1', item_name: 'Rulman', quantity: 4, item_unit: 'adet', job_no: '24-118' },
    { item_code: 'K-2', item_name: 'Kayış', quantity: 1, item_unit: 'metre', job_no: '24-120' },
  ],
  files: [],
};

const LINES = [
  {
    id: 301,
    planning_request: 7,
    planning_request_number: 'PT-2026-0042',
    job_no: '24-118',
    item_code: '0018 0001',
    item_name: 'Cıvata M12',
    item_category_code: '0018',
    item_category_name: 'Civata',
    item_unit: 'adet',
    quantity: '10.00',
    quantity_from_inventory: '0.00',
    quantity_to_purchase: '10.00',
    line_status: 'to_buy',
    line_status_label: 'Satın Alma Bekliyor',
    request_priority: 'normal',
    needed_date: '2026-12-20',
    is_delivered: false,
    delivered_quantity: '0.00',
    procurement: {
      pr_number: null,
      pr_status: null,
      pr_status_label: null,
      pr_count: 0,
      po_id: null,
      po_supplier_name: null,
      po_ordered_at: null,
      po_delivery_days: null,
      po_expected_delivery: null,
      po_unit_price: null,
      po_currency: null,
      po_count: 0,
      ordered_quantity: '0.00',
    },
  },
];

const PLANNING = [
  {
    id: 7,
    request_number: 'PT-2026-0042',
    title: 'Rulman alımı',
    created_by_username: 'plan',
    priority: 'normal',
    status: 'draft',
    status_label: 'Taslak',
    items_count: 1,
  },
];

test('admin: department requests to transfer, and the transfer form', async ({
  page,
  consoleErrors,
}) => {
  const session = await seedSession(page, { admin: true });
  const backend = await mockBackend(
    page,
    {
      'GET /planning/department-requests/approved_requests/': {
        json: paginated(APPROVED, { count: 1 }),
      },
      'GET /planning/department-requests/31/': { json: DEPARTMENT_DETAIL },
      'GET /planning/requests/': (req) => ({
        json: paginated(req.query.get('status') === 'pending_erp_entry' ? [] : PLANNING),
      }),
      'GET /planning/request-drafts/': { json: paginated([]) },
      'GET /planning/items/': { json: paginated(LINES) },
      'GET /procurement/item-categories/': { json: [{ id: 1, code: '0018', name: 'Civata' }] },
      'GET /projects/job-orders/dropdown/': {
        json: [
          { job_no: '24-118', title: 'Vinç' },
          { job_no: '24-120', title: 'Konveyör' },
        ],
      },
    },
    { session },
  );

  await page.goto('/planning/department-requests/?dr_department=maintenance');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'Departman Talepleri' })).toBeVisible();
  // Opens on the tab with a bubble: one department request to transfer.
  const departmentTab = main.getByRole('tab', { name: /^Departman Talepleri/ });
  await expect(departmentTab).toHaveAttribute('aria-selected', 'true');
  await expect(departmentTab).toContainText('1');
  await expect(main.getByRole('row').filter({ hasText: 'ayse' })).toBeVisible();
  const approved = backend
    .callsTo('/planning/department-requests/approved_requests/', 'GET')
    .map((call) => new URLSearchParams(call.query));
  expect(approved.some((q) => q.get('department') === 'maintenance')).toBe(true);

  await main.getByRole('tab', { name: /^ERP Girişi Bekleyen/ }).click();
  await expect(main.getByText('ERP girişi bekleyen planlama talebi bulunamadı.')).toBeVisible();
  await main.getByRole('tab', { name: /^Planlama Talepleri/ }).click();
  await expect(main.getByRole('row').filter({ hasText: 'Rulman alımı' })).toBeVisible();
  await main.getByText('Kalemler', { exact: true }).click();
  await expect(page).toHaveURL(/tab=planning/);
  await expect(page).toHaveURL(/view=lines/);
  const line = main.getByRole('row').filter({ hasText: 'Cıvata M12' });
  await expect(line).toContainText('Satın Alma Bekliyor');
  expect(
    new URLSearchParams(backend.callsTo('/planning/items/', 'GET')[0]!.query).get(
      'include_procurement',
    ),
  ).toBe('true');

  await main.getByRole('tab', { name: /^Departman Talepleri/ }).click();

  await main
    .getByRole('row')
    .filter({ hasText: 'ayse' })
    .getByRole('button', { name: 'Transfer Et' })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Planlama Talebi Oluştur (Departman Talebinden)');
  await expect(dialog.getByLabel('Ürün kodu 2')).toHaveValue('K-2');
  await expect(dialog.getByLabel('İş no 2')).toHaveValue('24-120 - Konveyör');
  // The form's open job orders load once; the İş Emri filter box loads all of them (?all=true).
  expect(
    backend
      .callsTo('/projects/job-orders/dropdown/', 'GET')
      .filter((c) => c.query.includes('open_only=true')),
  ).toHaveLength(1);
  consoleErrors.expectNone();
});
