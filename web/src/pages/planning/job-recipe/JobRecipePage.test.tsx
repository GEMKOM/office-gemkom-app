import { authedFetch } from '@/auth/authService';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { utils, type WorkBook } from 'xlsx';
import type { JobRecipe, RecipeLine } from '@/api/planning/jobRecipe';
import { renderWithProviders } from '@/test/render';
import { JobRecipePage } from './JobRecipePage';

const grants = vi.hoisted(() => ({ warehouse: false }));
vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  isAdmin: () => false,
  hasPerm: (code: string) => code === 'access_warehouse' && grants.warehouse,
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
const writeFile = vi.fn<(book: WorkBook, name: string) => void>();
vi.mock('xlsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('xlsx')>();
  return { ...actual, writeFile: (book: WorkBook, name: string) => writeFile(book, name) };
});

const fetchMock = vi.mocked(authedFetch);
const ROUTE = '/planning/job-recipe';

const line = (extra: Partial<RecipeLine>): RecipeLine => ({
  key: 'pl-1',
  source: 'planning',
  job_no: '035-172',
  item: { id: 1, code: '0018 0012', name: 'CİVATA M12', unit: 'adet', kind: null },
  description: '',
  size: '',
  is_critical: false,
  requested_qty: '10.000',
  from_stock_qty: '0.000',
  ordered_qty: '10.000',
  received_qty: '6.000',
  given_qty: '4.000',
  pending_pull_qty: '0.000',
  returned_qty: '0.000',
  status: 'partly_given',
  status_label: 'Kısmen verildi',
  department_request: {
    id: 41,
    number: 'DR-2026-0041',
    status: 'transferred',
    status_label: 'Satın Almaya Aktarıldı',
    fason_job_id: null,
  },
  planning_request: {
    id: 7,
    number: 'GS-00873',
    status: 'converted',
    status_label: 'Onaya Gönderildi',
  },
  planning_item_id: 1,
  purchase_requests: [
    { id: 3, number: 'PR-2026-0391', status: 'approved', status_label: 'Onaylandı' },
  ],
  purchase_orders: [
    {
      id: 512,
      supplier: 'Tedarikçi A',
      status: 'paid',
      status_label: 'Ödendi',
      ordered_at: '2026-11-20T09:00:00Z',
    },
  ],
  receipts: [
    {
      id: 88,
      number: 'MK-2026-0088',
      kind: 'receipt',
      quantity: '6.000',
      date: '2026-11-25T09:00:00Z',
    },
  ],
  pulls: [
    {
      id: 140,
      number: 'MPR-2026-0140',
      status: 'transferred',
      status_label: 'Teslim Edildi',
      quantity: '4.000',
      returned: '0.000',
      destination: 'Kaynak Ekibi 1',
      date: '2026-11-27T09:00:00Z',
    },
  ],
  pieces: [],
  ...extra,
});

const PLATE = line({
  key: 'pl-2',
  job_no: '035-172-01',
  item: { id: 2, code: '0100 0010', name: 'SAC 10MM S235', unit: 'kg', kind: 'plate' },
  size: '1500×6000 mm × 2 adet · 1.413 kg',
  requested_qty: '1413.000',
  ordered_qty: '1413.000',
  received_qty: '1413.000',
  given_qty: '0.000',
  status: 'received',
  status_label: 'Depoda',
  department_request: null,
  purchase_requests: [],
  purchase_orders: [],
  receipts: [],
  pulls: [],
  pieces: [
    {
      id: 901,
      code: 'S26-00311',
      kind: 'plate',
      item_code: '0100 0010',
      width_mm: '1500.0',
      length_mm: '6000.0',
      quantity: 0,
      heat_number: 'H-77',
      place: 'Hammadde Deposu',
      location: '',
      origin: 'receipt',
      origin_label: 'Mal kabul',
      used: [
        {
          type: 'cnc_issue',
          label: 'CNC kesime çıkış',
          quantity: 1,
          cnc_task: 'CNC-2201',
          date: '2026-11-28T09:00:00Z',
        },
      ],
    },
  ],
});

const ORDERED = line({
  key: 'po-5',
  source: 'order',
  item: { id: 3, code: '0003 0012', name: 'SOMUN M12', unit: 'adet', kind: null },
  received_qty: '0.000',
  given_qty: '0.000',
  status: 'ordered',
  status_label: 'Siparişte',
  department_request: null,
  planning_request: null,
  receipts: [],
  pulls: [],
});

