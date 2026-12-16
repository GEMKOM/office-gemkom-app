import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { MaintenanceStockPage } from './MaintenanceStockPage';

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  isAdmin: () => false,
  isSuperuser: () => false,
  hasPerm: () => true,
  getGrantedPageRoutes: () => new Set(),
  getPermissions: () => ({}),
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

const ITEM = {
  id: 1,
  name: 'M10x40 cıvata',
  group: 'Cıvata',
  unit: 'adet',
  place: 'Dolap 1',
  min_quantity: '20.000',
  quantity: '12.000',
  is_low: true,
  stock_item: null,
  stock_item_code: null,
  stock_item_name: null,
  note: '',
  is_active: true,
  last_counted_at: null,
  created_by_username: 'bakim',
  created_at: '',
  updated_at: '',
};
const CABLE = {
  ...ITEM,
  id: 2,
  name: '3x2,5 NYAF kablo',
  group: 'Kablo',
  unit: 'm',
  place: 'Dolap 2',
  min_quantity: null,
  quantity: '40.000',
  is_low: false,
};

const MOVE = {
  id: 7,
  slip: 3,
  item: 1,
  item_name: 'M10x40 cıvata',
  item_unit: 'adet',
  item_group: 'Cıvata',
  quantity: '8.000',
  change: '-8.000',
  balance_after: '12.000',
  kind: 'out',
  kind_label: 'Verildi',
  status: 'posted',
  status_label: 'Kaydedildi',
  destination_type: 'subcontractor',
  destination_type_label: 'Taşeron',
  destination_name: 'Taşeron A',
  subcontractor: 5,
  team: null,
  machine: null,
  machine_name: null,
  job_no: '254-01',
  supplier: '',
  note: '',
  created_by_username: 'bakim',
  created_by_name: 'Bakım Ustası',
  created_at: '2026-12-15T09:00:00Z',
  cancelled_by_username: null,
  cancelled_at: null,
};

const STOCK_CARDS = [
  {
    id: 501,
    code: '0025 0000 0006 204 001',
    name: 'RULMAN 6204 ZZ C3',
    unit: 'adet',
    category_code: '0025',
    category_name: 'RULMAN',
    group: 'Rulman',
    is_active: true,
    maintenance_item: null,
  },
  {
    id: 502,
    code: '0025 0000 0006 204 002',
    name: 'RULMAN 6204 ZZE',
    unit: 'adet',
    category_code: '0025',
    category_name: 'RULMAN',
    group: 'Rulman',
    is_active: true,
    maintenance_item: { id: 1, name: 'M10x40 cıvata' },
  },
];

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

type Call = { url: URL; method: string; body: unknown };
function calls(): Call[] {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url: new URL(String(url), 'https://api.test'),
    method: init?.method ?? 'GET',
    body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
  }));
}

let negative: unknown[] = [];

beforeEach(() => {
  negative = [];
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const u = new URL(String(url), 'https://api.test');
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    if (method === 'GET' && u.pathname === '/maintenance-stock/items/') {
      return json({ count: 2, results: [CABLE, ITEM] });
    }
    if (method === 'GET' && u.pathname === '/maintenance-stock/items/groups/') {
      return json(['Cıvata', 'Kablo']);
    }
    if (method === 'GET' && u.pathname === '/maintenance-stock/destinations/') {
      return json({
        subcontractors: [{ id: 5, name: 'Taşeron A', short_name: '' }],
        teams: [{ id: 9, name: 'Kaynak 1' }],
        machines: [{ id: 4, name: 'Torna S1', code: 'T1' }],
      });
    }
    if (method === 'GET' && u.pathname === '/maintenance-stock/lines/') {
      return json({ count: 1, results: [MOVE] });
    }
    if (method === 'POST' && u.pathname === '/maintenance-stock/slips/') {
      const lines = (body.lines as { item: number; quantity: string }[]).map((l) => ({
        ...l,
        change: body.kind === 'count' ? '0' : l.quantity,
      }));
      return json({ id: 11, ...body, lines, went_negative: negative }, 201);
    }
    if (method === 'GET' && u.pathname === '/maintenance-stock/stock-cards/') {
      return json(STOCK_CARDS);
    }
    if (method === 'POST' && u.pathname === '/maintenance-stock/items/') {
      return json(
        { ...ITEM, id: 12, ...body, quantity: '0', stock_item_code: '0025 0000 0006 204 001' },
        201,
      );
    }
    if (method === 'POST' && u.pathname === '/maintenance-stock/slips/3/cancel/') {
      return json({ id: 3, lines: [MOVE], went_negative: [] });
    }
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'warning');
  vi.spyOn(notify, 'error');
});

afterEach(() => vi.restoreAllMocks());

function renderPage(route = '/manufacturing/maintenance/stock') {
  return renderWithProviders(
    <ModalsProvider>
      <MaintenanceStockPage />
    </ModalsProvider>,
    { route },
  );
}

async function pick(dialog: HTMLElement, label: string | RegExp, option: string | RegExp) {
  fireEvent.click(within(dialog).getByRole('combobox', { name: label }));
  // Mantine keeps every Select's options mounted; the open one may still count as hidden in jsdom.
  fireEvent.click(await screen.findByRole('option', { name: option, hidden: true }));
}

