import { authedFetch } from '@/auth/authService';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { json, page } from '../../testUtils';
import type { RfqDoc, RfqSource } from './rfq';
import { exportRfqExcel } from './rfqExcel';
import { RfqDialog } from './RfqDialog';

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  hasPerm: vi.fn(() => false),
  isSuperuser: vi.fn(() => false),
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
vi.mock('./rfqExcel', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./rfqExcel')>()),
  exportRfqExcel: vi.fn(async () => {}),
}));

function talepSource(): RfqSource {
  return {
    draftId: 42,
    neededDate: '2027-01-15',
    lines: [
      {
        key: 'i1',
        selected: true,
        code: 'A1',
        name: 'Flanş',
        specs: 'DN100 PN16',
        quantity: 4,
        unit: 'adet',
        neededDate: '2027-01-15',
        note: '',
      },
      {
        key: 'i2',
        selected: true,
        code: 'A2',
        name: 'Conta',
        specs: '',
        quantity: 10,
        unit: 'adet',
        neededDate: '2027-01-15',
        note: '',
      },
    ],
    suppliers: [
      {
        key: 's1',
        name: 'Acme',
        contact: 'Ali Veli',
        phone: '0212',
        email: 'acme@example.test',
        paymentTermsId: '3',
      },
      { key: 's2', name: 'Beta', contact: '', phone: '', email: '', paymentTermsId: null },
    ],
  };
}

beforeEach(() => {
  vi.mocked(authedFetch).mockReset();
  vi.mocked(exportRfqExcel).mockClear();
  localStorage.clear();
  localStorage.setItem(
    'user',
    JSON.stringify({
      id: 1,
      username: 'ayse',
      first_name: 'Ayşe',
      last_name: 'Yılmaz',
      email: 'ayse@example.test',
    }),
  );
  vi.mocked(authedFetch).mockImplementation((url) => {
    const path = new URL(String(url)).pathname;
    if (path === '/procurement/payment-terms/')
      return json(page([{ id: 3, name: '60 gün vadeli' }]));
    if (path === '/procurement/suppliers/9/')
      return json({
        id: 9,
        name: 'Gamma',
        contact_person: 'Gül',
        phone: '0216',
        email: 'gamma@example.test',
        payment_terms_name: 'Peşin',
      });
    return json({}, 404);
  });
});

const dialog = () => screen.getByRole('dialog');
const lastDoc = (): RfqDoc => vi.mocked(exportRfqExcel).mock.calls.at(-1)![0];

it('ticks every line, lets the buyer untick and edit, and exports only what goes out', async () => {
  const source = talepSource();
  renderWithProviders(<RfqDialog source={source} initialSupplierKey="s1" onClose={() => {}} />);

  const d = dialog();
  expect(within(d).getAllByTestId('rfq-line')).toHaveLength(2);
  expect(within(d).getByLabelText('A1 teklife dahil')).toBeChecked();
  expect(within(d).getByLabelText('A2 teklife dahil')).toBeChecked();
  expect(within(d).getByLabelText('Firma')).toHaveValue('Acme');
  expect(within(d).getByLabelText('İletişim kişisi')).toHaveValue('Ali Veli');
  expect(within(d).getByLabelText('Satın almacı')).toHaveValue('Ayşe Yılmaz');
  expect((within(d).getByLabelText('Teklif isteme no') as HTMLInputElement).value).toMatch(
    /^TI-T42-\d{6}$/,
  );
  // The talep's payment terms land in the standard terms.
  await waitFor(() =>
    expect(
      (within(d).getByRole('textbox', { name: /Şartlar/ }) as HTMLTextAreaElement).value,
    ).toContain('Ödeme koşulu: 60 gün vadeli.'),
  );

  fireEvent.click(within(d).getByLabelText('A2 teklife dahil'));
  expect(within(d).getByText('Kalemler · 1 / 2 seçili')).toBeInTheDocument();
  fireEvent.change(within(d).getByLabelText('A1 miktar'), { target: { value: '5' } });
  fireEvent.change(within(d).getByLabelText('A1 not'), { target: { value: 'Galvanizli' } });
  fireEvent.change(within(d).getByLabelText('Satın almacı telefonu'), {
    target: { value: '0262 111 22 33' },
  });

  fireEvent.click(within(d).getByRole('button', { name: 'Excel İndir' }));
  await waitFor(() => expect(exportRfqExcel).toHaveBeenCalledTimes(1));
  const out = lastDoc();
  expect(out.lines).toEqual([
    expect.objectContaining({ code: 'A1', quantity: 5, note: 'Galvanizli' }),
  ]);
  expect(out.supplier).toEqual({
    name: 'Acme',
    contact: 'Ali Veli',
    phone: '0212',
    email: 'acme@example.test',
  });
  expect(out.buyer).toEqual({
    name: 'Ayşe Yılmaz',
    email: 'ayse@example.test',
    phone: '0262 111 22 33',
  });
  expect(out.neededDate).toBe('2027-01-15');
  // The phone is remembered for the next RFQ; the talep itself is untouched.
  expect(localStorage.getItem('rfqBuyerPhone')).toBe('0262 111 22 33');
  expect(source.lines[0]!.quantity).toBe(4);
  expect(source.lines[1]!.selected).toBe(true);
});

