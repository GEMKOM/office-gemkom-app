import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { StockCountDetail } from './StockCountDetail';

// Sacları İşle: whoever approves books a count's plates into Sac Stoğu ahead of
// the rest, after reading what it would do.

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  isAdmin: () => false,
  isSuperuser: () => false,
  hasPerm: (code: string) => code === 'access_warehouse',
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

let status = 'draft';
let canApprove = true;
let warehouse = 'HAMMADDE';
let trial = false;
// null: not booked yet; undefined: a backend that cannot do it.
let platesPostedAt: string | null | undefined = null;
let preview: Record<string, unknown> = {};
let previewFails = false;
let postError: string | null = null;
// What the list is once the server refused (undefined: as it was).
let previewAfterRefusal: (() => void) | undefined;

const SHEET = {
  id: 21,
  number: 1,
  kind: 'plate',
  kind_label: 'Sac föyü',
  location: null,
  location_code: null,
  location_name: null,
  job_no: '',
  code_year: 2026,
  code_first: 101,
  code_last: 103,
  codes: ['S26-00101', 'S26-00102', 'S26-00103'],
  used_codes: 3,
  rows: 0,
  note: '',
  line_count: 3,
  counted_count: 3,
  created_by_name: 'Depo',
  created_at: '2026-12-04T08:10:00Z',
};

const COUNT = () => ({
  id: 5,
  number: 'SAY-2026-0005',
  warehouse: 1,
  warehouse_code: warehouse,
  warehouse_name: warehouse === 'IS_EMRI' ? 'İş Emri Deposu' : 'Hammadde Deposu',
  locations: [],
  status,
  status_label: status === 'draft' ? 'Sayımda' : 'Kontrolde',
  zero_uncounted: true,
  trial,
  trial_result: null,
  counted_on: '2026-12-04',
  note: '',
  created_by_name: 'Depo',
  created_at: '2026-12-04T08:00:00Z',
  submitted_by_name: null,
  submitted_at: null,
  posted_by_name: null,
  posted_at: null,
  ...(platesPostedAt === undefined
    ? {}
    : {
        plates_posted_at: platesPostedAt,
        plates_posted_by_name: platesPostedAt ? 'Onaylayan' : null,
      }),
  line_count: 10,
  counted_count: 4,
  piece_line_count: 3,
  piece_counted_count: 3,
  recount_count: 0,
  difference_count: null,
  over_limit_count: null,
  piece_totals: { pieces: 3, kg: '100.000', pieces_without_weight: 0 },
  locations_progress: [],
  jobs_progress: warehouse === 'IS_EMRI' ? [] : null,
  parts: [
    {
      key: 'sheet:21',
      label: 'Sac föyü 1',
      status: 'approved',
      status_label: 'Onaylandı',
      note: '',
      submitted_by_name: 'Depo',
      submitted_at: '2026-12-04T09:00:00Z',
      decided_by_name: 'Onaylayan',
      decided_at: '2026-12-04T10:00:00Z',
    },
  ],
  sheets: [SHEET],
  review: null,
  shows_system: false,
  shows_history: canApprove,
  can_approve: canApprove,
});

const uncounted = (over: Record<string, unknown>) => ({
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
  origin: 'migrated',
  origin_label: 'Eski kayıttan aktarım',
  created_at: '2026-11-01T08:00:00Z',
  ...over,
});

const READY = () => ({
  ready: true,
  reason: '',
  zero_uncounted: true,
  counted: 3,
  new: 3,
  to_zero: 1,
  kept: 1,
  empty_sheets: [],
  token: 'list-1',
  uncounted: [
    uncounted({}),
    uncounted({
      key: 's56',
      piece: 56,
      code: 'S26-00077',
      held: 1,
      origin: 'receipt',
      origin_label: 'Mal kabul',
      created_at: '2026-12-03T06:04:00Z',
    }),
  ],
});

function json(body: unknown, code = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status: code }));
}

const posts = (suffix: string) =>
  fetchMock.mock.calls.filter(
    ([url, init]) => init?.method === 'POST' && String(url).split('?')[0]!.endsWith(suffix),
  );

function renderDetail(tab = '') {
  return renderWithProviders(
    <ModalsProvider>
      <StockCountDetail countId={5} />
    </ModalsProvider>,
    { route: `/warehouse/counts?sayim=5${tab ? `&sekme=${tab}` : ''}` },
  );
}

const openButton = () => screen.findByRole('button', { name: 'Sacları İşle' });

beforeEach(() => {
  status = 'draft';
  canApprove = true;
  warehouse = 'HAMMADDE';
  trial = false;
  platesPostedAt = null;
  preview = READY();
  previewFails = false;
  postError = null;
  previewAfterRefusal = undefined;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const path = new URL(String(url), 'https://api.test').pathname;
    const base = '/warehouse/stock-counts/5/';
    if (method === 'GET' && path === base) return json(COUNT());
    if (method === 'GET' && path === `${base}plates-preview/`) {
      return previewFails ? json({ detail: 'Sunucu hatası' }, 500) : json(preview);
    }
    if (method === 'POST' && path === `${base}post-plates/`) {
      if (postError) {
        previewAfterRefusal?.();
        return json({ detail: postError }, 400);
      }
      platesPostedAt = '2026-12-04T12:00:00Z';
      return json(COUNT());
    }
    if (method === 'GET') return json({ count: 0, results: [] });
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
});

