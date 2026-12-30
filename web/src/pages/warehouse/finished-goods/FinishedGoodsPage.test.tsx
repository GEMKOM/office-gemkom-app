import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { utils, write } from 'xlsx';
import { renderWithProviders } from '@/test/render';
import { FinishedGoodsPage } from './FinishedGoodsPage';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);
const GOOD = {
  id: 1,
  load: 7,
  counted_on: '2026-12-28',
  row: 2,
  source: 'Deneme sayımı satır 8',
  customer: 'Deneme A.Ş.',
  section: 'Fırın',
  job_no: '000-01-02',
  job_known: true,
  job_title: 'Deneme işi',
  job_status: 'active',
  description: 'Ön ısıtma gövdesi',
  packages: '1',
  quantity: '2',
  unit_weight_kg: '600',
  total_weight_kg: '1200',
  place: 'Saha 1',
  note: '',
  shipped_on: null,
  shipped_note: '',
  shipped_by_name: null,
  updated_at: '2026-12-29T09:00:00Z',
};
const OLD_JOB = {
  ...GOOD,
  id: 2,
  row: 3,
  job_no: '999-03',
  job_known: false,
  job_title: '',
  description: 'Eski iş kirişi',
  unit_weight_kg: null,
  total_weight_kg: null,
  place: '',
};
const SHIPPED = {
  ...GOOD,
  id: 3,
  row: 4,
  description: 'Giden kapak',
  shipped_on: '2026-12-29',
  shipped_note: 'İrsaliye 12',
  shipped_by_name: 'Ayşe',
};
const LOAD = {
  id: 7,
  file_name: 'liste.xlsx',
  note: '',
  counted_on: '2026-12-28',
  row_count: 12,
  shipped_count: 0,
  created_at: '2026-12-29T09:00:00Z',
  created_by_name: 'Ayşe',
  cancelled_at: null,
  cancelled_by_name: null,
};
let canManage = true;
let preview: object = {};

const checked = (row: number, more: object = {}) => ({
  row,
  source: '',
  customer: 'Deneme A.Ş.',
  section: '',
  job_no: '000-01-02',
  job_known: true,
  job_title: 'Deneme işi',
  description: `Parça ${row}`,
  packages: null,
  quantity: '1',
  unit_weight_kg: null,
  total_weight_kg: '100',
  place: '',
  note: '',
  repeats: 0,
  errors: [],
  warnings: [],
  ...more,
});
const previewOf = (rows: ReturnType<typeof checked>[], more: object = {}) => ({
  rows,
  rows_total: rows.length,
  errors: rows.filter((row) => row.errors.length).length,
  warnings: rows.filter((row) => row.warnings.length).length,
  repeats: rows.filter((row) => row.repeats).length,
  unknown_jobs: rows.filter((row) => !row.job_known).length,
  without_job: 0,
  without_weight: rows.filter((row) => row.total_weight_kg === null).length,
  pieces: String(rows.length),
  total_weight_kg: '200',
  already_loaded: null,
  ...more,
});

const calls = (path: string, method = 'GET') =>
  fetchMock.mock.calls.filter(
    ([url, init]) => new URL(String(url)).pathname === path && (init?.method ?? 'GET') === method,
  );
const bodyOf = (path: string, method = 'POST') => {
  const call = calls(path, method)[0];
  return call && JSON.parse(String(call[1]!.body));
};

beforeEach(() => {
  canManage = true;
  preview = previewOf([
    checked(2),
    checked(3, {
      job_no: '999-03',
      job_known: false,
      job_title: '',
      total_weight_kg: null,
      warnings: ['İş no uygulamada yok; yazıldığı gibi saklanır.'],
    }),
  ]);
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const path = new URL(String(url)).pathname;
    const method = init?.method ?? 'GET';
    let body: unknown = {};
    if (path === '/finished-goods/items/')
      body = {
        count: 3,
        results: [GOOD, OLD_JOB, SHIPPED],
        summary: { rows: 3, pieces: '6', total_weight_kg: '2400', without_weight: 1 },
        yard: { rows: 2, pieces: '4', total_weight_kg: '1200', without_weight: 1 },
        customers: ['Deneme A.Ş.'],
        can_manage: canManage,
      };
    else if (path === '/finished-goods/items/ship/' || path === '/finished-goods/items/unship/')
      body = { changed: JSON.parse(String(init!.body)).ids.length };
    else if (path === '/finished-goods/loads/preview/') body = preview;
    else if (path === '/finished-goods/loads/')
      body =
        method === 'POST'
          ? { ...LOAD, row_count: 2 }
          : { count: 1, results: [LOAD], can_manage: canManage };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
});

