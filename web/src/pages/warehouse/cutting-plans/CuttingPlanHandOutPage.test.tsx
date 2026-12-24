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
      cut_mm: 1400,
      remnants_mm: [4595],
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
  pieces: [{ label: 'H16', length_mm: 180, count: 14 }],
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
      if (u.searchParams.get('stage') === 'review') {
        return json({
          results: [
            {
              ...plan('LC-0020', 0),
              confirmed_by: 'Planlama Ayşe',
              warehouse_review: 'pending',
              warehouse_review_label: 'Depo Onayı Bekliyor',
              reviews: [],
            },
          ],
        });
      }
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
    if (method === 'POST' && u.pathname === '/linear_cutting/sessions/LC-0020/warehouse-review/') {
      return json({ ...plan('LC-0020', 0), warehouse_review: 'rejected', reviews: [] });
    }
    if (method === 'POST' && u.pathname === '/linear_cutting/sessions/LC-0010/hand-out/') {
      return json({ ...plan('LC-0010', 0), handed_out_at: '2026-12-10T09:00:00Z' });
    }
    if (method === 'POST' && u.pathname === '/linear_cutting/sessions/LC-0011/hand-out/') {
      return json(plan('LC-0011', 1));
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

/** Opens a plan's detail from its row. */
async function openPlan(key: string) {
  fireEvent.click(await screen.findByText(key));
  return screen.findByRole('dialog', { name: new RegExp(key) });
}

it('opens on the plans waiting for the warehouse; a plan is rejected only with a note', async () => {
  renderPage();
  const row = (await screen.findByText('LC-0020')).closest('tr')!;
  expect(within(row).getByText('Depo onayı bekliyor')).toBeInTheDocument();
  expect(within(row).getByText('Planlama Ayşe')).toBeInTheDocument();

  const dialog = await openPlan('LC-0020');
  // The check list to count the bars by hand, exportable.
  expect(within(dialog).getByText('Kontrol Listesi')).toBeInTheDocument();
  // No separate Boylar table (2026-12-18): one line per length, then the check list.
  expect(within(dialog).queryByText('Boylar')).not.toBeInTheDocument();
  expect(within(dialog).getAllByText('Stoktan').length).toBeGreaterThan(0);
  expect(within(dialog).getByRole('button', { name: /Dışa Aktar/ })).toBeInTheDocument();
  expect(within(dialog).queryByRole('button', { name: 'İmalata Ver' })).not.toBeInTheDocument();
  // The parts asked for, not only the bar length; each row is ticked on screen.
  expect(within(dialog).getAllByText('14 × 180 mm').length).toBeGreaterThan(0);
  const tick = within(dialog).getAllByRole('checkbox', { name: /kontrol edildi/ })[0]!;
  expect(tick).not.toBeChecked();
  fireEvent.click(tick);
  expect(tick).toBeChecked();
  expect(within(dialog).getByText(/\(1\/\d+\)/)).toBeInTheDocument();

  fireEvent.click(within(dialog).getByRole('button', { name: 'Reddet' }));
  const form = await screen.findByRole('dialog', { name: /Kesim Planını Reddet/ });
  const send = within(form).getByRole('button', { name: 'Reddet' });
  expect(send).toBeDisabled();
  fireEvent.change(within(form).getByRole('textbox', { name: /Neden/ }), {
    target: { value: 'Dışarıdaki boru bulunamadı.' },
  });
  fireEvent.click(send);
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('LC-0020 reddedildi; plan notla planlamaya döndü.'),
  );
  const [, init] = fetchMock.mock.calls.find(([u]) => String(u).includes('/warehouse-review/'))!;
  const body = init?.body as FormData;
  expect(body.get('decision')).toBe('rejected');
  expect(body.get('note')).toBe('Dışarıdaki boru bulunamadı.');
});