afterEach(() => vi.restoreAllMocks());

describe('Sacları İşle is offered', () => {
  it('to whoever approves, on an open Hammadde count', async () => {
    renderDetail();
    expect(await openButton()).toBeInTheDocument();
    expect(screen.queryByText('Saclar işlendi')).toBeNull();
  });

  it('also while the count is in Kontrol', async () => {
    status = 'review';
    renderDetail();
    expect(await openButton()).toBeInTheDocument();
  });

  it.each([
    ['not to the warehouse', () => (canApprove = false)],
    ['not by a backend that cannot do it', () => (platesPostedAt = undefined)],
    ['not on an İş Emri count (no plates there)', () => (warehouse = 'IS_EMRI')],
    ['not on a trial', () => (trial = true)],
    ['not twice', () => (platesPostedAt = '2026-12-04T12:00:00Z')],
  ])('%s', async (_name, arrange) => {
    arrange();
    renderDetail();
    await screen.findByText('SAY-2026-0005', { exact: false });
    await screen.findByRole('button', { name: 'Excel' });
    expect(screen.queryByRole('button', { name: 'Sacları İşle' })).toBeNull();
  });
});

describe('the window before the plates are booked', () => {
  it('shows what would happen, wants the list looked at, then books', async () => {
    renderDetail();
    fireEvent.click(await openButton());
    const dialog = await screen.findByRole('dialog', { name: /Sacları İşle/ });
    const summary = await within(dialog).findByTestId('plates-preview-summary');
    expect(summary).toHaveTextContent('Föylerde sayılan sac: 3 (3 tanesi sisteme yeni girecek');
    expect(summary).toHaveTextContent('kimsenin saymadığı sac: 2');
    expect(summary).toHaveTextContent("1 tanesi 0'a çekilecek");
    expect(summary).toHaveTextContent(
      '1 tanesi kesime / talebe ayrıldığı için olduğu gibi kalacak',
    );
    expect(dialog).toHaveTextContent('Bu işlem geri alınamaz');
    // Every sheet nobody found is listed, the newest first, each with what happens to it.
    const rows = within(dialog).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('S26-00077');
    expect(rows[0]).toHaveTextContent('Mal kabul');
    expect(rows[0]).toHaveTextContent('Ayrılmış, kalır');
    expect(rows[1]).toHaveTextContent('S26-00042');
    expect(rows[1]).toHaveTextContent("0'a çekilecek");

    // Not before the list is ticked as looked at.
    const book = within(dialog).getByRole('button', { name: 'Sacları İşle' });
    expect(book).toBeDisabled();
    fireEvent.submit(dialog.querySelector('form')!);
    expect(posts('/5/post-plates/')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Listeyi kontrol ettim/ }));
    expect(book).toBeEnabled();
    fireEvent.click(book);

    await waitFor(() => expect(posts('/5/post-plates/')).toHaveLength(1));
    await waitFor(() =>
      expect(notify.success).toHaveBeenCalledWith(
        "SAY-2026-0005 sacları işlendi: 3 sac stoğa girdi, 1 sac 0'a çekildi",
      ),
    );
    // Only the list that was read is booked: the server compares.
    expect(JSON.parse(String(posts('/5/post-plates/')[0]![1]!.body))).toEqual({ token: 'list-1' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The count now says so and does not offer it again.
    expect(await screen.findByText('Saclar işlendi')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sacları İşle' })).toBeNull();
  });

  it('wants a list that changed looked at again', async () => {
    postError = 'Liste siz baktıktan sonra değişti';
    previewAfterRefusal = () => {
      preview = {
        ...READY(),
        to_zero: 2,
        token: 'list-2',
        uncounted: [
          ...READY().uncounted,
          uncounted({
            key: 's57',
            piece: 57,
            code: 'S26-00099',
            created_at: '2026-12-04T09:00:00Z',
          }),
        ],
      };
    };
    renderDetail();
    fireEvent.click(await openButton());
    const dialog = await screen.findByRole('dialog', { name: /Sacları İşle/ });
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: /Listeyi kontrol ettim/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sacları İşle' }));
    const again = await within(dialog).findByRole('checkbox', { name: /0'a çekilecek 2 sac/ });
    expect(again).not.toBeChecked();
    expect(within(dialog).getByText('S26-00099')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Sacları İşle' })).toBeDisabled();
    postError = null;
    fireEvent.click(again);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sacları İşle' }));
    await waitFor(() => expect(posts('/5/post-plates/')).toHaveLength(2));
    expect(JSON.parse(String(posts('/5/post-plates/')[1]![1]!.body))).toEqual({ token: 'list-2' });
  });

  it('does not book a list it could not read again', async () => {
    postError = 'Sunucu hatası';
    previewAfterRefusal = () => (previewFails = true);
    renderDetail();
    fireEvent.click(await openButton());
    const dialog = await screen.findByRole('dialog', { name: /Sacları İşle/ });
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: /Listeyi kontrol ettim/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sacları İşle' }));
    expect(await within(dialog).findByText(/Liste görülmeden saclar/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Sacları İşle' })).toBeDisabled();
  });

  it('names a Sac föyü nothing was typed into, and a record only part of which stays', async () => {
    preview = {
      ...READY(),
      empty_sheets: [2, 3],
      to_zero: 2,
      kept: 1,
      uncounted: [uncounted({ code: null, system: 3, held: 1 })],
    };
    renderDetail();
    fireEvent.click(await openButton());
    const dialog = await screen.findByRole('dialog', { name: /Sacları İşle/ });
    expect(await within(dialog).findByText(/Hiç satır girilmemiş Sac föyü/)).toHaveTextContent(
      '2, 3',
    );
    expect(within(dialog).getAllByRole('row')[1]).toHaveTextContent(
      "2 adedi 0'a çekilecek, 1 adedi kalır",
    );
  });

  it('needs no tick when no sheet goes to 0', async () => {
    preview = { ...READY(), to_zero: 0, kept: 0, uncounted: [] };
    renderDetail();
    fireEvent.click(await openButton());
    const dialog = await screen.findByRole('dialog', { name: /Sacları İşle/ });
    await within(dialog).findByTestId('plates-preview-summary');
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    expect(within(dialog).queryByRole('table')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Sacları İşle' })).toBeEnabled();
  });

  it('says why when the plates cannot be booked yet, and does not book', async () => {
    preview = {
      ...READY(),
      ready: false,
      reason: 'Önce sac satırı olan her bölüm onaylanmalı; onaylanmamış 1 bölüm: Sac föyü 2',
    };
    renderDetail();
    fireEvent.click(await openButton());
    const dialog = await screen.findByRole('dialog', { name: /Sacları İşle/ });
    expect(await within(dialog).findByText(/onaylanmamış 1 bölüm: Sac föyü 2/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Sacları İşle' })).toBeDisabled();
    fireEvent.submit(dialog.querySelector('form')!);
    expect(posts('/5/post-plates/')).toHaveLength(0);
  });

  it('does not book when the list could not be read', async () => {
    previewFails = true;
    renderDetail();
    fireEvent.click(await openButton());
    const dialog = await screen.findByRole('dialog', { name: /Sacları İşle/ });
    expect(await within(dialog).findByText(/Liste görülmeden saclar işlenmez/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Sacları İşle' })).toBeDisabled();
    fireEvent.submit(dialog.querySelector('form')!);
    expect(posts('/5/post-plates/')).toHaveLength(0);
  });

  it('keeps the window open and says what the server refused', async () => {
    postError = 'S26-00102: sayımdan sonra sac hareket görmüş; satırı tekrar saydırın.';
    renderDetail();
    fireEvent.click(await openButton());
    const dialog = await screen.findByRole('dialog', { name: /Sacları İşle/ });
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: /Listeyi kontrol ettim/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sacları İşle' }));
    await waitFor(() => expect(notify.error).toHaveBeenCalledWith(postError));
    expect(screen.getByRole('dialog', { name: /Sacları İşle/ })).toBeInTheDocument();
    expect(notify.success).not.toHaveBeenCalled();
  });
});

describe('once the plates are booked', () => {
  beforeEach(() => {
    platesPostedAt = '2026-12-04T12:00:00Z';
  });

  it('the Sac tab says so and takes no new föy, while Boy still does', async () => {
    renderDetail('plate');
    expect(
      await screen.findByText(/Bu sayımın sacları .* tarihinde stoğa\s+işlendi/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Sacları işleyen/)).toHaveTextContent('Onaylayan');
    expect(screen.getByText('Saclar işlendi')).toBeInTheDocument();
    expect(await screen.findByText('S26-00101 – S26-00103')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yeni Sac Föyü' })).toBeNull();
    // A föy is read, not typed in.
    expect(screen.getByRole('button', { name: 'Föy 1 gir' })).toHaveTextContent('Satırlar');

    fireEvent.click(screen.getByRole('tab', { name: /Boy/ }));
    expect(await screen.findByRole('button', { name: 'Yeni Boy Föyü' })).toBeInTheDocument();
  });

  it('cancelling the count says the plates stay', async () => {
    renderDetail();
    fireEvent.click(await screen.findByRole('button', { name: 'İptal' }));
    expect(
      await screen.findByText(/stoğa girenler ve 0'a çekilenler olduğu gibi kalır/),
    ).toBeInTheDocument();
  });
});