function listFile() {
  const book = utils.book_new();
  utils.book_append_sheet(
    book,
    utils.aoa_to_sheet([
      ['Durum', 'Satır', 'Adet', 'kg', 'Açıklama'],
      ['Var', 2, 2, 200, ''],
    ]),
    'Özet',
  );
  utils.book_append_sheet(
    book,
    utils.aoa_to_sheet([
      ['Müşteri / başlık', 'İş no', 'Açıklama', 'Adet', 'Toplam kg', 'Not'],
      ['Deneme A.Ş.', '000-01-02', 'Parça 2', 1, 100, 'not'],
      ['Deneme A.Ş.', '999-03', 'Parça 3', 1],
    ]),
    'Liste',
  );
  return new File([write(book, { type: 'array', bookType: 'xlsx' })], 'liste.xlsx');
}

async function openUpload() {
  fireEvent.click(await screen.findByRole('button', { name: 'Liste Yükle' }));
  await screen.findByText(/Kaydedene kadar/);
  fireEvent.change(document.querySelector('input[type="file"]')!, {
    target: { files: [listFile()] },
  });
}

it('lists what stands in the yard, with old job numbers marked and empty weights left empty', async () => {
  renderWithProviders(<FinishedGoodsPage />);
  expect(await screen.findByText('Ön ısıtma gövdesi')).toBeInTheDocument();
  expect(screen.getAllByText('Deneme işi')).toHaveLength(2);
  expect(screen.getAllByText('Saha 1')).toHaveLength(2);
  const old = screen.getByText('Eski iş kirişi').closest('tr')!;
  expect(within(old).getByText('999-03')).toBeInTheDocument();
  expect(within(old).getByText('Uygulamada yok')).toBeInTheDocument();
  // A weight nobody wrote shows no number, never a zero.
  expect(within(old).queryByText('0')).not.toBeInTheDocument();
  const gone = screen.getByText('Giden kapak').closest('tr')!;
  expect(within(gone).getByText('Sevk edildi · 29.12.2026')).toBeInTheDocument();
  expect(within(gone).getByText('İrsaliye 12')).toBeInTheDocument();
});

it('asks the backend for the chosen filters and page, and shows what they add up to', async () => {
  renderWithProviders(<FinishedGoodsPage />, {
    route: '/?state=shipped&search=kapak&job_known=0&page=2',
  });
  await screen.findByText('Ön ısıtma gövdesi');
  const asked = new URL(String(calls('/finished-goods/items/')[0]![0])).searchParams;
  expect(Object.fromEntries(asked)).toEqual({
    state: 'shipped',
    search: 'kapak',
    job_known: '0',
    ordering: 'id',
    page: '2',
    page_size: '50',
  });
  expect(
    screen.getByText('Bu filtreyle: 3 satır · 6 adet · 2.400 kg (1 satırda kg yazılmamış)'),
  ).toBeInTheDocument();
});

