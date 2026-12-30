import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import type { CountEntry } from '@/api/warehouse/counts';
import { entryPlace } from './CountHistory';
import { StockCountsPage } from './StockCountsPage';

// What the signed-in user holds: the warehouse by default; 'enter_stock_count'
// alone is someone who only keys a count in (Sayım veri girişi).
const granted = vi.hoisted(() => new Set<string>(['access_warehouse']));

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  // A warehouse user: may create, count and submit. Approving is the count's can_approve.
  isAdmin: () => false,
  isSuperuser: () => false,
  hasPerm: (code: string) => granted.has(code),
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

let status = 'draft';
let canApprove = false;
let warehouse = 'HAMMADDE';
let submitError: string | null = null;
let reviewError: Record<string, unknown> | null = null;
// A Deneme count, what its next İşle finds, and what the last one found.
let trial = false;
let tryOutcome: Record<string, unknown> = {};
let trialResult: Record<string, unknown> | null = null;
let sheets: Record<string, unknown>[] = [];
// R-01's card line is counted (it can go to approval), and the parts sent so far.
let shelfDone = false;
let parts: Record<string, unknown>[] = [];
// The amount the one card line already holds while the count is open (null: none yet),
// and whether reading the lines of one card (the check before adding) fails.
let lineCounted: string | null = null;
let lineCheckError = false;
// İş Emri: an active job with no stock is listed too.
let activeJob = false;

const LABELS: Record<string, string> = {
  draft: 'Sayımda',
  review: 'Kontrolde',
  posted: 'İşlendi',
  cancelled: 'İptal Edildi',
};
const showsSystem = () => status === 'posted' || (status === 'review' && canApprove);

const PROGRESS = () => [
  {
    id: 4,
    code: 'R-01',
    name: 'Raf 1',
    inventories: ['hammadde'],
    lines: 1,
    counted: status === 'draft' && !shelfDone ? 0 : 1,
    recount: 0,
    counted_by: status === 'draft' && !shelfDone ? [] : ['Ayşe'],
  },
  {
    id: 6,
    code: 'R-02',
    name: '',
    inventories: ['hammadde', 'plate'],
    // Plates on the rack are not shelf progress for cards.
    lines: 2,
    counted: 2,
    recount: 0,
    counted_by: [],
    cards: { lines: 0, counted: 0, recount: 0 },
    plate: { lines: 2, counted: 2, recount: 0 },
  },
  // A plate rack is not a shelf for cards.
  {
    id: 8,
    code: 'S-01',
    name: 'Sac rafı',
    inventories: ['plate'],
    lines: 0,
    counted: 0,
    recount: 0,
    counted_by: [],
  },
  {
    id: null,
    code: null,
    name: '',
    inventories: [],
    lines: 0,
    counted: 0,
    recount: 0,
    counted_by: [],
  },
];

const tally = (lines = 0) => ({ lines, counted: 0, recount: 0 });
// İş Emri's boxes: the unassigned stock and job 24-118 (a föy once printed for it).
const JOBS = () => [
  {
    job_no: '',
    job_title: '',
    customer_name: '',
    job_closed: false,
    held_cards: 1,
    held_bars: 0,
    lines: 0,
    counted: 0,
    recount: 0,
    cards: tally(),
    boy: tally(),
    counted_by: [],
    sheet: null,
  },
  {
    job_no: '24-118',
    job_title: 'Vinç',
    customer_name: 'Müşteri A.Ş.',
    job_closed: false,
    held_cards: 2,
    held_bars: 1,
    lines: 0,
    counted: 0,
    recount: 0,
    cards: tally(),
    boy: tally(),
    counted_by: [],
    sheet: sheets.some((s) => s.kind === 'job') ? 2 : null,
  },
  // An active job the system holds nothing for: listed, but not a box to count.
  ...(activeJob
    ? [
        {
          job_no: '24-200',
          job_title: 'Konveyör',
          customer_name: 'Müşteri A.Ş.',
          job_closed: false,
          held_cards: 0,
          held_bars: 0,
          lines: 0,
          counted: 0,
          recount: 0,
          cards: tally(),
          boy: tally(),
          counted_by: [],
          sheet: null,
        },
      ]
    : []),
];

const REVIEW = { rows: 2, differs: 1, over_limit: 1, missing: 1, new: 0 };

// Sayım geçmişi, newest first: a plate line removed, a shelf amount corrected by
// someone else, and the first entry of that amount.
let historyError = false;
const entry = (over: Record<string, unknown>) => ({
  id: 1,
  at: '2026-12-04T10:12:00+03:00',
  user_name: 'Ayşe Yılmaz',
  action: 'entered',
  action_label: 'Girildi',
  kind: 'card',
  line_id: 31,
  item: 7,
  item_code: '0018 0012 0040 000 002',
  item_name: 'CİVATA M12x40 DIN 933 8.8',
  item_unit: 'adet',
  location: 4,
  location_code: 'R-01',
  sheet: null,
  sheet_number: null,
  job_no: '',
  code: '',
  width_mm: null,
  length_mm: null,
  old_quantity: null,
  new_quantity: '40.000',
  old_user_name: null,
  note: '',
  ...over,
});
const HISTORY = [
  entry({
    id: 3,
    at: '2026-12-04T11:30:00+03:00',
    user_name: 'Mehmet Demir',
    action: 'removed',
    action_label: 'Satır kaldırıldı',
    kind: 'piece',
    line_id: 9,
    item_code: '0001 0001 0010 000 001',
    item_name: 'SAC 10 MM S355',
    // A plate card is kept in kg, but its count line is a number of sheets.
    item_unit: 'kg',
    location: null,
    location_code: '',
    sheet: 21,
    sheet_number: 2,
    code: 'SAC-0007',
    width_mm: '1500.0',
    length_mm: '3000.0',
    old_quantity: '1.000',
    new_quantity: null,
    old_user_name: 'Ayşe Yılmaz',
  }),
  entry({
    id: 2,
    at: '2026-12-04T10:45:00+03:00',
    user_name: 'Mehmet Demir',
    action: 'changed',
    action_label: 'Düzeltildi',
    old_quantity: '40.000',
    new_quantity: '38.000',
    old_user_name: 'Ayşe Yılmaz',
  }),
  entry({}),
];

const COUNT = () => ({
  id: 5,
  number: trial ? 'DENEME-2026-0001' : 'SAY-2026-0005',
  warehouse: 1,
  warehouse_code: warehouse,
  warehouse_name: warehouse === 'IS_EMRI' ? 'İş Emri Deposu' : 'Hammadde Deposu',
  locations: [],
  status,
  status_label: LABELS[status],
  zero_uncounted: true,
  trial,
  trial_result: trialResult,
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
  piece_line_count: 0,
  piece_counted_count: 0,
  recount_count: 0,
  difference_count: showsSystem() ? 1 : null,
  over_limit_count: showsSystem() ? 1 : null,
  piece_totals: { pieces: 0, kg: '0.000', pieces_without_weight: 0 },
  locations_progress: PROGRESS(),
  jobs_progress: warehouse === 'IS_EMRI' ? JOBS() : null,
  parts,
  sheets,
  review: showsSystem() ? { cards: REVIEW, plate: REVIEW, boy: REVIEW } : null,
  shows_system: showsSystem(),
  // Like the backend: an approver while the count is open, everyone once it is closed.
  shows_history: canApprove || status === 'posted' || status === 'cancelled',
  can_approve: canApprove,
});

const LINE = () => ({
  id: 31,
  item: 7,
  item_code: '0018 0012 0040 000 002',
  item_name: 'CİVATA M12x40 DIN 933 8.8',
  item_unit: 'adet',
  job_no: warehouse === 'IS_EMRI' ? '24-118' : '',
  location: warehouse === 'IS_EMRI' ? null : 4,
  location_code: warehouse === 'IS_EMRI' ? null : 'R-01',
  counted_quantity: status === 'draft' ? lineCounted : '5.000',
  counted_at: status === 'draft' && lineCounted === null ? null : '2026-12-04T08:30:00Z',
  counted_by_name: status === 'draft' && lineCounted === null ? null : 'Ayşe',
  recount: false,
  auto_zero: false,
  system_quantity: showsSystem() ? '2.000' : null,
  difference: showsSystem() ? '3.000' : null,
  over_limit: showsSystem() ? true : null,
  note: '',
});