it('a new header date carries the lines still on the old date; unticking all disables export', () => {
  renderWithProviders(<RfqDialog source={talepSource()} onClose={() => {}} />);
  const d = dialog();
  fireEvent.change(within(d).getByLabelText('A2 istenen teslim'), {
    target: { value: '2027-02-01' },
  });
  fireEvent.change(within(d).getByLabelText('İstenen teslim'), { target: { value: '2027-01-20' } });
  expect(within(d).getByLabelText('A1 istenen teslim')).toHaveValue('2027-01-20');
  expect(within(d).getByLabelText('A2 istenen teslim')).toHaveValue('2027-02-01');

  fireEvent.click(within(d).getByLabelText('Tümünü seç'));
  expect(within(d).getByRole('button', { name: 'Excel İndir' })).toBeDisabled();
  expect(within(d).getByRole('button', { name: 'PDF / Yazdır' })).toBeDisabled();
  fireEvent.click(within(d).getByLabelText('Tümünü seç'));
  expect(within(d).getByLabelText('A2 teklife dahil')).toBeChecked();
});

it('a zero quantity stops the export with a warning', () => {
  const warning = vi.spyOn(notify, 'warning').mockImplementation(() => '');
  renderWithProviders(<RfqDialog source={talepSource()} onClose={() => {}} />);
  const d = dialog();
  fireEvent.change(within(d).getByLabelText('A1 miktar'), { target: { value: '0' } });
  expect(within(d).getByText(/miktarı sıfır/)).toBeInTheDocument();
  fireEvent.click(within(d).getByRole('button', { name: 'Excel İndir' }));
  expect(warning).toHaveBeenCalledTimes(1);
  renderWithProviders(<>{warning.mock.calls[0]![0]}</>);
  expect(screen.getByText('A1: miktar sıfırdan büyük olmalı.')).toBeInTheDocument();
  expect(exportRfqExcel).not.toHaveBeenCalled();
  warning.mockRestore();
});

it('prints the company form landscape, in English when asked', async () => {
  const print = vi.spyOn(window, 'print').mockImplementation(() => {});
  renderWithProviders(
    <RfqDialog source={talepSource()} initialSupplierKey="s2" onClose={() => {}} />,
  );
  const d = dialog();
  fireEvent.click(within(d).getByLabelText('A1 teklife dahil'));
  fireEvent.click(within(d).getByRole('radio', { name: 'English' }));

  fireEvent.click(within(d).getByRole('button', { name: 'PDF / Yazdır' }));
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  expect(document.body.classList.contains('paper-printing')).toBe(true);
  expect(document.title).toMatch(/^TI-T42-\d{6} Beta$/);
  const copy = screen
    .getByText('Request for Quotation')
    .closest('div[class*="form"]') as HTMLElement;
  expect(within(copy).getByText('GEMKOM Makina Sanayi ve Ticaret A.Ş.')).toBeInTheDocument();
  expect(within(copy).getByText('To be filled in by the supplier')).toBeInTheDocument();
  expect(within(copy).getByText('Conta')).toBeInTheDocument();
  expect(within(copy).queryByText('Flanş')).toBeNull();
  expect(
    within(copy).getByText('Please state your payment terms in the quotation.'),
  ).toBeInTheDocument();
  expect(
    document.head.querySelector('style') ?? document.body.querySelector('style'),
  ).not.toBeNull();

  fireEvent(window, new Event('afterprint'));
  await waitFor(() => expect(document.body.classList.contains('paper-printing')).toBe(false));
  print.mockRestore();
});

it('a request supplier is filled in from its supplier card', async () => {
  renderWithProviders(
    <RfqDialog
      source={{
        requestNumber: 'PR-2026-0412',
        neededDate: '2027-01-15',
        lines: talepSource().lines,
        suppliers: [{ key: '9', supplierId: 9, name: 'Gamma', contact: '', phone: '', email: '' }],
      }}
      onClose={() => {}}
    />,
  );
  const d = dialog();
  expect((within(d).getByLabelText('Teklif isteme no') as HTMLInputElement).value).toMatch(
    /^TI-PR-2026-0412-\d{6}$/,
  );
  fireEvent.change(within(d).getByLabelText('Talepteki tedarikçi'), { target: { value: '9' } });
  await waitFor(() =>
    expect(within(d).getByLabelText('Firma e-postası')).toHaveValue('gamma@example.test'),
  );
  expect(within(d).getByLabelText('İletişim kişisi')).toHaveValue('Gül');
  expect(
    (within(d).getByRole('textbox', { name: /Şartlar/ }) as HTMLTextAreaElement).value,
  ).toContain('Ödeme koşulu: Peşin.');
});