const RECIPE: JobRecipe = {
  job_no: '035-172',
  title: 'Konveyör',
  customer: 'Müşteri A',
  children: true,
  jobs: [
    { job_no: '035-172', title: 'Konveyör', parent_id: null },
    { job_no: '035-172-01', title: 'Şase', parent_id: '035-172' },
  ],
  summary: {
    lines: 3,
    by_status: [
      { status: 'ordered', label: 'Siparişte', count: 1 },
      { status: 'received', label: 'Depoda', count: 1 },
      { status: 'partly_given', label: 'Kısmen verildi', count: 1 },
    ],
    by_source: { department: 0, planning: 2, cut_plan: 0, order: 1, stock: 0 },
  },
  lines: [line({}), PLATE, ORDERED],
  cuts: [
    {
      key: 'CNC-2201',
      nesting_id: 'N-55',
      name: 'Kesim',
      material: 'S235',
      thickness_mm: '10.00',
      sheets: 1,
      finished: true,
      finished_at: 1764590000000,
      job_nos: ['035-172-01'],
      parts: 3,
      all_parts: 5,
      parts_kg: '300.000',
      planning_item_id: 2,
      planning_request: 'GS-00873',
      taken: [{ ...PLATE.pieces[0]!, taken: 1, used: [] }],
      remnants: [],
    },
  ],
  linear_sessions: [],
  fason_jobs: [
    {
      id: 12,
      department_request: 'DR-2026-0050',
      department_request_id: 50,
      material_note: 'P-26 × 2',
      step: 'sent',
      step_label: 'Fasonda',
      suppliers: ['Bükümcü'],
    },
  ],
};

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

const recipeCalls = () =>
  fetchMock.mock.calls
    .map(([url]) => new URL(String(url)))
    .filter((url) => url.pathname === '/planning/job-recipe/');

function LocationProbe() {
  return <div data-testid="location">{useLocation().search}</div>;
}

function renderPage(route = `${ROUTE}?job=035-172`) {
  return renderWithProviders(
    <>
      <JobRecipePage />
      <LocationProbe />
    </>,
    { route },
  );
}

beforeEach(() => {
  grants.warehouse = false;
  writeFile.mockReset();
  fetchMock.mockReset();
  fetchMock.mockImplementation((url) => {
    const path = new URL(String(url)).pathname;
    if (path === '/planning/job-recipe/') return json(RECIPE);
    return json({ count: 0, next: null, previous: null, results: [] });
  });
});

it('asks for a job first and loads nothing', () => {
  renderPage(ROUTE);
  expect(screen.getByText('İş Seçin')).toBeInTheDocument();
  expect(recipeCalls()).toHaveLength(0);
});

it('lists every material line of the job with its sub-jobs and links each document', async () => {
  renderPage();
  await screen.findByText('CİVATA M12');
  expect(Object.fromEntries(recipeCalls()[0]!.searchParams)).toEqual({
    job_no: '035-172',
    children: 'true',
  });
  expect(screen.getByText('SAC 10MM S235')).toBeInTheDocument();
  expect(screen.getByText('SOMUN M12')).toBeInTheDocument();
  expect(screen.getByText('Planlamasız sipariş')).toBeInTheDocument();
  expect(screen.getByText('1 sac: S26-00311')).toBeInTheDocument();

  const row = screen.getByText('CİVATA M12').closest('tr')!;
  const href = (name: string) => within(row).getByRole('link', { name }).getAttribute('href');
  expect(href('DR-2026-0041')).toBe('/general/department-requests/list?request=41');
  expect(href('GS-00873')).toBe('/planning/department-requests/?talep=GS-00873');
  expect(href('PR-2026-0391')).toBe('/procurement/purchase-requests/registry/?talep=PR-2026-0391');
  expect(href('Sipariş #512')).toBe('/finance/purchase-orders/?order=512');
  expect(href('MK-2026-0088')).toBe('/warehouse/goods-receipts?view=kabuller&mk=88');
  expect(href('MPR-2026-0140')).toBe('/warehouse/pull-requests?talep=MPR-2026-0140');
  expect(within(row).getByText('Kısmen verildi')).toBeInTheDocument();
  // Quantities are bare numbers; the unit sits once in its own column.
  expect(within(row).getByText('6')).toBeInTheDocument();
  expect(within(row).queryByText('6 adet')).not.toBeInTheDocument();
  expect(within(row).getByText('adet')).toBeInTheDocument();
});

it('narrows by status from the URL', async () => {
  renderPage(`${ROUTE}?job=035-172&status=ordered`);
  await screen.findByText('SOMUN M12');
  expect(screen.queryByText('CİVATA M12')).not.toBeInTheDocument();
});