const ITEM = {
  id: 7,
  code: '0018 0012 0040 000 002',
  name: 'CİVATA M12x40 DIN 933 8.8',
  unit: 'adet',
  is_active: true,
};

const pieceCard = (id: number, code: string, name: string, kind: 'plate' | 'boy') => ({
  id,
  code,
  name,
  unit: kind === 'plate' ? 'kg' : 'metre',
  is_active: true,
  category_code: code.slice(0, 4),
  category_name: '',
  kind,
  plate_thickness_mm: kind === 'plate' ? '10' : null,
  kg_per_m: kind === 'boy' ? '9.42' : null,
  density_g_cm3: '7.85',
  missing: '',
  pieces: 0,
  lots: 0,
  kg: null,
});
const PLATE_CARD = pieceCard(10, '0100 0000 0010 000 000', '10 mm ST 37-2 SAC', 'plate');
const BAR_CARD = pieceCard(12, '0008 0080 0050 005 000', 'KUTU 80*50*5', 'boy');

const sheet = (over: Record<string, unknown>) => ({
  id: 21,
  number: 1,
  kind: 'plate',
  kind_label: 'Sac',
  location: 8,
  location_code: 'S-01',
  location_name: 'Sac rafı',
  job_no: '',
  code_year: 2026,
  code_first: 101,
  code_last: 103,
  codes: ['S26-00101', 'S26-00102', 'S26-00103'],
  used_codes: 0,
  rows: 0,
  note: '',
  line_count: 0,
  counted_count: 0,
  created_by_name: 'Depo',
  created_at: '2026-12-04T08:10:00Z',
  ...over,
});

const location = (id: number, code: string, inventories: string[]) => ({
  id,
  code,
  name: '',
  description: '',
  inventories,
  inventory_labels: [],
  is_active: true,
  piece_count: 0,
  balance_count: 0,
  created_by_username: null,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
});
const LOCATIONS = [
  location(4, 'R-01', ['hammadde']),
  location(8, 'S-01', ['plate']),
  location(9, 'B-01', ['boy']),
];

// Kontrol rows: a counted card, a card nobody counted, a sheet nobody found, bars nobody counted.
const REVIEW_ROWS: Record<string, unknown[]> = {
  cards: [
    {
      key: 'c7:',
      kind: 'cards',
      item: 7,
      item_code: '0018 0012 0040 000 002',
      item_name: 'CİVATA M12x40 DIN 933 8.8',
      item_unit: 'adet',
      job_no: '',
      counted: '5.000',
      system: '2.000',
      difference: '3.000',
      over_limit: true,
      status: 'differs',
      recount: false,
      locations: [{ code: 'R-01', quantity: '5.000', counted_by: 'Ayşe' }],
      line_ids: [31],
      held: 0,
    },
    {
      key: 'c8:',
      kind: 'cards',
      item: 8,
      item_code: '0018 0016 0040 000 001',
      item_name: 'CİVATA M16',
      item_unit: 'adet',
      job_no: '',
      counted: null,
      system: '4.000',
      difference: '-4.000',
      over_limit: true,
      status: 'missing',
      recount: false,
      locations: [{ code: 'R-02', quantity: null, counted_by: null }],
      line_ids: [],
      held: 0,
    },
  ],
  plate: [
    {
      key: 's55',
      kind: 'plate',
      line_id: null,
      line_ids: [],
      code: 'S26-00042',
      piece: 55,
      item: 10,
      item_code: '0100 0000 0010 000 000',
      item_name: '10 mm ST 37-2 SAC',
      width_mm: '1500.0',
      length_mm: '3000.0',
      shape: 'rectangle',
      location_code: 'S-01',
      sheet_number: null,
      counted: null,
      system: 1,
      system_item_code: '0100 0000 0010 000 000',
      system_width_mm: '1500.0',
      system_length_mm: '3000.0',
      system_location_code: 'S-01',
      changes: [],
      status: 'missing',
      recount: false,
      counted_by: null,
      held: 0,
    },
  ],
  boy: [
    {
      key: 'b12:3000.0:',
      kind: 'boy',
      item: 12,
      item_code: '0008 0080 0050 005 000',
      item_name: 'KUTU 80*50*5',
      length_mm: '3000.0',
      job_no: '',
      counted: null,
      system: 2,
      difference: -2,
      over_limit: true,
      status: 'missing',
      recount: false,
      locations: [{ code: 'B-01', quantity: null, counted_by: null }],
      line_ids: [],
      held: 1,
    },
  ],
};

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
const gets = (suffix: string) =>
  calls().filter((c) => c.method === 'GET' && c.url.pathname.endsWith(suffix));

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

/** Types a stock code into a Sayım code field and waits for what it says under it. */
async function typeCode(scope: HTMLElement, label: string, code: string, shows: RegExp | string) {
  const input = within(scope).getByLabelText(label);
  fireEvent.change(input, { target: { value: code } });
  await within(scope).findByText(shows);
  return input;
}

/** The backend's exact-code lookup over `cards` (`all`: every card there is). */
function codeLookup(typed: string, cards: { code: string }[], all = cards) {
  const term = typed.trim().split(/\s+/).join(' ').toUpperCase();
  const same = (code: string) => code === term || code.replace(/ /g, '') === term.replace(/ /g, '');
  const found = cards.filter((c) => same(c.code));
  if (found.length === 1) return { status: 'found', results: found };
  if (all.some((c) => same(c.code))) return { status: 'excluded', results: [] };
  if (term && cards.some((c) => c.code.startsWith(term))) return { status: 'partial', results: [] };
  return { status: 'none', results: [] };
}

