import { expect, mockBackend, paginated, seedSession, test } from './fixtures';

// Drawing review with an external reviewer: the approval checklist, the
// rejection with its categories, and Çizim Kalite Raporu. The reviewer here
// holds only the external reviewer permission, no design page.

const RELEASE = {
  id: 41,
  job_order: '900-12',
  job_order_no: '900-12',
  job_order_title: 'Deneme Paneli',
  revision_number: 2,
  revision_code: 'B2',
  folder_path: 'C:\\CIZIM\\900-12\\B2',
  changelog: 'Flanş delikleri güncellendi',
  status: 'pending_approval',
  status_display: 'İnceleme Bekliyor',
  released_by_name: 'Tasarımcı Bir',
  released_at: '2026-11-02T08:00:00Z',
  release_topic_id: null,
  approval_state: {
    approval_count: 2,
    required_count: 2,
    has_lead_approval: true,
    review_round: 2,
    external_review_required: true,
    external_review_waived: false,
    has_external_approval: false,
  },
  can_approve: true,
  review_round: 2,
  high_risk: true,
  external_review_required: true,
  external_review_reasons: [
    { code: 'high_risk', label: 'Yayınlayan yüksek riskli olarak işaretledi' },
  ],
};

const DETAIL = {
  ...RELEASE,
  vote_roles: ['external'],
  can_set_external_review: true,
  can_confirm_returns: true,
  approvals: [],
  external_review_log: [
    {
      id: 1,
      action: 'set',
      action_display: 'Eklendi',
      reasons: ['Yayınlayan yüksek riskli olarak işaretledi'],
      actor_name: 'Tasarımcı Bir',
      note: '',
      created_at: '2026-11-02T08:00:00Z',
    },
  ],
  review_rounds: [
    {
      round: 1,
      is_current: false,
      submitted_at: '2026-11-01T09:00:00Z',
      submitted_at_reliable: true,
      submitted_by_name: 'Tasarımcı Bir',
      approvals: [
        {
          id: 1,
          approver_name: 'Tasarımcı İki',
          decision: 'rejected',
          decision_display: 'Reddedildi',
          role: 'design',
          role_display: 'Tasarım onayı',
          created_at: '2026-11-01T11:00:00Z',
          seconds_from_submission: 7200,
        },
      ],
    },
    {
      round: 2,
      is_current: true,
      submitted_at: '2026-11-02T08:00:00Z',
      submitted_at_reliable: true,
      submitted_by_name: 'Tasarımcı Bir',
      approvals: [
        {
          id: 2,
          approver_name: 'Tasarımcı İki',
          decision: 'approved',
          decision_display: 'Olumlu',
          role: 'design',
          role_display: 'Tasarım onayı',
          created_at: '2026-11-02T08:01:30Z',
          seconds_from_submission: 90,
          checklist: null,
        },
      ],
    },
  ],
  returns: [
    {
      id: 9,
      release: 41,
      job_order_no: '900-12',
      revision: 'B2',
      kind: 'review_rejection',
      kind_display: 'İncelemede ret',
      review_round: 1,
      reason: 'Tolerans eksik',
      cause: 'design_error',
      cause_display: 'Tasarım hatası',
      error_type_display: 'Tolerans',
      effective_cause: 'design_error',
      effective_cause_display: 'Tasarım hatası',
      effective_error_type: 'tolerance',
      effective_error_type_display: 'Tolerans',
      severity_display: 'Orta',
      caught_at_display: 'Tasarım incelemesi',
      is_confirmed: false,
      created_by_name: 'Tasarımcı İki',
      created_at: '2026-11-01T11:00:00Z',
      changes: [],
    },
  ],
  origin_returns: [],
};

const breakdown = (code: string, label: string, count: number, unconfirmed: number) => ({
  code,
  label,
  count,
  confirmed: count - unconfirmed,
  unconfirmed,
});

const REPORT = {
  totals: {
    returns: 3,
    design_errors: 2,
    unconfirmed_returns: 1,
    uncategorized_returns: 0,
    unrecorded_revisions: 0,
    requests_pending: 0,
    requests_refused: 0,
    estimated_cost_eur: '500.00',
    hours_lost: '8.00',
    releases: 4,
    approvals: 7,
    approvals_without_checklist: 2,
    timed_approvals: 7,
    median_seconds: 120,
    within_5_minutes: 5,
  },
  by_kind: [breakdown('review_rejection', 'İncelemede ret', 1, 1)],
  by_cause: [breakdown('design_error', 'Tasarım hatası', 2, 1)],
  by_error_type: [breakdown('tolerance', 'Tolerans', 2, 1)],
  by_severity: [breakdown('medium', 'Orta', 3, 1)],
  by_caught_at: [breakdown('design_review', 'Tasarım incelemesi', 3, 1)],
  by_releaser: [
    {
      user_id: 11,
      name: 'Tasarımcı Bir',
      releases: 4,
      returns: 3,
      design_errors: 2,
      design_errors_unconfirmed: 1,
    },
  ],
  by_approver: [
    {
      user_id: 12,
      name: 'Tasarımcı İki',
      approvals: 5,
      without_checklist: 2,
      design_errors: 2,
      design_errors_unconfirmed: 1,
      timed_approvals: 5,
      median_seconds: 90,
      fastest_seconds: 20,
      within_5_minutes: 4,
    },
  ],
  fastest_approvals: [
    {
      approval_id: 2,
      release_id: 41,
      job_order_no: '900-12',
      revision: 'B2',
      approver_id: 12,
      approver_name: 'Tasarımcı İki',
      role: 'design',
      review_round: 2,
      seconds: 90,
      approved_at: '2026-11-02T08:01:30Z',
      has_checklist: false,
    },
  ],
  waiting_external_review: [],
  external_reviewers: ['Dış İnceleyici'],
  sample_percent: 20,
};

