import { expect, mockBackend, paginated, seedSession, test } from './fixtures';

// Talepler › Departman Talepleri: a request planning took over says where it
// stands in purchasing (purchase_progress), on the list and line by line in
// the detail window. Contracts used here:
//   GET /planning/department-requests/       rows carry purchase_progress
//                                            {stage, label, total, mixed, counts}
//   GET /planning/department-requests/<id>/  the same with `lines`

const PROGRESS = {
  stage: 'proforma',
  label: 'Proforma Aşamasında',
  total: 3,
  mixed: true,
  counts: [
    { stage: 'proforma', label: 'Proforma Aşamasında', count: 1 },
    { stage: 'ordered', label: 'Sipariş Verildi', count: 1 },
    { stage: 'received', label: 'Teslim Alındı', count: 1 },
  ],
};

const ROW = {
  id: 41,
  request_number: 'DR-2026-0041',
  title: 'Pres bakım malzemeleri',
  department: 'maintenance',
  priority: 'urgent',
  needed_date: '2026-12-30',
  created_at: '2026-12-10T08:00:00Z',
  status: 'transferred',
  status_label: 'Satın Almaya Aktarıldı',
  items_count: 3,
  planning_request_keys: ['BK-600'],
  purchase_progress: PROGRESS,
};

const line = (
  id: number,
  description: string,
  stage: string,
  label: string,
  order: object = {},
) => ({
  id,
  stage,
  stage_label: label,
  item_code: '730.06.004',
  item_name: 'FABRİKA BAKIM ONARIM GİDERLERİ',
  item_unit: 'adet',
  item_description: description,
  quantity: '2.000',
  planning_request_number: 'BK-600',
  purchase_request_number: 'PR-2026-0900',
  order_no: null,
  ordered_at: null,
  expected_delivery: null,
  ...order,
});

test('a transferred request shows its purchase stage and its lines', async ({
  page,
  consoleErrors,
}) => {
  const session = await seedSession(page, {
    admin: false,
    grants: ['/general/department-requests/list/'],
  });
  await mockBackend(
    page,
    {
      'GET /planning/department-requests/': {
        json: paginated([
          ROW,
          {
            ...ROW,
            id: 40,
            title: 'Vinç halatı',
            purchase_progress: {
              stage: 'cancelled',
              label: 'Vazgeçildi',
              total: 1,
              mixed: false,
              counts: [{ stage: 'cancelled', label: 'Vazgeçildi', count: 1 }],
            },
          },
          // Planning marked it transferred without lines: the plain status stays.
          { ...ROW, id: 39, title: 'Eski talep', purchase_progress: null },
        ]),
      },
      'GET /planning/department-requests/41/': {
        json: {
          ...ROW,
          items: [],
          files: [],
          purchase_request_keys: ['PR-2026-0900'],
          purchase_progress: {
            ...PROGRESS,
            lines: [
              line(1, 'Hidrolik hortum', 'proforma', 'Proforma Aşamasında', {
                order_no: 1510,
                ordered_at: '2026-12-22',
                expected_delivery: '2026-12-29',
              }),
              line(2, 'Rulman 6204', 'ordered', 'Sipariş Verildi', {
                order_no: 1511,
                ordered_at: '2026-12-22',
              }),
              line(3, 'Keçe takımı', 'received', 'Teslim Alındı', { order_no: 1511 }),
            ],
          },
        },
      },
    },
    { session },
  );
  const main = page.getByRole('main');

  await page.goto('/general/department-requests/list/');
  const row = (title: string) => main.getByRole('row').filter({ hasText: title });
  await expect(row('Pres bakım malzemeleri')).toContainText('Proforma Aşamasında (1/3)');
  await expect(row('Pres bakım malzemeleri')).toContainText('1 Sipariş Verildi · 1 Teslim Alındı');
  await expect(row('Vinç halatı')).toContainText('Vazgeçildi');
  await expect(row('Eski talep')).toContainText('Satın Almaya Aktarıldı');

  await page.goto('/general/department-requests/list/?request=41');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Satın Alma Durumu')).toBeVisible();
  const lineRow = (text: string) => dialog.getByRole('row').filter({ hasText: text });
  await expect(lineRow('Hidrolik hortum')).toContainText('Proforma Aşamasında');
  await expect(lineRow('Hidrolik hortum')).toContainText('1510');
  await expect(lineRow('Hidrolik hortum')).toContainText('29.12.2026');
  await expect(lineRow('Rulman 6204')).toContainText('Sipariş Verildi');
  await expect(lineRow('Keçe takımı')).toContainText('Teslim Alındı');

  consoleErrors.expectNone();
});
