import { fireEvent, screen, within } from '@testing-library/react';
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
// Columns: # | Kod | Ad | İş No | Envanterden | Satın Alınacak | Öncelik | SAT | Dosya
const cell = (row: HTMLElement, index: number) => within(row).getAllByRole('cell')[index]!;

it('shows a bar line to buy pieces first, without the size twice', async () => {
  renderWithProviders(
    <PlanningRequestDetailModal request={request([BAR])} loading={false} onClose={() => {}} />,
  );
  await screen.findByTestId('item-name');
  const toBuy = cell(rows()[0]!, 5);
  expect(within(toBuy).getByTestId('sized-quantity')).toHaveTextContent(
    '3 adet × 0,05 mtoplam 0,15 m · 2,3 kg',
  );
  expect(screen.queryByTestId('size-note')).not.toBeInTheDocument();
  expect(cell(rows()[0]!, 4)).toHaveTextContent(/^0 metre$/);
});

it('splits a line found partly in stock into pieces on both sides', async () => {
  const split = { ...BAR, quantity_from_inventory: '0.050', quantity_to_purchase: '0.100' };
  renderWithProviders(
    <PlanningRequestDetailModal request={request([split])} loading={false} onClose={() => {}} />,
  );
  await screen.findByTestId('item-name');
  expect(cell(rows()[0]!, 4)).toHaveTextContent('1 adet × 0,05 mtoplam 0,05 metre');
  expect(cell(rows()[0]!, 5)).toHaveTextContent('2 adet × 0,05 mtoplam 0,1 metre');
});

it('keeps the old figure and size note without size_parts', async () => {
  const old = { ...BAR, size_parts: undefined };
  renderWithProviders(
    <PlanningRequestDetailModal request={request([old])} loading={false} onClose={() => {}} />,
  );
  await screen.findByTestId('item-name');
  expect(screen.queryByTestId('sized-quantity')).not.toBeInTheDocument();
  expect(cell(rows()[0]!, 5)).toHaveTextContent('0,15 metre');
  expect(screen.getByTestId('size-note')).toHaveTextContent('0,05 m × 3 adet · 0,15 m · 2,3 kg');
});

it('fits a laptop: long names are clipped, Açıklama and Özellikler move to the hover', async () => {
  const name = 'HİDROLİK HORTUM 1/2" 2SN 2 TEL ÖRGÜLÜ 350 BAR PRESLİ UÇLU';
  const long: PlanningRequestItem = {
    id: 2,
    item_code: '157.30.0007',
    item_name: name,
    item_description: 'Pres hidrolik ünitesi bağlantı hortumu',
    specifications: 'Uçlar presli',
    item_unit: 'metre',
    job_no: '286-01',
    quantity: '3.5',
    quantity_from_inventory: '1.5',
    quantity_to_purchase: '2',
    files: [{ id: 7 } as never, { id: 8 } as never],
  };
  renderWithProviders(
    <PlanningRequestDetailModal request={request([long])} loading={false} onClose={() => {}} />,
  );
  const shown = await screen.findByTestId('item-name');
  expect(shown).toHaveTextContent('HİDROLİK HORTUM 1/2" 2SN 2 TEL ÖRGÜLÜ 3…');
  expect(screen.queryByRole('columnheader', { name: 'Ürün Açıklaması' })).not.toBeInTheDocument();
  expect(screen.queryByRole('columnheader', { name: 'Özellikler' })).not.toBeInTheDocument();
  expect(screen.queryByRole('columnheader', { name: 'Birim' })).not.toBeInTheDocument();
  fireEvent.mouseEnter(shown);
  const tip = await screen.findByRole('tooltip');
  expect(tip).toHaveTextContent(name);
  expect(tip).toHaveTextContent('Açıklama: Pres hidrolik ünitesi bağlantı hortumu');
  expect(tip).toHaveTextContent('Özellikler: Uçlar presli');
  const row = rows()[0]!;
  expect(cell(row, 4)).toHaveTextContent('1,5 metre');
  expect(cell(row, 5)).toHaveTextContent('2 metre');
  expect(cell(row, 8)).toHaveTextContent('2');
});

it('shows a short name as is, without a hover', async () => {
  renderWithProviders(
    <PlanningRequestDetailModal
      request={request([{ ...BAR, id: 3, item_name: 'KAYIŞ SPA 1250' }])}
      loading={false}
      onClose={() => {}}
    />,
  );
  const shown = await screen.findByTestId('item-name');
  expect(shown).toHaveTextContent(/^KAYIŞ SPA 1250$/);
  fireEvent.mouseEnter(shown);
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});
