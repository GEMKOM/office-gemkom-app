import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { utils, write } from 'xlsx';
import { renderWithProviders } from '@/test/render';
import { JobPartsPage } from './JobPartsPage';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);
const PART = {
  id: 1,
  ref: 101,
  job_no: '000-01',
  job_title: 'Deneme işi',
  kind: 'Lazer kesim',
  description: '0.0000.0000 P12',
  specifications: '',
  suppliers: ['Deneme Kesim'],
  orders: [5],
  purchase_requests: ['PR-1'],
  planning_request: 'GS-1',
  received_quantity: '4',
  received_at: null,
  handed_out_quantity: '0',
  quantity: '3',
  state: 'on_hand',
  state_label: 'Elde',
  place: 'İş kutusu 7',
  note: '',
  counted_on: '2026-12-29',
  load: 7,
  updated_at: '2026-12-29T09:00:00Z',
};
const HAND_WRITTEN = {
  ...PART,
  id: 2,
  ref: null,
  description: 'Gövde P9',
  suppliers: [],
  received_quantity: null,
  quantity: '2',
  place: 'Saha',
};
const NOT_COUNTED = {
  ...PART,
  id: 3,
  ref: 103,
  description: 'P3',
  suppliers: [],
  quantity: null,
  state: 'not_counted',
  place: '',
};
const LOAD = {
  id: 7,
  file_name: 'sayim.xlsx',
  note: '',
  counted_on: '2026-12-29',
  created_at: '2026-12-29T09:00:00Z',
  created_by_name: 'Ayşe',
  cancelled_at: null,
  cancelled_by_name: null,
  line_count: 12,
};
let canManage = true;

const checked = (row: number, ref: number | null, more: object) => ({
  row,
  sheet: 'Sayım listesi',
  ref,
  job_no: '000-01',
  job_title: 'Deneme işi',
  kind: 'Lazer kesim',
  description: `P${row}`,
  expected: '4',
  before: null,
  quantity: null,
  place: '',
  note: '',
  action: null,
  creates: false,
  errors: [],
  warnings: [],
  skipped: '',
  ...more,
});

const calls = (path: string, method = 'GET') =>
  fetchMock.mock.calls.filter(
    ([url, init]) => new URL(String(url)).pathname === path && (init?.method ?? 'GET') === method,
  );
const bodyOf = (path: string) => {
  const call = calls(path, 'POST')[0];
  return call && JSON.parse(String(call[1]!.body));
};

beforeEach(() => {
  canManage = true;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const path = new URL(String(url)).pathname;
    const post = init?.method === 'POST';
    let body: unknown = {};
    if (path === '/job-parts/parts/')
      body = {
        count: 3,
        results: [PART, HAND_WRITTEN, NOT_COUNTED],
        summary: { on_hand: 2, used: 0, not_counted: 1, unlinked: 1, jobs: 1 },
        can_manage: canManage,
      };
    else if (path === '/job-parts/loads/preview/')
      body = {
        rows: [
          checked(2, 101, { quantity: '3', action: 'on_hand', creates: true, place: 'Kutu 7' }),
          checked(3, 102, { quantity: '0', action: 'used', creates: true }),
          checked(4, 103, { action: 'not_counted', creates: true }),
          checked(5, 104, {
            quantity: '1',
            note: 'elle yazılan not',
            errors: ['Bu Ref uygulamada yok.'],
          }),
          checked(6, 105, { skipped: 'Teslim alınmamış ve sayılmamış.' }),
        ],
        ok: 3,
        errors: 1,
        warnings: 0,
        skipped: 1,
        on_hand: 1,
        used: 1,
        not_counted: 1,
        new_parts: 0,
      };
    else if (path === '/job-parts/loads/')
      body = post
        ? { ...LOAD, saved: 3, skipped: 1 }
        : { count: 1, results: [LOAD], can_manage: canManage };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
});

function countFile() {
  const book = utils.book_new();
  const head = ['Ref', 'İş no', 'Tür', 'Parça / resim no', 'SAYILAN (adet)', 'YER', 'NOT'];
  utils.book_append_sheet(
    book,
    utils.aoa_to_sheet([head, [12345, '000-00-00', '', 'örnek', 3]]),
    'Açıklama',
  );
  utils.book_append_sheet(
    book,
    utils.aoa_to_sheet([
      head,
      [101, '000-01', 'Lazer kesim', 'P2', 3, 'Kutu 7'],
      [102, '000-01', 'Lazer kesim', 'P3', 0],
      [103, '000-01', 'Lazer kesim', 'P4'],
      [104, '000-01', 'Lazer kesim', 'P5', 1],
      [105, '000-01', 'Lazer kesim', 'P6'],
      ['YENİ', '000-01'],
    ]),
    'Sayım listesi',
  );
  utils.book_append_sheet(
    book,
    utils.aoa_to_sheet([
      ['Ref', 'İş no', 'Sayım'],
      [9, '000-01', 2],
    ]),
    'Eski sayfa',
  );
  return new File([write(book, { type: 'array', bookType: 'xlsx' })], 'sayim.xlsx');
}

