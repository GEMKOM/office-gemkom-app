import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { CountApprovalsPage } from './CountApprovalsPage';

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  isAdmin: () => false,
  isSuperuser: () => false,
  hasPerm: (code: string) => code === 'access_warehouse',
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

let partStatus = 'review';
let canApprove = true;
// Whether the backend says it can open a part again without emptying it.
let reopensParts: boolean | undefined = true;

const PART = () => ({
  key: 'loc:4',
  label: 'R-01 · Raf 1',
  status: partStatus,
  status_label: partStatus === 'review' ? 'Onayda' : 'Onaylandı',
  note: '',
  submitted_by_name: 'Ayşe',
  submitted_at: '2026-12-08T09:00:00Z',
  decided_by_name: partStatus === 'approved' ? 'Şef' : null,
  decided_at: partStatus === 'approved' ? '2026-12-08T10:00:00Z' : null,
});

const COUNT = () => ({
  id: 5,
  number: 'SAY-2026-0005',
  warehouse: 1,
  warehouse_code: 'HAMMADDE',
  warehouse_name: 'Hammadde Deposu',
  locations: [],
  status: 'draft',
  status_label: 'Sayımda',
  zero_uncounted: false,
  trial: false,
  trial_result: null,
  counted_on: '2026-12-08',
  note: '',
  created_by_name: 'Depo',
  created_at: '2026-12-08T08:00:00Z',
  submitted_by_name: null,
  submitted_at: null,
  posted_by_name: null,
  posted_at: null,
  line_count: 2,
  counted_count: 2,
  piece_line_count: 0,
  piece_counted_count: 0,
  recount_count: 0,
  difference_count: null,
  over_limit_count: null,
  piece_totals: { pieces: 0, kg: '0.000', pieces_without_weight: 0 },
  locations_progress: [],
  jobs_progress: null,
  parts: [PART()],
  sheets: [],
  review: null,
  shows_system: false,
  can_approve: canApprove,
  ...(reopensParts === undefined ? {} : { reopens_parts: reopensParts }),
});

const cardRow = (item: number, code: string, name: string, here: string, line: number) => ({
  key: `c${item}:`,
  kind: 'cards',
  item,
  item_code: code,
  item_name: name,
  item_unit: 'adet',
  job_no: '',
  counted: '12.000',
  system: '10.000',
  difference: '2.000',
  over_limit: true,
  status: 'differs',
  recount: false,
  locations: [
    { code: 'R-01', quantity: here, counted_by: 'Ayşe' },
    { code: 'R-02', quantity: '4.000', counted_by: 'Mehmet' },
  ],
  line_ids: [line, 99],
  held: 0,
  here_line_ids: [line],
  here,
});

const REVIEW = {
  cards: [
    cardRow(7, '0018 0012 0040 000 002', 'CİVATA M12', '8.000', 31),
    cardRow(8, '0018 0016 0040 000 001', 'SOMUN M16', '5.000', 32),
  ],
  plate: [],
  boy: [],
};

const LINES = [31, 32].map((id, i) => ({
  id,
  item: 7 + i,
  item_code: i ? '0018 0016 0040 000 001' : '0018 0012 0040 000 002',
  item_name: i ? 'SOMUN M16' : 'CİVATA M12',
  item_unit: 'adet',
  job_no: '',
  location: 4,
  location_code: 'R-01',
  counted_quantity: i ? '5.000' : '8.000',
  counted_at: '2026-12-08T08:30:00Z',
  counted_by_name: 'Ayşe',
  recount: false,
  auto_zero: false,
  system_quantity: null,
  difference: null,
  over_limit: null,
  note: '',
}));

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

function renderPage(route = '/warehouse/count-approvals') {
  return renderWithProviders(
    <ModalsProvider>
      <CountApprovalsPage />
      <LocationProbe />
    </ModalsProvider>,
    { route },
  );
}

beforeEach(() => {
  partStatus = 'review';
  canApprove = true;
  reopensParts = true;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const u = new URL(String(url), 'https://api.test');
    const path = u.pathname;
    const base = '/warehouse/stock-counts/5/';
    if (path === '/warehouse/stock-counts/parts/') {
      const wanted = u.searchParams.get('status');
      const rows =
        wanted === partStatus
          ? [
              {
                ...PART(),
                count: 5,
                count_number: 'SAY-2026-0005',
                warehouse_code: 'HAMMADDE',
                warehouse_name: 'Hammadde Deposu',
                counted_on: '2026-12-08',
                card_lines: 2,
                piece_lines: 0,
              },
            ]
          : [];
      return json(rows);
    }
    if (method === 'GET' && path === base) return json(COUNT());
    if (method === 'GET' && path === `${base}part-review/`) {
      return canApprove ? json(REVIEW) : json({ detail: 'no' }, 403);
    }
    if (method === 'GET' && path === `${base}lines/`) return json({ count: 2, results: LINES });
    if (method === 'POST' && path === `${base}approve-part/`) {
      partStatus = 'approved';
      return json(COUNT());
    }
    if (method === 'POST' && path === `${base}reject-part/`) {
      partStatus = 'counting';
      return json(COUNT());
    }
    if (method === 'POST' && path === `${base}lines/`) return json(COUNT());
    if (path === '/procurement/items/') return json({ count: 0, results: [] });
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
});

