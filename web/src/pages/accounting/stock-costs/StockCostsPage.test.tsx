import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { utils, write } from 'xlsx';
import type { CostRow } from '@/api/warehouse/stockValue';
import { renderWithProviders } from '@/test/render';
import { readCostFile } from './costFile';
import { StockCostsPage } from './StockCostsPage';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
vi.mock('./costFile', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./costFile')>();
  return { ...actual, readCostFile: vi.fn((file: File) => actual.readCostFile(file)) };
});

const fetchMock = vi.mocked(authedFetch);
const readFileMock = vi.mocked(readCostFile);
const UPLOAD = {
  id: 7,
  file_name: 'maliyetler.xlsx',
  note: '',
  created_at: '2026-12-29T09:00:00Z',
  created_by_name: 'Ayşe',
  cancelled_at: null,
  cancelled_by_name: null,
  cost_count: 58,
};
let canManage = true;

const checked = (row: number, code: string, errors: string[]) => ({
  row,
  sheet: 'Liste',
  code,
  name: 'FLANŞ',
  kind: 'card',
  cost: null,
  current: null,
  errors,
  warnings: [],
});

const bodyOf = (path: string) => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => new URL(String(url)).pathname === path && init?.method === 'POST',
  );
  return call && JSON.parse(String(call[1]!.body));
};

beforeEach(() => {
  canManage = true;
  fetchMock.mockReset();
  readFileMock.mockClear();
  fetchMock.mockImplementation((url, init) => {
    const path = new URL(String(url)).pathname;
    const post = init?.method === 'POST';
    let body: unknown = {};
    if (path.endsWith('/preview/')) {
      const posted = JSON.parse(String(init?.body ?? '{}')) as { rows?: CostRow[] };
      const rows = (posted.rows ?? []).map((row) =>
        checked(row.row, row.code, row.currency ? [] : ['Para birimi boş.']),
      );
      body = {
        rows,
        ok: rows.filter((row) => row.errors.length === 0).length,
        errors: rows.filter((row) => row.errors.length > 0).length,
        warnings: 0,
      };
    } else if (path === '/warehouse/stock-costs/')
      body = post
        ? { ...UPLOAD, saved: 1, skipped: 1 }
        : { count: 1, results: [UPLOAD], can_manage: canManage };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
});

function costFile() {
  const book = utils.book_new();
  utils.book_append_sheet(
    book,
    utils.aoa_to_sheet([
      ['Stok Kodu', 'Birim maliyet (KDV hariç)', 'Para birimi', 'Hangi birim için'],
      ['0001', 12.5, 'TRY', 'adet'],
      ['0002', 9, '', 'adet'],
      ['0003'],
    ]),
    'Liste',
  );
  const file = new File([write(book, { type: 'array', bookType: 'xlsx' })], 'maliyetler.xlsx');
  return file;
}

it('checks the file first, then saves the good rows and skips the wrong ones', async () => {
  renderWithProviders(<StockCostsPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Maliyet Yükle' }));
  await screen.findByText(/Kaydedene kadar/);
  fireEvent.change(document.querySelector('input[type="file"]')!, {
    target: { files: [costFile()] },
  });
  expect(await screen.findByText('Para birimi boş.')).toBeInTheDocument();
  expect(bodyOf('/warehouse/stock-costs/preview/').rows).toHaveLength(2);
  expect(bodyOf('/warehouse/stock-costs/')).toBeUndefined();

  fireEvent.click(screen.getByRole('button', { name: 'Hatalıları atla, 1 maliyeti kaydet' }));
  await waitFor(() =>
    expect(bodyOf('/warehouse/stock-costs/')).toMatchObject({
      file_name: 'maliyetler.xlsx',
      skip_errors: true,
    }),
  );
});

it('undoes an upload only after asking', async () => {
  renderWithProviders(
    <ModalsProvider>
      <StockCostsPage />
    </ModalsProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Geri Al' }));
  expect(await screen.findByText('58 maliyet raporlardan çıkarılsın mı?')).toBeInTheDocument();
  expect(bodyOf('/warehouse/stock-costs/7/cancel/')).toBeUndefined();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Geri Al' }));
  await waitFor(() => expect(bodyOf('/warehouse/stock-costs/7/cancel/')).toEqual({}));
});

it('leaves out the buttons for someone who can only read', async () => {
  canManage = false;
  renderWithProviders(<StockCostsPage />);
  expect(await screen.findByText('maliyetler.xlsx')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Maliyet Yükle' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Geri Al' })).not.toBeInTheDocument();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

const costRow = (code: string, unitCost: string): CostRow => ({
  row: 2,
  sheet: 'Liste',
  code,
  unit_cost: unitCost,
  currency: 'TRY',
  unit: 'adet',
  source: '',
  note: '',
});

it('saves the last chosen file, not a slower first pick that finishes later', async () => {
  const first = deferred<CostRow[]>();
  const second = deferred<CostRow[]>();
  readFileMock.mockImplementationOnce(() => first.promise);
  readFileMock.mockImplementationOnce(() => second.promise);

  renderWithProviders(<StockCostsPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Maliyet Yükle' }));
  await screen.findByText(/Kaydedene kadar/);
  const input = document.querySelector('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [new File(['a'], 'eski.xlsx')] } });
  fireEvent.change(input, { target: { files: [new File(['b'], 'yeni.xlsx')] } });

  second.resolve([costRow('BBBB', '20')]);
  expect(await screen.findByText('BBBB')).toBeInTheDocument();
  first.resolve([costRow('AAAA', '10')]);
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByText('BBBB')).toBeInTheDocument();
  expect(screen.queryByText('AAAA')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '1 maliyeti kaydet' }));
  await waitFor(() =>
    expect(bodyOf('/warehouse/stock-costs/')).toMatchObject({
      file_name: 'yeni.xlsx',
      rows: [expect.objectContaining({ code: 'BBBB', unit_cost: '20' })],
    }),
  );
});
