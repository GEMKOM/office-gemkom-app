import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { WarehouseLocationsPage } from './LocationsPage';

let perms: string[] = ['access_planning'];
vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  isAdmin: () => false,
  isSuperuser: () => false,
  hasPerm: (code: string) => perms.includes(code),
  getGrantedPageRoutes: () => new Set(),
  getPermissions: () => ({}),
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

const SHELF = {
  id: 1,
  code: 'R-01',
  name: 'Raf 1',
  description: '',
  inventories: ['hammadde'],
  inventory_labels: ['Hammadde'],
  is_active: true,
  piece_count: 0,
  balance_count: 12,
  created_by_username: 'planlama',
  created_at: '',
  updated_at: '',
};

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

beforeEach(() => {
  perms = ['access_planning'];
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const u = new URL(String(url), 'https://api.test');
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    if (method === 'GET' && u.pathname === '/warehouse/locations/') {
      return json({ count: 1, results: [SHELF] });
    }
    if (method === 'POST' && u.pathname === '/warehouse/locations/') {
      return json({ ...SHELF, id: 2, ...body, code: String(body.code).toUpperCase() }, 201);
    }
    if (method === 'PATCH' && u.pathname === '/warehouse/locations/1/') {
      return json({ ...SHELF, ...body });
    }
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'warning');
  vi.spyOn(notify, 'error');
});

afterEach(() => vi.restoreAllMocks());

function renderPage(route = '/warehouse/locations') {
  return renderWithProviders(
    <ModalsProvider>
      <WarehouseLocationsPage />
    </ModalsProvider>,
    { route },
  );
}

it('lists the active locations with their inventories and what sits on them', async () => {
  renderPage();
  expect(await screen.findByText('R-01')).toBeInTheDocument();
  expect(screen.getByText('Raf 1')).toBeInTheDocument();
  expect(screen.getByText('12 kart')).toBeInTheDocument();
  const list = calls().find((c) => c.url.pathname === '/warehouse/locations/')!;
  expect(list.url.searchParams.get('is_active')).toBe('true');
});

it('planning adds a location for two inventories', async () => {
  renderPage();
  await screen.findByText('R-01');
  fireEvent.click(screen.getByRole('button', { name: 'Konum Ekle' }));
  const dialog = await screen.findByRole('dialog', { name: 'Konum Ekle' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  expect(notify.warning).toHaveBeenCalledWith('Konum kodu girin');
  fireEvent.change(within(dialog).getByLabelText(/^Kod/), { target: { value: 'sac-a' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  expect(notify.warning).toHaveBeenCalledWith('En az bir stok seçin');
  fireEvent.click(within(dialog).getByLabelText('Sac Stoğu'));
  fireEvent.click(within(dialog).getByLabelText('Boy Stoğu'));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('SAC-A kaydedildi'));
  const post = calls().find((c) => c.method === 'POST')!;
  expect(post.body).toEqual({
    code: 'sac-a',
    name: '',
    description: '',
    inventories: ['plate', 'boy'],
    is_active: true,
  });
});

it('a location in use is deactivated from its row, not deleted', async () => {
  perms = ['access_warehouse'];
  renderPage();
  await screen.findByText('R-01');
  expect(screen.queryByRole('button', { name: 'Sil' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Pasife Al' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('R-01 pasif'));
  const patch = calls().find((c) => c.method === 'PATCH')!;
  expect(patch.body).toEqual({ is_active: false });
});

it('is read-only for everyone else', async () => {
  perms = [];
  renderPage();
  await screen.findByText('R-01');
  expect(screen.queryByRole('button', { name: 'Konum Ekle' })).toBeNull();
});
