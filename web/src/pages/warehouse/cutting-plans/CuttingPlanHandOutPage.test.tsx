import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { CuttingPlanHandOutPage } from './CuttingPlanHandOutPage';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

const item = (missing: number) => ({
  item_id: 5,
  item_code: 'BR-40',
  item_name: 'Boru 40x40',
  length_mm: 6000,
  length_label: '6 m',
  needed: 2,
  ready: 2 - missing,
  missing,
  // One bar from a stock lot, one bought for the plan (missing: not received yet).
  from_stock: 1,
  from_stock_ready: 1,
  to_buy: 1,
  to_buy_received: 1 - missing,
  lots: [
    {
      piece_id: 31,
      length_mm: 6000,
      warehouse: 'Hammadde',
      location: 'R-03',
      heat_number: 'D-77',
      source: 'stock',
      count: 1,
    },
    ...(missing
      ? []
      : [
          {
            piece_id: 32,
            length_mm: 6000,
            warehouse: 'Hammadde',
            location: null,
            heat_number: null,
            source: 'bought',
            count: 1,
          },
        ]),
  ],
  purchase: [
    missing
      ? { status: 'ordered', label: 'Sipariş Verildi', bars: 1 }
      : { status: 'received', label: 'Teslim Alındı', bars: 1 },
  ],
});
const plan = (key: string, missing: number) => ({
  key,
  title: `Plan ${key}`,
  planning_request_number: `GR-00${key.slice(-2)}`,
  confirmed_at: '2026-12-10T08:00:00Z',
  handed_out_at: null,
  handed_out_by: null,
  jobs: ['293-17', '293-18'],
  readiness: { ready: missing === 0, bars: 2, items: [item(missing)] },
});

const remnant = (id: number, session: string, extra = {}) => ({
  id,
  session,
  session_title: `Plan ${session}`,
  bar_index: id,
  item_id: 5,
  item_code: 'BR-40',
  item_name: 'Boru 40x40',
  unit: 'metre',
  stock_length_mm: 6000,
  cut_mm: 5000,
  expected_mm: 994,
  received_mm: null,
  loss_mm: 6,
  status: 'awaited',
  note: '',
  decided_by: null,
  decided_at: null,
  handed_out_at: '2026-12-11T09:00:00Z',
  heat_number: 'D-77',
  certificate_no: null,
  source: { id: 30 + id, length_mm: 6000, warehouse: 'Hammadde', location: 'R-03' },
  remnant_piece: null,
  jobs: ['293-17'],
  ...extra,
});

const posts = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([u, init]) => ({
      path: new URL(String(u)).pathname,
      body: JSON.parse(String(init?.body ?? '{}')) as unknown,
    }));

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const u = new URL(String(url));
    const method = init?.method ?? 'GET';
    if (method === 'GET' && u.pathname === '/linear_cutting/plans/hand-out/') {
      return u.searchParams.get('done')
        ? json({
            results: [
              {
                ...plan('LC-0007', 0),
                handed_out_at: '2026-12-09T12:00:00Z',
                handed_out_by: 'Depo Ali',
              },
            ],
          })
        : json({ results: [plan('LC-0010', 0), plan('LC-0011', 1)] });
    }
    if (method === 'POST' && u.pathname === '/linear_cutting/sessions/LC-0010/hand-out/') {
      return json({ ...plan('LC-0010', 0), handed_out_at: '2026-12-10T09:00:00Z' });
    }
    if (method === 'GET' && u.pathname === '/linear_cutting/remnants/') {
      return u.searchParams.get('status') === 'done'
        ? json({
            results: [
              remnant(9, 'LC-0005', {
                status: 'not_coming',
                note: 'Hurdaya gitti',
                decided_by: 'Depo Ali',
                decided_at: '2026-12-12T10:00:00Z',
              }),
            ],
            awaited_count: 3,
          })
        : json({
            results: [remnant(1, 'LC-0007'), remnant(2, 'LC-0007'), remnant(3, 'LC-0008')],
            awaited_count: 3,
          });
    }
    if (method === 'GET' && u.pathname === '/warehouse/locations/') {
      return json({
        results: [
          { id: 4, code: 'R-01', name: 'Boy rafı', inventories: ['boy'], is_active: true },
          { id: 5, code: 'S-01', name: 'Sac', inventories: ['plate'], is_active: true },
        ],
      });
    }
    if (method === 'POST' && u.pathname.startsWith('/linear_cutting/remnants/')) {
      return json(remnant(1, 'LC-0007', { status: 'received' }));
    }
    if (
      method === 'POST' &&
      u.pathname === '/linear_cutting/sessions/LC-0007/remnants/receive-all/'
    ) {
      return json({ received: 2, remnants: [] });
    }
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
});

afterEach(() => vi.restoreAllMocks());

function renderPage() {
  return renderWithProviders(
    <ModalsProvider>
      <CuttingPlanHandOutPage />
    </ModalsProvider>,
    { route: '/warehouse/cutting-plans' },
  );
}

