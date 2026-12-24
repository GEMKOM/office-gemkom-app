import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { DeliveryDifferencesPage } from './DeliveryDifferencesPage';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
vi.mock('@/auth/accessControl', () => ({ hasRouteAccess: () => true }));

const ROW = {
  id: 7,
  receipt: 3,
  receipt_no: 'MK-2026-0060',
  irsaliye_no: 'IRS-9',
  received_at: '2026-12-29',
  purchase_order: 41,
  order_status: 'paid',
  order_status_label: 'Ödendi',
  supplier_name: 'Demir AŞ',
  pr_number: 'PR-2026-0100',
  item_code: '0001 0010 0000 000 000',
  item_name: '10 mm SAC S235',
  item_unit: 'kg',
  booked_quantity: '5000.000',
  irsaliye_quantity: '5700.000',
  billed_quantity: '5700.000',
  difference_percent: '14.0',
  unit_price: '1.00',
  currency: 'EUR',
  ordered_amount: '5000.00',
  billed_amount: '5700.00',
  status: 'pending',
  status_label: 'Satın alma onayı bekliyor',
  decided_by: null,
  decided_at: null,
  note: '',
};
const REFUND = {
  purchase_order: 42,
  supplier_name: 'Çelik Ltd.',
  pr_number: 'PR-2026-0101',
  currency: 'EUR',
  ordered: '5000.00',
  billed: '4600.00',
  tax_rate: '20.00',
  refund_due: '400.00',
  refund_due_gross: '480.00',
  refund_received: '0.00',
  refund_received_at: null,
  refund_received_by: null,
  note: '',
};

let canConfirm = true;
const fetchMock = vi.mocked(authedFetch);
const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    url: new URL(String(url)),
    method: init?.method ?? 'GET',
    body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
  }));
const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  canConfirm = true;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const { pathname } = new URL(String(url));
    if (pathname.endsWith('/set-billed/')) return json({ ...ROW, status: 'confirmed' });
    if (pathname.endsWith('/refunds/')) return json([REFUND]);
    if (pathname.endsWith('/refund/') && init?.method === 'POST') return json(REFUND);
    if (pathname === '/procurement/delivery-differences/')
      return json({
        count: 1,
        results: [ROW],
        pending_count: 1,
        refund_count: 1,
        can_confirm: canConfirm,
      });
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'warning');
});
afterEach(() => vi.restoreAllMocks());

const open = (route = '/procurement/delivery-differences') =>
  renderWithProviders(
    <ModalsProvider>
      <DeliveryDifferencesPage />
    </ModalsProvider>,
    { route },
  );

it('shows what waits and confirms the irsaliye or another amount', async () => {
  open();
  const row = (await screen.findByText('Demir AŞ')).closest('tr')!;
  expect(row).toHaveTextContent('5.000 kg');
  expect(row).toHaveTextContent('%14 fazla');
  expect(row).toHaveTextContent('+€700,00');
  expect(screen.getByText('Onay Bekleyen (1)')).toBeInTheDocument();
  expect(calls()[0]!.url.searchParams.get('state')).toBe('pending');

  fireEvent.click(within(row).getByRole('button', { name: 'Onayla' }));
  const dialog = await screen.findByRole('dialog', { name: 'Teslimat Farkını Onayla' });
  const box = within(dialog).getByLabelText(/Faturalanan miktar/);
  expect(box).toHaveValue('5.700');
  fireEvent.change(box, { target: { value: '5650' } });
  expect(within(dialog).getByTestId('billed-preview')).toHaveTextContent(
    '€5.000,00 → €5.650,00 (%13 fazla), birim fiyat €1,00 aynı kalır',
  );
  fireEvent.change(within(dialog).getByLabelText('Not'), { target: { value: 'kantar fişi' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Onayla' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalled());
  const post = calls().find((c) => c.method === 'POST')!;
  expect(post.url.pathname).toBe('/procurement/delivery-differences/7/set-billed/');
  expect(post.body).toEqual({ quantity: '5650', note: 'kantar fişi' });
});

it('finance sees a waiting difference but cannot confirm it', async () => {
  canConfirm = false;
  open();
  const row = (await screen.findByText('Demir AŞ')).closest('tr')!;
  expect(within(row).queryByRole('button', { name: 'Onayla' })).toBeNull();
});

it('records money that came back from the supplier', async () => {
  open('/procurement/delivery-differences?durum=iade');
  const row = (await screen.findByText('Çelik Ltd.')).closest('tr')!;
  expect(row).toHaveTextContent('KDV dahil €480,00');
  fireEvent.click(within(row).getByRole('button', { name: 'Geri Alındı' }));
  const dialog = await screen.findByRole('dialog', { name: 'Geri Alınan Tutarı Kaydet' });
  const box = within(dialog).getByLabelText(/KDV hariç tutar/);
  fireEvent.change(box, { target: { value: '500' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  expect(notify.warning).toHaveBeenCalledWith('En fazla €400,00 girin');
  fireEvent.change(box, { target: { value: '150,5' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalled());
  expect(calls().find((c) => c.method === 'POST')!.body).toEqual({
    purchase_order: 42,
    amount: '150.5',
    note: '',
  });
});
