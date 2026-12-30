import { expect, mockBackend, paginated, seedSession, test } from './fixtures';

// Depo → Sayım, one count → Sacları İşle: the approver reads what would happen
// to the plates, ticks the list and books them; the count stays open.
//   GET  /warehouse/stock-counts/5/ · plates-preview/
//   POST /warehouse/stock-counts/5/post-plates/ {token}

const SHOTS = process.env.E2E_SHOTS;
if (SHOTS) test.use({ deviceScaleFactor: 2 });

const COUNT = {
  id: 5,
  number: 'SAY-2026-0005',
  warehouse: 1,
  warehouse_code: 'HAMMADDE',
  warehouse_name: 'Hammadde Deposu',
  locations: [],
  status: 'draft',
  status_label: 'Sayımda',
  zero_uncounted: true,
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
  plates_posted_at: null as string | null,
  plates_posted_by_name: null as string | null,
  line_count: 2,
  counted_count: 2,
  piece_line_count: 3,
  piece_counted_count: 3,
  recount_count: 0,
  difference_count: null,
  over_limit_count: null,
  piece_totals: { pieces: 3, kg: '1000.000', pieces_without_weight: 0 },
  locations_progress: [],
  jobs_progress: null,
  parts: [],
  sheets: [],
  review: null,
  shows_system: false,
  can_approve: true,
};

const UNCOUNTED = Array.from({ length: 12 }, (_, i) => ({
  key: `s${i}`,
  kind: 'plate',
  line_id: null,
  line_ids: [],
  code: `S26-000${String(i + 10)}`,
  piece: i + 1,
  item: 10,
  item_code: 'E2E 0100 0010 000 000',
  item_name: 'E2E 10 mm ST 37-2 SAC UZUN BİR MALZEME ADI',
  width_mm: '1500.0',
  length_mm: '6000.0',
  shape: 'rectangle',
  location_code: 'E2E-01',
  sheet_number: null,
  counted: null,
  system: 1,
  changes: [],
  status: 'missing',
  recount: false,
  counted_by: null,
  held: i === 11 ? 1 : 0,
  origin: 'receipt',
  origin_label: 'Mal kabul',
  created_at: `2026-11-${String(i + 10)}T08:00:00Z`,
}));

test('Sacları İşle: the list is read and ticked, then only the plates are booked', async ({
  page,
  consoleErrors,
}) => {
  let count = COUNT;
  const sent: unknown[] = [];
  const session = await seedSession(page, { admin: true });
  await mockBackend(
    page,
    {
      'GET /warehouse/stock-counts/5/': () => ({ json: count }),
      'GET /warehouse/stock-counts/5/lines/': { json: paginated([]) },
      'GET /warehouse/stock-counts/5/piece-lines/': { json: paginated([]) },
      'GET /warehouse/stock-counts/5/plates-preview/': {
        json: {
          ready: true,
          reason: '',
          zero_uncounted: true,
          counted: 3,
          new: 3,
          to_zero: 11,
          kept: 1,
          empty_sheets: [2],
          token: 'read-1',
          uncounted: UNCOUNTED,
        },
      },
      'POST /warehouse/stock-counts/5/post-plates/': ({ body }) => {
        sent.push(body);
        count = {
          ...COUNT,
          plates_posted_at: '2026-12-08T12:00:00Z',
          plates_posted_by_name: 'E2E Onaylayan',
        };
        return { json: count };
      },
    },
    { session },
  );

  await page.goto('/warehouse/counts/?sayim=5');
  await page.getByRole('button', { name: 'Sacları İşle' }).click();
  const dialog = page.getByRole('dialog', { name: /Sacları İşle/ });
  await expect(dialog.getByTestId('plates-preview-summary')).toContainText("11 tanesi 0'a");
  await expect(dialog.getByText(/Hiç satır girilmemiş Sac föyü/)).toBeVisible();
  // The newest record first, and what happens to each sheet is on screen without scrolling aside.
  const first = dialog.getByRole('row').nth(1);
  await expect(first).toContainText('S26-00021');
  await expect(first.getByText('Ayrılmış, kalır')).toBeInViewport();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/plates-window.png` });

  const book = dialog.getByRole('button', { name: 'Sacları İşle' });
  await expect(book).toBeDisabled();
  await dialog.getByRole('checkbox', { name: /Listeyi kontrol ettim/ }).check();
  await book.click();
  await expect(dialog).toBeHidden();
  expect(sent).toEqual([{ token: 'read-1' }]);
  await expect(page.getByText('Saclar işlendi', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sacları İşle' })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/plates-done.png` });
  consoleErrors.expectNone();
});
