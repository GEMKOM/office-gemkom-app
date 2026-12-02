import { ModalsProvider } from '@mantine/modals';
import { authedFetch } from '@/auth/authService';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { WarehouseFasonPage } from './FasonPage';

vi.setConfig({ testTimeout: 20_000 });

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  hasPerm: () => true,
  isAdmin: () => false,
}));
vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 7, username: 'depo' }, isAdmin: false }),
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const JOB_REF = { id: 5, number: 'DR-2026-0042', title: '304-02 BÜKÜM TALEBİ' };

const LINE = {
  id: 11,
  job: JOB_REF,
  planning_request: 'GS-10367',
  item_code: 'F001',
  item_name: 'BÜKÜM İŞLEMİ',
  description: 'P-26 × 2',
  job_no: '304-02',
  unit: 'adet',
  quantity: '2',
  back: '2',
  given: '0',
  pending: '0',
  to_give: '2',
  free: '2',
  pending_requests: [],
  returned_at: '2026-11-28T09:00:00Z',
  suppliers: ['Sezgin Metal'],
};

const PENDING_LINE = {
  ...LINE,
  id: 12,
  item_name: 'GALVANİZ KAPLAMA',
  description: 'Kapak',
  pending: '3',
  to_give: '3',
  back: '3',
  quantity: '3',
  free: '0',
  pending_requests: [
    {
      id: 55,
      number: 'MPR-2026-0055',
      destination: 'Kaynak Ekibi A',
      quantity: '3',
      requested_by: 'Ali Usta',
      requested_at: '2026-11-29T08:00:00Z',
    },
  ],
};

const GIVEN = {
  id: 90,
  pull_request: {
    id: 60,
    number: 'MPR-2026-0060',
    destination_type: 'team',
    destination: 'Kaynak Ekibi A',
    note: '',
  },
  confirmed_at: '2026-11-30T10:00:00Z',
  confirmed_by: 'Depo Veli',
  requested_at: '2026-11-30T10:00:00Z',
  requested_by: 'Depo Veli',
  planning_item: 11,
  job: JOB_REF,
  planning_request: 'GS-10367',
  item_code: 'F001',
  item_name: 'BÜKÜM İŞLEMİ',
  description: 'P-26 × 2',
  job_no: '304-02',
  unit: 'adet',
  quantity: '2',
  returned: '0',
};

const renderPage = (options: { route: string }) =>
  renderWithProviders(
    <ModalsProvider>
      <WarehouseFasonPage />
    </ModalsProvider>,
    options,
  );

const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    url: new URL(String(url)),
    method: init?.method ?? 'GET',
    body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
  }));

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
});

let canHandOut = true;

beforeEach(() => {
  canHandOut = true;
  fetchMock.mockReset();
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
  vi.spyOn(notify, 'warning');
  fetchMock.mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (init?.method === 'POST' && path === '/fason/workshop/hand-out/')
      return json({ id: 61, number: 'MPR-2026-0061', status: 'transferred' }, 201);
    if (init?.method === 'POST' && path === '/warehouse/pull-requests/55/mark_transferred/')
      return json({ id: 55, number: 'MPR-2026-0055', status: 'transferred' });
    if (path === '/fason/workshop/to-give/')
      return json({ count: 2, results: [LINE, PENDING_LINE], can_hand_out: canHandOut });
    if (path === '/fason/workshop/given/') return json({ count: 1, results: [GIVEN] });
    if (path === '/teams/' || path.startsWith('/welding'))
      return json({ count: 1, results: [{ id: 3, name: 'Kaynak Ekibi A' }] });
    if (path.startsWith('/subcontracting'))
      return json({ count: 1, results: [{ id: 4, name: 'Taşeron B', is_active: true }] });
    if (path === '/fason/jobs/') return json({ count: 0, results: [] });
    return json({ count: 0, results: [] });
  });
});

