import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { PullRequestsPage } from './PullRequestsPage';

let warehouseGrant = false;
vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  hasPerm: (code: string) => warehouseGrant && code === 'access_warehouse',
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
const auth = { user: { id: 7, username: 'planlama' }, isAdmin: false };
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => auth }));

const fetchMock = vi.mocked(authedFetch);

const REQUESTS = [
  {
    id: 55,
    number: 'MPR-2026-0055',
    status: 'pending',
    status_label: 'Beklemede',
    destination_type: 'subcontractor',
    destination_name: 'Usta Kaynak',
    item_count: 2,
    job_nos: ['254-01', '254-02'],
    requested_by: 7,
    requested_by_name: 'Plan Lama',
    requested_at: '2026-10-20T08:00:00Z',
    note: 'Sabah teslim edilsin',
  },
  {
    id: 56,
    number: 'MPR-2026-0056',
    status: 'pending',
    status_label: 'Beklemede',
    destination_type: 'team',
    destination_name: 'Ekip A',
    item_count: 1,
    job_nos: [],
    requested_by: 99,
    requested_by_name: 'Başka Biri',
    requested_at: '2026-10-21T08:00:00Z',
  },
];

const DETAIL = {
  ...REQUESTS[0],
  items: [
    {
      id: 1,
      item: 501,
      item_code: 'STK-001',
      item_name: 'Sac 10mm',
      job_no: '254-01',
      quantity: '600.00',
      item_unit: 'kg',
      is_delivered: false,
      delivered_quantity: '900.00',
      planning_quantity: '1200.00',
      pulled_quantity: '600.00',
      quantity_available_to_pull: '300.00',
    },
  ],
};

function json(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );
}

type Call = { url: URL; method: string };
function calls(): Call[] {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url: new URL(String(url)),
    method: init?.method ?? 'GET',
  }));
}
const listCalls = () =>
  calls().filter((c) => c.method === 'GET' && c.url.pathname === '/warehouse/pull-requests/');

function LocationProbe() {
  return <div data-testid="location">{useLocation().search}</div>;
}

function renderPage(route = '/manufacturing/material-tracking/pull-requests') {
  return renderWithProviders(
    <ModalsProvider>
      <PullRequestsPage />
      <LocationProbe />
    </ModalsProvider>,
    { route },
  );
}