it('searches document numbers too, and keeps the search in the URL', async () => {
  renderPage();
  await screen.findByText('SOMUN M12');
  const box = screen.getByLabelText('Ara');
  fireEvent.change(box, { target: { value: 'mk-2026-0088' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(screen.queryByText('SOMUN M12')).not.toBeInTheDocument());
  expect(screen.getByText('CİVATA M12')).toBeInTheDocument();
  expect(screen.getByTestId('location').textContent).toContain('q=mk-2026-0088');
});

it('leaves the sub-jobs out when asked', async () => {
  renderPage();
  await screen.findByText('CİVATA M12');
  fireEvent.click(screen.getByLabelText('Alt işleri dahil'));
  await waitFor(() => expect(screen.getByTestId('location').textContent).toContain('only=true'));
  await waitFor(() =>
    expect(recipeCalls().some((url) => url.searchParams.get('children') === 'false')).toBe(true),
  );
});

it('opens a plate line with its sheets and the cut that took them', async () => {
  renderPage();
  fireEvent.click(await screen.findByText('SAC 10MM S235'));
  const drawer = await screen.findByRole('dialog');
  expect(within(drawer).getByText('Saclar')).toBeInTheDocument();
  expect(within(drawer).getByRole('link', { name: 'S26-00311 1.500×6.000 mm' })).toHaveAttribute(
    'href',
    '/warehouse/plate-stock?piece=901',
  );
  expect(within(drawer).getByRole('link', { name: 'CNC kesime çıkış CNC-2201' })).toHaveAttribute(
    'href',
    '/planning/cnc-cutting/cuts/?cut=CNC-2201',
  );
  expect(within(drawer).getByText('Kullanıldı')).toBeInTheDocument();
  expect(within(drawer).getByText('Şarj H-77')).toBeInTheDocument();
});

// ---- Teslimatı Geri Al ----

const TESLIM_AL = line({
  item: { id: 9, code: 'F004 0000', name: 'MALZEMELİ İMALAT TALEBİ', unit: 'adet', kind: null },
  description: 'ÖRNEK PARÇA',
  receipts: [
    ...line({}).receipts,
    {
      id: null,
      number: '',
      kind: 'manual',
      quantity: '4.000',
      date: '2026-11-26T09:00:00Z',
      delivery_id: 77,
      by: 'Depo Bir',
      stock: 'none',
    },
  ],
  undone_receipts: [
    {
      id: 3,
      quantity: '2.000',
      date: '2026-11-08T08:00:00Z',
      undone_at: '2026-11-09T08:00:00Z',
      undone_by: 'Depo İki',
      reason: 'Yanlış satır seçildi',
    },
  ],
});

/** The recipe with only the Teslim Al line; the undo answers as given. */
function teslimAl(
  answer: () => Promise<Response> = () => json({}),
  receipt = TESLIM_AL.receipts[1]!,
) {
  const lines = [{ ...TESLIM_AL, receipts: [TESLIM_AL.receipts[0]!, receipt] }];
  fetchMock.mockImplementation((url) =>
    Promise.resolve(
      String(url).includes('/unmark_delivered/') ? answer() : json({ ...RECIPE, lines }),
    ),
  );
  renderPage();
}
const openLine = async () => {
  fireEvent.click(await screen.findByText('MALZEMELİ İMALAT TALEBİ'));
  return screen.findByRole('dialog');
};
const undoCalls = () =>
  fetchMock.mock.calls.filter(([url]) => String(url).includes('/unmark_delivered/'));

it('takes back a Teslim Al by its id, with a reason, and reads the recipe again', async () => {
  grants.warehouse = true;
  teslimAl();
  const drawer = await openLine();
  // Only the Teslim Al row has the button; the Mal Kabul slip is cancelled on its page.
  fireEvent.click(within(drawer).getByRole('button', { name: 'Teslimatı Geri Al' }));
  const modal = await screen.findByRole('dialog', { name: /Teslimatı Geri Al/ });
  expect(modal).toHaveTextContent('Depo Bir tarafından teslim alınan 4 adet geri alınacak');
  expect(modal).toHaveTextContent('Bu kart stokta tutulmuyor');
  const submit = within(modal).getByRole('button', { name: 'Geri Al' });
  expect(submit).toBeDisabled();
  fireEvent.change(within(modal).getByLabelText(/Neden/), { target: { value: ' Parça gelmedi ' } });
  const before = recipeCalls().length;
  fireEvent.click(submit);
  await waitFor(() => expect(undoCalls()).toHaveLength(1));
  const [url, init] = undoCalls()[0]!;
  expect(new URL(String(url)).pathname).toBe('/planning/items/1/unmark_delivered/');
  expect(JSON.parse(String(init?.body))).toEqual({ delivery: 77, reason: 'Parça gelmedi' });
  await waitFor(() => expect(recipeCalls().length).toBeGreaterThan(before));
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: /Teslimatı Geri Al/ })).not.toBeInTheDocument(),
  );
});