afterEach(() => vi.restoreAllMocks());

it('lists the shelves waiting for approval and approves one after a look', async () => {
  renderPage();
  const row = (await screen.findByText('R-01 · Raf 1')).closest('tr')!;
  expect(row).toHaveTextContent('SAY-2026-0005');
  expect(row).toHaveTextContent('Ayşe');
  fireEvent.click(row);
  await waitFor(() =>
    expect(screen.getByTestId('location')).toHaveTextContent('sayim=5&bolum=loc%3A4'),
  );
  // Against the system: what this shelf counted, the total over both shelves, the system.
  const bolt = (await screen.findAllByText('CİVATA M12'))[0]!.closest('tr')!;
  expect(bolt).toHaveTextContent('8');
  expect(bolt).toHaveTextContent('12');
  expect(bolt).toHaveTextContent('R-02');
  // Its lines can be corrected here.
  expect(screen.getByText('Satırları düzelt')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: /Sayılan 0018 0012 0040 000 002/ })).toBeEnabled();

  fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
  const dialog = await screen.findByRole('dialog', { name: 'Onayla' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Evet, Onayla' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('R-01 · Raf 1 onaylandı'));
  expect(posts('/5/approve-part/')[0]!.body).toEqual({ key: 'loc:4' });
});

it('sends the chosen lines back with a note', async () => {
  renderPage('/warehouse/count-approvals?sayim=5&bolum=loc%3A4');
  const nut = (await screen.findAllByText('SOMUN M16'))[0]!.closest('tr')!;
  fireEvent.click(within(nut).getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri Geri Gönder (1)' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Not' }), {
    target: { value: 'Somun kutusunu tekrar sayın' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Geri Gönder' }));
  await waitFor(() => expect(posts('/5/reject-part/')).toHaveLength(1));
  expect(posts('/5/reject-part/')[0]!.body).toEqual({
    key: 'loc:4',
    line_ids: [32],
    note: 'Somun kutusunu tekrar sayın',
  });
});

it('opens a part again for what was forgotten: no lines are sent, nothing is emptied', async () => {
  renderPage('/warehouse/count-approvals?sayim=5&bolum=loc%3A4');
  const nut = (await screen.findAllByText('SOMUN M16'))[0]!.closest('tr')!;
  // A ticked line is not sent along: this route never empties anything.
  fireEvent.click(within(nut).getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Eklemek için Geri Aç' }));
  const dialog = await screen.findByRole('dialog', { name: 'R-01 · Raf 1 · eklemek için geri aç' });
  expect(dialog).toHaveTextContent('Hiçbir miktar silinmez');
  expect(dialog).not.toHaveTextContent('Tekrar say');
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Not' }), {
    target: { value: 'Alt raf eklenmemiş' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Geri Aç' }));
  await waitFor(() => expect(posts('/5/reject-part/')).toHaveLength(1));
  expect(posts('/5/reject-part/')[0]!.body).toEqual({
    key: 'loc:4',
    keep_amounts: true,
    note: 'Alt raf eklenmemiş',
  });
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith(
      'R-01 · Raf 1 sayanlarına geri açıldı; miktarlar duruyor',
    ),
  );
});

it('an approved part can be opened again the same way', async () => {
  partStatus = 'approved';
  renderPage('/warehouse/count-approvals?durum=approved&sayim=5&bolum=loc%3A4');
  fireEvent.click(await screen.findByRole('button', { name: 'Eklemek için Geri Aç' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Geri Aç' }));
  await waitFor(() => expect(posts('/5/reject-part/')).toHaveLength(1));
  // No note typed: its counters are still told why it is open again.
  expect(posts('/5/reject-part/')[0]!.body).toEqual({
    key: 'loc:4',
    keep_amounts: true,
    note: 'Unutulanı ekleyin; girilen miktarlar silinmedi',
  });
});

it('does not offer it on a backend that would empty the lines instead', async () => {
  reopensParts = undefined;
  renderPage('/warehouse/count-approvals?sayim=5&bolum=loc%3A4');
  expect(await screen.findByRole('button', { name: 'Tümünü Geri Gönder' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Eklemek için Geri Aç' })).toBeNull();
});

it('sends nothing when the backend no longer keeps the amounts (an older release came back)', async () => {
  renderPage('/warehouse/count-approvals?sayim=5&bolum=loc%3A4');
  fireEvent.click(await screen.findByRole('button', { name: 'Eklemek için Geri Aç' }));
  const dialog = await screen.findByRole('dialog');
  // The page read the count from the newer backend; the one answering now would empty every line.
  reopensParts = undefined;
  fireEvent.click(within(dialog).getByRole('button', { name: 'Geri Aç' }));
  await waitFor(() =>
    expect(notify.error).toHaveBeenCalledWith(
      'Bölüm açılmadı: sunucu miktarları silmeden geri açamıyor. Sayfayı yenileyin.',
    ),
  );
  expect(posts('/5/reject-part/')).toHaveLength(0);
});

it('shows no system side to whoever cannot approve', async () => {
  canApprove = false;
  renderPage('/warehouse/count-approvals?sayim=5&bolum=loc%3A4');
  expect(await screen.findByText(/Sayım onayı.*yetkisi gerekir/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
  expect(calls().some((c) => c.url.pathname.endsWith('/part-review/'))).toBe(false);
});
