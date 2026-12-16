import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type { PrItem, PrSupplier } from '../model';
import { OfferModal } from './OfferModal';

const item = (id: string, over: Partial<PrItem> = {}): PrItem => ({
  id,
  code: 'A1',
  name: `Malzeme ${id}`,
  job_no: '254-01',
  quantity: 10,
  unit: 'adet',
  specs: '',
  specifications: '',
  item_description: '',
  ...over,
});

const SUPPLIER: PrSupplier = {
  id: 's1',
  name: 'Acme',
  contact_person: '',
  phone: '',
  email: '',
  default_currency: 'TRY',
  default_payment_terms: '',
  default_tax_rate: 20,
};

// 3 boy × 6 m and 2 boy × 4,5 m of pipe, and a flange bought in pieces.
const PIPE6 = item('p6', { name: 'Boru 6', unit: 'metre', quantity: 18, size_text: '6 m', piece_quantity: 6 });
const PIPE45 = item('p45', { name: 'Boru 4,5', unit: 'metre', quantity: 9, size_text: '4,5 m', piece_quantity: 4.5 });
const FLANGE = item('f', { name: 'Flanş' });

function renderModal(existing?: Parameters<typeof OfferModal>[0]['existing']) {
  const onSave = vi.fn();
  renderWithProviders(
    <OfferModal supplier={SUPPLIER} items={[PIPE6, PIPE45, FLANGE]} existing={existing} onClose={vi.fn()} onSave={onSave} />,
  );
  const row = (name: string) => screen.getByRole('cell', { name }).closest('tr') as HTMLElement;
  return { onSave, row };
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByRole('spinbutton', { name: label }), { target: { value } });

describe('OfferModal boy prices', () => {
  it('converts a per-boy price to the saved per-metre price, each row by its own length', () => {
    const { onSave, row } = renderModal();
    expect(screen.getByRole('columnheader', { name: 'Boy Fiyatı' })).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton', { name: 'Flanş Boy Fiyatı' })).toBeNull();

    type('Boru 6 Boy Fiyatı', '1200');
    type('Boru 4,5 Boy Fiyatı', '1200');
    expect(screen.getByRole('spinbutton', { name: 'Boru 6 Birim Fiyat' })).toHaveValue(200);
    expect(screen.getByRole('spinbutton', { name: 'Boru 4,5 Birim Fiyat' })).toHaveValue(266.67);
    expect(within(row('Boru 6')).getByTestId('piece-conversion')).toHaveTextContent('1 boy (6 m) = ₺1.200,00 → ₺200,00/m');
    // 18 m × 200 TL/m
    expect(within(row('Boru 6')).getByRole('cell', { name: '3.600,00' })).toBeInTheDocument();
    // 1.200 / 4,5 m rounds to kuruş: say what a boy then costs.
    expect(within(row('Boru 4,5')).getByTestId('piece-conversion')).toHaveTextContent('Kuruşa yuvarlandı: boy ₺1.200,02');

    type('Boru 6 Teslimat Süresi', '5');
    type('Boru 4,5 Teslimat Süresi', '5');
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi Kaydet' }));
    const offers = onSave.mock.calls[0]![0];
    expect(offers.p6).toEqual({ unitPrice: 200, totalPrice: 3600, deliveryDays: 5, notes: '' });
    expect(offers.p45.unitPrice).toBe(266.67);
    expect(offers).not.toHaveProperty('p6.piecePrice');
  });

  it('fills the boy price from a per-metre price, and from a saved offer', () => {
    renderModal({ p6: { unitPrice: 150, totalPrice: 2700, deliveryDays: 3, notes: '' } });
    expect(screen.getByRole('spinbutton', { name: 'Boru 6 Boy Fiyatı' })).toHaveValue(900);
    type('Boru 4,5 Birim Fiyat', '200');
    expect(screen.getByRole('spinbutton', { name: 'Boru 4,5 Boy Fiyatı' })).toHaveValue(900);
    expect(screen.getByText('1 boy (4,5 m) = ₺900,00 → ₺200,00/m')).toBeInTheDocument();
  });

  it('shows no Boy Fiyatı column without bar rows', () => {
    renderWithProviders(
      <OfferModal supplier={SUPPLIER} items={[FLANGE]} existing={undefined} onClose={vi.fn()} onSave={vi.fn()} />,
    );
    expect(screen.queryByRole('columnheader', { name: 'Boy Fiyatı' })).toBeNull();
  });
});