it('keeps the window open with the reason of a refusal', async () => {
  grants.warehouse = true;
  teslimAl(() => json({ detail: 'Önce imalata çıkış talebini iptal edin.' }, 400));
  const drawer = await openLine();
  fireEvent.click(within(drawer).getByRole('button', { name: 'Teslimatı Geri Al' }));
  const modal = await screen.findByRole('dialog', { name: /Teslimatı Geri Al/ });
  fireEvent.change(within(modal).getByLabelText(/Neden/), { target: { value: 'x' } });
  fireEvent.click(within(modal).getByRole('button', { name: 'Geri Al' }));
  expect(
    await within(modal).findByText('Önce imalata çıkış talebini iptal edin.'),
  ).toBeInTheDocument();
  // Someone else may have taken it back: the recipe is read again.
  await waitFor(() => expect(recipeCalls().length).toBeGreaterThan(1));
});

it('offers no undo for a line whose sheets are in piece stock', async () => {
  grants.warehouse = true;
  teslimAl(undefined, { ...TESLIM_AL.receipts[1]!, stock: 'pieces' });
  const drawer = await openLine();
  expect(within(drawer).getByText('Parçaları stokta, geri alınamaz')).toBeInTheDocument();
  expect(
    within(drawer).queryByRole('button', { name: 'Teslimatı Geri Al' }),
  ).not.toBeInTheDocument();
});

it('shows what was taken back to everyone, the button only to the warehouse', async () => {
  teslimAl();
  const drawer = await openLine();
  expect(within(drawer).getByText('Yanlış satır seçildi')).toBeInTheDocument();
  expect(within(drawer).getByText(/Depo İki/)).toBeInTheDocument();
  expect(
    within(drawer).queryByRole('button', { name: 'Teslimatı Geri Al' }),
  ).not.toBeInTheDocument();
});

it('shows the cuts and fason jobs of the job', async () => {
  renderPage();
  await screen.findByText('CNC Kesimler');
  const cut = screen.getByRole('link', { name: 'CNC-2201' }).closest('tr')!;
  expect(within(cut).getByText('3 / 5')).toBeInTheDocument();
  expect(within(cut).getByRole('link', { name: /S26-00311/ })).toHaveAttribute(
    'href',
    '/warehouse/plate-stock?piece=901',
  );
  expect(screen.getByRole('link', { name: 'DR-2026-0050' })).toHaveAttribute(
    'href',
    '/general/fason?job=12',
  );
  expect(screen.getByText('Fasonda')).toBeInTheDocument();
});

it('exports the lines with every document number to Excel', async () => {
  renderPage();
  await screen.findByText('CİVATA M12');
  fireEvent.click(screen.getAllByRole('button', { name: 'Dışa Aktar' })[0]!);
  await waitFor(() => expect(writeFile).toHaveBeenCalled());
  const [book, name] = writeFile.mock.calls[0]!;
  expect(name).toMatch(/^is_emri_recetesi_035-172/);
  const rows = utils.sheet_to_json<Record<string, unknown>>(book.Sheets[book.SheetNames[0]!]!);
  const bolt = rows.find((r) => r['Malzeme'] === 'CİVATA M12')!;
  expect(bolt).toMatchObject({
    'İş No': '035-172',
    Talep: 10,
    Gelen: 6,
    'Atölyeye Verilen': 4,
    Durum: 'Kısmen verildi',
    'Departman Talebi': 'DR-2026-0041',
    'Planlama Talebi': 'GS-00873',
    'Satın Alma Talepleri': 'PR-2026-0391',
    Siparişler: '#512 Tedarikçi A',
    'Mal Kabul': 'MK-2026-0088 (6.000)',
    'İmalata Çıkış': 'MPR-2026-0140 (4.000)',
  });
  const plate = rows.find((r) => r['Malzeme'] === 'SAC 10MM S235')!;
  expect(plate['Sac / Boy']).toBe('S26-00311 1.500×6.000 mm');
  expect(plate['Ölçü']).toBe('1500×6000 mm × 2 adet · 1.413 kg');
});