beforeEach(() => {
  granted.clear();
  granted.add('access_warehouse');
  status = 'draft';
  canApprove = false;
  warehouse = 'HAMMADDE';
  submitError = null;
  reviewError = null;
  historyError = false;
  trial = false;
  trialResult = null;
  sheets = [];
  shelfDone = false;
  parts = [];
  lineCounted = null;
  lineCheckError = false;
  activeJob = false;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const u = new URL(String(url), 'https://api.test');
    const path = u.pathname;
    const base = '/warehouse/stock-counts/5/';
    if (method === 'GET' && path === '/warehouse/stock-counts/') {
      return json({ count: 1, results: [{ ...COUNT(), piece_totals: null }] });
    }
    if (method === 'POST' && path === '/warehouse/stock-counts/') return json(COUNT(), 201);
    if (method === 'GET' && path === base) return json(COUNT());
    if (method === 'GET' && path === `${base}lines/`) {
      if (!u.searchParams.get('search')) return json({ count: 1, results: [LINE()] });
      if (lineCheckError) return json({ detail: 'Hata' }, 500);
      // A search finds by name, job and shelf too: another card's counted line comes first.
      const other = { ...LINE(), id: 32, item: 8, counted_quantity: '99.000' };
      return json({ count: 2, results: [other, LINE()] });
    }
    if (method === 'GET' && path === `${base}piece-lines/`) return json({ count: 0, results: [] });
    if (method === 'GET' && path === `${base}history/`) {
      if (historyError) return json({ detail: 'Sunucu hatası' }, 500);
      // Like the backend: Düzeltmeler is everything but a first entry.
      const rows = HISTORY.filter(
        (r) => u.searchParams.get('corrections') !== 'true' || r.action !== 'entered',
      );
      return json({ count: rows.length, results: rows });
    }
    if (method === 'GET' && path === `${base}review/`) {
      const filter = u.searchParams.get('status');
      if (filter && reviewError) return json(reviewError, 400);
      const all = (REVIEW_ROWS[u.searchParams.get('kind') ?? 'cards'] ?? []) as {
        status: string;
        over_limit?: boolean;
      }[];
      // Like the backend: Farklı is every row that is not as the system has it.
      const rows = all.filter((r) =>
        !filter
          ? true
          : filter === 'differs'
            ? ['differs', 'missing', 'new', 'changed'].includes(r.status)
            : filter === 'over_limit'
              ? r.over_limit
              : r.status === filter,
      );
      return json({ count: rows.length, results: rows });
    }
    if (method === 'POST' && (path === `${base}lines/` || path === `${base}piece-lines/`)) {
      return json(COUNT());
    }
    if (method === 'POST' && path === `${base}sheets/`) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { kind?: string; job_no?: string };
      sheets = [
        ...sheets,
        body.kind === 'job'
          ? sheet({
              id: 22,
              number: 2,
              kind: 'job',
              kind_label: 'İş Emri föyü',
              location: null,
              location_code: null,
              location_name: null,
              job_no: body.job_no,
              code_year: null,
              code_first: null,
              code_last: null,
              codes: [],
              rows: 6,
            })
          : sheet({}),
      ];
      return json(COUNT(), 201);
    }
    if (method === 'POST' && path === `${base}submit-part/`) {
      const { key } = JSON.parse(String(init?.body ?? '{}')) as { key: string };
      parts = [
        {
          key,
          label: 'R-01 · Raf 1',
          status: 'review',
          status_label: 'Onayda',
          note: '',
          submitted_by_name: 'Depo',
          submitted_at: '2026-12-08T09:00:00Z',
          decided_by_name: null,
          decided_at: null,
        },
      ];
      return json(COUNT());
    }
    if (method === 'POST' && path === `${base}job-box/`) {
      return json({ added: { cards: 2, bars: 1 } });
    }
    if (method === 'POST' && path === `${base}remove-lines/`) return json({ removed: 1 });
    if (method === 'POST' && path === `${base}prefill/`) {
      return json({ added: { cards: 3, pieces: 0 } });
    }
    if (method === 'POST' && path === `${base}submit/`) {
      if (submitError) return json({ detail: submitError }, 400);
      status = 'review';
      return json(COUNT());
    }
    if (method === 'POST' && path === `${base}cancel/`) {
      status = 'cancelled';
      return json(COUNT());
    }
    if (method === 'POST' && path === `${base}recount/`) {
      status = 'draft';
      return json(COUNT());
    }
    if (method === 'POST' && path === `${base}post/`) {
      if (trial) {
        trialResult = tryOutcome;
        return json(COUNT());
      }
      status = 'posted';
      return json(COUNT());
    }
    if (path === '/warehouse/locations/') return json({ count: 3, results: LOCATIONS });
    if (path === '/procurement/items/code-lookup/') {
      expect(u.searchParams.get('stocked')).toBe('true');
      return json(codeLookup(u.searchParams.get('q') ?? '', [ITEM], [ITEM, PLATE_CARD, BAR_CARD]));
    }
    if (path === '/warehouse/pieces/cards/') {
      const cards = u.searchParams.get('kind') === 'boy' ? [BAR_CARD] : [PLATE_CARD];
      if (u.searchParams.has('code_exact')) {
        return json(
          codeLookup(u.searchParams.get('code_exact')!, cards, [ITEM, PLATE_CARD, BAR_CARD]),
        );
      }
      return json({ results: cards });
    }
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
  vi.spyOn(notify, 'warning');
});

afterEach(() => vi.restoreAllMocks());

it('lists the counts and creates a full count (Tam sayım on by default)', async () => {
  renderPage();
  expect(await screen.findByText('SAY-2026-0005')).toBeInTheDocument();
  const row = screen.getByText('SAY-2026-0005').closest('tr')!;
  expect(within(row).getByText('Sayımda')).toBeInTheDocument();
  expect(within(row).getByText('Tam sayım')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Yeni Sayım' }));
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Sayım' });
  const full = within(dialog).getByRole('checkbox', { name: 'Tam sayım' });
  expect(full).toBeChecked();
  expect(dialog).toHaveTextContent('sayılmayan stok işlendiğinde sıfırlanır');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Oluştur' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('SAY-2026-0005 oluşturuldu'));
  expect(posts('/warehouse/stock-counts/')[0]!.body).toMatchObject({
    warehouse_code: 'HAMMADDE',
    zero_uncounted: true,
    trial: false,
  });
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('sayim=5'));
});

it('a partial count is made by unticking Tam sayım', async () => {
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Yeni Sayım' }));
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Sayım' });
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Tam sayım' }));
  expect(dialog).toHaveTextContent('Kısmi sayım');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Oluştur' }));
  await waitFor(() => expect(posts('/warehouse/stock-counts/')).toHaveLength(1));
  expect(posts('/warehouse/stock-counts/')[0]!.body).toMatchObject({ zero_uncounted: false });
});

it('counts a shelf: picks the location (kept in the address) and adds a card line, blind', async () => {
  renderPage('/warehouse/counts?sayim=5');
  const progress = await screen.findByRole('table', { name: 'Konum ilerlemesi' });
  // Only Hammadde shelves; the plate rack and the empty Konumsuz are left out.
  expect(within(progress).getByText('R-01 · Raf 1')).toBeInTheDocument();
  expect(within(progress).getByText('R-02')).toBeInTheDocument();
  // R-02's plate lines are not card progress: no cards counted there yet.
  expect(
    within(within(progress).getByText('R-02').closest('tr')!).getByText('sayılmadı'),
  ).toBeInTheDocument();
  expect(within(progress).queryByText(/S-01/)).toBeNull();
  expect(within(progress).queryByText('Konumsuz')).toBeNull();
  expect(screen.getByText('Tam sayım')).toBeInTheDocument();

  fireEvent.click(within(progress).getByText('R-01 · Raf 1'));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('konum=4'));
  expect(await screen.findByText('CİVATA M12x40 DIN 933 8.8')).toBeInTheDocument();
  expect(gets('/5/lines/').some((c) => c.url.searchParams.get('location') === '4')).toBe(true);
  expect(screen.queryByRole('columnheader', { name: 'Sistem' })).toBeNull();
  expect(screen.queryByRole('columnheader', { name: 'Fark' })).toBeNull();

  const panel = screen.getByText('R-01 · Raf 1 rafında bulunanlar').closest('div')!.parentElement!;
  const add = within(panel).getByRole('button', { name: 'Ekle' });
  // Nothing to pick while the code is typed, nor for a wrong code or a plate card.
  await typeCode(panel, 'Stok kodu', '0018 0012', 'Kodu tam girin');
  expect(add).toBeDisabled();
  await typeCode(panel, 'Stok kodu', '0018 0012 0040 000 009', 'Bu kodda malzeme yok');
  expect(add).toBeDisabled();
  await typeCode(panel, 'Stok kodu', '0100 0000 0010 000 000', /Bu kod burada sayılmaz/);
  expect(add).toBeDisabled();
  // The whole code (spaces optional): exactly that card; Enter goes on to the quantity.
  const code = await typeCode(panel, 'Stok kodu', '001800120040000002', /— CİVATA M12x40/);
  expect(add).toBeEnabled();
  fireEvent.keyDown(code, { key: 'Enter' });
  const quantity = within(panel).getByLabelText('Sayılan');
  expect(quantity).toHaveFocus();
  fireEvent.change(quantity, { target: { value: '7' } });
  fireEvent.keyDown(quantity, { key: 'Enter' });
  await waitFor(() => expect(posts('/5/lines/')).toHaveLength(1));
  expect(posts('/5/lines/')[0]!.body).toEqual([{ item: 7, location: 4, counted_quantity: '7' }]);
  // Cleared and back on the code for the next card.
  await waitFor(() => expect(within(panel).getByLabelText('Stok kodu')).toHaveValue(''));
  expect(within(panel).getByLabelText('Stok kodu')).toHaveFocus();
});

/** Types a found card and its amount into a shelf's / box's entry panel and presses Enter. */
async function enterFound(title: string, amount: string) {
  const panel = (await screen.findByText(title)).closest('div')!.parentElement!;
  await typeCode(panel, 'Stok kodu', '0018 0012 0040 000 002', /— CİVATA M12x40/);
  const quantity = within(panel).getByLabelText('Sayılan');
  fireEvent.change(quantity, { target: { value: amount } });
  fireEvent.keyDown(quantity, { key: 'Enter' });
  return panel;
}