it('lists the items with their quantity and flags the low ones', async () => {
  renderPage();
  expect(await screen.findByText('M10x40 cıvata')).toBeInTheDocument();
  expect(screen.getByText('3x2,5 NYAF kablo')).toBeInTheDocument();
  expect(screen.getByText('12 adet')).toBeInTheDocument();
  expect(screen.getByText('Az')).toBeInTheDocument();
});

it('hands items out to a subcontractor and warns when one goes below zero', async () => {
  negative = [{ id: 1, name: 'M10x40 cıvata', quantity: '-3.000', unit: 'adet' }];
  renderPage();
  await screen.findByText('M10x40 cıvata');
  // The header's Ver comes before the rows' Ver actions.
  fireEvent.click(screen.getAllByRole('button', { name: 'Ver' })[0]!);
  const dialog = await screen.findByRole('dialog', { name: 'Malzeme Ver' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Verildi Olarak Kaydet' }));
  expect(notify.warning).toHaveBeenCalledWith('En az bir malzeme ve miktar girin');

  await pick(dialog, 'Malzeme 1', /M10x40 cıvata/);
  fireEvent.change(within(dialog).getByLabelText('Miktar 1'), { target: { value: '15' } });
  expect(await within(dialog).findByText(/eksiye düşecek/)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByText('Taşeron'));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Verildi Olarak Kaydet' }));
  expect(notify.warning).toHaveBeenCalledWith('Taşeronu seçin');
  await pick(dialog, /^Taşeron/, 'Taşeron A');
  fireEvent.change(within(dialog).getByLabelText(/İş Emri no/), { target: { value: '254-01' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Verildi Olarak Kaydet' }));

  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('Verilenler kaydedildi (1 kalem)'),
  );
  expect(notify.warning).toHaveBeenCalledWith(
    'Eksiye düştü, sayımda düzeltin: M10x40 cıvata (-3 adet)',
  );
  const post = calls().find((c) => c.method === 'POST')!;
  expect(post.body).toEqual({
    kind: 'out',
    lines: [{ item: 1, quantity: '15' }],
    note: '',
    destination_type: 'subcontractor',
    subcontractor: 5,
    job_no: '254-01',
  });
});

it('a count saves only the rows filled in', async () => {
  renderPage();
  await screen.findByText('M10x40 cıvata');
  fireEvent.click(screen.getByRole('button', { name: 'Sayım' }));
  const dialog = await screen.findByRole('dialog', { name: 'Sayım' });
  fireEvent.change(await within(dialog).findByLabelText('3x2,5 NYAF kablo sayılan'), {
    target: { value: '0' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: /Sayımı Kaydet/ }));
  await waitFor(() => expect(notify.success).toHaveBeenCalled());
  const post = calls().find((c) => c.method === 'POST')!;
  expect(post.body).toEqual({ kind: 'count', lines: [{ item: 2, quantity: '0' }], note: '' });
});

it('Hareketler lists entries and cancels one', async () => {
  renderPage('/manufacturing/maintenance/stock?tab=movements');
  expect(await screen.findByText('Taşeron A')).toBeInTheDocument();
  expect(screen.getByText('-8 adet')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Kaydı İptal Et' }));
  fireEvent.click(await screen.findByRole('button', { name: 'İptal Et' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('Kayıt iptal edildi (1 kalem geri alındı)'),
  );
  expect(calls().some((c) => c.url.pathname === '/maintenance-stock/slips/3/cancel/')).toBe(true);
});

it('Malzeme Ekle fills the item from a picked stock code and links it', async () => {
  renderPage();
  await screen.findByText('M10x40 cıvata');
  fireEvent.click(screen.getByRole('button', { name: 'Diğer' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Malzeme Ekle' }));
  const dialog = await screen.findByRole('dialog', { name: 'Malzeme Ekle' });
  const code = within(dialog).getByLabelText(/Stok kodu/);
  code.focus();
  fireEvent.change(code, { target: { value: 'rulman 6204' } });
  // A card another item already uses is refused.
  fireEvent.click(
    await screen.findByRole('option', { name: /204 002 .*zaten: M10x40 cıvata/, hidden: true }),
  );
  expect(notify.warning).toHaveBeenCalledWith(
    '0025 0000 0006 204 002 zaten "M10x40 cıvata" malzemesine bağlı',
  );
  code.focus();
  fireEvent.click(await screen.findByRole('option', { name: /204 001/, hidden: true }));
  expect(within(dialog).getByLabelText(/Malzeme adı/)).toHaveValue('RULMAN 6204 ZZ C3');
  expect(within(dialog).getByLabelText(/^Grup/)).toHaveValue('Rulman');
  fireEvent.change(within(dialog).getByLabelText(/Malzeme adı/), {
    target: { value: 'Rulman 6204' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Rulman 6204 kaydedildi'));
  const search = calls().find((c) => c.url.pathname === '/maintenance-stock/stock-cards/')!;
  expect(search.url.searchParams.get('search')).toBe('rulman 6204');
  const post = calls().find(
    (c) => c.method === 'POST' && c.url.pathname === '/maintenance-stock/items/',
  )!;
  expect(post.body).toMatchObject({
    name: 'Rulman 6204',
    stock_item: 501,
    unit: 'adet',
    group: 'Rulman',
  });
});
