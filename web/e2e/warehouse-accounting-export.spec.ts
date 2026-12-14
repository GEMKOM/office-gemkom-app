import { expect, mockBackend, seedSession, test } from './fixtures';

// Depo → Raporlar → Hakediş ve Boya Düşüşleri (temporary, for Mikro).
//   GET /subcontracting/statements/accounting-export/?year=&month=&distribute=true

const ROWS = [
  { stock_code: 'T00M 1000 1000 000 000', amount: '3855.00', job_no: '097-42' },
  { stock_code: '9999 Y1 213', amount: '120.4567', job_no: '270-06' },
];

test('warehouse user: from Depo to the export, load a month and download the Excel', async ({
  page,
  consoleErrors,
}) => {
  const session = await seedSession(page, { admin: false, grants: ['/warehouse/'] });
  const backend = await mockBackend(
    page,
    {
      'GET /subcontracting/statements/accounting-export/': ({ query }) =>
        query.get('month') === '12'
          ? { status: 400, json: { detail: 'Bu ay için boya girdisi bulunamadı.' } }
          : { json: { rows: ROWS, paint_summary: {} } },
    },
    { session },
  );

  await page.goto('/warehouse/');
  const main = page.getByRole('main');
  await main.getByRole('link', { name: 'Hakediş ve Boya Düşüşleri' }).click();
  await expect(
    main.getByRole('heading', { level: 1, name: 'Hakediş ve Boya Düşüşleri' }),
  ).toBeVisible();

  await main.getByLabel('Yıl').fill('2026');
  await main.getByRole('combobox', { name: 'Ay' }).click();
  await page.getByRole('option', { name: 'Kasım', exact: true }).click();
  await main.getByRole('button', { name: 'Getir' }).click();

  await expect(main.locator('tbody tr')).toHaveCount(2);
  await expect(main.locator('tbody')).toContainText('3.855,00');
  await expect(main.locator('tbody')).toContainText('120,46');
  const query = backend.callsTo('/subcontracting/statements/accounting-export/', 'GET')[0]!.query;
  expect(query).toContain('year=2026');
  expect(query).toContain('month=11');
  expect(query).toContain('distribute=true');

  const download = page.waitForEvent('download');
  await main.getByRole('button', { name: 'Excel Dışa Aktar' }).click();
  expect((await download).suggestedFilename()).toBe('hakedis-boya-dususleri_2026-11.xlsx');

  // A month without a paint entry: the backend's reason, no rows.
  consoleErrors.allow(/400/);
  await main.getByRole('combobox', { name: 'Ay' }).click();
  await page.getByRole('option', { name: 'Aralık', exact: true }).click();
  await main.getByRole('button', { name: 'Getir' }).click();
  await expect(main.getByTestId('status-text')).toHaveText('Bu ay için boya girdisi bulunamadı.');
  await expect(main.getByRole('button', { name: 'Excel Dışa Aktar' })).toBeDisabled();
  consoleErrors.expectNone();
});