it('a code entered again on the same shelf never replaces the first amount: it asks, then adds on top', async () => {
  lineCounted = '5.000';
  renderPage('/warehouse/counts?sayim=5&konum=4');
  const panel = await enterFound('R-01 · Raf 1 rafında bulunanlar', '7');
  // The server is asked for this card's line on this shelf, and nothing is saved yet.
  const dialog = await screen.findByRole('dialog', { name: 'Bu kod zaten girilmiş' });
  const check = gets('/5/lines/').find((c) => c.url.searchParams.get('search'))!;
  expect(check.url.searchParams.get('search')).toBe('0018 0012 0040 000 002');
  expect(check.url.searchParams.get('location')).toBe('4');
  expect(dialog).toHaveTextContent(
    '0018 0012 0040 000 002 R-01 · Raf 1 rafında daha önce girilmiş',
  );
  expect(dialog).toHaveTextContent('Önce girilen: 5 (Ayşe');
  expect(dialog).toHaveTextContent('Şimdi girilen: 7');
  expect(dialog).toHaveTextContent('Toplam: 12');
  expect(posts('/5/lines/')).toHaveLength(0);

  // Vazgeç: nothing saved, and what was typed stays to be looked at.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Vazgeç' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(posts('/5/lines/')).toHaveLength(0);
  expect(within(panel).getByLabelText('Stok kodu')).toHaveValue('0018 0012 0040 000 002');
  expect(notify.success).not.toHaveBeenCalled();

  // Again, and this time on top: the line is saved with the total.
  fireEvent.click(within(panel).getByRole('button', { name: 'Ekle' }));
  const again = await screen.findByRole('dialog', { name: 'Bu kod zaten girilmiş' });
  fireEvent.click(within(again).getByRole('button', { name: 'Üstüne ekle (toplam 12)' }));
  await waitFor(() => expect(posts('/5/lines/')).toHaveLength(1));
  expect(posts('/5/lines/')[0]!.body).toEqual([{ item: 7, location: 4, counted_quantity: '12' }]);
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith(
      '0018 0012 0040 000 002: üstüne eklendi, toplam 12',
    ),
  );
  await waitFor(() => expect(within(panel).getByLabelText('Stok kodu')).toHaveValue(''));
});

it('a code entered again in the same job box asks too, and adds decimals exactly', async () => {
  warehouse = 'IS_EMRI';
  lineCounted = '0.100';
  renderPage('/warehouse/counts?sayim=5&is=24-118');
  await enterFound('24-118 · Vinç kutusunda bulunan, listede olmayan kart', '0.2');
  const dialog = await screen.findByRole('dialog', { name: 'Bu kod zaten girilmiş' });
  const check = gets('/5/lines/').find((c) => c.url.searchParams.get('search'))!;
  expect(check.url.searchParams.get('job_no')).toBe('24-118');
  expect(dialog).toHaveTextContent('24-118 · Vinç kutusunda daha önce girilmiş');
  expect(posts('/5/lines/')).toHaveLength(0);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Üstüne ekle (toplam 0,3)' }));
  await waitFor(() => expect(posts('/5/lines/')).toHaveLength(1));
  expect(posts('/5/lines/')[0]!.body).toEqual([
    { item: 7, job_no: '24-118', counted_quantity: '0.3' },
  ]);
});

it('does not add on top of an amount that changed while the question was open', async () => {
  lineCounted = '5.000';
  renderPage('/warehouse/counts?sayim=5&konum=4');
  await enterFound('R-01 · Raf 1 rafında bulunanlar', '7');
  const dialog = await screen.findByRole('dialog', { name: 'Bu kod zaten girilmiş' });
  // Someone else corrects the line meanwhile: 12 would be wrong now.
  lineCounted = '6.000';
  fireEvent.click(within(dialog).getByRole('button', { name: 'Üstüne ekle (toplam 12)' }));
  await waitFor(() =>
    expect(notify.warning).toHaveBeenCalledWith(
      '0018 0012 0040 000 002 satırı az önce değişti. Listeyi kontrol edip yeniden deneyin',
    ),
  );
  expect(posts('/5/lines/')).toHaveLength(0);
});

it('adds nothing when the line could not be checked first', async () => {
  lineCheckError = true;
  renderPage('/warehouse/counts?sayim=5&konum=4');
  await enterFound('R-01 · Raf 1 rafında bulunanlar', '7');
  await waitFor(() =>
    expect(notify.error).toHaveBeenCalledWith('Satır kontrol edilemedi, kart eklenmedi: Hata'),
  );
  expect(posts('/5/lines/')).toHaveLength(0);
  expect(notify.success).not.toHaveBeenCalled();
});

