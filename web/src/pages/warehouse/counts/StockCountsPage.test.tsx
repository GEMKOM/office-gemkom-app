import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { pickShape } from '@/test/plateShape';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { StockCountsPage } from './StockCountsPage';

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  // A warehouse user: may create, count and submit. Approving is the count's can_approve.
  isAdmin: () => false,
  isSuperuser: () => false,
  hasPerm: (code: string) => code === 'access_warehouse',
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

let status = 'draft';
let canApprove = false;
let submitError: string | null = null;
type Family = {
  code: string;
  name: string;
  kind: 'cards' | 'plate' | 'boy';
  lines: number;
  counted: number;
  recount: number;
  stock_rows: number;
};
let families: Family[] | null = null;

const LABELS: Record<string, string> = {
  draft: 'Sayımda',
  review: 'Kontrolde',
  posted: 'İşlendi',
  cancelled: 'İptal Edildi',
};
const showsSystem = () => status === 'posted' || (status === 'review' && canApprove);

const COUNT = () => ({
  id: 5,
  number: 'SAY-2026-0005',
  warehouse: 1,
  warehouse_code: 'HAMMADDE',
  warehouse_name: 'Hammadde Deposu',
  locations: [{ id: 4, code: 'R-01', name: 'Raf 1' }],
  status,
  status_label: LABELS[status],
  counted_on: '2026-12-04',
  note: '',
  created_by_name: 'Depo',
  created_at: '2026-12-04T08:00:00Z',
  submitted_by_name: status === 'draft' ? null : 'Depo',
  submitted_at: status === 'draft' ? null : '2026-12-04T09:00:00Z',
  posted_by_name: null,
  posted_at: null,
  line_count: 1,
  counted_count: status === 'draft' ? 0 : 1,
  piece_line_count: 1,
  piece_counted_count: status === 'draft' ? 0 : 1,
  recount_count: 0,
  difference_count: showsSystem() ? 2 : null,
  over_limit_count: showsSystem() ? 1 : null,
  piece_totals: { pieces: 0, kg: '0.000', pieces_without_weight: 0 },
  families,
  shows_system: showsSystem(),
  can_approve: canApprove,
});

const LINE = () => ({
  id: 31,
  item: 7,
  item_code: '0018 0012 0040 000 002',
  item_name: 'CİVATA M12x40 DIN 933 8.8',
  item_unit: 'adet',
  job_no: '',
  location_code: 'R-01',
  counted_quantity: status === 'draft' ? null : '5.000',
  counted_at: status === 'draft' ? null : '2026-12-04T08:30:00Z',
  counted_by_name: status === 'draft' ? null : 'Ayşe',
  recount: false,
  system_quantity: showsSystem() ? '2.000' : null,
  difference: showsSystem() ? '3.000' : null,
  over_limit: showsSystem() ? true : null,
  note: '',
});

const PIECE_LINE = () => ({
  id: 11,
  item: 10,
  item_code: '0100 0000 0010 000 000',
  item_name: '10 mm ST 37-2 SAC',
  kind: 'plate',
  piece: 1,
  piece_code: 'S26-00001',
  location_code: 'R-01',
  width_mm: '1500.0',
  length_mm: '3000.0',
  shape: 'rectangle',
  area_m2: null,
  job_no: '',
  counted_quantity: status === 'draft' ? null : 4,
  counted_at: null,
  counted_by_name: null,
  recount: false,
  system_quantity: showsSystem() ? 4 : null,
  difference: showsSystem() ? 0 : null,
  over_limit: showsSystem() ? false : null,
  unit_kg: '353.250',
  counted_kg: null,
  heat_number: '',
  certificate_no: '',
  note: '',
  result_piece: null,
});

const LOCATIONS = [
  {
    id: 4,
    code: 'R-01',
    name: 'Raf 1',
    description: '',
    inventories: ['hammadde'],
    inventory_labels: ['Hammadde'],
    is_active: true,
    piece_count: 0,
    balance_count: 3,
    created_by_username: null,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
  },
];

function json(body: unknown, code = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status: code }));
}