it('lists approved plans; only a plan whose bars are all here can be handed out', async () => {
  renderPage();
  await screen.findByText('LC-0020');
  fireEvent.click(screen.getByText('Çıkış Bekleyen'));
  const ready = (await screen.findByText('LC-0010')).closest('tr')!;
  const waiting = screen.getByText('LC-0011').closest('tr')!;
  expect(within(ready).getByText('Hazır: tüm boylar depoda')).toBeInTheDocument();
  expect(within(waiting).getByText('Satın alınan 1 boy bekleniyor')).toBeInTheDocument();
  expect(within(waiting).getByRole('link', { name: 'GR-0011' })).toHaveAttribute(
    'href',
    '/planning/department-requests?tab=planning&pr_request_number=GR-0011&talep=GR-0011',
  );

  // The waiting plan says what it waits for; it cannot be handed out yet.
  let dialog = await openPlan('LC-0011');
  expect(within(dialog).getByText('BR-40 · 6 m: 2 boy — 1 stoktan, 1 satın alınacak')).toBeInTheDocument();
  // The bar still to come says where it stands in purchasing.
  expect(within(dialog).getByText('Satın alınacak · Sipariş Verildi')).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'İmalata Ver' })).toBeDisabled();
  fireEvent.click(within(dialog).getAllByRole('button', { name: 'Kapat' }).at(-1)!);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  dialog = await openPlan('LC-0010');
  expect(within(dialog).getByText('BR-40 · 6 m: 2 boy — 1 stoktan, 1 satın alınacak (1 geldi)')).toBeInTheDocument();
  expect(within(dialog).getByText('Satın alındı')).toBeInTheDocument();
  // Where to pick the stock bar: the check list's Depo / Yer / Döküm No columns.
  const stockRow = within(dialog).getByText('D-77').closest('tr')!;
  expect(within(stockRow).getByText('Hammadde')).toBeInTheDocument();
  expect(within(stockRow).getByText('R-03')).toBeInTheDocument();
  // The stock bar is held whole; the page says what is cut from it and what comes back.
  expect(
    within(dialog).getAllByText('Kesilecek 1,4 m · 4,595 m fire depoya döner').length,
  ).toBeGreaterThan(0);
  fireEvent.click(within(dialog).getByRole('button', { name: 'İmalata Ver' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, İmalata Ver' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('LC-0010 imalata verildi.'));
  const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
  expect(posts.map(([u]) => new URL(String(u)).pathname)).toEqual([
    '/linear_cutting/sessions/LC-0010/hand-out/',
  ]);
});

it('gives the ticked bars in hand now; bars not in hand cannot be ticked (LC-0033, 2026-12-21)', async () => {
  localStorage.clear();
  renderPage();
  await screen.findByText('LC-0020');
  fireEvent.click(screen.getByText('Çıkış Bekleyen'));
  const dialog = await openPlan('LC-0011');
  // What the plan still waits for, by name.
  expect(within(dialog).getByText(/Henüz depoda olmayan: BR-40 6 m × 1\./)).toBeInTheDocument();
  const toCome = within(dialog).getByRole('checkbox', { name: /Satın alınacak · Sipariş Verildi kontrol edildi/ });
  expect(toCome).toBeDisabled();
  const inHand = within(dialog).getByRole('checkbox', { name: /Stoktan kontrol edildi/ });
  expect(within(dialog).getByRole('button', { name: 'İmalata Ver' })).toBeDisabled();
  fireEvent.click(inHand);
  const give = within(dialog).getByRole('button', { name: 'Seçilenleri İmalata Ver (1 boy)' });
  expect(give).toBeEnabled();
  fireEvent.click(give);
  expect(await screen.findByText(/işaretlenen 1 boyu stoktan düşülecek; kalan 1 boy/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Evet, İmalata Ver' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('LC-0011: 1 boy imalata verildi; kalan 1 boy bekleniyor.'),
  );
  expect(posts()).toEqual([{ path: '/linear_cutting/sessions/LC-0011/hand-out/', body: { piece_ids: [31] } }]);
});

it('marks a plan given in part on the list', async () => {
  const partial = {
    ...plan('LC-0012', 1),
    readiness: { ...plan('LC-0012', 1).readiness, bars_given: 1, bars: 3 },
  };
  const base = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) => {
    const u = new URL(String(url));
    if (u.pathname === '/linear_cutting/plans/hand-out/' && !u.searchParams.get('stage') && !u.searchParams.get('done')) {
      return json({ results: [partial] });
    }
    return base(url, init);
  });
  renderPage();
  await screen.findByText('LC-0020');
  fireEvent.click(screen.getByText('Çıkış Bekleyen'));
  const row = (await screen.findByText('LC-0012')).closest('tr')!;
  expect(within(row).getByText('Kısmi verildi: 1/3 boy')).toBeInTheDocument();
});

it('shows the plans already handed out', async () => {
  renderPage();
  await screen.findByText('LC-0020');
  fireEvent.click(screen.getByText('İmalata Verilen'));
  const row = (await screen.findByText('LC-0007')).closest('tr')!;
  expect(within(row).getByText('Depo Ali')).toBeInTheDocument();
  expect(within(row).getByText('293-17, 293-18')).toBeInTheDocument();
});

it('puts the awaited remnants in their own tab with a bubble, one panel per plan', async () => {
  renderPage();
  await screen.findByText('LC-0020');
  expect(await screen.findByText('3')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Kesim Fireleri'));
  expect(await screen.findByText('LC-0007 · Plan LC-0007')).toBeInTheDocument();
  expect(screen.getByText('LC-0008 · Plan LC-0008')).toBeInTheDocument();
  expect(screen.getAllByText('994 mm')).toHaveLength(3);
  expect(screen.getAllByText('D-77')).toHaveLength(3);
  expect(screen.getAllByText('6.000 mm · Hammadde · R-03')).toHaveLength(3);
});

it('receives a remnant at its measured length on a shelf', async () => {
  renderPage();
  fireEvent.click(await screen.findByText('Kesim Fireleri'));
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
    expect(notify.success).toHaveBeenCalledWith("LC-0007 boy 1 firesi Hammadde'ye alındı."),
  );
  expect(posts()).toEqual([
    { path: '/linear_cutting/remnants/1/receive/', body: { length_mm: 950, location: 4 } },
  ]);
});