it('lists the parts with what is on hand, and marks the ones on no order', async () => {
  renderWithProviders(<JobPartsPage />);
  expect(await screen.findByText('0.0000.0000 P12')).toBeInTheDocument();
  expect(screen.getByText('İş kutusu 7')).toBeInTheDocument();
  expect(screen.getByText('Deneme Kesim')).toBeInTheDocument();
  expect(screen.getByText('Siparişiyle eşleşmemiş')).toBeInTheDocument();
  // A part nobody counted shows no amount, never a zero.
  const row = screen.getByText('P3').closest('tr')!;
  expect(within(row).getByText('Sayılmadı')).toBeInTheDocument();
  expect(within(row).queryByText('0')).not.toBeInTheDocument();
});

it('asks the backend for the chosen state and page', async () => {
  renderWithProviders(<JobPartsPage />, { route: '/?state=not_counted&search=p3&page=2' });
  await screen.findByText('0.0000.0000 P12');
  const asked = new URL(String(calls('/job-parts/parts/')[0]![0])).searchParams;
  expect(Object.fromEntries(asked)).toEqual({
    state: 'not_counted',
    search: 'p3',
    ordering: 'job_no',
    page: '2',
    page_size: '50',
  });
});

it('checks the file first, then saves the good rows and skips the wrong ones', async () => {
  renderWithProviders(<JobPartsPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Sayım Listesi Yükle' }));
  await screen.findByText(/Kaydedene kadar/);
  fireEvent.change(document.querySelector('input[type="file"]')!, {
    target: { files: [countFile()] },
  });
  expect(await screen.findByText(/3 satır kaydedilecek: 1 elde, 1 yok/)).toBeInTheDocument();
  // The legend's example and the untouched YENİ row are not sent; the empty count is, as empty.
  const sent = bodyOf('/job-parts/loads/preview/').rows;
  expect(sent.map((row: { ref: string; counted: string }) => [row.ref, row.counted])).toEqual([
    ['101', '3'],
    ['102', '0'],
    ['103', ''],
    ['104', '1'],
    ['105', ''],
  ]);
  expect(bodyOf('/job-parts/loads/preview/').counted_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(bodyOf('/job-parts/loads/')).toBeUndefined();
  // Every sheet is accounted for: what was read, and what could not be.
  expect(
    screen.getByText(/Okunan sayfalar: Sayım listesi \(5 satır, 3 sayılı\)/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Eski sayfa: "Ref", "İş no" ve "SAYILAN" başlıkları bulunamadı/),
  ).toBeInTheDocument();
  expect(screen.getByText('Elde 3')).toBeInTheDocument();
  expect(screen.getByText('Kutu 7')).toBeInTheDocument();
  expect(screen.getByText('Yok (0)')).toBeInTheDocument();

  fireEvent.click(screen.getByText('Hatalı (1)'));
  expect(await screen.findByText('Bu Ref uygulamada yok.')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Atlanan (1)'));
  expect(await screen.findByText('Teslim alınmamış ve sayılmamış.')).toBeInTheDocument();
  // A note is shown on a row that will not be saved, too.
  fireEvent.click(screen.getByText('Hatalı (1)'));
  expect(await screen.findByText('elle yazılan not')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Hatalıları atla, 3 satırı kaydet' }));
  await waitFor(() =>
    expect(bodyOf('/job-parts/loads/')).toMatchObject({
      file_name: 'sayim.xlsx',
      skip_errors: true,
    }),
  );
  expect(bodyOf('/job-parts/loads/').rows).toHaveLength(5);
});

it('takes a load back only after asking', async () => {
  renderWithProviders(
    <ModalsProvider>
      <JobPartsPage />
    </ModalsProvider>,
    { route: '/?tab=loads' },
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Geri Al' }));
  expect(await screen.findByText('12 satırlık yükleme geri alınsın mı?')).toBeInTheDocument();
  expect(bodyOf('/job-parts/loads/7/cancel/')).toBeUndefined();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Geri Al' }));
  await waitFor(() => expect(bodyOf('/job-parts/loads/7/cancel/')).toEqual({}));
});

it('leaves out the buttons for someone who can only read', async () => {
  canManage = false;
  renderWithProviders(<JobPartsPage />, { route: '/?tab=loads' });
  expect(await screen.findByText('sayim.xlsx')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sayım Listesi Yükle' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Geri Al' })).not.toBeInTheDocument();
});