const REVIEWER = { codenames: ['review_drawings_externally'] };

test('an external reviewer outside design approves through the checklist', async ({
  page,
  consoleErrors,
}) => {
  const session = await seedSession(page, REVIEWER);
  const backend = await mockBackend(
    page,
    {
      'GET /projects/drawing-releases/pending_approvals/': { json: paginated([RELEASE]) },
      'GET /projects/drawing-releases/41/': { json: DETAIL },
      'POST /projects/drawing-releases/41/approve/': {
        json: { message: 'Değerlendirmeniz kaydedildi. Yayın yayınlandı.', published: true },
      },
    },
    { session },
  );

  await page.goto('/design/release-approvals/?release_id=41');
  const detail = page.getByRole('dialog', { name: '900-12 — Rev.B2' });
  await expect(detail.getByText('Dış inceleme gerekli.')).toBeVisible();
  await expect(
    detail.getByText(/Neden: Yayınlayan yüksek riskli olarak işaretledi\./),
  ).toBeVisible();
  // Both rounds are there; the first one's rejection no longer counts.
  await expect(detail.getByText('Önceki tur, sayılmaz')).toBeVisible();
  await expect(detail.getByText('2 sa', { exact: true })).toBeVisible();
  await expect(detail.getByText('1 dk', { exact: true })).toBeVisible();
  await expect(detail.getByText('Kontrol listesi yok')).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/drawing-review-detail.png` });
  }

  await detail.getByRole('button', { name: 'Olumlu' }).click();
  const approve = page.getByRole('dialog', { name: 'Olumlu Değerlendirme' });
  await expect(
    approve.getByText(/dış inceleme olarak kaydedilir; iki tasarım onayından biri sayılmaz/),
  ).toBeVisible();

  // Nothing is sent until every item has an answer.
  await approve.getByRole('button', { name: 'Olumlu Değerlendir' }).click();
  await expect(approve.getByText('Bu madde yanıtlanmalıdır').first()).toBeVisible();
  expect(backend.callsTo('/projects/drawing-releases/41/approve/', 'POST')).toHaveLength(0);

  const items = ['Ölçüler', 'Toleranslar', 'Malzeme', 'Malzeme listesi (BOM)', 'Kaynak sembolleri'];
  for (const item of items) {
    await approve
      .getByRole('radiogroup', { name: item, exact: true })
      .getByLabel('Kontrol edildi')
      .check();
  }
  await approve
    .getByRole('radiogroup', { name: 'Karşı parçalarla uyum' })
    .getByLabel('Bu çizimde yok')
    .check();
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/drawing-review-checklist.png` });
  }
  await approve.getByRole('button', { name: 'Olumlu Değerlendir' }).click();

  await expect(approve).toBeHidden();
  const sent = backend.callsTo('/projects/drawing-releases/41/approve/', 'POST');
  expect(sent).toHaveLength(1);
  expect(sent[0]!.body).toEqual({
    checklist: {
      dimensions: 'checked',
      tolerances: 'checked',
      material: 'checked',
      bom: 'checked',
      weld_symbols: 'checked',
      mating_fit: 'na',
    },
  });
  // Published: the detail window closes with it.
  await expect(detail).toBeHidden();
  consoleErrors.expectNone();
});