type Call = { url: URL; method: string; body: unknown };
function calls(): Call[] {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url: new URL(String(url), 'https://api.test'),
    method: init?.method ?? 'GET',
    body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
  }));
}
const posts = (suffix: string) =>
  calls().filter((c) => c.method === 'POST' && c.url.pathname.endsWith(suffix));

function LocationProbe() {
  return <div data-testid="location">{useLocation().search}</div>;
}

function renderPage(route = '/warehouse/counts') {
  return renderWithProviders(
    <ModalsProvider>
      <StockCountsPage />
      <LocationProbe />
    </ModalsProvider>,
    { route },
  );
}

beforeEach(() => {
  status = 'draft';
  canApprove = false;
  submitError = null;
  families = null;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const path = new URL(String(url), 'https://api.test').pathname;
    const base = '/warehouse/stock-counts/5/';
    if (method === 'GET' && path === '/warehouse/stock-counts/') {
      return json({ count: 1, results: [{ ...COUNT(), piece_totals: null }] });
    }
    if (method === 'POST' && path === '/warehouse/stock-counts/') return json(COUNT(), 201);
    if (method === 'GET' && path === base) return json(COUNT());
    if (method === 'GET' && path === `${base}lines/`) return json({ count: 1, results: [LINE()] });
    if (method === 'GET' && path === `${base}piece-lines/`) {
      return json({ count: 1, results: [PIECE_LINE()] });
    }
    if (method === 'POST' && (path === `${base}lines/` || path === `${base}piece-lines/`)) {
      return json(COUNT());
    }
    if (
      method === 'POST' &&
      (path === `${base}remove-lines/` || path === `${base}remove-piece-lines/`)
    ) {
      return json({ removed: 1 });
    }
    if (method === 'POST' && path === `${base}prefill/`) {
      return json({ added: { cards: 3, pieces: 0 } });
    }
    if (method === 'POST' && path === `${base}submit/`) {
      if (submitError) return json({ detail: submitError }, 400);
      status = 'review';
      return json(COUNT());
    }
    if (method === 'POST' && path === `${base}recount/`) {
      status = 'draft';
      return json(COUNT());
    }
    if (method === 'POST' && path === `${base}post/`) {
      status = 'posted';
      return json(COUNT());
    }
    if (path === '/warehouse/locations/') return json({ count: 1, results: LOCATIONS });
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
  vi.spyOn(notify, 'warning');
});

afterEach(() => vi.restoreAllMocks());

it('lists the counts and opens a new one, with its locations, after creating it', async () => {
  renderPage();
  expect(await screen.findByText('SAY-2026-0005')).toBeInTheDocument();
  const row = screen.getByText('SAY-2026-0005').closest('tr')!;
  expect(within(row).getByText('Sayımda')).toBeInTheDocument();
  expect(within(row).getByText('R-01')).toBeInTheDocument();
  expect(within(row).getAllByText('0 / 1')).toHaveLength(2); // cards and lots

  fireEvent.click(screen.getByRole('button', { name: 'Yeni Sayım' }));
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Sayım' });
  await waitFor(() =>
    expect(calls().some((c) => c.url.pathname === '/warehouse/locations/')).toBe(true),
  );
  await pickShape(dialog, 'Konumlar', 'R-01 · Raf 1');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Oluştur' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('SAY-2026-0005 oluşturuldu'));
  const create = calls().find(
    (c) => c.method === 'POST' && c.url.pathname === '/warehouse/stock-counts/',
  )!;
  expect(create.body).toMatchObject({ warehouse_code: 'HAMMADDE', location_ids: [4] });
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('sayim=5'));
});