it('Atölyeye Verilecek lists the work back from the supplier and hands rows to the workshop', async () => {
  renderPage({ route: '/warehouse/fason?tab=to_workshop' });
  expect(await screen.findByText('P-26 × 2')).toBeInTheDocument();
  // The lines, not the jobs list.
  expect(calls().some((c) => c.url.pathname === '/fason/jobs/')).toBe(false);
  expect(
    calls()
      .find((c) => c.url.pathname === '/fason/workshop/to-give/')!
      .url.searchParams.get('page_size'),
  ).toBe('20');
  // The pending request shows on its row.
  expect(screen.getByText('MPR-2026-0055')).toBeInTheDocument();

  fireEvent.click(screen.getAllByRole('button', { name: 'Atölyeye Ver' })[0]!);
  const dialog = await screen.findByRole('dialog', { name: 'Atölyeye Ver' });
  expect(within(dialog).getByLabelText('Miktar: BÜKÜM İŞLEMİ P-26 × 2')).toHaveValue('2');
  // A team must be picked first.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Teslim Et' }));
  await waitFor(() => expect(notify.warning).toHaveBeenCalledWith('Bir ekip seçin'));

  fireEvent.click(within(dialog).getByRole('radio', { name: 'Taşeron' }));
  fireEvent.click(await within(dialog).findByPlaceholderText('Taşeron seçin...'));
  fireEvent.click(await screen.findByRole('option', { name: 'Taşeron B', hidden: true }));
  fireEvent.change(within(dialog).getByLabelText('Miktar: BÜKÜM İŞLEMİ P-26 × 2'), {
    target: { value: '1' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Teslim Et' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('Atölyeye verildi: MPR-2026-0061'),
  );
  const post = calls().find((c) => c.method === 'POST')!;
  expect(post.url.pathname).toBe('/fason/workshop/hand-out/');
  expect(post.body).toEqual({
    subcontractor: 4,
    note: '',
    lines: [{ planning_item: 11, quantity: 1 }],
  });
});

it('several rows go out together; a pending request is handed out on its row', async () => {
  renderPage({ route: '/warehouse/fason?tab=to_workshop' });
  await screen.findByText('P-26 × 2');
  const handAll = screen.getByRole('button', { name: /Seçilenleri Atölyeye Ver/ });
  expect(handAll).toBeDisabled();
  // Only the row with something free can be picked.
  const boxes = screen.getAllByRole('checkbox');
  const rowBoxes = boxes.filter((b) => !b.hasAttribute('disabled'));
  fireEvent.click(rowBoxes[rowBoxes.length - 1]!);
  await waitFor(() => expect(handAll).toBeEnabled());
  expect(handAll).toHaveTextContent('(1)');

  fireEvent.click(screen.getByRole('button', { name: 'MPR-2026-0055 Teslim Et' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, Teslim Edildi' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('MPR-2026-0055 teslim edildi'));
  expect(calls().find((c) => c.method === 'POST')!.url.pathname).toBe(
    '/warehouse/pull-requests/55/mark_transferred/',
  );
});

it('without the warehouse grant the rows are read-only', async () => {
  canHandOut = false;
  renderPage({ route: '/warehouse/fason?tab=to_workshop' });
  await screen.findByText('P-26 × 2');
  expect(
    screen.queryByRole('button', { name: /Seçilenleri Atölyeye Ver/ }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Atölyeye Ver' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'MPR-2026-0055 Teslim Et' })).not.toBeInTheDocument();
});

it('Atölyeye Verilen shows who handed what to whom, with dates in the URL', async () => {
  renderPage({
    route: '/warehouse/fason?tab=workshop_given&date_from=2026-11-01&page_size=50',
  });
  expect(await screen.findByText('MPR-2026-0060')).toBeInTheDocument();
  expect(screen.getAllByText('Depo Veli').length).toBeGreaterThan(0);
  expect(screen.getByText('Kaynak Ekibi A')).toBeInTheDocument();
  const get = calls().find((c) => c.url.pathname === '/fason/workshop/given/')!;
  expect(get.url.searchParams.get('date_from')).toBe('2026-11-01');
  expect(get.url.searchParams.get('page_size')).toBe('50');
  // A row opens its job.
  fireEvent.click(screen.getByText('MPR-2026-0060'));
  await waitFor(() => expect(calls().some((c) => c.url.pathname === '/fason/jobs/5/')).toBe(true));
});