beforeEach(() => {
  auth.isAdmin = false;
  warehouseGrant = false;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const path = new URL(String(url)).pathname;
    if (method === 'GET' && path === '/warehouse/pull-requests/') {
      return json({ count: 2, next: null, previous: null, results: REQUESTS });
    }
    if (method === 'GET' && path === '/warehouse/pull-requests/55/') return json(DETAIL);
    if (method === 'GET' && path === '/warehouse/pull-requests/job-stock/')
      return json([
        {
          item: 501,
          item_code: 'STK-001',
          item_name: 'Sac 10mm',
          item_unit: 'kg',
          material_class: 'normal',
          on_hand: '750.000',
          held: '600.000',
          available: '150.000',
        },
      ]);
    if (method === 'POST' && path.endsWith('/mark_transferred/'))
      return json({ ...DETAIL, status: 'transferred' });
    if (method === 'POST' && path.endsWith('/cancel/'))
      return json({ ...REQUESTS[0], status: 'cancelled' });
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('renders the requests and sends the legacy default params', async () => {
  renderPage();
  expect(screen.getByText('İmalata Çıkış Talepleri')).toBeInTheDocument();
  expect(await screen.findByText('MPR-2026-0055')).toBeInTheDocument();
  expect(screen.getByText('Usta Kaynak')).toBeInTheDocument();
  expect(screen.getByText('254-02')).toBeInTheDocument();
  expect(screen.getByText('Sabah teslim edilsin')).toBeInTheDocument();

  expect(Object.fromEntries(listCalls()[0]!.url.searchParams)).toEqual({
    ordering: '-requested_at',
    page: '1',
    page_size: '20',
  });
});

it('under its Depo URL the back arrow leads to Depo, not İmalat', async () => {
  renderPage('/warehouse/pull-requests');
  const back = await screen.findByRole('link', { name: /Geri Dön|sayfasına dön/ });
  expect(back.getAttribute('href')).toMatch(/^\/warehouse\/?$/);
});

it('?talep= and ?status= deep links fill the filters, as legacy applyUrlParams did', async () => {
  renderPage('/manufacturing/material-tracking/pull-requests?talep=MPR-2026-0055&status=pending');
  await screen.findByText('MPR-2026-0055');
  expect(screen.getByLabelText('Arama')).toHaveValue('MPR-2026-0055');
  expect(Object.fromEntries(listCalls()[0]!.url.searchParams)).toMatchObject({
    search: 'MPR-2026-0055',
    status: 'pending',
  });
});

it('"Sadece benim taleplerim" filters by the signed-in user', async () => {
  renderPage();
  await screen.findByText('MPR-2026-0055');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Sadece benim taleplerim' }));
  await waitFor(() => expect(listCalls()).toHaveLength(2));
  expect(listCalls()[1]!.url.searchParams.get('requested_by')).toBe('7');
  expect(screen.getByTestId('location').textContent).toContain('mine=true');
});

it('offers İptal only on pending requests the user made, unless admin', async () => {
  const { unmount } = renderPage();
  await screen.findByText('MPR-2026-0055');
  expect(screen.getAllByRole('button', { name: 'İptal' })).toHaveLength(1);
  unmount();

  auth.isAdmin = true;
  renderPage();
  await screen.findByText('MPR-2026-0055');
  expect(screen.getAllByRole('button', { name: 'İptal' })).toHaveLength(2);
});

it('cancels a request only after the confirm', async () => {
  renderPage();
  await screen.findByText('MPR-2026-0055');

  fireEvent.click(screen.getByRole('button', { name: 'İptal' }));
  expect(
    await screen.findByText(
      'MPR-2026-0055 numaralı imalata çıkış talebini iptal etmek istediğinize emin misiniz?',
    ),
  ).toBeInTheDocument();
  expect(calls().some((c) => c.method === 'POST')).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: 'Evet, İptal Et' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('İmalata çıkış talebi iptal edildi'),
  );
  expect(calls().find((c) => c.method === 'POST')!.url.pathname).toBe(
    '/warehouse/pull-requests/55/cancel/',
  );
  await waitFor(() => expect(listCalls().length).toBeGreaterThan(1));
});

it('Vazgeç cancels nothing', async () => {
  renderPage();
  await screen.findByText('MPR-2026-0055');
  fireEvent.click(screen.getByRole('button', { name: 'İptal' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Vazgeç' }));
  await waitFor(() =>
    expect(screen.queryByText(/numaralı imalata çıkış talebini iptal etmek/)).toBeNull(),
  );
  expect(calls().some((c) => c.method === 'POST')).toBe(false);
});

it('Detay shows the lines with the warehouse ledger', async () => {
  renderPage();
  await screen.findByText('MPR-2026-0055');
  fireEvent.click(screen.getAllByRole('button', { name: 'Detay' })[0]!);

  const dialog = await screen.findByRole('dialog', {
    name: 'İmalata Çıkış Talebi — MPR-2026-0055',
  });
  expect(within(dialog).getByText('Kalemler (1)')).toBeInTheDocument();
  expect(within(dialog).getByText('STK-001')).toBeInTheDocument();
  expect(within(dialog).getByText('600 kg')).toBeInTheDocument();
  // Partial delivery: 900 of the 1200 planned arrived.
  expect(within(dialog).getByText('Kısmi 900 / 1.200 kg')).toBeInTheDocument();
  expect(within(dialog).getByText('300')).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: "Excel'e Aktar" })).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Talebi İptal Et' })).toBeInTheDocument();
});

const postBody = (suffix: string) => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => init?.method === 'POST' && new URL(String(url)).pathname.endsWith(suffix),
  );
  const body = call?.[1]?.body;
  return typeof body === 'string' ? (JSON.parse(body) as unknown) : body;
};

async function openHandOut() {
  warehouseGrant = true;
  renderPage();
  await screen.findByText('MPR-2026-0055');
  fireEvent.click(screen.getAllByRole('button', { name: 'Detay' })[0]!);
  const detail = await screen.findByRole('dialog', {
    name: 'İmalata Çıkış Talebi — MPR-2026-0055',
  });
  fireEvent.click(within(detail).getByRole('button', { name: /Teslim Et$/ }));
  return screen.findByRole('dialog', { name: /İmalata Teslim Et — MPR-2026-0055/ });
}