it('marks a remnant as not coming only with a reason', async () => {
  renderPage();
  fireEvent.click(await screen.findByText('Kesim Fireleri'));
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
  fireEvent.click(await screen.findByText('Kesim Fireleri'));
  await screen.findByText('LC-0007 · Plan LC-0007');
  fireEvent.click(screen.getAllByRole('button', { name: 'Tümünü Teslim Al' })[0]!);
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText(/2 fire plana göre beklenen boylarıyla/)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Tümünü Teslim Al' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith("LC-0007: 2 fire Hammadde'ye alındı."),
  );
  expect(posts()).toEqual([
    { path: '/linear_cutting/sessions/LC-0007/remnants/receive-all/', body: { location: null } },
  ]);
});

it('shows the remnants already settled', async () => {
  renderPage();
  fireEvent.click(await screen.findByText('Kesim Fireleri'));
  await screen.findByText('LC-0007 · Plan LC-0007');
  fireEvent.click(screen.getByText('Sonuçlanan'));
  const row = (await screen.findByText('Gelmeyecek / hurda')).closest('tr')!;
  expect(within(row).getByText('Hurdaya gitti')).toBeInTheDocument();
  expect(within(row).getByText('Depo Ali')).toBeInTheDocument();
});

// Planı Revize Et (backend linear_cutting/revision.py, 2026-12-23).
const revision = (state: 'draft' | 'review') => ({
  state,
  number: 1,
  started_at: '2026-12-23T09:00:00Z',
  started_by: 'Planlama Ayşe',
  locked_bars: [{ bar_index: 1, reason: 'teslim alındı' }],
  locked_parts: {},
  held_lines: 1,
  changes: [
    {
      source: 'buy',
      kind: 'changed',
      item_id: 5,
      item_code: 'BR-40',
      item_name: 'Boru 40x40',
      length_mm: 6000,
      length_label: '6 m',
      job_no: '293-17',
      piece_id: null,
      expected_from: null,
      place: '',
      old_count: 3,
      new_count: 2,
      old_specs: 'Dikme 1000.00mm ×12',
      new_specs: 'Dikme 1000.00mm ×8',
    },
  ],
});

/** The review and waiting lists with one plan each, being revised. */
function withRevisions(reviews: object[] = []) {
  const base = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) => {
    const u = new URL(String(url));
    if (u.pathname === '/linear_cutting/plans/hand-out/' && !u.searchParams.get('done')) {
      return u.searchParams.get('stage') === 'review'
        ? json({
            results: [
              {
                ...plan('LC-0020', 0),
                warehouse_review: 'pending',
                revision: revision('review'),
                reviews,
              },
            ],
          })
        : json({ results: [{ ...plan('LC-0021', 0), revision: revision('draft') }] });
    }
    return base(url, init);
  });
}

it("approves only a revision's changes", async () => {
  withRevisions([
    {
      id: 1,
      decision: 'approved',
      decision_label: 'Onaylandı',
      note: '',
      decided_by: 'Depo Ali',
      decided_at: '2026-12-11T09:00:00Z',
      files: [],
      revision_no: 0,
      changes: [],
    },
  ]);
  renderPage();
  const row = (await screen.findByText('LC-0020')).closest('tr')!;
  expect(within(row).getByText('Revizyon 1 · onay bekliyor')).toBeInTheDocument();
  const dialog = await openPlan('LC-0020');
  expect(within(dialog).getByText('Revizyon 1: Değişen Boylar')).toBeInTheDocument();
  const change = within(dialog).getByText('Değişti').closest('tr')!;
  expect(within(change).getByText('Satın alınacak')).toBeInTheDocument();
  expect(within(change).getByText('Dikme 1000 mm ×12')).toBeInTheDocument();
  expect(within(change).getByText('Dikme 1000 mm ×8')).toBeInTheDocument();
  expect(
    within(dialog).getByText('Kontrol Listesi (revizyondan önceki plan)'),
  ).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Onayla' }));
  const form = await screen.findByRole('dialog', { name: /Revizyonu Onayla/ });
  fireEvent.click(within(form).getByRole('button', { name: 'Onayla' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('LC-0020 revizyonu onaylandı; plan güncellendi.'),
  );
});

it('does not hand out a plan being revised', async () => {
  withRevisions();
  renderPage();
  await screen.findByText('LC-0020');
  fireEvent.click(screen.getByText('Çıkış Bekleyen'));
  const row = (await screen.findByText('LC-0021')).closest('tr')!;
  expect(within(row).getByText('Planlama revize ediyor')).toBeInTheDocument();
  expect(within(row).queryByText('Hazır: tüm boylar depoda')).not.toBeInTheDocument();
  const dialog = await openPlan('LC-0021');
  expect(within(dialog).getByText(/Planlama bu planı revize ediyor/)).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'İmalata Ver' })).toBeDisabled();
});
