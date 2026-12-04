import { screen, within } from '@testing-library/react';
import type { PlanningRequest, PlanningRequestItem } from '@/api/planning/planningRequests';
import { renderWithProviders } from '@/test/render';
import { PlanningRequestDetailModal } from './PlanningRequestDetailModal';

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  hasPerm: vi.fn(() => false),
  isAdmin: vi.fn(() => false),
  isSuperuser: vi.fn(() => false),
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const BAR: PlanningRequestItem = {
  id: 1,
  item_code: 'PIPE',
  item_name: '114,3*15 BORU',
  item_unit: 'metre',
  job_no: '304-01',
  quantity: '0.150',
  quantity_from_inventory: '0.000',
  quantity_to_purchase: '0.150',
  piece_length_mm: '50.00',
  piece_count: 3,
  piece_quantity: '0.050',
  size_summary: '0,05 m × 3 adet · 0,15 m · 2,3 kg',
  size_parts: { pieces: '3 adet × 0,05 m', total: 'toplam 0,15 m · 2,3 kg' },
};

const request = (items: PlanningRequestItem[]): PlanningRequest => ({
  id: 41,
  request_number: 'GS-10428',
  title: 'Boru',
  status: 'pending_erp_entry',
  items,
});

const rows = () => screen.getAllByRole('row').slice(1);
// Columns: # | Kod | Ad | Açıklama | İş No | Envanterden | Satın Alınacak | ...
const cell = (row: HTMLElement, index: number) => within(row).getAllByRole('cell')[index]!;

it('shows a bar line to buy pieces first, without the size twice', async () => {
  renderWithProviders(
    <PlanningRequestDetailModal request={request([BAR])} loading={false} onClose={() => {}} />,
  );
  await screen.findByText('114,3*15 BORU');
  const toBuy = cell(rows()[0]!, 6);
  expect(within(toBuy).getByTestId('sized-quantity')).toHaveTextContent(
    '3 adet × 0,05 mtoplam 0,15 m · 2,3 kg',
  );
  expect(screen.queryByTestId('size-note')).not.toBeInTheDocument();
  expect(cell(rows()[0]!, 5)).toHaveTextContent(/^0$/);
});

it('splits a line found partly in stock into pieces on both sides', async () => {
  const split = { ...BAR, quantity_from_inventory: '0.050', quantity_to_purchase: '0.100' };
  renderWithProviders(
    <PlanningRequestDetailModal request={request([split])} loading={false} onClose={() => {}} />,
  );
  await screen.findByText('114,3*15 BORU');
  expect(cell(rows()[0]!, 5)).toHaveTextContent('1 adet × 0,05 mtoplam 0,05 metre');
  expect(cell(rows()[0]!, 6)).toHaveTextContent('2 adet × 0,05 mtoplam 0,1 metre');
});

it('keeps the old figure and size note without size_parts', async () => {
  const old = { ...BAR, size_parts: undefined };
  renderWithProviders(
    <PlanningRequestDetailModal request={request([old])} loading={false} onClose={() => {}} />,
  );
  await screen.findByText('114,3*15 BORU');
  expect(screen.queryByTestId('sized-quantity')).not.toBeInTheDocument();
  expect(cell(rows()[0]!, 6)).toHaveTextContent('0,15');
  expect(screen.getByTestId('size-note')).toHaveTextContent('0,05 m × 3 adet · 0,15 m · 2,3 kg');
});
