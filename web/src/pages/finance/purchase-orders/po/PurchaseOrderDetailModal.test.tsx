import { authedFetch } from '@/auth/authService';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { PurchaseOrderDetailModal } from './PurchaseOrderDetailModal';

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  hasPerm: vi.fn(() => false),
  isAdmin: vi.fn(() => false),
  isSuperuser: vi.fn(() => false),
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: false }) }));

const ORDER = {
  id: 8,
  supplier_name: 'Demir AŞ',
  currency: 'EUR',
  status: 'awaiting_payment',
  lines: [
    {
      id: 1,
      item_code: 'PIPE-114',
      item_name: '114,3*15 BORU',
      item_unit: 'metre',
      quantity: '0.150',
      unit_price: '100.00',
      total_price: '15.00',
      size_summary: '0,05 m × 3 adet · 0,15 m · 2,3 kg',
      size_parts: { pieces: '3 adet × 0,05 m', total: 'toplam 0,15 m · 2,3 kg' },
    },
    {
      id: 2,
      item_code: 'PIPE-OLD',
      item_name: 'Eski boru',
      item_unit: 'metre',
      quantity: '12.000',
      unit_price: '10.00',
      total_price: '120.00',
      size_summary: '6 m × 2 adet · 12 m',
    },
  ],
};

beforeEach(() => {
  vi.mocked(authedFetch).mockReset();
  vi.mocked(authedFetch).mockImplementation((url) => {
    const path = new URL(String(url)).pathname;
    const body = path === '/procurement/purchase-orders/8/' ? ORDER : { detail: 'not mocked' };
    return Promise.resolve(
      new Response(JSON.stringify(body), { status: body === ORDER ? 200 : 404 }),
    );
  });
});

it('shows a bar line pieces first under Miktar; an older line keeps its figure and size note', async () => {
  renderWithProviders(
    <PurchaseOrderDetailModal orderId={8} onClose={() => {}} onMarkPaid={() => {}} />,
  );
  const row = (await screen.findByText('114,3*15 BORU')).closest('tr')!;
  expect(within(row).getByTestId('sized-quantity')).toHaveTextContent(
    '3 adet × 0,05 mtoplam 0,15 m · 2,3 kg',
  );
  expect(within(row).queryByTestId('size-note')).toBeNull();
  const old = screen.getByText('Eski boru').closest('tr')!;
  expect(within(old).queryByTestId('sized-quantity')).toBeNull();
  expect(within(old).getByText('12 metre')).toBeInTheDocument();
  expect(within(old).getByTestId('size-note')).toHaveTextContent('6 m × 2 adet · 12 m');
});

it('shows what the delivery changed: ordered, billed and to get back', async () => {
  vi.mocked(authedFetch).mockImplementation(() =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          ...ORDER,
          total_amount: '4600.00',
          delivery_difference: '-400.00',
          refund_due: '400.00',
          refund_received: '0.00',
          payment_schedules: [
            { id: 1, label: 'Peşin', percentage: '100.00', amount: '5000.00', currency: 'EUR', is_paid: true },
            { id: 2, label: 'Teslimat farkı', percentage: '0.00', amount: '10.00', currency: 'EUR', is_paid: false, is_delivery_difference: true },
          ],
          lines: [
            { id: 3, item_code: 'SAC-10', item_name: '10 mm SAC', item_unit: 'kg', quantity: '5000.000', billed_difference: '-400.000', unit_price: '1.00', total_price: '4600.00', ordered_total: '5000.00' },
          ],
        }),
      ),
    ),
  );
  renderWithProviders(
    <PurchaseOrderDetailModal orderId={8} onClose={() => {}} onMarkPaid={() => {}} />,
  );
  const row = (await screen.findByText('10 mm SAC')).closest('tr')!;
  expect(row).toHaveTextContent('Faturalanan 4.600 kg');
  expect(row).toHaveTextContent('sipariş €5.000,00');
  expect(screen.getByText('Teslimat Farkı')).toBeInTheDocument();
  expect(screen.getByText('-€400,00')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '€400,00 + KDV' })).toHaveAttribute(
    'href',
    '/procurement/delivery-differences?durum=iade',
  );
  expect(screen.getByText('Teslimat farkı').closest('tr')).not.toHaveTextContent('0.00%');
});