it('counts blind while Sayımda: no system or difference, on either tab', async () => {
  renderPage('/warehouse/counts?sayim=5');
  expect(await screen.findByText('CİVATA M12x40 DIN 933 8.8')).toBeInTheDocument();
  expect(screen.getByLabelText('Sayılan 0018 0012 0040 000 002')).toBeInTheDocument();
  expect(screen.queryByRole('columnheader', { name: 'Sistem' })).toBeNull();
  expect(screen.queryByRole('columnheader', { name: 'Fark' })).toBeNull();
  expect(screen.getByRole('checkbox', { name: 'Sadece sayılmamış' })).toBeInTheDocument();
  expect(screen.queryByRole('checkbox', { name: 'Sadece limit üstü' })).toBeNull();

  // The recount filter asks the backend for the lines sent back.
  fireEvent.click(screen.getByRole('checkbox', { name: 'Tekrar sayılacak' }));
  await waitFor(() =>
    expect(
      calls().some(
        (c) => c.url.pathname.endsWith('/5/lines/') && c.url.searchParams.get('recount') === 'true',
      ),
    ).toBe(true),
  );

  fireEvent.click(screen.getByRole('tab', { name: /^Sac/ }));
  expect(await screen.findByText('S26-00001')).toBeInTheDocument();
  expect(screen.getByText('1500 × 3000 mm')).toBeInTheDocument();
  expect(screen.queryByRole('columnheader', { name: 'Sistem' })).toBeNull();
  // The unknown-lot panel is there while counting.
  expect(screen.getByText('Sistemde olmayan sac ekle')).toBeInTheDocument();
});

