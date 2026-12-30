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
// Other parts waiting on the list, around the one of the count above.
let before: object[] = [];
let after: object[] = [];
// What the part's comparison holds; the two rows of REVIEW unless a test says otherwise.
let reviewCards: object[] | null = null;

const listRow = (key: string, label: string, by: string, at: string, lines: number) => ({
  ...PART(),
  key,
  label,
  status: 'review',
  status_label: 'Onayda',
  submitted_by_name: by,
  submitted_at: at,
  decided_by_name: null,
  decided_at: null,
  count: 5,
  count_number: 'SAY-2026-0005',
  warehouse_code: 'HAMMADDE',
  warehouse_name: 'Hammadde Deposu',
  counted_on: '2026-12-08',
  card_lines: lines,
  piece_lines: 0,
});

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

// Sacları İşle: when the count's plates were booked ahead of the rest.
let platesPostedAt: string | null = null;
let reviewPieces: Record<string, unknown>[] | null = null;

const COUNT = () => ({
  plates_posted_at: platesPostedAt,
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

const cardRow = (
  item: number,
  code: string,
  name: string,
  here: string,
  line: number,
  difference = '2.000',
) => ({
  key: `c${item}:`,
  kind: 'cards',
  item,
  item_code: code,
  item_name: name,
  item_unit: 'adet',
  job_no: '',
  counted: '12.000',
  system: '10.000',
  difference,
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
  before = [];
  after = [];
  reviewCards = null;
  platesPostedAt = null;
  reviewPieces = null;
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
      return json(wanted === 'review' ? [...before, ...rows, ...after] : rows);
    }
    if (method === 'GET' && path === base) return json(COUNT());
    if (method === 'GET' && path === `${base}part-review/`) {
      if (!canApprove) return json({ detail: 'no' }, 403);
      if (reviewPieces) return json({ cards: [], plate: reviewPieces, boy: [] });
      return json(reviewCards ? { ...REVIEW, cards: reviewCards } : REVIEW);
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

// ---- search, sorting and the opened part at the top ----

/** The Bölüm cell of every row of the list, top to bottom. */
const labels = () =>
  screen
    .getAllByRole('row')
    .map((row) => row.querySelector('td[data-col="label"], td:nth-child(3)')?.textContent)
    .filter((text): text is string => Boolean(text));

const waiting = () => {
  before = [listRow('loc:12', 'I12 · Raf 12', 'Mehmet', '2026-12-08T08:00:00Z', 40)];
  after = [
    listRow('loc:2', 'I2 · Raf 2', 'Zeynep', '2026-12-08T10:00:00Z', 7),
    listRow('job:254-01', '254-01 · Şase', 'İsmail', '2026-12-08T11:00:00Z', 15),
  ];
};

it('searches the list by shelf, count or person, whatever the case, accent or i', async () => {
  waiting();
  renderPage();
  await screen.findByText('R-01 · Raf 1');
  expect(labels()).toEqual(['I12 · Raf 12', 'R-01 · Raf 1', 'I2 · Raf 2', '254-01 · Şase']);
  expect(screen.getByText('4 onay bekleyen')).toBeInTheDocument();

  const box = screen.getByRole('textbox', { name: 'Onaylarda ara' });
  // A lower-case i finds the shelf written with a capital I.
  fireEvent.change(box, { target: { value: 'i12' } });
  expect(labels()).toEqual(['I12 · Raf 12']);
  expect(screen.getByText('1 / 4 onay bekleyen')).toBeInTheDocument();
  // Whoever sent it, without the accents; and a job box by its number.
  fireEvent.change(box, { target: { value: 'ayse' } });
  expect(labels()).toEqual(['R-01 · Raf 1']);
  fireEvent.change(box, { target: { value: 'ISMAIL' } });
  expect(labels()).toEqual(['254-01 · Şase']);
  // Every word typed must be found.
  fireEvent.change(box, { target: { value: 'raf zeynep' } });
  expect(labels()).toEqual(['I2 · Raf 2']);
  // The search is kept in the address, so a refresh does not lose it.
  expect(screen.getByTestId('location')).toHaveTextContent('ara=raf+zeynep');

  // A short number is looked for in the shelf, not in the count's number (its year
  // would find every row); the count's number is found from four characters on.
  fireEvent.change(box, { target: { value: '2' } });
  expect(labels()).toEqual(['I12 · Raf 12', 'I2 · Raf 2', '254-01 · Şase']);
  fireEvent.change(box, { target: { value: '26' } });
  expect(screen.getByText('Aramaya uyan bölüm yok')).toBeInTheDocument();
  fireEvent.change(box, { target: { value: '0005 i2' } });
  expect(labels()).toEqual(['I2 · Raf 2']);
  fireEvent.change(box, { target: { value: 'say-2026' } });
  expect(labels()).toHaveLength(4);
  // From its start the count's number is found at any length.
  fireEvent.change(box, { target: { value: 'say i12' } });
  expect(labels()).toEqual(['I12 · Raf 12']);

  fireEvent.change(box, { target: { value: 'yok böyle bir raf' } });
  expect(screen.getByText('Aramaya uyan bölüm yok')).toBeInTheDocument();
  fireEvent.change(box, { target: { value: '' } });
  expect(labels()).toHaveLength(4);
  expect(screen.getByTestId('location')).not.toHaveTextContent('ara=');
});

it('sorts the list by a column: shelves by their number, lines as numbers, both ways', async () => {
  waiting();
  renderPage();
  await screen.findByText('R-01 · Raf 1');
  fireEvent.click(screen.getByRole('button', { name: 'Bölüm' }));
  // I2 before I12: by the number in the name, not letter by letter.
  expect(labels()).toEqual(['254-01 · Şase', 'I2 · Raf 2', 'I12 · Raf 12', 'R-01 · Raf 1']);
  expect(screen.getByTestId('location')).toHaveTextContent('sira=label');
  fireEvent.click(screen.getByRole('button', { name: 'Bölüm' }));
  expect(labels()).toEqual(['R-01 · Raf 1', 'I12 · Raf 12', 'I2 · Raf 2', '254-01 · Şase']);

  fireEvent.click(screen.getByRole('button', { name: 'Satır' }));
  expect(labels()).toEqual(['R-01 · Raf 1', 'I2 · Raf 2', '254-01 · Şase', 'I12 · Raf 12']);
  fireEvent.click(screen.getByRole('button', { name: 'Gönderilme' }));
  fireEvent.click(screen.getByRole('button', { name: 'Gönderilme' }));
  // Newest first.
  expect(labels()).toEqual(['254-01 · Şase', 'I2 · Raf 2', 'R-01 · Raf 1', 'I12 · Raf 12']);
  fireEvent.click(screen.getByRole('button', { name: 'Gönderen' }));
  expect(labels()).toEqual(['R-01 · Raf 1', '254-01 · Şase', 'I12 · Raf 12', 'I2 · Raf 2']);
});

it('keeps a row with no value at the end whichever way the list is sorted', async () => {
  waiting();
  after.push({ ...listRow('loc:9', 'I9 · Raf 9', '', '2026-12-08T12:00:00Z', 3) });
  renderPage();
  await screen.findByText('R-01 · Raf 1');
  fireEvent.click(screen.getByRole('button', { name: 'Gönderen' }));
  expect(labels().at(-1)).toBe('I9 · Raf 9');
  fireEvent.click(screen.getByRole('button', { name: 'Gönderen' }));
  expect(labels()).toEqual([
    'I2 · Raf 2',
    'I12 · Raf 12',
    '254-01 · Şase',
    'R-01 · Raf 1',
    'I9 · Raf 9',
  ]);
});

it('ignores a sort the address names that no column has', async () => {
  waiting();
  renderPage('/warehouse/count-approvals?sira=__proto__');
  await screen.findByText('R-01 · Raf 1');
  expect(labels()).toEqual(['I12 · Raf 12', 'R-01 · Raf 1', 'I2 · Raf 2', '254-01 · Şase']);
});

it('opened from a link, Listeye dön shows the list on the same page', async () => {
  waiting();
  renderPage('/warehouse/count-approvals?sayim=5&bolum=loc%3A4');
  fireEvent.click(await screen.findByRole('button', { name: 'Listeye dön' }));
  await screen.findByText('I12 · Raf 12');
  expect(screen.getByTestId('location')).not.toHaveTextContent('bolum=');
});

it('opens a part in the place of the list and steps through the list as sorted', async () => {
  waiting();
  renderPage('/warehouse/count-approvals?sira=label');
  fireEvent.click(await screen.findByText('R-01 · Raf 1'));
  // The part is at the top: the long list is gone until "Listeye dön".
  expect(await screen.findByRole('button', { name: 'Onayla' })).toBeInTheDocument();
  expect(screen.queryByText('I12 · Raf 12')).toBeNull();
  expect(screen.getByText('4 / 4 onay bekleyen')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Sonraki' })).toBeDisabled();

  fireEvent.click(screen.getByRole('button', { name: 'Önceki' }));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('bolum=loc%3A12'));
  expect(screen.getByText('3 / 4 onay bekleyen')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Sonraki' }));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('bolum=loc%3A4'));

  fireEvent.click(screen.getByRole('button', { name: 'Listeye dön' }));
  await screen.findByText('I12 · Raf 12');
  expect(screen.getByTestId('location')).not.toHaveTextContent('bolum=');
  expect(screen.getByTestId('location')).toHaveTextContent('sira=label');
  // Still sorted as it was.
  expect(labels()).toEqual(['254-01 · Şase', 'I2 · Raf 2', 'I12 · Raf 12', 'R-01 · Raf 1']);
});

it('after approving, Sonraki leads to the part that came after the approved one', async () => {
  waiting();
  renderPage('/warehouse/count-approvals?sayim=5&bolum=loc%3A4');
  expect(await screen.findByText('2 / 4 onay bekleyen')).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
  const dialog = await screen.findByRole('dialog', { name: 'Onayla' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Evet, Onayla' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('R-01 · Raf 1 onaylandı'));
  // It left the waiting list; the approved part stays open until the approver moves on.
  expect(await screen.findByText('3 onay bekleyen')).toBeInTheDocument();
  expect(screen.getByTestId('location')).toHaveTextContent('bolum=loc%3A4');
  expect(posts('/5/approve-part/')).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: 'Sonraki' }));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('bolum=loc%3A2'));
  // Moving on approves nothing by itself.
  expect(posts('/5/approve-part/')).toHaveLength(1);
});

it('Önceki after approving leads to the part before the approved one', async () => {
  waiting();
  renderPage('/warehouse/count-approvals?sayim=5&bolum=loc%3A4');
  fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
  const dialog = await screen.findByRole('dialog', { name: 'Onayla' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Evet, Onayla' }));
  expect(await screen.findByText('3 onay bekleyen')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Önceki' }));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('bolum=loc%3A12'));
});

/** The card code of every row of "Sistemle karşılaştırma", top to bottom. */
const comparedCodes = () => {
  const panel = screen.getByText('Sistemle karşılaştırma').closest('section')!;
  return within(panel)
    .getAllByRole('row')
    .slice(1)
    .map((row) => /0018 \d{4} \d{4} \d{3} \d{3}/.exec(row.textContent ?? '')?.[0]);
};

it('sorts a part against the system by how far off each row is', async () => {
  reviewCards = [
    cardRow(7, '0018 0012 0040 000 002', 'CİVATA M12', '8.000', 31, '2.000'),
    cardRow(8, '0018 0016 0040 000 001', 'SOMUN M16', '5.000', 32, '0.000'),
    cardRow(9, '0018 0020 0040 000 003', 'PUL M20', '1.000', 33, '-30.000'),
    { ...cardRow(10, '0018 0024 0040 000 004', 'RONDELA M24', '3.000', 34), difference: null },
  ];
  renderPage('/warehouse/count-approvals?sayim=5&bolum=loc%3A4');
  await screen.findAllByText('PUL M20');
  const panel = screen.getByText('Sistemle karşılaştırma').closest('section')!;
  const fark = within(panel).getByRole('button', { name: 'Fark' });
  fireEvent.click(fark);
  fireEvent.click(fark);
  // Largest difference first, a shortage as much as a surplus; a row with no
  // difference yet (another shelf of the card is not counted) stays at the end.
  expect(comparedCodes()).toEqual([
    '0018 0020 0040 000 003',
    '0018 0012 0040 000 002',
    '0018 0016 0040 000 001',
    '0018 0024 0040 000 004',
  ]);
  fireEvent.click(fark);
  expect(comparedCodes().at(-1)).toBe('0018 0024 0040 000 004');
  fireEvent.click(fark);
  fireEvent.click(within(panel).getByRole('button', { name: 'Burada' }));
  expect(comparedCodes()).toEqual([
    '0018 0020 0040 000 003',
    '0018 0024 0040 000 004',
    '0018 0016 0040 000 001',
    '0018 0012 0040 000 002',
  ]);
});

it('searches inside a part; a ticked row the search hides is still counted and sent', async () => {
  renderPage('/warehouse/count-approvals?sayim=5&bolum=loc%3A4');
  const nut = (await screen.findAllByText('SOMUN M16'))[0]!.closest('tr')!;
  fireEvent.click(within(nut).getByRole('checkbox'));
  const box = screen.getByRole('textbox', { name: 'Satırlarda ara' });
  fireEvent.change(box, { target: { value: 'civata' } });
  expect(comparedCodes()).toEqual(['0018 0012 0040 000 002']);
  // The button still says one row is ticked, though it is not on screen.
  expect(screen.getByRole('button', { name: 'Seçilenleri Geri Gönder (1)' })).toBeEnabled();
  expect(screen.getByText('1 seçili satır şu an görünmüyor')).toBeInTheDocument();
  const bolt = within(screen.getByText('Sistemle karşılaştırma').closest('section')!)
    .getByText('CİVATA M12')
    .closest('tr')!;
  fireEvent.click(within(bolt).getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri Geri Gönder (2)' }));
  const dialog = await screen.findByRole('dialog', { name: /2 satırı geri gönder/ });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Geri Gönder' }));
  await waitFor(() => expect(posts('/5/reject-part/')).toHaveLength(1));
  expect(posts('/5/reject-part/')[0]!.body).toEqual({
    key: 'loc:4',
    line_ids: [32, 31],
    note: '',
  });

  fireEvent.change(box, { target: { value: 'conta' } });
  expect(await screen.findByText('Aramaya uyan satır yok')).toBeInTheDocument();
});

it('does not offer to send back a Sac föyü whose sheets were booked', async () => {
  partStatus = 'approved';
  reviewPieces = [
    {
      key: 'p41',
      kind: 'plate',
      line_id: 41,
      line_ids: [41],
      here_line_ids: [41],
      here: 1,
      code: 'S26-00101',
      piece: null,
      item: 9,
      item_code: '0100 0000 0010 000 000',
      item_name: '10 mm SAC',
      width_mm: '1500.0',
      length_mm: '3000.0',
      shape: 'rectangle',
      location_code: null,
      sheet_number: 1,
      counted: 1,
      system: 0,
      changes: [],
      status: 'new',
      recount: false,
      counted_by: 'Ayşe',
      held: 0,
    },
  ];
  const { unmount } = renderPage('/warehouse/count-approvals?sayim=5&bolum=loc%3A4');
  expect(await screen.findByRole('button', { name: 'Tümünü Geri Gönder' })).toBeInTheDocument();
  await screen.findByText('S26-00101');
  unmount();

  platesPostedAt = '2026-12-08T12:00:00Z';
  renderPage('/warehouse/count-approvals?sayim=5&bolum=loc%3A4');
  expect(await screen.findByText(/sacları stoğa işlendi; geri gönderilemez/)).toBeInTheDocument();
  for (const name of ['Tümünü Geri Gönder', 'Seçilenleri Geri Gönder', 'Eklemek için Geri Aç']) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
});