test('rejecting from the list asks for the categories', async ({ page, consoleErrors }) => {
  const session = await seedSession(page, REVIEWER);
  const backend = await mockBackend(
    page,
    {
      'GET /projects/drawing-releases/pending_approvals/': { json: paginated([RELEASE]) },
      'GET /projects/drawing-releases/41/': { json: DETAIL },
      'POST /projects/drawing-releases/41/reject/': { json: { status: 'success' } },
    },
    { session },
  );

  await page.goto('/design/release-approvals/');
  await expect(page.getByText('Flanş delikleri güncellendi')).toBeVisible();
  await page.getByRole('button', { name: 'Reddet' }).click();
  const reject = page.getByRole('dialog', { name: 'Yayını Reddet' });
  await reject.getByLabel('Reddetme Nedeni').fill('Kaynak sembolü eksik');
  await reject.getByRole('button', { name: 'Reddet' }).click();
  await expect(reject.getByText('Neden türü seçilmelidir')).toBeVisible();
  expect(backend.callsTo('/projects/drawing-releases/41/reject/', 'POST')).toHaveLength(0);

  await reject.getByRole('combobox', { name: 'Neden Türü' }).click();
  await page.getByRole('option', { name: 'Tasarım hatası' }).click();
  await reject.getByRole('combobox', { name: 'Hata Türü' }).click();
  await page.getByRole('option', { name: 'Kaynak', exact: true }).click();
  await reject.getByRole('combobox', { name: 'Önem Derecesi' }).click();
  await page.getByRole('option', { name: 'Orta' }).click();
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/drawing-review-reject.png` });
  }
  await reject.getByRole('button', { name: 'Reddet' }).click();
  await expect(reject).toBeHidden();
  expect(backend.callsTo('/projects/drawing-releases/41/reject/', 'POST')[0]!.body).toEqual({
    reason: 'Kaynak sembolü eksik',
    cause: 'design_error',
    error_type: 'weld',
    severity: 'medium',
    caught_at: 'design_review',
  });
  consoleErrors.expectNone();
});

test('Çizim Kalite Raporu: totals, who approved how fast, and the returns behind a count', async ({
  page,
  consoleErrors,
}) => {
  const session = await seedSession(page, REVIEWER);
  const backend = await mockBackend(
    page,
    {
      'GET /projects/drawing-quality/report/': { json: REPORT },
      'GET /projects/drawing-quality/settings/': {
        json: { external_sample_percent: 20, can_edit: false },
      },
      'GET /projects/drawing-returns/': { json: paginated(DETAIL.returns) },
      'POST /projects/drawing-returns/9/confirm/': { json: { id: 9 } },
    },
    { session },
  );

  await page.goto('/design/drawing-quality/?date_from=2026-11-01');
  await expect(page.getByRole('heading', { name: 'Çizim Kalite Raporu' })).toBeVisible();
  await expect(page.getByText('Geri Dönen Çizim', { exact: true })).toBeVisible();
  await expect(page.getByText('5 (%71,4)')).toBeVisible();
  const approver = page.getByRole('row', { name: /Tasarımcı İki 5/ });
  await expect(approver.getByText('20 sn')).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.screenshot({
      path: `${process.env.SHOT_DIR}/drawing-quality-report.png`,
      fullPage: true,
    });
  }

  await page
    .getByRole('button', { name: 'Tasarımcı İki: onayladığı çizimlerde 2 tasarım hatası' })
    .click();
  const drill = page.getByRole('dialog', { name: /Geri Dönüşler/ });
  await expect(drill.getByText('Tolerans eksik')).toBeVisible();
  await expect(drill.getByText('Neden doğrulanmadı')).toBeVisible();
  const asked = backend.callsTo('/projects/drawing-returns/', 'GET')[0]!;
  expect(asked.query).toContain('approver=12');
  expect(asked.query).toContain('cause=design_error');
  expect(asked.query).toContain('date_from=2026-11-01');
  consoleErrors.expectNone();
});

test('on a phone the report and the release window stay inside the screen', async ({
  page,
  consoleErrors,
}) => {
  // The wide tables scroll inside their own box; the page itself must not pan sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  const session = await seedSession(page, REVIEWER);
  await mockBackend(
    page,
    {
      'GET /projects/drawing-quality/report/': { json: REPORT },
      'GET /projects/drawing-quality/settings/': {
        json: { external_sample_percent: 20, can_edit: false },
      },
      'GET /projects/drawing-releases/pending_approvals/': { json: paginated([RELEASE]) },
      'GET /projects/drawing-releases/41/': { json: DETAIL },
    },
    { session },
  );
  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  await page.goto('/design/drawing-quality/');
  await expect(page.getByText('Geri Dönen Çizim', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'En Hızlı Onaylar' })).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(1);
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/phone-report.png`, fullPage: true });
  }

  await page.goto('/design/release-approvals/?release_id=41');
  const dialog = page.getByRole('dialog', { name: /Rev\./ });
  await expect(dialog.getByRole('columnheader', { name: 'İnceleyen' }).first()).toBeVisible();
  // The window is as wide as the screen and no wider: its header and footer do not pan.
  const box = await dialog.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(391);
  expect(
    await dialog.evaluate((el) => {
      const body = el.querySelector('.mantine-Modal-body') ?? el;
      return body.scrollWidth - body.clientWidth;
    }),
  ).toBeLessThanOrEqual(1);
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/phone-release.png` });
  }
  consoleErrors.expectNone();
});

test('a designer without the permission is refused the quality report', async ({ page }) => {
  const session = await seedSession(page, { grants: ['/design/', '/design/release-approvals/'] });
  await mockBackend(page, {}, { session });
  await page.goto('/design/drawing-quality/');
  await expect(
    page.getByRole('main').getByRole('heading', { name: 'Erişim yetkiniz yok' }),
  ).toBeVisible();
});