it('Teslim Et is for the warehouse only', async () => {
  renderPage();
  await screen.findByText('MPR-2026-0055');
  fireEvent.click(screen.getAllByRole('button', { name: 'Detay' })[0]!);
  const dialog = await screen.findByRole('dialog', {
    name: 'İmalata Çıkış Talebi — MPR-2026-0055',
  });
  expect(within(dialog).queryByRole('button', { name: 'Teslim Et' })).not.toBeInTheDocument();
});

it('the warehouse hands out everything left: no lines go to the backend', async () => {
  const dialog = await openHandOut();
  // Each line starts at what is left, with the İş Emri stock beside it.
  expect(within(dialog).getByRole('textbox', { name: 'Verilecek: STK-001' })).toHaveValue('600');
  expect(await within(dialog).findByText(/İş Emri stoğunda 750 kg/)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Teslim Et' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('MPR-2026-0055 teslim edildi'));
  expect(calls().find((c) => c.method === 'POST')!.url.pathname).toBe(
    '/warehouse/pull-requests/55/mark_transferred/',
  );
  expect(postBody('/mark_transferred/')).toBeUndefined();
});

it('the warehouse hands out part of a line: the rest stays on the request', async () => {
  const base = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) => {
    if (init?.method === 'POST' && new URL(String(url)).pathname.endsWith('/mark_transferred/'))
      return json({ ...DETAIL, status: 'partial', status_label: 'Kısmi Verildi' });
    return base(url, init);
  });
  const dialog = await openHandOut();
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Verilecek: STK-001' }), {
    target: { value: '200' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Teslim Et' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith(
      'MPR-2026-0055: bir kısmı teslim edildi, kalanı talepte bekliyor',
    ),
  );
  expect(postBody('/mark_transferred/')).toEqual({ lines: [{ item: 1, quantity: '200' }] });
});

it('more than is left or nothing at all is caught before sending', async () => {
  const dialog = await openHandOut();
  const input = within(dialog).getByRole('textbox', { name: 'Verilecek: STK-001' });
  fireEvent.change(input, { target: { value: '601' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Teslim Et' }));
  expect(
    await within(dialog).findByText(/STK-001: 0 ile 600 kg arası girilmeli/),
  ).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Sıfırla' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Teslim Et' }));
  expect(await within(dialog).findByText('Verilecek bir miktar girin.')).toBeInTheDocument();
  expect(calls().some((c) => c.method === 'POST')).toBe(false);
});

const PARTIAL = {
  ...DETAIL,
  status: 'partial',
  status_label: 'Kısmi Verildi',
  confirmed_by: 3,
  confirmed_by_name: 'Depo Ali',
  confirmed_at: '2026-10-21T09:00:00Z',
  items: [
    {
      ...DETAIL.items[0],
      issued_quantity: '200.000',
      given_quantity: '200.000',
      open_quantity: '400.000',
    },
    {
      id: 2,
      item: 77,
      item_code: 'BORU-114',
      item_name: '114,3*15 BORU',
      job_no: '254-01',
      quantity: '48.000',
      issued_quantity: '24.000',
      given_quantity: '24.000',
      open_quantity: '24.000',
      item_unit: 'metre',
      pieces: [
        { id: 31, piece: 41, quantity: 3, issued: 1, length_mm: '12000.0', heat_number: '' },
        { id: 32, piece: 42, quantity: 2, issued: 2, length_mm: '6000.0', heat_number: '' },
      ],
    },
  ],
  handouts: [
    {
      id: 9,
      given_by: 3,
      given_by_name: 'Depo Ali',
      given_at: '2026-10-21T09:00:00Z',
      lines: [
        { id: 1, item: 1, item_code: 'STK-001', item_unit: 'kg', quantity: '200.000', bars: [] },
        {
          id: 2,
          item: 2,
          item_code: 'BORU-114',
          item_unit: 'metre',
          quantity: '24.000',
          bars: [
            { piece: 41, length_mm: '12000.0', quantity: 1 },
            { piece: 42, length_mm: '6000.0', quantity: 2 },
          ],
        },
      ],
    },
  ],
};