it('checks the list first and saves it whole', async () => {
  renderWithProviders(<FinishedGoodsPage />);
  await openUpload();
  expect(await screen.findByText(/2 satır, 2 adet, 200 kg\./)).toBeInTheDocument();
  expect(screen.getByText(/1 satırda kg yazılmamış; bunlar toplama girmez/)).toBeInTheDocument();
  expect(screen.getByText(/1 satırın iş no'su uygulamada yok/)).toBeInTheDocument();
  // The summary sheet is named as left out, and none of its rows is sent.
  expect(
    screen.getByText(
      /Okunan sayfa: Liste \(2 satır\)\. Liste olmadığı için okunmayan sayfalar: Özet\./,
    ),
  ).toBeInTheDocument();
  const sent = bodyOf('/finished-goods/loads/preview/').rows;
  expect(sent).toEqual([
    expect.objectContaining({
      row: 2,
      customer: 'Deneme A.Ş.',
      job_no: '000-01-02',
      description: 'Parça 2',
      quantity: '1',
      total_weight_kg: '100',
      note: 'not',
    }),
    // The weight nobody wrote is sent empty.
    expect.objectContaining({ row: 3, job_no: '999-03', quantity: '1', total_weight_kg: '' }),
  ]);
  expect(bodyOf('/finished-goods/loads/')).toBeUndefined();
  fireEvent.click(screen.getByText('Uyarı (1)'));
  expect(
    await screen.findByText('İş no uygulamada yok; yazıldığı gibi saklanır.'),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '2 satırı kaydet' }));
  await waitFor(() =>
    expect(bodyOf('/finished-goods/loads/')).toMatchObject({
      file_name: 'liste.xlsx',
      confirm_repeats: false,
    }),
  );
  expect(bodyOf('/finished-goods/loads/').rows).toHaveLength(2);
  expect(bodyOf('/finished-goods/loads/').counted_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

it('saves nothing while one row is wrong', async () => {
  preview = previewOf([checked(2), checked(3, { quantity: null, errors: ['Adet boş.'] })]);
  renderWithProviders(<FinishedGoodsPage />);
  await openUpload();
  expect(await screen.findByText('1 satırda hata var')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '2 satırı kaydet' })).toBeDisabled();
  fireEvent.click(screen.getByText('Hatalı (1)'));
  expect(await screen.findByText('Adet boş.')).toBeInTheDocument();
});

it('does not offer to save a list that is already loaded', async () => {
  preview = previewOf([checked(2, { repeats: 1 }), checked(3, { repeats: 1 })], {
    already_loaded: { id: 7, created_at: '2026-12-29T09:00:00Z' },
  });
  renderWithProviders(<FinishedGoodsPage />);
  await openUpload();
  expect(await screen.findByText('Bu liste zaten yüklü')).toBeInTheDocument();
  expect(screen.getByText(/yükleme #7/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '2 satırı kaydet' })).toBeDisabled();
  // No way round it from here: the tick for "other packages" is not offered.
  expect(screen.queryByRole('checkbox', { name: /başka paketler/ })).not.toBeInTheDocument();
});

it('saves rows that are already in the yard only after the user says they are other packages', async () => {
  preview = previewOf([checked(2, { repeats: 1 }), checked(3)]);
  renderWithProviders(<FinishedGoodsPage />);
  await openUpload();
  expect(await screen.findByText('1 satır Mamul listesinde zaten var')).toBeInTheDocument();
  const save = screen.getByRole('button', { name: '2 satırı kaydet' });
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Bunlar başka paketler, yine de yükle' }));
  expect(save).toBeEnabled();
  fireEvent.click(save);
  await waitFor(() =>
    expect(bodyOf('/finished-goods/loads/')).toMatchObject({ confirm_repeats: true }),
  );
});

it('marks the ticked rows as shipped on the chosen day', async () => {
  renderWithProviders(<FinishedGoodsPage />);
  await screen.findByText('Ön ısıtma gövdesi');
  const tick = (text: string) =>
    fireEvent.click(within(screen.getByText(text).closest('tr')!).getByRole('checkbox'));
  tick('Ön ısıtma gövdesi');
  tick('Eski iş kirişi');
  fireEvent.click(screen.getByRole('button', { name: 'Sevk Edildi (2)' }));
  const dialog = await screen.findByRole('dialog');
  expect(
    within(dialog).getByText('2 satır · 4 adet · 1.200 kg (1 satırda kg yok)'),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByText(/sevk belgesi oluşmaz, stok ya da iş emri değişmez/),
  ).toBeInTheDocument();
  expect(bodyOf('/finished-goods/items/ship/')).toBeUndefined();
  fireEvent.change(within(dialog).getByLabelText('Not (isteğe bağlı)'), {
    target: { value: 'İrsaliye 40' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Sevk Edildi İşaretle' }));
  await waitFor(() =>
    expect(bodyOf('/finished-goods/items/ship/')).toMatchObject({
      ids: [1, 2],
      note: 'İrsaliye 40',
    }),
  );
  expect(bodyOf('/finished-goods/items/ship/').shipped_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

it('does not mix rows in the yard with shipped rows in one action', async () => {
  renderWithProviders(<FinishedGoodsPage />);
  await screen.findByText('Ön ısıtma gövdesi');
  for (const text of ['Ön ısıtma gövdesi', 'Giden kapak']) {
    fireEvent.click(within(screen.getByText(text).closest('tr')!).getByRole('checkbox'));
  }
  expect(screen.getByRole('button', { name: 'Sevk Edildi (2)' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'İşareti Kaldır (2)' })).toBeDisabled();
});

it('takes the shipped mark off only after asking', async () => {
  renderWithProviders(
    <ModalsProvider>
      <FinishedGoodsPage />
    </ModalsProvider>,
  );
  await screen.findByText('Giden kapak');
  fireEvent.click(within(screen.getByText('Giden kapak').closest('tr')!).getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'İşareti Kaldır (1)' }));
  expect(
    await screen.findByText('1 satırın "Sevk edildi" işareti kaldırılsın mı?'),
  ).toBeInTheDocument();
  expect(bodyOf('/finished-goods/items/unship/')).toBeUndefined();
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'İşareti Kaldır' }),
  );
  await waitFor(() => expect(bodyOf('/finished-goods/items/unship/')).toEqual({ ids: [3] }));
});

it('takes a load back only after asking', async () => {
  renderWithProviders(
    <ModalsProvider>
      <FinishedGoodsPage />
    </ModalsProvider>,
    { route: '/?tab=loads' },
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Geri Al' }));
  expect(await screen.findByText('12 satırlık yükleme geri alınsın mı?')).toBeInTheDocument();
  expect(bodyOf('/finished-goods/loads/7/cancel/')).toBeUndefined();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Geri Al' }));
  await waitFor(() => expect(bodyOf('/finished-goods/loads/7/cancel/')).toEqual({}));
});

it('leaves out every button that changes something for someone who can only read', async () => {
  canManage = false;
  const { unmount } = renderWithProviders(<FinishedGoodsPage />);
  expect(await screen.findByText('Ön ısıtma gövdesi')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Liste Yükle' })).not.toBeInTheDocument();
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Sevk Edildi/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Yer / Not / İş no' })).not.toBeInTheDocument();
  unmount();
  renderWithProviders(<FinishedGoodsPage />, { route: '/?tab=loads' });
  expect(await screen.findByText('liste.xlsx')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Geri Al' })).not.toBeInTheDocument();
});
