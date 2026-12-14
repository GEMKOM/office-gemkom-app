import { authedFetch } from '@/auth/authService';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { AccountingExportPage } from './AccountingExportPage';
import { exportFileName, roundAmount, toDeductionRow } from './deductionRows';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const exportToExcel = vi.fn<(...args: unknown[]) => Promise<void>>(() => Promise.resolve());
vi.mock('@/ui/DataTable/exportExcel', () => ({
  exportToExcel: (...args: unknown[]) => exportToExcel(...args),
}));

const fetchMock = vi.mocked(authedFetch);

// The shape of the backend's accounting export (subcontracting/views.py).
const BODY = {
  rows: [
    {
      stock_code: 'T00M 1000 1000 000 000',
      amount: '3855.00',
      unit_price: '12.5000',
      total_price: '48187.50',
      job_no: '097-42',
      subcontractor_name: 'Usta Kaynak',
      description: 'Şase',
    },
    {
      stock_code: '9999 Y1 213',
      amount: '120.4567',
      unit_price: '80.0000',
      total_price: '9636.54',
      job_no: '270-06',
      subcontractor_name: 'Boyacı',
      description: '',
    },
  ],
  paint_summary: { total_paint_kg: '500', total_paint_cost: '40000' },
};

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

const exportCalls = () =>
  fetchMock.mock.calls
    .map(([url]) => new URL(String(url)))
    .filter((url) => url.pathname === '/subcontracting/statements/accounting-export/');

beforeEach(() => {
  fetchMock.mockReset();
  exportToExcel.mockClear();
  fetchMock.mockImplementation(() => json(BODY));
});

it('lays a row out as the Mikro stock-out line: C, two decimals, depot 5', () => {
  expect(toDeductionRow(BODY.rows[1]!)).toEqual({
    stock_code: '9999 Y1 213',
    sabit: 'C',
    amount: 120.46,
    bosluk: '',
    job_no: '270-06',
    depo: 5,
  });
  expect(toDeductionRow({})).toMatchObject({ stock_code: '', amount: 0, job_no: '' });
  expect(roundAmount('-12.346')).toBe(-12.35);
  expect(roundAmount('abc')).toBe(0);
  expect(exportFileName(2026, 3)).toBe('hakedis-boya-dususleri_2026-03.xlsx');
});

it('loads nothing until Getir, then asks for the month with the paint split per job', async () => {
  renderWithProviders(<AccountingExportPage />, { route: '/warehouse/accounting-export/' });
  expect(screen.getByRole('heading', { name: 'Hakediş ve Boya Düşüşleri' })).toBeInTheDocument();
  expect(screen.getByText('Yıl ve ay seçip "Getir" ile verileri yükleyin.')).toBeInTheDocument();
  expect(exportCalls()).toHaveLength(0);

  fireEvent.change(screen.getByLabelText('Yıl'), { target: { value: '2026' } });
  fireEvent.click(screen.getByRole('button', { name: 'Getir' }));

  expect(await screen.findByText('T00M 1000 1000 000 000')).toBeInTheDocument();
  const params = exportCalls()[0]!.searchParams;
  expect(params.get('year')).toBe('2026');
  expect(params.get('month')).toBe(String(new Date().getMonth() + 1));
  expect(params.get('distribute')).toBe('true');
  expect(screen.getByText('3.855,00')).toBeInTheDocument();
  expect(screen.getByText('120,46')).toBeInTheDocument();
  expect(screen.getByTestId('status-text')).toHaveTextContent('2 kayıt yüklendi.');
});

it('exports the loaded month to the legacy file name and columns', async () => {
  renderWithProviders(<AccountingExportPage />, {
    route: '/warehouse/accounting-export/?year=2026&month=11',
  });
  await screen.findByText('097-42');
  fireEvent.click(screen.getByRole('button', { name: 'Excel Dışa Aktar' }));

  await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(1));
  const [rows, columns, options] = exportToExcel.mock.calls[0]! as [
    unknown[],
    { header: string }[],
    { fileName: string },
  ];
  expect(columns.map((c) => c.header)).toEqual([
    'Stok Kodu',
    'Sabit',
    'Miktar',
    'Boşluk-1',
    'İş Kodu',
    'Depo',
  ]);
  expect(rows[0]).toMatchObject({
    stock_code: 'T00M 1000 1000 000 000',
    sabit: 'C',
    amount: 3855,
    depo: 5,
  });
  expect(options.fileName).toBe('hakedis-boya-dususleri_2026-11.xlsx');
});

it("shows the backend's reason when the month has no paint entry", async () => {
  fetchMock.mockImplementation(() => json({ detail: 'Bu ay için boya girdisi bulunamadı.' }, 400));
  renderWithProviders(<AccountingExportPage />, {
    route: '/warehouse/accounting-export/?year=2026&month=12',
  });
  await waitFor(() =>
    expect(screen.getByTestId('status-text')).toHaveTextContent(
      'Bu ay için boya girdisi bulunamadı.',
    ),
  );
  expect(screen.getByRole('button', { name: 'Excel Dışa Aktar' })).toBeDisabled();
});

it('rejects a year outside 2000–2100 without a request', async () => {
  renderWithProviders(<AccountingExportPage />, { route: '/warehouse/accounting-export/' });
  fireEvent.change(screen.getByLabelText('Yıl'), { target: { value: '1999' } });
  fireEvent.click(screen.getByRole('button', { name: 'Getir' }));
  expect(await screen.findByText('Geçersiz yıl')).toBeInTheDocument();
  expect(exportCalls()).toHaveLength(0);
});
