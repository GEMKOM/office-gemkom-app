import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { utils, write } from 'xlsx';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { EquipmentPage } from './EquipmentPage';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

const ITEMS = [
  {
    id: 1,
    code: 'CALIPER-01',
    name: 'Kumpas',
    asset_type: 'instrument',
    category: 'Measuring',
    location: 'Ambar',
    quantity: 3,
    available_quantity: 2,
    checked_out_quantity: 1,
    is_active: true,
    meta: { serial: 'S-9' },
  },
  {
    id: 2,
    code: null,
    name: 'Matkap',
    asset_type: 'tool',
    category: null,
    location: null,
    quantity: 1,
    available_quantity: 1,
    checked_out_quantity: 0,
    is_active: false,
  },
];

function json(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );
}

type Call = { url: URL; method: string; body: unknown };
function calls(): Call[] {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url: new URL(String(url)),
    method: init?.method ?? 'GET',
    body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
  }));
}
const listCalls = () =>
  calls().filter((c) => c.method === 'GET' && c.url.pathname === '/equipment/items/');

function LocationProbe() {
  return <div data-testid="location">{useLocation().search}</div>;
}

function renderPage(route = '/planning/inventory/equipment') {
  return renderWithProviders(
    <ModalsProvider>
      <EquipmentPage />
      <LocationProbe />
    </ModalsProvider>,
    { route },
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const path = new URL(String(url)).pathname;
    if (method === 'GET' && path === '/equipment/items/') {
      return json({ count: 37, next: null, previous: null, results: ITEMS });
    }
    if (method === 'POST') return json({ id: 99, name: 'Yeni' }, 201);
    if (method === 'PATCH') return json({ ...ITEMS[0], name: 'Dijital Kumpas' });
    if (method === 'DELETE') return json(undefined, 204);
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'error');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('renders the header, stats and the equipment rows', async () => {
  renderPage();
  expect(screen.getByText('Ekipman Yönetimi')).toBeInTheDocument();
  expect(await screen.findByText('Kumpas')).toBeInTheDocument();
  expect(screen.getByText('CALIPER-01')).toBeInTheDocument();
  expect(screen.getByText('Matkap')).toBeInTheDocument();

  // Total from count; the rest from the loaded page (legacy).
  expect(within(document.getElementById('total-equipment')!).getByText('37')).toBeInTheDocument();
  expect(within(document.getElementById('active-equipment')!).getByText('1')).toBeInTheDocument();
  expect(within(document.getElementById('equipment-types')!).getByText('2')).toBeInTheDocument();
  expect(within(document.getElementById('page-items')!).getByText('2')).toBeInTheDocument();

  // Unsorted on first load, like legacy.
  expect(Object.fromEntries(listCalls()[0]!.url.searchParams)).toEqual({
    page: '1',
    page_size: '20',
  });
});

it('filters and sorting go to the URL and the request with the legacy param names', async () => {
  renderPage('/planning/inventory/equipment?page=3&is_active=true&asset_type=instrument');
  await screen.findByText('Kumpas');
  expect(Object.fromEntries(listCalls()[0]!.url.searchParams)).toEqual({
    asset_type: 'instrument',
    is_active: 'true',
    page: '3',
    page_size: '20',
  });

  fireEvent.change(screen.getByLabelText('Ad'), { target: { value: 'kum' } });
  fireEvent.keyDown(screen.getByLabelText('Ad'), { key: 'Enter' });

  await waitFor(() => {
    const search = new URLSearchParams(screen.getByTestId('location').textContent ?? '');
    expect(search.get('name')).toBe('kum');
    expect(search.has('page')).toBe(false);
  });
  await waitFor(() => expect(listCalls()).toHaveLength(2));
  expect(Object.fromEntries(listCalls()[1]!.url.searchParams)).toEqual({
    name: 'kum',
    asset_type: 'instrument',
    is_active: 'true',
    page: '1',
    page_size: '20',
  });

  fireEvent.click(within(screen.getByRole('columnheader', { name: /Adet/ })).getByRole('button'));
  await waitFor(() => expect(listCalls()).toHaveLength(3));
  expect(listCalls()[2]!.url.searchParams.get('ordering')).toBe('quantity');
});

it('the create form validates and posts the legacy payload with merged JSON', async () => {
  renderPage();
  await screen.findByText('Kumpas');
  fireEvent.click(screen.getByRole('button', { name: 'Yeni Ekipman' }));
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Ekipman Oluştur' });

  fireEvent.click(within(dialog).getByRole('button', { name: 'Oluştur' }));
  expect(await within(dialog).findByText('Bu alan gereklidir')).toBeInTheDocument();
  expect(calls().some((c) => c.method === 'POST')).toBe(false);

  fireEvent.change(within(dialog).getByRole('textbox', { name: /^Ad(?!et)/ }), {
    target: { value: 'Mikrometre' },
  });
  fireEvent.click(within(dialog).getByLabelText('Tip'));
  // (The dropdown is still mid-transition in jsdom, hence hidden: true.)
  fireEvent.click(await screen.findByRole('option', { name: 'Ölçü aleti', hidden: true }));
  fireEvent.change(within(dialog).getByLabelText('Adet'), { target: { value: '4' } });
  fireEvent.change(within(dialog).getByLabelText('Açıklama'), { target: { value: ' kutuda ' } });
  fireEvent.change(within(dialog).getByLabelText('Seri No'), { target: { value: ' S-9 ' } });
  fireEvent.click(within(dialog).getByLabelText('Kalibrasyon gerekli'));
  fireEvent.change(within(dialog).getByLabelText('Ek Alanlar (JSON)'), {
    target: { value: '{"serial":"123"}' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Oluştur' }));

  await waitFor(() => expect(calls().some((c) => c.method === 'POST')).toBe(true));
  const post = calls().find((c) => c.method === 'POST')!;
  expect(post.url.pathname).toBe('/equipment/items/');
  expect(post.body).toEqual({
    code: null,
    name: 'Mikrometre',
    description: 'kutuda',
    asset_type: 'instrument',
    category: null,
    location: null,
    is_active: true,
    serial_no: 'S-9',
    needs_calibration: true,
    calibrated_on: null,
    calibration_due_on: null,
    quantity: 4,
    serial: '123',
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(listCalls().length).toBeGreaterThan(1));
});

it('edits a row with PATCH and keeps the modal open on failure', async () => {
  renderPage();
  await screen.findByText('Kumpas');
  fireEvent.click(screen.getAllByRole('button', { name: 'Düzenle' })[1]!);
  const dialog = await screen.findByRole('dialog', { name: 'Ekipman Düzenle' });
  const name = within(dialog).getByRole('textbox', { name: /^Ad(?!et)/ });
  expect(name).toHaveValue('Matkap');

  fetchMock.mockImplementationOnce(() => json({ name: ['Geçersiz.'] }, 400));
  fireEvent.change(name, { target: { value: 'Darbeli Matkap' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(notify.error).toHaveBeenCalled());
  expect(screen.getByRole('dialog')).toBeInTheDocument();

  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const patches = calls().filter((c) => c.method === 'PATCH');
  expect(patches[1]!.url.pathname).toBe('/equipment/items/2/');
  expect(patches[1]!.body).toEqual({
    code: null,
    name: 'Darbeli Matkap',
    description: null,
    // A kind typed in by hand on an old record is kept as it is.
    asset_type: 'tool',
    category: null,
    location: null,
    is_active: false,
    serial_no: '',
    needs_calibration: false,
    calibrated_on: null,
    calibration_due_on: null,
    quantity: 1,
  });
});

it('shows every field in the detail modal and opens edit from it', async () => {
  renderPage();
  await screen.findByText('Kumpas');
  fireEvent.click(screen.getAllByRole('button', { name: 'Görüntüle' })[0]!);
  const dialog = await screen.findByRole('dialog', { name: 'Ekipman Detayı' });
  expect(within(dialog).getByText('checked_out_quantity')).toBeInTheDocument();
  expect(within(dialog).getByText('Measuring')).toBeInTheDocument();
  expect(within(dialog).getByText('true')).toBeInTheDocument();

  fireEvent.click(within(dialog).getByRole('button', { name: 'Düzenle' }));
  expect(await screen.findByRole('dialog', { name: 'Ekipman Düzenle' })).toBeInTheDocument();
});

it('deletes only after the confirm', async () => {
  renderPage();
  await screen.findByText('Kumpas');
  fireEvent.click(screen.getAllByRole('button', { name: 'Sil' })[0]!);
  expect(
    await screen.findByText('Bu ekipmanı silmek istediğinize emin misiniz?'),
  ).toBeInTheDocument();
  expect(calls().some((c) => c.method === 'DELETE')).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: 'Evet, Sil' }));
  await waitFor(() => expect(calls().some((c) => c.method === 'DELETE')).toBe(true));
  expect(calls().find((c) => c.method === 'DELETE')!.url.pathname).toBe('/equipment/items/1/');
  await waitFor(() => expect(listCalls().length).toBeGreaterThan(1));
});

// ---- calibration, and loading a list from Excel ----

const LOAD = {
  id: 7,
  file_name: 'takimhane.xlsx',
  note: 'ilk yükleme',
  item_count: 12,
  created_at: '2026-12-30T11:00:00Z',
  created_by_name: 'Deneme Kullanıcı',
  cancelled_at: null,
  cancelled_by_name: null,
};
const CHECKED = {
  rows: [
    {
      row: 2,
      sheet: 'Liste',
      code: 'T-1',
      name: 'Ø6 RAYBA',
      asset_type: 'cutting_tool',
      asset_type_label: 'Kesici takım',
      category: 'Rayba',
      location: 'Atölye',
      quantity: 3,
      description: 'RAFTA',
      serial_no: '',
      needs_calibration: false,
      calibrated_on: null,
      calibration_due_on: null,
      errors: [],
      warnings: ['Bu adla kayıt zaten var: ELLE-1.'],
    },
    {
      row: 3,
      sheet: 'Liste',
      code: 'O-1',
      name: 'DİJİTAL KUMPAS',
      asset_type: 'instrument',
      asset_type_label: 'Ölçü aleti',
      category: 'Kumpas',
      location: 'Atölye',
      quantity: 1,
      description: '',
      serial_no: '',
      needs_calibration: true,
      calibrated_on: null,
      calibration_due_on: null,
      errors: [],
      warnings: [],
    },
  ],
  ok: 2,
  errors: 0,
  warnings: 1,
  pieces: 4,
  needs_calibration: 1,
};

/** The page as an admin sees it; `checked` is what the preview answers. */
function asAdmin(checked: unknown = CHECKED) {
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const path = new URL(String(url)).pathname;
    if (method === 'GET' && path === '/equipment/items/') {
      return json({ count: 2, next: null, previous: null, results: ITEMS, can_manage: true });
    }
    if (method === 'GET' && path === '/equipment/loads/') {
      return json({ count: 1, next: null, previous: null, results: [LOAD] });
    }
    if (path === '/equipment/loads/preview/') return json(checked);
    if (method === 'POST' && path === '/equipment/loads/') return json(LOAD, 201);
    if (path === '/equipment/loads/7/cancel/') return json({ ...LOAD, cancelled_at: 'x' });
    return json({ detail: 'not mocked' }, 404);
  });
}
const sent = (path: string) => calls().find((c) => c.method === 'POST' && c.url.pathname === path);

function toolFile() {
  const book = utils.book_new();
  utils.book_append_sheet(
    book,
    utils.aoa_to_sheet([
      ['Kod', 'Ad', 'Tip', 'Kategori', 'Lokasyon', 'Adet', 'Açıklama', 'Kalibrasyon Gerekli'],
      ['T-1', 'Ø6 RAYBA', 'Kesici takım', 'Rayba', 'Atölye', 3, 'RAFTA'],
      ['O-1', 'DİJİTAL KUMPAS', 'Ölçü aleti', 'Kumpas', 'Atölye', 1, '', 'Evet'],
    ]),
    'Liste',
  );
  return new File([write(book, { type: 'array', bookType: 'xlsx' })], 'takimhane.xlsx');
}

it('shows the kind in Turkish, the note under the name and the calibration state', async () => {
  fetchMock.mockImplementation(() =>
    json({
      count: 1,
      results: [
        {
          ...ITEMS[0],
          description: 'KALİBRASYON GEREKLİ',
          serial_no: 'S-9',
          needs_calibration: true,
          calibration_due_on: '2027-01-10',
          calibration_state: 'needed',
        },
      ],
    }),
  );
  renderPage();
  const row = (await screen.findByText('Kumpas')).closest('tr')!;
  expect(within(row).getByText('Ölçü aleti')).toBeInTheDocument();
  expect(within(row).getByText('KALİBRASYON GEREKLİ')).toBeInTheDocument();
  expect(within(row).getByText('S-9')).toBeInTheDocument();
  expect(within(row).getByText('Kalibrasyon gerekli')).toBeInTheDocument();
  expect(within(row).getByText('Sonraki 10.01.2027')).toBeInTheDocument();
});

it('asks the backend for the tools that need calibration, and for one load', async () => {
  renderPage('/planning/inventory/equipment?calibration=attention&load=7');
  await screen.findByText('Kumpas');
  expect(Object.fromEntries(listCalls()[0]!.url.searchParams)).toEqual({
    calibration: 'attention',
    load: '7',
    page: '1',
    page_size: '20',
  });
  expect(screen.getByText(/7 numaralı yüklemenin eklediği kayıtlar/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Tümünü Göster' }));
  await waitFor(() => expect(listCalls().at(-1)!.url.searchParams.has('load')).toBe(false));
  expect(listCalls().at(-1)!.url.searchParams.get('calibration')).toBe('attention');
});

it('leaves out loading and the loads list for someone who is not an admin', async () => {
  renderPage('/planning/inventory/equipment?tab=loads');
  expect(await screen.findByText('Kumpas')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: "Excel'den Yükle" })).not.toBeInTheDocument();
  expect(screen.queryByText('Yüklemeler')).not.toBeInTheDocument();
  expect(calls().some((c) => c.url.pathname.startsWith('/equipment/loads/'))).toBe(false);
});

it('checks the Excel first and saves it only when asked', async () => {
  asAdmin();
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: "Excel'den Yükle" }));
  await screen.findByText(/Kaydedene kadar hiçbir şey değişmez/);
  fireEvent.change(document.querySelector('input[type="file"]')!, {
    target: { files: [toolFile()] },
  });
  expect(await screen.findByText(/2 kayıt eklenecek, toplam 4 adet/)).toBeInTheDocument();
  expect(sent('/equipment/loads/preview/')!.body).toEqual({
    rows: [
      expect.objectContaining({ row: 2, sheet: 'Liste', code: 'T-1', quantity: '3' }),
      expect.objectContaining({ row: 3, code: 'O-1', quantity: '1', needs_calibration: 'Evet' }),
    ],
  });
  expect(sent('/equipment/loads/')).toBeUndefined();
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText('Okunan sayfalar: Liste (2 satır)')).toBeInTheDocument();
  expect(within(dialog).getByText('RAFTA')).toBeInTheDocument();
  expect(within(dialog).getByText('Bu adla kayıt zaten var: ELLE-1.')).toBeInTheDocument();
  expect(within(dialog).getByText('Kalibrasyon gerekli')).toBeInTheDocument();

  fireEvent.click(within(dialog).getByRole('button', { name: '2 kaydı ekle' }));
  await waitFor(() =>
    expect(sent('/equipment/loads/')!.body).toMatchObject({
      file_name: 'takimhane.xlsx',
      note: '',
    }),
  );
  expect((sent('/equipment/loads/')!.body as { rows: unknown[] }).rows).toHaveLength(2);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('saves nothing while a row is wrong', async () => {
  const wrong = {
    ...CHECKED,
    rows: [
      { ...CHECKED.rows[0]!, quantity: null, errors: ['Adet tam sayı olmalı: "2,5".'] },
      CHECKED.rows[1]!,
    ],
    ok: 1,
    errors: 1,
    warnings: 0,
  };
  asAdmin(wrong);
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: "Excel'den Yükle" }));
  fireEvent.change(document.querySelector('input[type="file"]')!, {
    target: { files: [toolFile()] },
  });
  const dialog = await screen.findByRole('dialog');
  expect(
    await within(dialog).findByText(/1 satırda hata var. Hata varken hiçbir şey kaydedilmez/),
  ).toBeInTheDocument();
  expect(within(dialog).getByText('Adet tam sayı olmalı: "2,5".')).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Kaydet' })).toBeDisabled();
  expect(sent('/equipment/loads/')).toBeUndefined();
});

it('takes a load back only after asking, and shows its records', async () => {
  asAdmin();
  renderPage('/planning/inventory/equipment?tab=loads');
  expect(await screen.findByText('takimhane.xlsx')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Geri Al' }));
  expect(await screen.findByText('12 kayıtlık yükleme geri alınsın mı?')).toBeInTheDocument();
  expect(sent('/equipment/loads/7/cancel/')).toBeUndefined();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Geri Al' }));
  await waitFor(() => expect(sent('/equipment/loads/7/cancel/')!.body).toEqual({}));

  fireEvent.click(screen.getByRole('button', { name: 'Kayıtları Gör' }));
  await waitFor(() => expect(listCalls().at(-1)!.url.searchParams.get('load')).toBe('7'));
});
