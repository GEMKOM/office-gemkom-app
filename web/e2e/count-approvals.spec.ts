import { expect, mockBackend, seedSession, test } from './fixtures';

// Depo → Sayım → Sayım Onayları: a long list of shelves waiting, searched and
// sorted; an opened shelf takes the list's place and Sonraki steps on.
//   GET /warehouse/stock-counts/parts/?status=review
//   GET /warehouse/stock-counts/5/ · part-review/ · lines/

const SHOTS = process.env.E2E_SHOTS;

const part = (n: number) => ({
  key: `loc:${n}`,
  label: `I${n} · Raf ${n}`,
  status: 'review',
  status_label: 'Onayda',
  note: '',
  submitted_by_name: n % 2 ? 'Deneme Sayan' : 'Örnek Kişi',
  submitted_at: `2026-12-08T${String(8 + Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}:00Z`,
  decided_by_name: null,
  decided_at: null,
});
// As the server sends them: by when they were sent, so the shelf numbers are mixed.
const NUMBERS = Array.from({ length: 140 }, (_, i) => ((i * 37) % 140) + 1);
const PARTS = NUMBERS.map((n, i) => ({ ...part(n), submitted_at: part(i).submitted_at }));
const ROWS = PARTS.map((p, i) => ({
  ...p,
  count: 5,
  count_number: 'SAY-2026-0005',
  warehouse_code: 'HAMMADDE',
  warehouse_name: 'Hammadde Deposu',
  counted_on: '2026-12-08',
  card_lines: (i % 9) + 1,
  piece_lines: 0,
}));

const COUNT = {
  id: 5,
  number: 'SAY-2026-0005',
  warehouse: 1,
  warehouse_code: 'HAMMADDE',
  warehouse_name: 'Hammadde Deposu',
  locations: [],
  status: 'draft',
  status_label: 'Sayımda',
  zero_uncounted: false,
  trial: false,
  trial_result: null,
  counted_on: '2026-12-08',
  note: '',
  created_by_name: 'Depo',
  created_at: '2026-12-08T08:00:00Z',
  submitted_by_name: null,
  submitted_at: null,
  posted_by_name: null,
  posted_at: null,
  line_count: 2,
  counted_count: 2,
  piece_line_count: 0,
  piece_counted_count: 0,
  recount_count: 0,
  difference_count: null,
  over_limit_count: null,
  piece_totals: { pieces: 0, kg: '0.000', pieces_without_weight: 0 },
  locations_progress: [],
  jobs_progress: null,
  parts: PARTS,
  sheets: [],
  review: null,
  shows_system: false,
  can_approve: true,
  reopens_parts: true,
};

const card = (item: number, name: string, here: string, difference: string) => ({
  key: `c${item}:`,
  kind: 'cards',
  item,
  item_code: `0018 00${item} 0040 000 001`,
  item_name: name,
  item_unit: 'adet',
  job_no: '',
  counted: here,
  system: String(Number(here) - Number(difference)),
  difference,
  over_limit: Math.abs(Number(difference)) > 5,
  status: Number(difference) ? 'differs' : 'ok',
  recount: false,
  locations: [{ code: 'I12', quantity: here, counted_by: 'Deneme Sayan' }],
  line_ids: [item],
  held: 0,
  here_line_ids: [item],
  here,
});
const REVIEW = {
  cards: [
    card(12, 'CİVATA M12', '8.000', '0.000'),
    card(16, 'SOMUN M16', '5.000', '2.000'),
    card(20, 'PUL M20', '1.000', '-30.000'),
  ],
  plate: [],
  boy: [],
};

test('approver: search and sort the waiting list, open a shelf at the top, step to the next', async ({
  page,
  consoleErrors,
}) => {
  const session = await seedSession(page, { admin: false, grants: ['/warehouse/'] });
  await mockBackend(
    page,
    {
      'GET /warehouse/stock-counts/parts/': { json: ROWS },
      'GET /warehouse/stock-counts/5/': { json: COUNT },
      'GET /warehouse/stock-counts/5/part-review/': { json: REVIEW },
      'GET /warehouse/stock-counts/5/lines/': { json: { count: 0, results: [] } },
    },
    { session },
  );

  await page.goto('/warehouse/count-approvals/');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'Sayım Onayları' })).toBeVisible();
  await expect(main.locator('tbody tr')).toHaveCount(140);
  await expect(main.getByText('140 onay bekleyen')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-list.png` });

  // Sorted by shelf: I2 comes before I12.
  await main.getByRole('button', { name: 'Bölüm' }).click();
  await expect(main.locator('tbody tr').nth(1)).toContainText('I2 · Raf 2');
  await expect(main.locator('tbody tr').nth(11)).toContainText('I12 · Raf 12');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-sorted.png` });

  // A lower-case i finds the shelves written with a capital I.
  await main.getByRole('textbox', { name: 'Onaylarda ara' }).fill('i12');
  await expect(main.locator('tbody tr')).toHaveCount(11);
  await expect(main.getByText('11 / 140 onay bekleyen')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-search.png` });
  await main.getByRole('textbox', { name: 'Onaylarda ara' }).fill('');

  // A shelf far down the list opens at the top of the page, with no list above it.
  await main.getByText('I139 · Raf 139').click();
  const approve = main.getByRole('button', { name: 'Onayla' });
  await expect(approve).toBeVisible();
  await expect(approve).toBeInViewport();
  await expect(main.getByRole('button', { name: 'Listeye dön' })).toBeInViewport();
  await expect(main.getByText('Sistemle karşılaştırma')).toBeInViewport();
  await expect(main.getByText('139 / 140 onay bekleyen')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/4-opened.png` });

  // Against the system, the row that is furthest off first.
  const compare = main.locator('section').filter({ hasText: 'Sistemle karşılaştırma' }).first();
  await compare.getByRole('button', { name: 'Fark' }).click();
  await compare.getByRole('button', { name: 'Fark' }).click();
  await expect(compare.locator('tbody tr').first()).toContainText('PUL M20');
  await compare.getByRole('textbox', { name: 'Satırlarda ara' }).fill('somun');
  await expect(compare.locator('tbody tr')).toHaveCount(1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-compare.png` });

  await main.getByRole('button', { name: 'Sonraki', exact: true }).click();
  await expect(main.getByText('140 / 140 onay bekleyen')).toBeVisible();
  await expect(page).toHaveURL(/bolum=loc%3A140/);
  await expect(main.getByRole('button', { name: 'Sonraki', exact: true })).toBeDisabled();

  // A double click is one step back to the list, not two steps out of the page.
  await main.getByRole('button', { name: 'Listeye dön' }).dblclick();
  await expect(main.locator('tbody tr')).toHaveCount(140);
  await expect(page).toHaveURL(/\/warehouse\/count-approvals\/?\?sira=label$/);
  // Still sorted by shelf.
  await expect(main.locator('tbody tr').nth(1)).toContainText('I2 · Raf 2');

  // The browser's Back button returns from an opened shelf to the list as it was searched.
  await main.getByRole('textbox', { name: 'Onaylarda ara' }).fill('i13');
  await expect(main.locator('tbody tr')).toHaveCount(11);
  await main.getByText('I135 · Raf 135').click();
  await expect(approve).toBeInViewport();
  await page.goBack();
  await expect(main.getByRole('heading', { level: 1, name: 'Sayım Onayları' })).toBeVisible();
  await expect(main.locator('tbody tr')).toHaveCount(11);
  await expect(main.getByRole('textbox', { name: 'Onaylarda ara' })).toHaveValue('i13');
  consoleErrors.expectNone();
});
