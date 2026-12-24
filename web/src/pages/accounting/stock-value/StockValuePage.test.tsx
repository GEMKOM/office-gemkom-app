import { authedFetch } from '@/auth/authService';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { StockValuePage } from './StockValuePage';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);
const slot = { cards: 0, value_try: '0', value_eur: '0', unvalued_cards: 0, pieces: 0, kg: '0' };

const REPORT = {
  date: '2026-12-24',
  first_date: '2026-11-04',
  summary: {
    total: { ...slot, cards: 3, value_try: '150000.00', value_eur: '2700.00', unvalued_cards: 1 },
    groups: [
      {
        ...slot,
        kind: 'plate',
        place: 'HAMMADDE',
        cards: 2,
        value_try: '150000.00',
        value_eur: '2700.00',
      },
      { ...slot, kind: 'card', place: 'IS_EMRI', cards: 1, unvalued_cards: 1 },
    ],
    bases: [
      { ...slot, basis: 'purchase', cards: 2, value_try: '150000.00', value_eur: '2700.00' },
      { ...slot, basis: 'none', cards: 1 },
    ],
    doubtful_cards: 1,
    negative_cards: 0,
  },
  filtered: { ...slot, cards: 1 },
  can_manage: false,
  count: 2,
  results: [
    {
      key: 'plate-1-HAMMADDE',
      item: 1,
      code: '0100 10',
      name: 'SAC 10 MM',
      kind: 'plate',
      place: 'HAMMADDE',
      card_unit: 'adet',
      unit: 'kg',
      cost_units: ['kg', 'm2'],
      quantity: '3532.500',
      pieces: 10,
      kg: '3532.500',
      unvalued_quantity: '0',
      basis: 'purchase',
      cost: {
        basis: 'purchase',
        unit: 'kg',
        amount: '0.7644',
        currency: 'EUR',
        date: '2026-11-20',
        try: '42.1',
        eur: '0.7644',
        source: 'Sipariş',
        detail: '#1496',
      },
      doubtful: true,
      problems: [],
      value_try: '150000.00',
      value_eur: '2700.00',
    },
    {
      key: 'card-2-IS_EMRI',
      item: 2,
      code: '0001 15',
      name: 'FLANŞ',
      kind: 'card',
      place: 'IS_EMRI',
      card_unit: 'adet',
      unit: 'adet',
      cost_units: ['adet'],
      quantity: '4',
      pieces: null,
      kg: null,
      unvalued_quantity: '4',
      basis: 'none',
      cost: null,
      doubtful: false,
      problems: ['no_cost'],
      value_try: null,
      value_eur: null,
    },
  ],
};

const calls = () =>
  fetchMock.mock.calls
    .map(([url]) => new URL(String(url)))
    .filter((url) => url.pathname === '/warehouse/stock-value/');
const last = () => Object.fromEntries(calls().at(-1)!.searchParams);

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url) =>
    Promise.resolve(
      new Response(JSON.stringify(String(url).includes('/stock-value/') ? REPORT : {}), {
        status: 200,
      }),
    ),
  );
});

it('shows the totals, and says a card without a cost is not in them', async () => {
  renderWithProviders(<StockValuePage />, { route: '/accounting/stock-value/' });
  expect(await screen.findByText('0100 10')).toBeInTheDocument();
  expect(screen.getByText(/1 satırın değeri hesaplanamadı/)).toBeInTheDocument();
  expect(screen.getByText('€0,7644 / kg')).toBeInTheDocument();
  expect(screen.getByText('#1496')).toBeInTheDocument();
  expect(screen.getAllByText('Fiyat şüpheli').length).toBeGreaterThan(0);
  // No cost: a dash, never a zero.
  const row = screen.getByText('0001 15').closest('tr')!;
  expect(row).not.toHaveTextContent('₺0');
  expect(last()).toMatchObject({ ordering: '-value_try', page: '1', page_size: '50' });
});

it('filters the rows from the totals and keeps the day', async () => {
  renderWithProviders(<StockValuePage />, {
    route: '/accounting/stock-value/?date=2026-12-01&page=3&search=sac',
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Stok kartı · İş Emri' }));
  await waitFor(() =>
    expect(last()).toMatchObject({ date: '2026-12-01', kind: 'card', place: 'IS_EMRI', page: '1' }),
  );
  expect(last()).not.toHaveProperty('search');
});

it('says when the day is before the first stock movement', async () => {
  renderWithProviders(<StockValuePage />, { route: '/accounting/stock-value/?date=2026-10-01' });
  expect(await screen.findByText(/04.11.2026 tarihinde başlıyor/)).toBeInTheDocument();
});
