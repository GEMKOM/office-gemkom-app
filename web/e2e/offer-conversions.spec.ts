import { expect, mockBackend, seedSession, test } from './fixtures';

// Teklif Dönüşüm Onayı (/planning/offer-conversions/): planning opens an
// offer sales asked to convert, folds the parent kalem that only holds one
// priced child, and approves with that merge. OF-2026-0315 is the case that
// started it: EBT PANEL ×1 → EBT ORTA PANEL ×2 (price on the child).

const ROW = {
  offer_id: 322,
  offer_no: 'OF-2026-0315',
  offer_title: 'EBT PANEL',
  customer_name: 'Acme Çelik',
  customer_code: '009',
  delivery_date_requested: '2027-03-01',
  status: 'pending',
  status_display: 'Planlama Onayı Bekliyor',
  round: 1,
  requested_by_name: 'Satış Kişisi',
  requested_at: '2026-12-15T06:20:00Z',
  decided_by_name: '',
  decided_at: null,
  item_count: 2,
  open_comment_count: 0,
  converted_job_order: null,
};

const CHILD = {
  job_no: '009-39-01',
  title: 'EBT ORTA PANEL',
  quantity: 2,
  item_id: 1284,
  item_title: 'EBT ORTA PANEL',
  is_wrapper: false,
  has_price: true,
  weight_kg: '795.00',
  catalog_title: '',
  merged_from: [],
  merge: null,
  children: [],
};

const NESTED = {
  ...CHILD,
  job_no: '009-39',
  title: 'EBT PANEL',
  quantity: 1,
  item_id: 1283,
  item_title: 'EBT PANEL',
  has_price: false,
  weight_kg: null,
  catalog_title: 'EBT PANEL',
  merge: {
    parent_item_id: 1283,
    child_item_id: 1284,
    child_title: 'EBT ORTA PANEL',
    allowed: true,
    reason: '',
  },
  children: [CHILD],
};

const MERGED = {
  ...CHILD,
  job_no: '009-39',
  catalog_title: 'EBT PANEL',
  merged_from: [{ item_id: 1283, title: 'EBT PANEL', quantity: 1 }],
};

const DETAIL = {
  offer: {
    id: 322,
    offer_no: 'OF-2026-0315',
    title: 'EBT PANEL',
    status: 'submitted_customer',
    status_display: 'Müşteriye Sunuldu',
    customer_name: 'Acme Çelik',
    customer_code: '009',
    delivery_date_requested: '2027-03-01',
    created_by_name: 'Satış Kişisi',
    converted_job_order: null,
  },
  review: {
    id: 1,
    status: 'pending',
    status_display: 'Planlama Onayı Bekliyor',
    round: 1,
    requested_by_name: 'Satış Kişisi',
    requested_at: '2026-12-15T06:20:00Z',
    decided_by_name: '',
    decided_at: null,
    open_comment_count: 1,
  },
  merges: [],
  kalemler: [
    {
      id: 1283,
      title: 'EBT PANEL',
      quantity: 1,
      catalog_title: 'EBT PANEL',
      is_custom: false,
      has_price: false,
      weight_kg: null,
      children: [
        {
          id: 1284,
          title: 'EBT ORTA PANEL',
          quantity: 2,
          catalog_title: '',
          is_custom: true,
          has_price: true,
          weight_kg: '795.00',
          children: [],
        },
      ],
    },
  ],
  plan: [NESTED],
  plan_error: '',
  merge_problems: [],
  merge_suggestion_count: 1,
  conversion_blockers: [],
  jobs: [],
  undo_blockers: [],
  comments: [
    {
      id: 5,
      round: 1,
      kind: 'requested',
      kind_display: 'Planlamaya gönderildi',
      item_id: null,
      item_title: '',
      text: 'Müşteri siparişi geldi.',
      resolved: false,
      author_name: 'Satış Kişisi',
      created_at: '2026-12-15T06:20:00Z',
    },
    {
      id: 6,
      round: 1,
      kind: 'comment',
      kind_display: 'Yorum',
      item_id: 1283,
      item_title: 'EBT PANEL',
      text: 'Tek kalem yeter: EBT ORTA PANEL ×2.',
      resolved: false,
      author_name: 'Planlama Kişisi',
      created_at: '2026-12-15T07:00:00Z',
    },
  ],
  can_review: true,
  can_request: false,
};

const APPROVED = {
  ...DETAIL,
  review: { ...DETAIL.review, status: 'approved' },
  offer: { ...DETAIL.offer, status: 'converted', converted_job_order: '009-39' },
  jobs: [
    {
      job_no: '009-39',
      title: 'EBT ORTA PANEL',
      quantity: 2,
      status: 'draft',
      status_display: 'Taslak',
      parent: null,
    },
  ],
};

test('planning folds the needless parent and approves the job tree', async ({
  page,
  consoleErrors,
}) => {
  const session = await seedSession(page, { admin: true });
  let approved = false;
  const backend = await mockBackend(
    page,
    {
      'GET /sales/conversion-reviews/': () => ({
        json: { results: [ROW], counts: { pending: 1 } },
      }),
      'GET /sales/conversion-reviews/322/': () => ({ json: approved ? APPROVED : DETAIL }),
      'POST /sales/conversion-reviews/322/preview/': () => ({
        json: { ...DETAIL, plan: [MERGED], merge_suggestion_count: 0 },
      }),
      'POST /sales/conversion-reviews/322/approve/': () => {
        approved = true;
        return { json: APPROVED };
      },
    },
    { session },
  );

  await page.goto('/planning/offer-conversions/?offer=OF-2026-0315');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Satışın Kalemleri')).toBeVisible();
  await expect(dialog.getByText('Tek kalem yeter: EBT ORTA PANEL ×2.')).toBeVisible();
  // Planning sees which kalem carries the price, never the price itself.
  await expect(dialog.getByText('Fiyatlı', { exact: true })).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/offer-conversion-before.png` });
  }

  await dialog.getByLabel('Alt kalemle tek iş emri').click();
  await expect(dialog.getByText(/Birleştirildi: EBT PANEL ×1/)).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/offer-conversion-merged.png` });
  }

  await dialog.getByRole('button', { name: /Onayla, İş Emirlerini Oluştur/ }).click();
  await page.getByRole('button', { name: 'Onayla ve oluştur' }).click();
  await expect(dialog.getByText('Oluşturulan İş Emirleri')).toBeVisible();
  await expect(dialog.getByRole('link', { name: '009-39' })).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/offer-conversion-approved.png` });
  }

  const approve = backend.callsTo('/sales/conversion-reviews/322/approve/', 'POST')[0]!;
  expect(approve.body).toEqual({ merges: [{ parent: 1283, title: '' }] });
  consoleErrors.expectNone();
});
