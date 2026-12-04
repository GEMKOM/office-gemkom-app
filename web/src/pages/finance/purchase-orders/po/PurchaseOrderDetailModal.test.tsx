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
