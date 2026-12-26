import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { RFQ_EXCEL } from '../../shared/rfq/rfqExcel';
import { filledRfq } from '../../shared/rfq/rfqTestUtils';
import { emptyState, type PrItem, type PrState, type PrSupplier } from '../model';
import { applyQuoteImport, planQuoteImport } from '../quoteImport';
import { QuoteImportModal } from './QuoteImportModal';

const item = (id: string, code: string, name: string, quantity: number): PrItem => ({
  id,
  code,
  name,
  job_no: '',
  quantity,
  unit: 'adet',
  specs: '',
  specifications: '',
  item_description: '',
});

const supplier = (id: string, name: string): PrSupplier => ({
  id,
  name,
  contact_person: '',
  phone: '',
  email: '',
  default_currency: 'TRY',
  default_payment_terms: '',
  default_tax_rate: 20,
});

// The form's three lines (rfqTestUtils): item_1 A1 Flanş, item_2 A2 Conta, item_3 A3 Cıvata.
const state = (): PrState => ({
  ...emptyState(),
  items: [
    item('item_1', 'A1', 'Flanş', 4),
    item('item_2', 'A2', 'Conta', 10),
    item('item_3', 'A3', 'Cıvata', 50),
  ],
  suppliers: [supplier('supplier_0', 'Başka'), supplier('supplier_1', 'Acme')],
});

const C = RFQ_EXCEL.columns;

async function upload(data: ArrayBuffer) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File([data], 'teklif.xlsx')] } });
  return screen.findByTestId('quote-import-table', {}, { timeout: 4000 });
}

it('previews the filled form for the supplier it was made for, then hands it over', async () => {
  const data = await filledRfq((ws, row) => {
    ws.getCell(`${C.unitPrice}${row(0)}`).value = 120;
    ws.getCell(`${C.currency}${row(0)}`).value = 'EUR';
    ws.getCell(`${C.deliveryDays}${row(0)}`).value = 15;
    ws.getCell(`${C.unitPrice}${row(2)}`).value = 2.5;
    ws.getCell(`D${row(2) + 3}`).value = 'Q-77';
  });
  const onApply = vi.fn();
  const talep = {
    ...state(),
    offers: {
      supplier_1: { item_2: { unitPrice: 30, totalPrice: 300, deliveryDays: 2, notes: 'eski' } },
    },
  };
  renderWithProviders(<QuoteImportModal state={talep} onClose={vi.fn()} onApply={onApply} />);
  expect(screen.getByRole('button', { name: 'Aktar' })).toBeDisabled();

  const table = await upload(data);
  expect(screen.getByDisplayValue('Acme')).toHaveAttribute('aria-haspopup');
  expect(screen.getByText(/Form: TI-T7-261216 · Acme için hazırlanmış/)).toBeInTheDocument();
  const rows = within(table).getAllByRole('row').slice(1);
  expect(rows.map((r) => r.getAttribute('data-status'))).toEqual(['fill', 'not-quoted', 'fill']);
  expect(within(rows[0]!).getByText('€120,00')).toBeInTheDocument();
  expect(within(rows[0]!).getByText('€480,00')).toBeInTheDocument();
  expect(within(rows[2]!).getByText('Teslim süresi yok')).toBeInTheDocument();
  expect(screen.getByText(/para birimi TRY → EUR olarak değiştirilecek/)).toBeInTheDocument();
  expect(screen.getByText(/eski teklifler silinecek.*A2 \(₺30,00\)/)).toBeInTheDocument();
  expect(
    screen.getByLabelText(/Teklif bilgilerini kalem notlarına ekle: Teklif No: Q-77/),
  ).toBeChecked();

  fireEvent.click(screen.getByRole('button', { name: "2 kalemi Teklif Gir'e aktar" }));
  expect(onApply).toHaveBeenCalledTimes(1);
  const { rfq, supplierId, withQuote } = onApply.mock.calls[0]![0];
  expect(supplierId).toBe('supplier_1');
  expect(withQuote).toBe(true);
  const next = applyQuoteImport(talep, planQuoteImport(rfq, talep, talep.suppliers[1]!), {
    quote: rfq.quote,
  });
  expect(next.offers.supplier_1!.item_1).toEqual({
    unitPrice: 120,
    totalPrice: 480,
    deliveryDays: 15,
    notes: 'Teklif No: Q-77',
  });
});

it('says when the form was made for another supplier than the one it is opened from', async () => {
  const data = await filledRfq((ws, row) => {
    ws.getCell(`${C.unitPrice}${row(0)}`).value = 5;
  });
  renderWithProviders(
    <QuoteImportModal
      state={state()}
      supplierId="supplier_0"
      onClose={vi.fn()}
      onApply={vi.fn()}
    />,
  );
  await upload(data);
  expect(screen.getByDisplayValue('Başka')).toHaveAttribute('aria-haspopup');
  expect(
    screen.getByText('Bu form Acme için hazırlanmış; teklif Başka tedarikçisine girilecek.'),
  ).toBeInTheDocument();
});

it('refuses a mixed-currency quote and a file that is not the form', async () => {
  const mixed = await filledRfq((ws, row) => {
    ws.getCell(`${C.unitPrice}${row(0)}`).value = 5;
    ws.getCell(`${C.currency}${row(0)}`).value = 'EUR';
    ws.getCell(`${C.unitPrice}${row(1)}`).value = 6;
    ws.getCell(`${C.currency}${row(1)}`).value = 'USD';
  });
  renderWithProviders(<QuoteImportModal state={state()} onClose={vi.fn()} onApply={vi.fn()} />);
  await upload(mixed);
  expect(screen.getByText(/farklı para birimlerinde \(EUR, USD\)/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: "2 kalemi Teklif Gir'e aktar" })).toBeDisabled();

  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, {
    target: { files: [new File([new TextEncoder().encode('a,b\n1,2')], 'liste.xlsx')] },
  });
  await waitFor(() =>
    expect(screen.getByText(/Dosya okunamadı|Teklif İsteme Formu değil/)).toBeInTheDocument(),
  );
  expect(screen.queryByTestId('quote-import-table')).toBeNull();
});
