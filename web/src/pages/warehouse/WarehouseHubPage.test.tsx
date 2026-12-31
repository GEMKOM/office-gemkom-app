import { authedFetch } from '@/auth/authService';
import { screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { WarehouseHubPage } from './WarehouseHubPage';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
const granted = vi.hoisted(() => ({ routes: null as Set<string> | null }));
vi.mock('@/auth/accessControl', () => ({
  hasRouteAccess: (route: string) =>
    granted.routes === null || granted.routes.has(route.replace(/[?#].*$/, '').replace(/\/$/, '')),
}));

const fetchMock = vi.mocked(authedFetch);
const page = (count: number) => ({ count, next: null, previous: null, results: [] });
const json = (body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
const calls = () => fetchMock.mock.calls.map(([u]) => new URL(String(u)));
const card = (title: string) =>
  screen.getByRole('heading', { level: 3, name: title }).closest('article')!;

beforeEach(() => {
  granted.routes = null;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url) => {
    const { pathname } = new URL(String(url));
    if (pathname === '/procurement/items/') return json(page(1240));
    if (pathname === '/equipment/items/') return json(page(87));
    if (pathname === '/warehouse/stock-counts/') return json(page(2));
    return json(page(0));
  });
});

it('groups Depo into Stoklar, Giriş / Çıkış, Sayım and Raporlar', async () => {
  renderWithProviders(<WarehouseHubPage />, { route: '/warehouse/' });

  const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
  expect(headings).toEqual(['Stoklar', 'Giriş / Çıkış', 'Sayım', 'Raporlar']);

  const links = (title: string) =>
    within(card(title))
      .getAllByRole('link')
      .map((a) => a.textContent?.trim());
  expect(links('Stoklar')).toEqual(
    expect.arrayContaining([
      'Stok Kartları',
      'Hammadde',
      'İş Emri',
      'Sac',
      'Boy',
      'İş Emri Parçaları',
      'Ekipman',
      'Mikro Karşılaştırması',
    ]),
  );
  // One row for every card; the four inventories are listed under it, each still a link.
  const stockCards = within(card('Stoklar')).getByRole('link', { name: 'Stok Kartları' });
  expect(stockCards).toHaveAttribute('href', '/warehouse/stock');
  const under = within(stockCards.closest('li')!).getAllByRole('link');
  expect(under.map((a) => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([
    ['Stok Kartları', '/warehouse/stock'],
    ['Hammadde', '/warehouse/raw-materials'],
    ['İş Emri', '/warehouse/job-stock'],
    ['Sac', '/warehouse/plate-stock'],
    ['Boy', '/warehouse/bar-stock'],
  ]);
  expect(links('Stoklar')).not.toContain('Tüm Stok Kartları');
  expect(links('Giriş / Çıkış')).toEqual(
    expect.arrayContaining([
      'Mal Kabul',
      'İmalata Çıkış Talepleri',
      'Sarf Çıkışı',
      'İmalattan İade',
      'Depo Transferi',
    ]),
  );
  expect(links('Sayım')).toEqual(['Stok Sayımı', 'Sayım Onayları']);

  await waitFor(() => expect(card('Stoklar')).toHaveTextContent('1.240 stok kartı'));
  await waitFor(() => expect(card('Sayım')).toHaveTextContent('2 açık sayım'));
  const items = calls().find((url) => url.pathname === '/procurement/items/')!;
  expect(items.searchParams.get('item_type')).toBe('stock');
});

it('shows a planner only the stock pages they can open', async () => {
  // A planner who had Planlama › Stok › Stok Kartları.
  granted.routes = new Set(['/warehouse/stock']);
  renderWithProviders(<WarehouseHubPage />, { route: '/warehouse/' });

  const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
  expect(headings).toEqual(['Stoklar']);
  expect(
    within(card('Stoklar'))
      .getAllByRole('link')
      .map((a) => a.textContent?.trim()),
  ).toEqual(['Stok Kartları']);
  await waitFor(() => expect(card('Stoklar')).toHaveTextContent('1.240 stok kartı'));
  expect(calls().some((url) => url.pathname === '/warehouse/stock-counts/')).toBe(false);
});

it('keeps Stok Kartları as a heading for someone who opens only an inventory under it', () => {
  // A CNC planner: Sac Stoğu, not the cards page.
  granted.routes = new Set(['/warehouse/plate-stock']);
  renderWithProviders(<WarehouseHubPage />, { route: '/warehouse/' });

  const stoklar = within(card('Stoklar'));
  expect(stoklar.getAllByRole('link').map((a) => a.textContent?.trim())).toEqual(['Sac']);
  expect(stoklar.getByText('Stok Kartları').closest('a')).toBeNull();
});
