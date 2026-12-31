import { expect, mockBackend, paginated, seedSession, test } from './fixtures';

// An English browser shows a native date input as mm/dd/yyyy. Our own date
// field must read and write the day first there too.
test.use({ locale: 'en-US' });

test('dates are typed and picked as gg/aa/yyyy in an English browser', async ({
  page,
  consoleErrors,
}) => {
  const session = await seedSession(page, { admin: true, user: { is_superuser: true } });
  const backend = await mockBackend(
    page,
    {
      'GET /users/': {
        json: paginated(
          [
            {
              id: 41,
              username: 'ali.k',
              first_name: 'Ali',
              last_name: 'Kaya',
              is_active: true,
              birth_date: '1990-02-01',
              hire_date: '2021-02-01',
            },
          ],
          { count: 1 },
        ),
      },
      'PATCH /users/41/': { json: { id: 41 } },
    },
    { session },
  );
  await page.goto('/human_resources/users/');
  await page.getByRole('main').getByRole('button', { name: 'Düzenle' }).click();
  const dialog = page.getByRole('dialog', { name: 'Çalışan Düzenle' });
  const hired = dialog.getByLabel('İşe Giriş Tarihi');
  const born = dialog.getByLabel('Doğum Tarihi');
  await expect(hired).toHaveValue('01/02/2021');

  // Digits only: the separators come by themselves.
  await hired.fill('');
  await expect(hired).toHaveAttribute('placeholder', 'gg/aa/yyyy');
  await hired.pressSequentially('03042026');
  await expect(hired).toHaveValue('03/04/2026');

  // Escape closes the calendar, not the window around it.
  const openCalendar = dialog.getByRole('button', { name: 'Takvimi aç' }).first();
  const calendar = page.getByRole('dialog').filter({ has: page.getByLabel('5 Şubat 1990') });
  await openCalendar.click();
  await expect(calendar).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(calendar).toBeHidden();
  await expect(dialog).toBeVisible();

  await openCalendar.click();
  await calendar.getByLabel('5 Şubat 1990', { exact: true }).click();
  await expect(born).toHaveValue('05/02/1990');
  await expect(calendar).toBeHidden();

  // 31 typed over the day of 5 February: no such day, so the click on Kaydet
  // saves nothing and the date is back; the next click saves.
  await born.fill('31/02/1990');
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByText(/"31\/02\/1990" geçerli bir tarih değil/)).toBeVisible();
  await expect(born).toHaveValue('05/02/1990');
  await expect(dialog).toBeVisible();
  expect(backend.callsTo('/users/41/', 'PATCH')).toHaveLength(0);

  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await expect(dialog).toBeHidden();
  expect(backend.callsTo('/users/41/', 'PATCH')[0]!.body).toMatchObject({
    birth_date: '1990-02-05',
    hire_date: '2026-04-03',
  });
  consoleErrors.expectNone();
});