function withPartial() {
  const base = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) => {
    const path = new URL(String(url)).pathname;
    if ((init?.method ?? 'GET') === 'GET' && path === '/warehouse/pull-requests/55/')
      return json(PARTIAL);
    if (init?.method === 'POST' && path.endsWith('/close-remainder/'))
      return json({ ...PARTIAL, status: 'transferred' });
    return base(url, init);
  });
}

it('a partly given request shows given and left per line and each hand-out', async () => {
  withPartial();
  renderPage();
  await screen.findByText('MPR-2026-0055');
  fireEvent.click(screen.getAllByRole('button', { name: 'Detay' })[0]!);
  const dialog = await screen.findByRole('dialog', {
    name: 'İmalata Çıkış Talebi — MPR-2026-0055',
  });
  expect(within(dialog).getAllByText('Kısmi Verildi').length).toBeGreaterThan(0);
  expect(
    within(dialog)
      .getAllByTestId('given-cell')
      .map((c) => c.textContent),
  ).toEqual(['200 kg', '24 metre']);
  expect(
    within(dialog)
      .getAllByTestId('left-cell')
      .map((c) => c.textContent),
  ).toEqual(['400 kg', '24 metre']);
  expect(within(dialog).getAllByTestId('pulled-bars')[0]).toHaveTextContent(
    '12 m × 3 boy (1 verildi) · 6 m × 2 boy (2 verildi)',
  );
  expect(within(dialog).getByTestId('handouts')).toHaveTextContent(
    'STK-001: 200 kg · BORU-114: 24 metre (12 m × 1, 6 m × 2 boy)',
  );
  // Once something is given it is not cancelled: the requester closes the rest instead.
  expect(within(dialog).queryByRole('button', { name: 'Talebi İptal Et' })).not.toBeInTheDocument();
  expect(
    within(dialog).queryByRole('button', { name: 'Kalanı Teslim Et' }),
  ).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kalanı Kapat' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, Kalanı Kapat' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('MPR-2026-0055: kalan kapatıldı'),
  );
  expect(calls().find((c) => c.method === 'POST')!.url.pathname).toBe(
    '/warehouse/pull-requests/55/close-remainder/',
  );
});

it('the rest of a partly given request: bars by count per lot', async () => {
  withPartial();
  const dialog = await openHandOut();
  // Only what is left: the 6 m lot is all given.
  const longBars = within(dialog).getByRole('textbox', { name: 'Boy: BORU-114 12 m' });
  expect(longBars).toHaveValue('2');
  expect(
    within(dialog).queryByRole('textbox', { name: 'Boy: BORU-114 6 m' }),
  ).not.toBeInTheDocument();
  fireEvent.change(longBars, { target: { value: '1' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Teslim Et' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalled());
  expect(postBody('/mark_transferred/')).toEqual({
    lines: [
      { item: 1, quantity: '400' },
      { item: 2, pieces: [{ hold: 31, quantity: 1 }] },
    ],
  });
});

it('the detail lists the bars a bar line took from İş Emri', async () => {
  const base = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) => {
    if (new URL(String(url)).pathname === '/warehouse/pull-requests/55/') {
      return json({
        ...DETAIL,
        items: [
          {
            ...DETAIL.items[0],
            pieces: [
              { piece: 41, quantity: 2, length_mm: '6000.0', heat_number: 'H-7' },
              { piece: 42, quantity: 1, length_mm: '4000.0', heat_number: '' },
            ],
            returned_quantity: '4.000',
            item_unit: 'metre',
          },
        ],
      });
    }
    return base(url, init);
  });
  renderPage();
  await screen.findByText('MPR-2026-0055');
  fireEvent.click(screen.getAllByRole('button', { name: 'Detay' })[0]!);
  const dialog = await screen.findByRole('dialog', {
    name: 'İmalata Çıkış Talebi — MPR-2026-0055',
  });
  expect(within(dialog).getByTestId('pulled-bars')).toHaveTextContent(
    '6 m × 2 boy (döküm H-7) · 4 m × 1 boy',
  );
  // What came back on an İmalattan İade.
  expect(within(dialog).getByTestId('returned-note')).toHaveTextContent('İmalattan iade: 4 metre');
});