it('saves a typed count, and "Yok" saves 0 for a card and for a lot', async () => {
  renderPage('/warehouse/counts?sayim=5');
  const input = await screen.findByLabelText('Sayılan 0018 0012 0040 000 002');
  fireEvent.change(input, { target: { value: '5' } });
  fireEvent.blur(input);
  await waitFor(() => expect(posts('/5/lines/')).toHaveLength(1));
  expect(posts('/5/lines/')[0]!.body).toEqual([{ item: 7, job_no: '', counted_quantity: '5' }]);

  fireEvent.click(screen.getByRole('button', { name: 'Yok 0018 0012 0040 000 002' }));
  await waitFor(() => expect(posts('/5/lines/')).toHaveLength(2));
  expect(posts('/5/lines/')[1]!.body).toEqual([{ item: 7, job_no: '', counted_quantity: '0' }]);

  fireEvent.click(screen.getByRole('tab', { name: /^Sac/ }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Yok 0100 0000 0010 000 000 1500 × 3000 mm' }),
  );
  await waitFor(() => expect(posts('/5/piece-lines/')).toHaveLength(1));
  expect(posts('/5/piece-lines/')[0]!.body).toEqual([{ id: 11, counted_quantity: 0 }]);
});

it('asks before removing a line: Vazgeç keeps it, Evet removes it', async () => {
  renderPage('/warehouse/counts?sayim=5');
  await screen.findByText('CİVATA M12x40 DIN 933 8.8');
  const removeButton = screen.getByRole('button', {
    name: /0018 0012 0040 000 002.*satırını kaldır/,
  });

  fireEvent.click(removeButton);
  fireEvent.click(await screen.findByRole('button', { name: 'Vazgeç' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Evet, Kaldır' })).toBeNull());
  expect(posts('/5/remove-lines/')).toHaveLength(0);

  fireEvent.click(removeButton);
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, Kaldır' }));
  await waitFor(() => expect(posts('/5/remove-lines/')).toHaveLength(1));
  expect(posts('/5/remove-lines/')[0]!.body).toEqual({ ids: [31] });
});

it('hands the count in for review, showing the backend reason when it refuses', async () => {
  submitError = '1 satırda sayılan miktar girilmemiş: 0018 0012 0040 000 002';
  renderPage('/warehouse/counts?sayim=5');
  await screen.findByText('CİVATA M12x40 DIN 933 8.8');

  fireEvent.click(screen.getByRole('button', { name: 'Kontrole Gönder' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, Gönder' }));
  await waitFor(() => expect(notify.error).toHaveBeenCalledWith(submitError));

  submitError = null;
  fireEvent.click(screen.getByRole('button', { name: 'Kontrole Gönder' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, Gönder' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('SAY-2026-0005 kontrole gönderildi'),
  );
  expect(posts('/5/submit/')).toHaveLength(2);
  // Not an approver: the count now waits, read-only.
  expect(await screen.findByText(/Kontrolde, onay bekliyor/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Kontrole Gönder' })).toBeNull();
});

it('counts one warehouse family by family and hands it in only when every family is done', async () => {
  families = [
    {
      code: '0018',
      name: 'Civata',
      kind: 'cards',
      lines: 1,
      counted: 1,
      recount: 0,
      stock_rows: 1,
    },
    { code: '0100', name: 'Sac', kind: 'plate', lines: 1, counted: 0, recount: 0, stock_rows: 1 },
  ];
  renderPage('/warehouse/counts?sayim=5');
  await screen.findByText('CİVATA M12x40 DIN 933 8.8');
  const progress = screen.getByRole('table', { name: 'Aile ilerlemesi' });
  expect(within(progress).getByText('0100 Sac')).toBeInTheDocument();

  // This computer counts the bolts: its lines (both tabs) are that family's, and it stays in the address.
  fireEvent.click(within(progress).getByText('0018 Civata'));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('aile=0018'));
  await waitFor(() =>
    expect(
      calls().some(
        (c) => c.url.pathname.endsWith('/5/lines/') && c.url.searchParams.get('family') === '0018',
      ),
    ).toBe(true),
  );

  // One family still open: the whole count cannot be handed in yet.
  fireEvent.click(screen.getByRole('button', { name: 'Kontrole Gönder' }));
  await waitFor(() =>
    expect(notify.warning).toHaveBeenCalledWith(expect.stringContaining('0100 Sac (1)')),
  );
  expect(posts('/5/submit/')).toHaveLength(0);
});

it('a team adds its family to the one count; a Sac family opens on the Sac tab', async () => {
  families = [
    {
      code: '0018',
      name: 'Civata',
      kind: 'cards',
      lines: 0,
      counted: 0,
      recount: 0,
      stock_rows: 3,
    },
    { code: '0100', name: 'Sac', kind: 'plate', lines: 1, counted: 0, recount: 0, stock_rows: 1 },
  ];
  renderPage('/warehouse/counts?sayim=5&aile=0100');
  // The Sac family's link opens the Sac tab, asking only for plate lines of that family.
  expect(await screen.findByText('S26-00001')).toBeInTheDocument();
  expect(
    calls().some(
      (c) =>
        c.url.pathname.endsWith('/5/piece-lines/') &&
        c.url.searchParams.get('kind') === 'plate' &&
        c.url.searchParams.get('family') === '0100',
    ),
  ).toBe(true);

  // The bolts' family is not on the count yet: its team adds it from the list.
  const progress = screen.getByRole('table', { name: 'Aile ilerlemesi' });
  fireEvent.click(within(progress).getByRole('button', { name: /Ekle \(3\)/ }));
  await waitFor(() => expect(posts('/5/prefill/')).toHaveLength(1));
  expect(posts('/5/prefill/')[0]!.body).toEqual({ category_code: '0018' });
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('aile=0018'));
});

it('an approver at review sees the difference, sends a line back and posts', async () => {
  status = 'review';
  canApprove = true;
  renderPage('/warehouse/counts?sayim=5');
  expect(await screen.findByRole('columnheader', { name: 'Sistem' })).toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: 'Fark' })).toBeInTheDocument();
  const row = (await screen.findByText('CİVATA M12x40 DIN 933 8.8')).closest('tr')!;
  expect(within(row).getByText('+3')).toBeInTheDocument();
  expect(within(row).getByText('Limit üstü')).toBeInTheDocument();
  expect(screen.queryByLabelText('Sayılan 0018 0012 0040 000 002')).toBeNull();

  fireEvent.click(screen.getByRole('checkbox', { name: 'Sadece limit üstü' }));
  await waitFor(() =>
    expect(
      calls().some(
        (c) =>
          c.url.pathname.endsWith('/5/lines/') && c.url.searchParams.get('over_limit') === 'true',
      ),
    ).toBe(true),
  );

  expect(screen.getByRole('button', { name: 'Tekrar Saydır' })).toBeDisabled();
  fireEvent.click(within(row).getByRole('checkbox', { name: 'Satırı seç' }));
  fireEvent.click(screen.getByRole('button', { name: 'Tekrar Saydır (1)' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, Tekrar Saydır' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('1 satır tekrar sayıma gönderildi'),
  );
  expect(posts('/5/recount/')[0]!.body).toEqual({ line_ids: [31], piece_line_ids: [] });
});

it('an approver posts the count after the confirm, which then reads posted', async () => {
  status = 'review';
  canApprove = true;
  renderPage('/warehouse/counts?sayim=5');
  await screen.findByRole('columnheader', { name: 'Sistem' });
  fireEvent.click(screen.getByRole('button', { name: 'İşle' }));
  const dialog = await screen.findByRole('dialog', { name: 'Sayımı İşle' });
  expect(dialog).toHaveTextContent('1 satır limit üstü');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Evet, İşle' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('SAY-2026-0005 işlendi'));
  expect(posts('/5/post/')).toHaveLength(1);
  // Posted: system, difference and the result, read-only.
  expect(await screen.findByRole('columnheader', { name: 'Sonuç' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'İşle' })).toBeNull();
  expect(screen.queryByRole('checkbox', { name: 'Satırı seç' })).toBeNull();
});

it('at review, someone who does not approve only reads', async () => {
  status = 'review';
  renderPage('/warehouse/counts?sayim=5');
  expect(await screen.findByText(/Kontrolde, onay bekliyor/)).toBeInTheDocument();
  await screen.findByText('CİVATA M12x40 DIN 933 8.8');
  expect(screen.queryByRole('columnheader', { name: 'Sistem' })).toBeNull();
  expect(screen.queryByRole('columnheader', { name: 'Fark' })).toBeNull();
  expect(screen.queryByLabelText('Sayılan 0018 0012 0040 000 002')).toBeNull();
  for (const name of ['Kontrole Gönder', 'Tekrar Saydır', 'İşle', 'İptal']) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
  expect(screen.queryByRole('checkbox', { name: 'Satırı seç' })).toBeNull();
});

it('prints the count sheet: cards and lots by location, an empty box, no system quantity', async () => {
  // Even for an approver who sees the system side on screen.
  status = 'review';
  canApprove = true;
  const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
  renderPage('/warehouse/counts?sayim=5');
  await screen.findByRole('columnheader', { name: 'Sistem' });
  fireEvent.click(screen.getByRole('button', { name: 'Sayım Föyü' }));
  await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));

  const sheet = screen.getByTestId('count-sheet');
  expect(sheet).toHaveTextContent('Sayım Föyü');
  expect(sheet).toHaveTextContent('SAY-2026-0005');
  expect(sheet).toHaveTextContent('Hammadde Deposu');
  expect(sheet).toHaveTextContent('Sayan:');
  expect(sheet).toHaveTextContent('İmza:');
  expect(sheet).toHaveTextContent('Konum R-01');
  expect(sheet).toHaveTextContent('CİVATA M12x40 DIN 933 8.8');
  expect(sheet).toHaveTextContent('S26-00001');
  expect(sheet).toHaveTextContent('1500 × 3000 mm');
  expect(sheet).not.toHaveTextContent('Sistem');
  expect(
    within(sheet)
      .getAllByTestId('count-box')
      .every((td) => td.textContent === ''),
  ).toBe(true);
  // The card's system quantity (2) and difference (+3) are nowhere on it.
  const cardRow = within(sheet).getByText('CİVATA M12x40 DIN 933 8.8').closest('tr')!;
  expect(cardRow).not.toHaveTextContent(/\b2\b|\+3/);
  // Every line was fetched, a page of 1000 at a time.
  const fetched = calls().filter(
    (c) => c.method === 'GET' && c.url.searchParams.get('page_size') === '1000',
  );
  expect(fetched.map((c) => c.url.pathname).sort()).toEqual([
    '/warehouse/stock-counts/5/lines/',
    '/warehouse/stock-counts/5/piece-lines/',
  ]);
});
