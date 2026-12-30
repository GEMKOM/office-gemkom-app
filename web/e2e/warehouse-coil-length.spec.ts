import { expect, mockBackend, seedSession, test } from './fixtures';

// Depo › Stoklar › Boy Stoğu › Parça Ekle. A bar length over 20 m is a typing
// mistake (mm typed where metres are asked), except on a coil: a card whose name
// says KANGAL takes up to 200 m. Contracts:
//   GET  /warehouse/pieces/cards/?search=&kind=boy   the card picker
//   POST /warehouse/pieces/weight-preview/           what the piece weighs
//   POST /warehouse/pieces/                          the new lot, length in mm

const SHOTS = process.env.E2E_SHOTS;

const card = (id: number, code: string, name: string) => ({
  id,
  code,
  name,
  unit: 'metre',
  is_active: true,
  category_code: code.slice(0, 4),
  category_name: 'E2E boru',
  kind: 'boy',
  plate_thickness_mm: null,
  kg_per_m: '0.2000',
  density_g_cm3: '8.900',
  missing: '',
  pieces: 0,
  lots: 0,
  kg: null,
});
const CARDS = [
  card(31, 'E2E 0008 0001', 'E2E 8*1 BORU (KANGAL)'),
  card(32, 'E2E 0088 0011', 'E2E 88,9*11,3 BORU'),
];

test('Boy Stoğu › Parça Ekle: a 100 m coil only on a card whose name says KANGAL', async ({
  page,
  consoleErrors,
}) => {
  const session = await seedSession(page, { admin: true });
  const backend = await mockBackend(
    page,
    {
      'GET /warehouse/pieces/cards/': ({ query }) => {
        const term = (new URLSearchParams(query).get('search') ?? '').toLocaleUpperCase('tr');
        return { json: { results: CARDS.filter((c) => `${c.code} ${c.name}`.includes(term)) } };
      },
      'POST /warehouse/pieces/weight-preview/': {
        json: { unit_kg: 20, total_kg: 20, missing: '' },
      },
      'POST /warehouse/pieces/': { status: 201, json: [] },
    },
    { session },
  );

  await page.goto('/warehouse/bar-stock/');
  const main = page.getByRole('main');
  const dialog = page.getByRole('dialog');
  const open = async (term: string, name: string) => {
    await main.getByRole('button', { name: 'Parça Ekle' }).click();
    await dialog.getByRole('combobox', { name: 'Stok kartı' }).fill(term);
    await page.getByRole('option', { name: new RegExp(name) }).click();
  };
  const saved = () =>
    backend.calls.filter((c) => c.method === 'POST' && c.path === '/warehouse/pieces/');

  // The coil card takes 100 m, and still refuses mm typed as metres.
  await open('KANGAL', '8\\*1 BORU \\(KANGAL\\)');
  await dialog.getByLabel('Boy (m)').fill('6000');
  await expect(dialog.getByText(/en fazla 200 m girilebilir/)).toBeVisible();
  await dialog.getByLabel('Boy (m)').fill('100');
  await expect(dialog.getByText(/olamaz/)).toBeHidden();
  await expect(dialog.getByText('Toplam')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/kangal-kart-100m.png` });
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await expect.poll(() => saved().length).toBe(1);
  expect(saved()[0]!.body).toMatchObject([
    { item: 31, quantity: 1, width_mm: null, length_mm: '100000' },
  ]);
  await expect(dialog).toBeHidden();

  // A thick tube of 100 m is a mistake: refused, and told what a coil needs.
  await open('88,9', '88,9\\*11,3 BORU');
  await dialog.getByLabel('Boy (m)').fill('100');
  await expect(
    dialog.getByText(
      'Boy 100 m olamaz; en fazla 20 m girilebilir. Boy metre girilir: 100 mm ise 0,1 yazın. ' +
        'Kangal ise stok kartının adında "KANGAL" yazmalı.',
    ),
  ).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/kangal-olmayan-kart-100m.png` });
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await expect(dialog).toBeVisible();
  expect(saved()).toHaveLength(1);
  consoleErrors.expectNone();
});