it('lists confirmed plans; only a plan whose bars are all here can be handed out', async () => {
  renderPage();
  const ready = (await screen.findByText('LC-0010 · Plan LC-0010')).closest('section, div[class]')!;
  expect(screen.getByText('LC-0011 · Plan LC-0011')).toBeInTheDocument();
  const buttons = screen.getAllByRole('button', { name: 'İmalata Ver' });
  expect(buttons[0]).toBeEnabled();
  expect(buttons[1]).toBeDisabled();
  expect(ready).toBeTruthy();
  // Stock vs bought bars, said plainly; the waiting plan says what it waits for.
  expect(screen.getAllByText('Hazır: tüm boylar depoda')).toHaveLength(1);
  expect(screen.getByText('Satın alınan 1 boy bekleniyor')).toBeInTheDocument();
  expect(screen.getByText('0 geldi · 1 boy Mal Kabul bekleniyor')).toBeInTheDocument();
  expect(screen.getByText('Sipariş Verildi')).toBeInTheDocument();
  expect(screen.getAllByText('Depoda, bu plana ayrıldı')).toHaveLength(2);
  expect(screen.getAllByText(/Hammadde · R-03 · döküm D-77/)).toHaveLength(2);
  expect(screen.getByRole('link', { name: 'Planlama Talebi GR-0011' })).toHaveAttribute(
    'href',
    '/planning/department-requests?tab=planning&pr_request_number=GR-0011&talep=GR-0011',
  );

  fireEvent.click(buttons[0]!);
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, İmalata Ver' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('LC-0010 imalata verildi.'));
  const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
  expect(posts.map(([u]) => new URL(String(u)).pathname)).toEqual([
    '/linear_cutting/sessions/LC-0010/hand-out/',
  ]);
});

it('shows the plans already handed out', async () => {
  renderPage();
  await screen.findByText('LC-0010 · Plan LC-0010');
  fireEvent.click(screen.getByText('İmalata Verilen'));
  const row = (await screen.findByText('LC-0007')).closest('tr')!;
  expect(within(row).getByText('Depo Ali')).toBeInTheDocument();
  expect(within(row).getByText('293-17, 293-18')).toBeInTheDocument();
});

it('puts the awaited remnants in their own tab with a bubble, one panel per plan', async () => {
  renderPage();
  await screen.findByText('LC-0010 · Plan LC-0010');
  expect(await screen.findByText('3')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Kesim Artıkları'));
  expect(await screen.findByText('LC-0007 · Plan LC-0007')).toBeInTheDocument();
  expect(screen.getByText('LC-0008 · Plan LC-0008')).toBeInTheDocument();
  expect(screen.getAllByText('994 mm')).toHaveLength(3);
  expect(screen.getAllByText('D-77')).toHaveLength(3);
  expect(screen.getAllByText('6.000 mm · Hammadde · R-03')).toHaveLength(3);
});

it('receives a remnant at its measured length on a shelf', async () => {
  renderPage();
  fireEvent.click(await screen.findByText('Kesim Artıkları'));
  await screen.findByText('LC-0007 · Plan LC-0007');
  fireEvent.click(screen.getAllByRole('button', { name: 'Teslim Al' })[0]!);
  const dialog = await screen.findByRole('dialog');
  const length = within(dialog).getByLabelText('Ölçülen boy (mm)');
  expect(length).toHaveValue('994');
  fireEvent.change(length, { target: { value: '950' } });
  expect(await within(dialog).findByText(/Beklenenden 44 mm kısa/)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByLabelText('Konum (raf)'));
  fireEvent.click(await screen.findByRole('option', { name: 'R-01 · Boy rafı', hidden: true }));
  // Only bar (Boy Stoğu) locations are offered.
  expect(screen.queryByRole('option', { name: /S-01/, hidden: true })).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Teslim Al' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith("LC-0007 boy 1 artığı Hammadde'ye alındı."),
  );
  expect(posts()).toEqual([
    { path: '/linear_cutting/remnants/1/receive/', body: { length_mm: 950, location: 4 } },
  ]);
});

it('marks a remnant as not coming only with a reason', async () => {
  renderPage();
  fireEvent.click(await screen.findByText('Kesim Artıkları'));
  await screen.findByText('LC-0007 · Plan LC-0007');
  fireEvent.click(screen.getAllByRole('button', { name: 'Gelmeyecek' })[1]!);
  const dialog = await screen.findByRole('dialog');
  const save = within(dialog).getByRole('button', { name: 'Kaydet' });
  expect(save).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText(/Neden/), { target: { value: 'Hurdaya gitti' } });
  fireEvent.click(save);
  await waitFor(() => expect(posts()).toHaveLength(1));
  expect(posts()[0]).toEqual({
    path: '/linear_cutting/remnants/2/not-coming/',
    body: { reason: 'Hurdaya gitti' },
  });
});

it("receives all of a plan's remnants at once", async () => {
  renderPage();
  fireEvent.click(await screen.findByText('Kesim Artıkları'));
  await screen.findByText('LC-0007 · Plan LC-0007');
  fireEvent.click(screen.getAllByRole('button', { name: 'Tümünü Teslim Al' })[0]!);
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText(/2 artık plana göre beklenen boylarıyla/)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Tümünü Teslim Al' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith("LC-0007: 2 artık Hammadde'ye alındı."),
  );
  expect(posts()).toEqual([
    { path: '/linear_cutting/sessions/LC-0007/remnants/receive-all/', body: { location: null } },
  ]);
});

it('shows the remnants already settled', async () => {
  renderPage();
  fireEvent.click(await screen.findByText('Kesim Artıkları'));
  await screen.findByText('LC-0007 · Plan LC-0007');
  fireEvent.click(screen.getByText('Sonuçlanan'));
  const row = (await screen.findByText('Gelmeyecek / hurda')).closest('tr')!;
  expect(within(row).getByText('Hurdaya gitti')).toBeInTheDocument();
  expect(within(row).getByText('Depo Ali')).toBeInTheDocument();
});