it('the unassigned box is checked as its own box: a line in another job is not asked about', async () => {
  warehouse = 'IS_EMRI';
  lineCounted = '0.000';
  renderPage('/warehouse/counts?sayim=5&is=none');
  const panel = (await screen.findByText(/kutusunda bulunan, listede olmayan kart/)).closest(
    'div',
  )!.parentElement!;
  await typeCode(panel, 'Stok kodu', '0018 0012 0040 000 002', /— CİVATA M12x40/);
  fireEvent.change(within(panel).getByLabelText('Sayılan'), { target: { value: '3' } });
  fireEvent.click(within(panel).getByRole('button', { name: 'Ekle' }));
  // The fake backend's one line is in job 24-118, not in the unassigned box: no question here.
  await waitFor(() => expect(posts('/5/lines/')).toHaveLength(1));
  expect(
    gets('/5/lines/')
      .find((c) => c.url.searchParams.get('search'))!
      .url.searchParams.get('job_no'),
  ).toBe('none');
  expect(posts('/5/lines/')[0]!.body).toEqual([{ item: 7, job_no: '', counted_quantity: '3' }]);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('an earlier "Yok" (0) on the shelf asks too, and the add button does not hold the focus', async () => {
  lineCounted = '0.000';
  renderPage('/warehouse/counts?sayim=5&konum=4');
  await enterFound('R-01 · Raf 1 rafında bulunanlar', '3');
  const dialog = await screen.findByRole('dialog', { name: 'Bu kod zaten girilmiş' });
  expect(dialog).toHaveTextContent('Önce girilen: 0');
  expect(dialog).toHaveTextContent('Toplam: 3');
  // Whatever holds the focus when the question opens, it is not the add button.
  expect(within(dialog).getByRole('button', { name: 'Üstüne ekle (toplam 3)' })).not.toHaveFocus();
  expect(posts('/5/lines/')).toHaveLength(0);
});

it('a second Enter while a found card is being added does not enter it twice', async () => {
  renderPage('/warehouse/counts?sayim=5&konum=4');
  const panel = await enterFound('R-01 · Raf 1 rafında bulunanlar', '7');
  fireEvent.keyDown(within(panel).getByLabelText('Sayılan'), { key: 'Enter' });
  await waitFor(() => expect(posts('/5/lines/')).toHaveLength(1));
  await waitFor(() => expect(within(panel).getByLabelText('Stok kodu')).toHaveValue(''));
  expect(posts('/5/lines/')).toHaveLength(1);
  expect(gets('/5/lines/').filter((c) => c.url.searchParams.get('search'))).toHaveLength(1);
});

it('saves a typed count on its own shelf line, and "Yok" saves 0', async () => {
  renderPage('/warehouse/counts?sayim=5&konum=4');
  const input = await screen.findByLabelText('Sayılan 0018 0012 0040 000 002');
  fireEvent.change(input, { target: { value: '5' } });
  fireEvent.blur(input);
  await waitFor(() => expect(posts('/5/lines/')).toHaveLength(1));
  expect(posts('/5/lines/')[0]!.body).toEqual([
    { item: 7, job_no: '', location: 4, counted_quantity: '5' },
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Yok 0018 0012 0040 000 002' }));
  await waitFor(() => expect(posts('/5/lines/')).toHaveLength(2));
  expect(posts('/5/lines/')[1]!.body).toEqual([
    { item: 7, job_no: '', location: 4, counted_quantity: '0' },
  ]);
});

it('sends a counted shelf to approval; it is locked while it waits', async () => {
  shelfDone = true;
  renderPage('/warehouse/counts?sayim=5&konum=4');
  await screen.findByLabelText('Sayılan 0018 0012 0040 000 002');
  fireEvent.click(screen.getByRole('button', { name: 'Onaya Gönder' }));
  const dialog = await screen.findByRole('dialog', { name: 'Onaya Gönder' });
  expect(dialog).toHaveTextContent('R-01 · Raf 1 rafı (1 satır)');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Evet, Gönder' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('R-01 · Raf 1 rafı onaya gönderildi'),
  );
  expect(posts('/5/submit-part/')[0]!.body).toEqual({ key: 'loc:4' });
  // Waiting for approval: no inputs, no adding on that shelf; the progress table says so.
  await waitFor(() => expect(screen.queryByLabelText('Sayılan 0018 0012 0040 000 002')).toBeNull());
  expect(screen.queryByRole('button', { name: 'Onaya Gönder' })).toBeNull();
  expect(screen.queryByText('R-01 · Raf 1 rafında bulunanlar')).toBeNull();
  const shelf = within(screen.getByRole('table', { name: 'Konum ilerlemesi' }))
    .getByText('R-01 · Raf 1')
    .closest('tr')!;
  expect(shelf).toHaveTextContent('Onayda');
});

it('asks before removing a line: Vazgeç keeps it, Evet removes it', async () => {
  renderPage('/warehouse/counts?sayim=5&konum=4');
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

it('creates a Sac föyü (codes of the count year) and types in a reserved code', async () => {
  renderPage('/warehouse/counts?sayim=5');
  fireEvent.click(await screen.findByRole('tab', { name: /^Sac/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Yeni Sac Föyü' }));
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Sac Föyü' });
  // The count date's year and the next.
  const year = within(dialog).getByRole('combobox', { name: 'Kod yılı' });
  expect(year).toHaveValue('2026 (S26-…)');
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Adet' }), {
    target: { value: '3' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Föyü Aç' }));
  await waitFor(() => expect(posts('/5/sheets/')).toHaveLength(1));
  expect(posts('/5/sheets/')[0]!.body).toEqual({ kind: 'plate', code_count: 3, code_year: 2026 });
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('Sac föyü 1 açıldı: S26-00101 – S26-00103'),
  );
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('foy=21'));

  // The föy's entry: its codes, none used yet, and a row typed in from the paper.
  const codes = await screen.findByRole('list', { name: 'Föyün kodları' });
  expect(within(codes).getAllByText(/^S26-001/)).toHaveLength(3);
  expect(screen.getByTestId('sheet-codes-used')).toHaveTextContent('0 / 3 kod kullanıldı');
  const code = screen.getByRole('textbox', { name: 'Kod' });
  fireEvent.change(code, { target: { value: 's26-00102' } });
  expect(code).toHaveValue('S26-00102');
  expect(
    within(codes).getByRole('button', { name: 'S26-00102 boş, Kod alanına yaz' }),
  ).toHaveAttribute('aria-pressed', 'true');
  // A click on a free code writes it into Kod.
  fireEvent.click(within(codes).getByRole('button', { name: 'S26-00101 boş, Kod alanına yaz' }));
  expect(code).toHaveValue('S26-00101');
  expect(screen.getByText('Föyün kodu: yeni sac')).toBeInTheDocument();
  const entry = code.closest('.mantine-Paper-root') as HTMLElement;
  // A boy code is not a plate card; the whole plate code is.
  await typeCode(entry, 'Stok kodu', '0008 0080 0050 005 000', /Bu kod sac kartı değil/);
  await typeCode(entry, 'Stok kodu', '0100 0000 0010 000 000', /— 10 mm ST 37-2 SAC/);
  fireEvent.change(within(entry).getByLabelText('En (mm)'), { target: { value: '1000' } });
  const length = within(entry).getByLabelText('Boy (mm)');
  fireEvent.change(length, { target: { value: '2000' } });
  fireEvent.keyDown(length, { key: 'Enter' });
  await waitFor(() => expect(posts('/5/piece-lines/')).toHaveLength(1));
  expect(posts('/5/piece-lines/')[0]!.body).toEqual([
    {
      code: 'S26-00101',
      sheet: 21,
      counted_quantity: 1,
      item: 10,
      width_mm: '1000',
      length_mm: '2000',
      shape: 'rectangle',
      location: 8,
    },
  ]);
  expect(gets('/5/piece-lines/').some((c) => c.url.searchParams.get('sheet') === '21')).toBe(true);
});

it('prints a Sac föyü with the codes pre-printed and the blank columns', async () => {
  sheets = [sheet({})];
  const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
  renderPage('/warehouse/counts?sayim=5&sekme=plate');
  fireEvent.click(await screen.findByRole('button', { name: 'Föy 1 yazdır' }));
  await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
  const paper = screen.getByTestId('count-sheet-print');
  expect(paper).toHaveTextContent('Sac Sayım Föyü');
  expect(paper).toHaveTextContent('SAY-2026-0005');
  expect(paper).toHaveTextContent('S-01 · Sac rafı');
  expect(paper).toHaveTextContent('Mevcut kod (varsa)');
  expect(paper).toHaveTextContent('Sacın üzerinde kod yoksa bu satırdaki kodu sacın üzerine yazın');
  expect(
    within(paper)
      .getAllByTestId('plate-sheet-row')
      .map((r) => r.children[1]!.textContent),
  ).toEqual(['S26-00101', 'S26-00102', 'S26-00103']);
});

it('types in a Boy föyü: the length in metres is sent in mm', async () => {
  sheets = [
    sheet({
      id: 22,
      kind: 'boy',
      kind_label: 'Boy',
      location: 9,
      location_code: 'B-01',
      location_name: null,
      codes: [],
      code_year: null,
      code_first: null,
      code_last: null,
      rows: 25,
    }),
  ];
  renderPage('/warehouse/counts?sayim=5&sekme=boy&foy=22');
  const length = await screen.findByLabelText('Boy (m)');
  const entry = length.closest('.mantine-Paper-root') as HTMLElement;
  await typeCode(entry, 'Stok kodu', '0008 0080 0050 005 000', /— KUTU 80\*50\*5/);
  fireEvent.change(length, { target: { value: '2,5' } });
  const quantity = within(entry).getByLabelText('Adet');
  fireEvent.change(quantity, { target: { value: '4' } });
  fireEvent.keyDown(quantity, { key: 'Enter' });
  await waitFor(() => expect(posts('/5/piece-lines/')).toHaveLength(1));
  expect(posts('/5/piece-lines/')[0]!.body).toEqual([
    { sheet: 22, item: 12, length_mm: '2500', counted_quantity: 4, location: 9 },
  ]);
});

it('a Boy föyü takes a 100 m coil on a card whose name says KANGAL, on no other card', async () => {
  const COIL_CARD = pieceCard(13, '0011 0008 0001 000 000', '8*1 BORU (KANGAL)', 'boy');
  const base = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) => {
    const u = new URL(String(url), 'https://api.test');
    if (u.pathname === '/warehouse/pieces/cards/' && u.searchParams.has('code_exact')) {
      return json(codeLookup(u.searchParams.get('code_exact')!, [BAR_CARD, COIL_CARD]));
    }
    return base(url, init);
  });
  sheets = [
    sheet({
      id: 22,
      kind: 'boy',
      kind_label: 'Boy',
      location: 9,
      location_code: 'B-01',
      location_name: null,
      codes: [],
      code_year: null,
      code_first: null,
      code_last: null,
      rows: 25,
    }),
  ];
  renderPage('/warehouse/counts?sayim=5&sekme=boy&foy=22');
  const length = await screen.findByLabelText('Boy (m)');
  const entry = length.closest('.mantine-Paper-root') as HTMLElement;
  const quantity = within(entry).getByLabelText('Adet');
  // A box profile of 100 m is a typing mistake: refused, and told what a coil needs.
  await typeCode(entry, 'Stok kodu', BAR_CARD.code, /— KUTU 80\*50\*5/);
  fireEvent.change(length, { target: { value: '100' } });
  fireEvent.change(quantity, { target: { value: '2' } });
  fireEvent.keyDown(quantity, { key: 'Enter' });
  expect(notify.warning).toHaveBeenCalledWith(
    'Boy 100 m olamaz; en fazla 20 m girilebilir. Boy metre girilir: 100 mm ise 0,1 yazın. ' +
      'Kangal ise stok kartının adında "KANGAL" yazmalı.',
  );
  expect(posts('/5/piece-lines/')).toHaveLength(0);
  // The coil card takes it.
  await typeCode(entry, 'Stok kodu', COIL_CARD.code, /— 8\*1 BORU \(KANGAL\)/);
  fireEvent.keyDown(quantity, { key: 'Enter' });
  await waitFor(() => expect(posts('/5/piece-lines/')).toHaveLength(1));
  expect(posts('/5/piece-lines/')[0]!.body).toEqual([
    { sheet: 22, item: 13, length_mm: '100000', counted_quantity: 2, location: 9 },
  ]);
});

it('hands the count in for review, showing the backend reason when it refuses', async () => {
  submitError = '1 satırda sayılan miktar girilmemiş: 0018 0012 0040 000 002';
  renderPage('/warehouse/counts?sayim=5');
  await screen.findByRole('table', { name: 'Konum ilerlemesi' });
  fireEvent.click(screen.getByRole('button', { name: 'Kontrole Gönder' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, Gönder' }));
  await waitFor(() => expect(notify.error).toHaveBeenCalledWith(submitError));

  submitError = null;
  fireEvent.click(screen.getByRole('button', { name: 'Kontrole Gönder' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, Gönder' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('SAY-2026-0005 kontrole gönderildi'),
  );
  // Not an approver: the count now waits, read-only, with no Kontrol tab.
  expect(await screen.findByText(/Kontrolde, onay bekliyor/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Kontrole Gönder' })).toBeNull();
});

it('at review, someone who does not approve gets no Kontrol tab and no system side', async () => {
  status = 'review';
  renderPage('/warehouse/counts?sayim=5&sekme=review&konum=4');
  expect(await screen.findByText(/Kontrolde, onay bekliyor/)).toBeInTheDocument();
  await screen.findByText('CİVATA M12x40 DIN 933 8.8');
  expect(screen.queryByRole('tab', { name: 'Kontrol' })).toBeNull();
  expect(gets('/5/review/')).toHaveLength(0);
  expect(screen.queryByRole('columnheader', { name: 'Sistem' })).toBeNull();
  expect(screen.queryByLabelText('Sayılan 0018 0012 0040 000 002')).toBeNull();
  for (const name of ['Kontrole Gönder', 'Tekrar Saydır', 'İşle', 'İptal']) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
});

it('an approver at review sends counted and missing rows of every kind back to count', async () => {
  status = 'review';
  canApprove = true;
  renderPage('/warehouse/counts?sayim=5');
  // Kontrol opens by itself, with the full-count note above İşle.
  expect(await screen.findByText(/sayılmayan stok işlendiğinde sıfırlanır/)).toBeInTheDocument();
  const counted = (await screen.findByText('CİVATA M12x40 DIN 933 8.8')).closest('tr')!;
  expect(within(counted).getByText('+3')).toBeInTheDocument();
  expect(within(counted).getByText('Farklı')).toBeInTheDocument();
  const missing = screen.getByText('CİVATA M16').closest('tr')!;
  expect(within(missing).getByText('Sayılmadı')).toBeInTheDocument();

  expect(screen.getByRole('button', { name: 'Tekrar Saydır' })).toBeDisabled();
  fireEvent.click(within(counted).getByRole('checkbox', { name: 'Satırı seç' }));
  fireEvent.click(within(missing).getByRole('checkbox', { name: 'Satırı seç' }));

  // Status filter asks the backend.
  fireEvent.click(screen.getByText(/^Sayılmadı \(1\)$/));
  await waitFor(() =>
    expect(gets('/5/review/').some((c) => c.url.searchParams.get('status') === 'missing')).toBe(
      true,
    ),
  );

  fireEvent.click(screen.getByRole('tab', { name: /^Sac \(1 farklı/ }));
  const plate = (await screen.findByText('S26-00042')).closest('tr')!;
  fireEvent.click(within(plate).getByRole('checkbox', { name: 'Satırı seç' }));
  fireEvent.click(screen.getByRole('tab', { name: /^Boy \(1 farklı/ }));
  const bar = (await screen.findByText('KUTU 80*50*5')).closest('tr')!;
  expect(within(bar).getByText('1 adet kesime / talebe ayrılmış, sıfırlanmaz')).toBeInTheDocument();
  fireEvent.click(within(bar).getByRole('checkbox', { name: 'Satırı seç' }));

  fireEvent.click(screen.getByRole('button', { name: 'Tekrar Saydır (4)' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, Tekrar Saydır' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('4 satır tekrar sayıma gönderildi'),
  );
  expect(posts('/5/recount/')[0]!.body).toEqual({
    line_ids: [31],
    missing_cards: [{ item: 8, job_no: '' }],
    missing_pieces: [55],
    missing_bars: [{ item: 12, length_mm: '3000.0', job_no: '' }],
  });
});

it.each([
  ['Kartlar', ['CİVATA M12x40 DIN 933 8.8', 'CİVATA M16'], ['CİVATA M16']],
  ['Sac', ['S26-00042'], ['S26-00042']],
  ['Boy', ['KUTU 80*50*5'], ['KUTU 80*50*5']],
])(
  'Kontrol · %s: Farklı, Sayılmadı and Hepsi each show their rows',
  async (tab, every, missing) => {
    status = 'review';
    canApprove = true;
    renderPage('/warehouse/counts?sayim=5');
    fireEvent.click(await screen.findByRole('tab', { name: new RegExp(`^${tab} \\(1 farklı`) }));
    await screen.findByText(every[0]!);
    const filter = within(screen.getByRole('radiogroup', { name: 'Durum süzgeci' }));
    const shows = (texts: string[]) =>
      waitFor(() => {
        const bodyRows = screen.getAllByRole('checkbox', { name: 'Satırı seç' });
        expect(bodyRows).toHaveLength(texts.length);
        for (const text of texts) expect(screen.getByText(text)).toBeInTheDocument();
      });
    await shows(every);
    fireEvent.click(filter.getByText(/^Sayılmadı/));
    await shows(missing);
    fireEvent.click(filter.getByText(/^Farklı/));
    await shows(every);
    fireEvent.click(filter.getByText(/^Hepsi/));
    await shows(every);
  },
);

it('a filter the backend refuses says so instead of "no rows", and Hepsi still works', async () => {
  status = 'review';
  canApprove = true;
  reviewError = { status: ['Select a valid choice.'] };
  renderPage('/warehouse/counts?sayim=5');
  await screen.findByText('CİVATA M16');
  fireEvent.click(screen.getByText(/^Sayılmadı \(1\)$/));
  expect(await screen.findByText(/Satırlar yüklenemedi/)).toBeInTheDocument();
  expect(screen.queryByText('Bu süzgece uyan satır yok')).toBeNull();
  expect(notify.error).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText(/^Hepsi \(2\)$/));
  expect(await screen.findByText('CİVATA M16')).toBeInTheDocument();
  expect(screen.queryByText(/Satırlar yüklenemedi/)).toBeNull();
});

it('an approver posts the count from Kontrol after the confirm', async () => {
  status = 'review';
  canApprove = true;
  renderPage('/warehouse/counts?sayim=5');
  await screen.findByText('CİVATA M16');
  fireEvent.click(screen.getByRole('button', { name: 'İşle' }));
  const dialog = await screen.findByRole('dialog', { name: 'Sayımı İşle' });
  expect(dialog).toHaveTextContent('1 satır sınır üstü');
  expect(dialog).toHaveTextContent('Tam sayım');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Evet, İşle' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('SAY-2026-0005 işlendi'));
  expect(posts('/5/post/')).toHaveLength(1);
  // Posted: Kontrol stays for everyone, read-only.
  await waitFor(() => expect(screen.queryByRole('button', { name: 'İşle' })).toBeNull());
  expect(screen.getByRole('tab', { name: 'Kontrol' })).toBeInTheDocument();
  expect(screen.queryByRole('checkbox', { name: 'Satırı seç' })).toBeNull();
});

it('a trial is made by ticking Deneme sayımı, and is marked in the list and on its page', async () => {
  trial = true;
  renderPage();
  const row = (await screen.findByText('DENEME-2026-0001')).closest('tr')!;
  expect(within(row).getByText('Deneme · Tam sayım')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Yeni Sayım' }));
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Sayım' });
  const box = within(dialog).getByRole('checkbox', { name: 'Deneme sayımı' });
  expect(box).not.toBeChecked();
  fireEvent.click(box);
  expect(dialog).toHaveTextContent('stok hiçbir adımda değişmez');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Oluştur' }));
  await waitFor(() => expect(posts('/warehouse/stock-counts/')).toHaveLength(1));
  expect(posts('/warehouse/stock-counts/')[0]!.body).toMatchObject({ trial: true });
  expect(await screen.findByText('DENEME SAYIMI')).toBeInTheDocument();
});

it('a trial is tried from Kontrol: it stays there and says what would change', async () => {
  trial = true;
  status = 'review';
  canApprove = true;
  const kind = { before: 0, after: 0, zeroed: 0, increased: 0, decreased: 0, new: 0 };
  tryOutcome = {
    ok: true,
    error: '',
    seconds: 95.4,
    at: '2026-12-23T18:00:00Z',
    by: 'Şef',
    cards: { ...kind, before: 4729, after: 31, zeroed: 4698 },
    plate: { ...kind, before: 702, after: 5 },
    boy: { ...kind, before: 360, after: 4 },
  };
  renderPage('/warehouse/counts?sayim=5');
  await screen.findByText('CİVATA M16');
  expect(screen.queryByRole('button', { name: 'İşle' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'İşlemeyi Dene' }));
  const dialog = await screen.findByRole('dialog', { name: 'İşlemeyi Dene' });
  expect(dialog).toHaveTextContent('stok değişmez');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Evet, Dene' }));
  const table = await screen.findByRole('table', { name: 'Deneme sonucu' });
  expect(within(table).getByText('Stoklu kart').closest('tr')).toHaveTextContent('4.729314.698');
  expect(screen.getByText(/1 dk 35 sn sürdü/)).toBeInTheDocument();
  expect(notify.success).toHaveBeenCalledWith('DENEME-2026-0001 denendi, stok değişmedi');
  expect(screen.getByRole('button', { name: 'İşlemeyi Dene' })).toBeInTheDocument();
});

it('a trial that could not be posted says why', async () => {
  trial = true;
  status = 'review';
  canApprove = true;
  tryOutcome = {
    ok: false,
    error: 'S-01 pasif; başka konum seçin.',
    seconds: 3,
    at: '2026-12-23T18:00:00Z',
    by: 'Şef',
  };
  renderPage('/warehouse/counts?sayim=5');
  await screen.findByText('CİVATA M16');
  fireEvent.click(screen.getByRole('button', { name: 'İşlemeyi Dene' }));
  const dialog = await screen.findByRole('dialog', { name: 'İşlemeyi Dene' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Evet, Dene' }));
  expect(await screen.findByText('Son deneme: gerçek sayım işlenemezdi')).toBeInTheDocument();
  expect(notify.error).toHaveBeenCalledWith('S-01 pasif; başka konum seçin.');
  expect(screen.queryByRole('table', { name: 'Deneme sonucu' })).toBeNull();
});

it("a trial's föy says so and does not tell anyone to write its codes on sheets", async () => {
  trial = true;
  sheets = [sheet({})];
  vi.spyOn(window, 'print').mockImplementation(() => {});
  renderPage('/warehouse/counts?sayim=5&sekme=plate');
  fireEvent.click(await screen.findByRole('button', { name: 'Föy 1 yazdır' }));
  const paper = await screen.findByTestId('count-sheet-print');
  expect(paper).toHaveTextContent('DENEME · Sac Sayım Föyü');
  expect(paper).toHaveTextContent('kodları sacların üzerine yazmayın');
  expect(paper).not.toHaveTextContent('satırdaki kodu sacın üzerine yazın');
});

it('İş Emri is counted box by box: a job is opened, filled, its föy printed', async () => {
  warehouse = 'IS_EMRI';
  const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
  renderPage('/warehouse/counts?sayim=5');
  const boxes = await screen.findByRole('table', { name: 'İş kutuları' });
  expect(screen.getByRole('tab', { name: /İş Kutuları/ })).toHaveAttribute('aria-selected', 'true');
  // No plates in İş Emri, and no shelves.
  expect(screen.queryByRole('tab', { name: /Sac/ })).toBeNull();
  expect(screen.queryByRole('table', { name: 'Konum ilerlemesi' })).toBeNull();
  expect(within(boxes).getByText('Atanmamış')).toBeInTheDocument();
  const job = within(boxes).getByText('24-118').closest('tr')!;
  expect(job).toHaveTextContent('Vinç');
  expect(job).toHaveTextContent('2 kart · 1 boy');
  expect(job).toHaveTextContent('açılmadı');

  fireEvent.click(job);
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('is=24-118'));
  await screen.findByText('CİVATA M12x40 DIN 933 8.8');
  expect(gets('/5/lines/').at(-1)!.url.searchParams.get('job_no')).toBe('24-118');
  expect(gets('/5/piece-lines/').at(-1)!.url.searchParams.get('job_no')).toBe('24-118');

  fireEvent.click(screen.getByRole('button', { name: 'Kutunun Listesini Getir' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('2 kart, 1 boy satırı eklendi'));
  expect(posts('/5/job-box/')[0]!.body).toEqual({ job_no: '24-118' });

  fireEvent.click(screen.getByRole('button', { name: 'Föy Yazdır' }));
  await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
  expect(posts('/5/sheets/')[0]!.body).toEqual({ kind: 'job', job_no: '24-118', rows: 6 });
  const paper = screen.getByTestId('job-sheet');
  expect(paper).toHaveTextContent('İş Emri Sayım Föyü');
  expect(paper).toHaveTextContent('24-118 · Vinç');
  expect(paper).toHaveTextContent('CİVATA M12x40 DIN 933 8.8');
  // Blind: no system quantity (only the "Sisteme giren" signature).
  expect(paper).not.toHaveTextContent(/Sistem(?!e giren)/);
  expect(within(paper).getAllByTestId('job-sheet-extra')).toHaveLength(6);

  // The unassigned stock is a box too: ?is=none asks for job_no=none.
  fireEvent.click(within(boxes).getByText('Atanmamış'));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('is=none'));
  await waitFor(() =>
    expect(gets('/5/lines/').at(-1)!.url.searchParams.get('job_no')).toBe('none'),
  );

  // Kartlar still lists every line, by job.
  fireEvent.click(screen.getByRole('tab', { name: /Kartlar/ }));
  const row = (await screen.findByText('CİVATA M12x40 DIN 933 8.8')).closest('tr')!;
  expect(within(row).getByText('24-118')).toBeInTheDocument();
});

it('lists an active job with no stock, apart from the boxes to count, and can hide it', async () => {
  warehouse = 'IS_EMRI';
  activeJob = true;
  renderPage('/warehouse/counts?sayim=5');
  const boxes = await screen.findByRole('table', { name: 'İş kutuları' });
  const job = within(boxes).getByText('24-200').closest('tr')!;
  expect(job).toHaveTextContent('Konveyör');
  expect(job).toHaveTextContent('stok yok');
  expect(job).toHaveTextContent('açılmadı');
  // Two boxes hold stock; the empty job is not one of the boxes to count.
  expect(screen.getByText('0 / 2 kutu sayıldı · 1 aktif işte stok yok')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('checkbox', { name: 'Stoksuz işleri gizle' }));
  expect(within(boxes).queryByText('24-200')).toBeNull();
  expect(within(boxes).getByText('24-118')).toBeInTheDocument();
  // Hidden, it is still found by its number.
  fireEvent.change(screen.getByRole('textbox', { name: 'İş kutusu ara' }), {
    target: { value: '24-200' },
  });
  expect(within(boxes).getByText('24-200')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: 'İş kutusu ara' }), {
    target: { value: '' },
  });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Stoksuz işleri gizle' }));

  // Its box opens like any other, for what is found in it.
  fireEvent.click(within(boxes).getByText('24-200'));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('is=24-200'));
  expect(
    await screen.findByText('24-200 · Konveyör kutusunda bulunan, listede olmayan kart'),
  ).toBeInTheDocument();
});

it('says nothing about empty jobs when every listed job holds stock', async () => {
  warehouse = 'IS_EMRI';
  renderPage('/warehouse/counts?sayim=5');
  await screen.findByRole('table', { name: 'İş kutuları' });
  expect(screen.getByText('0 / 2 kutu sayıldı')).toBeInTheDocument();
  expect(screen.queryByRole('checkbox', { name: 'Stoksuz işleri gizle' })).toBeNull();
});

describe('someone who only keys a count in (enter_stock_count)', () => {
  beforeEach(() => {
    granted.clear();
    granted.add('enter_stock_count');
  });

  it('does not start a count', async () => {
    renderPage();
    expect(await screen.findByText('SAY-2026-0005')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yeni Sayım' })).toBeNull();
  });

  it('enters a shelf and sends it to approval, but does not hand in or cancel the count', async () => {
    shelfDone = true;
    renderPage('/warehouse/counts?sayim=5&konum=4');
    const input = await screen.findByLabelText('Sayılan 0018 0012 0040 000 002');
    fireEvent.change(input, { target: { value: '12' } });
    fireEvent.blur(input);
    await waitFor(() => expect(posts('/5/lines/')).toHaveLength(1));
    expect(
      screen.getByRole('button', { name: /0018 0012 0040 000 002.*satırını kaldır/ }),
    ).toBeEnabled();
    for (const name of ['Kontrole Gönder', 'İptal']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Onaya Gönder' }));
    const dialog = await screen.findByRole('dialog', { name: 'Onaya Gönder' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Evet, Gönder' }));
    await waitFor(() => expect(posts('/5/submit-part/')[0]!.body).toEqual({ key: 'loc:4' }));
  });

  it('types a föy in but does not make or remove one', async () => {
    sheets = [sheet({})];
    renderPage('/warehouse/counts?sayim=5&sekme=plate');
    expect(await screen.findByRole('button', { name: 'Föy 1 gir' })).toHaveTextContent('Gir');
    expect(screen.queryByRole('button', { name: 'Yeni Sac Föyü' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Föy 1 sil' })).toBeNull();
  });
});

describe('Geçmiş (the entry history)', () => {
  it('lists every step with who did it, the amount before and after, newest first', async () => {
    canApprove = true;
    renderPage('/warehouse/counts?sayim=5');
    await screen.findByRole('table', { name: 'Konum ilerlemesi' });
    // Nothing is asked for until the tab is opened.
    expect(gets('/5/history/')).toHaveLength(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Geçmiş' }));

    const fixed = (await screen.findByText('Düzeltildi')).closest('tr')!;
    expect(within(fixed).getByText('Mehmet Demir')).toBeInTheDocument();
    expect(within(fixed).getByText('40 adet')).toBeInTheDocument();
    // Whose amount was replaced stands under the old amount.
    expect(within(fixed).getByText('Ayşe Yılmaz')).toBeInTheDocument();
    expect(within(fixed).getByText('38 adet')).toBeInTheDocument();
    expect(within(fixed).getByText('R-01')).toBeInTheDocument();

    // A line that was removed is still here, with what it held and where it was.
    const removed = screen.getByText('Satır kaldırıldı').closest('tr')!;
    expect(within(removed).getByText('SAC-0007 · 1500 × 3000 mm')).toBeInTheDocument();
    expect(within(removed).getByText('Föy 2')).toBeInTheDocument();
    expect(within(removed).getByText('1 adet')).toBeInTheDocument();

    const first = screen.getByText('Girildi').closest('tr')!;
    expect(within(first).getByText('40 adet')).toBeInTheDocument();
    // The person stands once on their own row, not again under an old amount.
    expect(within(first).getAllByText('Ayşe Yılmaz')).toHaveLength(1);
    const asked = gets('/5/history/').at(-1)!.url.searchParams;
    expect([asked.get('page'), asked.get('page_size')]).toEqual(['1', '50']);
    const order = screen
      .getAllByText(/^(Satır kaldırıldı|Düzeltildi|Girildi)$/)
      .map((el) => el.textContent);
    expect(order).toEqual(['Satır kaldırıldı', 'Düzeltildi', 'Girildi']);
  });

  it('Düzeltmeler leaves the first entries out, and the search goes to the server', async () => {
    canApprove = true;
    renderPage('/warehouse/counts?sayim=5&sekme=history');
    await screen.findByText('Girildi');
    fireEvent.click(screen.getByText('Düzeltmeler'));
    await waitFor(() => expect(screen.queryByText('Girildi')).toBeNull());
    expect(screen.getByText('Düzeltildi')).toBeInTheDocument();
    expect(gets('/5/history/').at(-1)!.url.searchParams.get('corrections')).toBe('true');

    fireEvent.change(screen.getByLabelText('Geçmişte ara'), { target: { value: ' R-01 ' } });
    await waitFor(() =>
      expect(gets('/5/history/').at(-1)!.url.searchParams.get('search')).toBe('R-01'),
    );
  });

  it('is kept from whoever counts while the count is open: a send-back must be counted afresh', async () => {
    renderPage('/warehouse/counts?sayim=5&sekme=history');
    await screen.findByRole('table', { name: 'Konum ilerlemesi' });
    expect(screen.queryByRole('tab', { name: 'Geçmiş' })).toBeNull();
    expect(gets('/5/history/')).toHaveLength(0);
  });

  it('names a plate or bar on no föy Föysüz, a card on no shelf Konumsuz', () => {
    const row = (over: Record<string, unknown>) =>
      ({ ...entry({ location: null, location_code: '' }), ...over }) as unknown as CountEntry;
    expect(entryPlace(row({ kind: 'piece' }), false)).toBe('Föysüz');
    expect(entryPlace(row({ kind: 'card' }), false)).toBe('Konumsuz');
    expect(entryPlace(row({ kind: 'card', job_no: '24-118' }), false)).toBe('İş 24-118');
  });

  it('opens to everyone once the count is closed, also on an İş Emri count', async () => {
    granted.clear();
    granted.add('enter_stock_count');
    status = 'posted';
    warehouse = 'IS_EMRI';
    renderPage('/warehouse/counts?sayim=5&sekme=history');
    const first = (await screen.findByText('Girildi')).closest('tr')!;
    // İş Emri: the job box is always named, also the unassigned stock.
    expect(within(first).getByText('R-01 · İş atanmamış')).toBeInTheDocument();
  });

  it('a failed load does not read as an empty history', async () => {
    canApprove = true;
    historyError = true;
    renderPage('/warehouse/counts?sayim=5&sekme=history');
    expect(
      await screen.findByText(/Geçmiş yüklenemedi, kayıt olmadığı anlamına gelmez/),
    ).toBeInTheDocument();
    expect(notify.error).toHaveBeenCalledWith('Sunucu hatası');
  });
});

describe('cancelling a count', () => {
  it('is not offered to the warehouse while it counts', async () => {
    renderPage('/warehouse/counts?sayim=5');
    await screen.findByRole('table', { name: 'Konum ilerlemesi' });
    expect(screen.getByRole('button', { name: 'Kontrole Gönder' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'İptal' })).toBeNull();
  });

  it('is offered to whoever approves, also while it is being counted', async () => {
    canApprove = true;
    renderPage('/warehouse/counts?sayim=5');
    await screen.findByRole('table', { name: 'Konum ilerlemesi' });
    fireEvent.click(screen.getByRole('button', { name: 'İptal' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Evet, İptal Et' }));
    await waitFor(() => expect(posts('/5/cancel/')).toHaveLength(1));
  });
});
