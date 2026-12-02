import { authedFetch } from '@/auth/authService';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { FasonPage, ProcurementFasonPage, WarehouseFasonPage } from './FasonPage';
import { fasonUpload } from './FasonRequestFormModal';

// The request form and the job window have many fields; slow in jsdom when the
// whole suite runs in parallel.
vi.setConfig({ testTimeout: 20_000 });

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  hasPerm: () => true,
  isAdmin: () => false,
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const JOB = {
  id: 5,
  department_request: {
    id: 9,
    number: 'DR-2026-0042',
    title: '304-02 BÜKÜM TALEBİ',
    status: 'transferred',
    status_label: 'Satın Almaya Aktarıldı',
    priority: 'normal',
    department: 'imalat',
    requestor: 'Ali Usta',
    created_at: '2026-11-19T08:00:00Z',
    needed_date: '2026-11-25',
  },
  operations: ['BÜKÜM'],
  job_nos: ['304-02'],
  purchase_step: 'ordered',
  purchase_label: 'Sipariş verildi',
  material_step: 'received',
  material_label: 'Depoda, gönderime hazır',
  suppliers: ['Sezgin Metal'],
  material_note: 'P-26 × 2',
  discussion_topic_id: null,
  awaiting_approval: false,
  can_hand_over: false,
  can_receive: false,
  can_send: true,
  created_at: '2026-11-19T08:00:00Z',
};

const DETAIL = {
  ...JOB,
  rows: [
    {
      item_code: 'F001',
      item_name: 'BÜKÜM',
      quantity: 2,
      unit: 'adet',
      job_no: '304-02',
      description: 'P-26',
      files: [
        {
          id: 31,
          asset_id: 41,
          file_url: 'https://files.test/p26.dxf',
          file_name: 'p26.dxf',
          uploaded_at: '2026-11-19T08:00:00Z',
        },
      ],
    },
  ],
  files: [
    {
      id: 30,
      asset_id: 40,
      file_url: 'https://files.test/genel.pdf',
      file_name: 'genel.pdf',
      uploaded_at: '2026-11-19T08:00:00Z',
    },
  ],
  lines: [
    {
      id: 1,
      planning_request: 'GS-10367',
      item_code: 'F001',
      item_name: 'BÜKÜM İŞLEMİ',
      description: 'P-26',
      job_no: '304-02',
      quantity: '2.00',
      delivered_quantity: '0.00',
      pulled_quantity: '0.00',
      purchase_step: 'ordered',
      purchase_label: 'Sipariş verildi',
      orders: [{ id: 77, supplier: 'Sezgin Metal' }],
    },
  ],
  unsent_orders: [{ id: 77, supplier: 'Sezgin Metal', lines: 1 }],
  shipments: [],
  steps: {
    handed_over: { at: '2026-11-19T09:00:00Z', by: 'Ali Usta' },
    received: { at: '2026-11-19T10:00:00Z', by: 'Depo' },
  },
};

const BUKUM = { id: 3, code: 'F001 0000 0000 000 000', name: 'BÜKÜM İŞLEMİ', unit: 'ADET' };
const GALVANIZ = { id: 4, code: 'F026 0000 0000 000 000', name: 'GALVANİZ KAPLAMA İŞLEMİ' };

const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    url: new URL(String(url)),
    method: init?.method ?? 'GET',
    body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
  }));

// Mantine's combobox scrolls the active option into view; jsdom has no scrollIntoView.
beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (init?.method === 'POST' && path === '/fason/jobs/5/send/')
      return json({
        ...DETAIL,
        material_step: 'sent',
        material_label: 'Fasonda',
        can_send: false,
        unsent_orders: [],
        shipments: [
          {
            id: 1,
            supplier: 'Sezgin Metal',
            purchase_order: 77,
            irsaliye_no: 'IRS-9',
            note: '',
            sent_at: '2026-11-19T12:00:00Z',
            sent_by: 'Depo',
          },
        ],
      });
    if (path === '/fason/jobs/5/') return json(DETAIL);
    if (path === '/fason/jobs/') return json({ count: 1, results: [JOB] });
    if (path === '/procurement/items/') return json({ count: 2, results: [BUKUM, GALVANIZ] });
    if (path === '/projects/job-orders/dropdown/')
      return json([
        { job_no: '304-02', title: 'Kazan' },
        { job_no: '305-01', title: 'Tank' },
      ]);
    if (init?.method === 'POST' && path === '/planning/department-requests/')
      return json({ id: 9, request_number: 'DR-2026-0042', fason_job_id: 5 }, 201);
    return json({});
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
  vi.spyOn(notify, 'warning');
});

afterEach(() => vi.restoreAllMocks());

it('lists the jobs with purchasing and material side by side, by tab', async () => {
  renderWithProviders(<FasonPage />, { route: '/general/fason' });
  expect(await screen.findByText('DR-2026-0042')).toBeInTheDocument();
  expect(screen.getByText('Sipariş verildi')).toBeInTheDocument();
  expect(screen.getByText('Depoda, gönderime hazır')).toBeInTheDocument();
  expect(calls()[0]!.url.searchParams.get('tab')).toBe('open');
  fireEvent.click(screen.getByText('Fasonda'));
  await waitFor(() =>
    expect(calls().some((c) => c.url.searchParams.get('tab') === 'at_supplier')).toBe(true),
  );
});

it('shows each part’s files under it and the general files apart', async () => {
  renderWithProviders(<FasonPage />, { route: '/general/fason?job=5' });
  const dialog = await screen.findByRole('dialog', { name: /Fason · DR-2026-0042/ });
  const part = await within(dialog).findByRole('link', { name: /p26\.dxf/ });
  expect(part).toHaveAttribute('href', 'https://files.test/p26.dxf');
  expect(part.closest('tr')).toHaveTextContent('P-26');
  expect(within(dialog).getByText('Genel Dosyalar')).toBeInTheDocument();
  expect(within(dialog).getByText('genel.pdf')).toBeInTheDocument();
});

it('uploads the general files first, then each part’s, tied to its row', () => {
  const file = (name: string) => new File(['x'], name);
  const general = [file('genel.pdf')];
  const upload = fasonUpload(general, [
    { files: [file('a.dxf'), file('b.dxf')] },
    { files: [] },
    { files: [file('c.dxf')] },
  ]);
  expect(upload.files.map((f) => f.name)).toEqual(['genel.pdf', 'a.dxf', 'b.dxf', 'c.dxf']);
  expect(upload.file_item_mapping).toEqual({ '1': [0], '2': [0], '3': [2] });
  expect(fasonUpload([], [{ files: [] }]).file_item_mapping).toEqual({});
});

it('opens a job and sends its material to the order’s supplier', async () => {
  renderWithProviders(<FasonPage />, { route: '/general/fason?job=5' });
  const dialog = await screen.findByRole('dialog', { name: /Fason · DR-2026-0042/ });
  expect(await within(dialog).findByText('P-26 × 2')).toBeInTheDocument();
  // One warehouse step: taken in is ready to send (no separate "Hazırlandı").
  expect(within(dialog).getByText('Depo teslim aldı (gönderime hazır)')).toBeInTheDocument();
  expect(within(dialog).queryByText('Depo hazırladı')).not.toBeInTheDocument();
  expect(within(dialog).queryByRole('button', { name: 'Hazırlandı' })).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Tedarikçiye Gönder' }));
  const send = await screen.findByRole('dialog', { name: 'Tedarikçiye Gönder' });
  fireEvent.change(within(send).getByLabelText('İrsaliye No'), { target: { value: 'IRS-9' } });
  fireEvent.click(within(send).getByRole('button', { name: 'Gönder' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Malzeme gönderildi'));
  const post = calls().find((c) => c.method === 'POST')!;
  expect(post.url.pathname).toBe('/fason/jobs/5/send/');
  expect(post.body).toEqual({ purchase_order: 77, irsaliye_no: 'IRS-9', note: '' });
  expect(
    await within(dialog).findByText(/Gönderildi → Sezgin Metal \(İrsaliye IRS-9\)/),
  ).toBeInTheDocument();
});

it('is the warehouse’s Fason Sevkiyatı: its own tabs, one Teslim Al step, no new request', async () => {
  fetchMock.mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    const waiting = {
      ...DETAIL,
      material_step: 'handed_over',
      material_label: 'Depoya teslim edildi',
      can_receive: true,
      can_send: false,
      steps: { handed_over: DETAIL.steps.handed_over, received: { at: null, by: null } },
    };
    if (init?.method === 'POST' && path === '/fason/jobs/5/receive/')
      return json({ ...DETAIL, can_send: false, unsent_orders: [] });
    if (path === '/fason/jobs/5/') return json(waiting);
    if (path === '/fason/jobs/') return json({ count: 1, results: [waiting] });
    return json({});
  });
  renderWithProviders(<WarehouseFasonPage />, { route: '/warehouse/fason?job=5' });
  expect(screen.getByRole('heading', { level: 1, name: 'Fason Sevkiyatı' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Yeni Fason Talebi' })).not.toBeInTheDocument();
  await waitFor(() =>
    expect(
      calls()
        .find((c) => c.url.pathname === '/fason/jobs/')
        ?.url.searchParams.get('tab'),
    ).toBe('to_receive'),
  );
  expect(screen.getByText('Gönderilecek')).toBeInTheDocument();

  const dialog = await screen.findByRole('dialog', { name: /Fason · DR-2026-0042/ });
  fireEvent.click(await within(dialog).findByRole('button', { name: 'Malzemeyi Teslim Al' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('Malzeme teslim alındı; gönderime hazır'),
  );
  const post = calls().find((c) => c.method === 'POST')!;
  expect(post.url.pathname).toBe('/fason/jobs/5/receive/');
});

it('is procurement’s Fason Takibi, where procurement may mark the material sent', async () => {
  renderWithProviders(<ProcurementFasonPage />, { route: '/procurement/fason?job=5' });
  expect(screen.getByRole('heading', { level: 1, name: 'Fason Takibi' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Yeni Fason Talebi' })).not.toBeInTheDocument();
  const dialog = await screen.findByRole('dialog', { name: /Fason · DR-2026-0042/ });
  expect(
    await within(dialog).findByRole('button', { name: 'Tedarikçiye Gönder' }),
  ).toBeInTheDocument();
  expect(
    calls()
      .find((c) => c.url.pathname === '/fason/jobs/')!
      .url.searchParams.get('tab'),
  ).toBe('open');
});

it('says a job waiting for department approval takes no material step yet', async () => {
  fetchMock.mockImplementation(async (url) => {
    const path = new URL(String(url)).pathname;
    const waiting = {
      ...DETAIL,
      department_request: { ...DETAIL.department_request, status: 'submitted' },
      purchase_step: 'request',
      purchase_label: 'Departman onayı bekleniyor',
      material_step: 'waiting',
      material_label: 'Malzeme bekleniyor',
      awaiting_approval: true,
      can_hand_over: false,
      can_send: false,
      lines: [],
      unsent_orders: [],
      steps: { handed_over: { at: null, by: null }, received: { at: null, by: null } },
    };
    if (path === '/fason/jobs/5/') return json(waiting);
    if (path === '/fason/jobs/') return json({ count: 1, results: [waiting] });
    return json({});
  });
  renderWithProviders(<FasonPage />, { route: '/general/fason?job=5' });
  const dialog = await screen.findByRole('dialog', { name: /Fason · DR-2026-0042/ });
  expect(
    await within(dialog).findByText(/Departman onayı bekleniyor\. Malzeme onaydan sonra/),
  ).toBeInTheDocument();
  expect(
    within(dialog).queryByRole('button', { name: 'Depoya Teslim Et' }),
  ).not.toBeInTheDocument();
});

it('is Fason Talepleri and opens a fason request: one operation, its parts, submitted for approval', async () => {
  renderWithProviders(<FasonPage />, { route: '/general/fason' });
  expect(screen.getByRole('heading', { level: 1, name: 'Fason Talepleri' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Yeni Fason Talebi' }));
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Fason Talebi' });

  // Only the workshop-route operations are offered.
  await waitFor(() =>
    expect(
      calls()
        .find((c) => c.url.pathname === '/procurement/items/')
        ?.url.searchParams.get('fason_route'),
    ).toBe('workshop'),
  );
  const items = calls().find((c) => c.url.pathname === '/procurement/items/')!.url.searchParams;
  expect(items.get('is_active')).toBe('true');

  // Nothing is sent without an operation, a described part and its job.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Talep Oluştur' }));
  expect(await within(dialog).findByText('İşlem seçin')).toBeInTheDocument();
  expect(within(dialog).getByText('Bu alan gereklidir')).toBeInTheDocument();
  // Every part is for a job.
  expect(within(dialog).getByText('İş no gerekli')).toBeInTheDocument();

  fireEvent.click(within(dialog).getByRole('combobox', { name: /^İşlem/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'BÜKÜM İŞLEMİ', hidden: true }));
  fireEvent.change(within(dialog).getByLabelText('Parça 1'), { target: { value: 'P-26' } });
  fireEvent.change(within(dialog).getByLabelText('Adet 1'), { target: { value: '4' } });
  fireEvent.click(within(dialog).getByRole('combobox', { name: 'İş No 1' }));
  fireEvent.click(await screen.findByRole('option', { name: '304-02 - Kazan', hidden: true }));

  // A second part, then a third one removed again.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Parça Ekle' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Parça Ekle' }));
  expect(within(dialog).getAllByTestId('fason-part-row')).toHaveLength(3);
  // The third part gets its own drawing straight on its row (no mapping step).
  expect(within(dialog).getByRole('button', { name: 'Dosya ekle 3' })).toBeInTheDocument();
  const picker = within(dialog)
    .getAllByTestId('fason-part-row')[2]!
    .querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(picker, { target: { files: [new File(['x'], 'p40.dxf')] } });
  expect(within(dialog).getByLabelText('Dosya sayısı 3')).toHaveTextContent('1');
  expect(within(dialog).getByTestId('fason-part-files-3')).toHaveTextContent('p40.dxf');
  // Removing the second part: the drawing moves up with its part.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Parçayı kaldır 2' }));
  expect(within(dialog).getAllByTestId('fason-part-row')).toHaveLength(2);
  expect(within(dialog).getByTestId('fason-part-files-2')).toHaveTextContent('p40.dxf');
  fireEvent.change(within(dialog).getByLabelText('Parça 2'), { target: { value: 'P-40 kapak' } });
  fireEvent.change(within(dialog).getByLabelText('İhtiyaç Tarihi'), {
    target: { value: '2026-12-01' },
  });
  fireEvent.change(within(dialog).getByLabelText(/^Not/), { target: { value: 'Kenarlar 90°' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Talep Oluştur' }));

  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith(
      'Fason talebi oluşturuldu; departman onayına gönderildi',
    ),
  );
  // The same department-request endpoint as Departman Talepleri.
  const post = calls().find((c) => c.method === 'POST')!;
  expect(post.url.pathname).toBe('/planning/department-requests/');
  const body = post.body as FormData;
  expect(body.get('title')).toBe('BÜKÜM İŞLEMİ · 304-02');
  expect(body.get('description')).toBe('Kenarlar 90°');
  expect(body.get('needed_date')).toBe('2026-12-01');
  expect(body.get('priority')).toBe('normal');
  // The part's file goes with the request, tied to its row (the second part now).
  expect((body.getAll('files') as File[]).map((f) => f.name)).toEqual(['p40.dxf']);
  expect(JSON.parse(String(body.get('file_item_mapping')))).toEqual({ '0': [1] });
  const card = { item_id: 3, item_code: BUKUM.code, item_name: 'BÜKÜM İŞLEMİ', item_unit: 'adet' };
  expect(JSON.parse(String(body.get('items')))).toEqual([
    { ...card, job_no: '304-02', quantity: 4, item_description: 'P-26', item_specifications: null },
    // The next part keeps the job of the one before.
    {
      ...card,
      job_no: '304-02',
      quantity: 1,
      item_description: 'P-40 kapak',
      item_specifications: null,
    },
  ]);
  // The new request's fason job opens.
  expect(await screen.findByRole('dialog', { name: /Fason · DR-2026-0042/ })).toBeInTheDocument();
});

const SENT = {
  ...DETAIL,
  material_step: 'sent',
  material_label: 'Fasonda',
  can_send: false,
  unsent_orders: [],
  suppliers: ['Sezgin Metal'],
  supplier_details: [
    {
      id: 7,
      name: 'Sezgin Metal',
      contact_person: 'Ali Bey',
      phone: '0555 111 22 33',
      email: '',
      address: 'OSB 3. Cadde No: 5, Kayseri',
      source: 'order',
    },
  ],
  actions: {
    hand_over: { done: true, enabled: false, reason: '' },
    receive: { done: true, enabled: false, reason: '' },
    send: { done: true, enabled: false, reason: '' },
    receive_return: { done: false, enabled: true, reason: '' },
  },
  returnable_orders: [
    {
      id: 77,
      supplier: 'Sezgin Metal',
      lines: [
        {
          po_line: 501,
          item_code: 'F001',
          item_name: 'BÜKÜM İŞLEMİ',
          description: 'P-26',
          job_no: '304-02',
          unit: 'adet',
          ordered: '2.00',
          received: '0.00',
          receivable: '2.00',
        },
      ],
    },
  ],
};

it('takes the work coming back in on Fason Sevkiyatı, like a Mal Kabul', async () => {
  fetchMock.mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (init?.method === 'POST' && path === '/fason/jobs/5/receive_return/')
      return json({ ...SENT, material_step: 'returned', returnable_orders: [] });
    if (path === '/fason/jobs/5/') return json(SENT);
    if (path === '/fason/jobs/') return json({ count: 1, results: [SENT] });
    return json({});
  });
  renderWithProviders(<WarehouseFasonPage />, { route: '/warehouse/fason?tab=at_supplier&job=5' });
  const dialog = await screen.findByRole('dialog', { name: /Fason · DR-2026-0042/ });
  // Where it went: contact and address.
  const supplier = await within(dialog).findByTestId('fason-supplier');
  expect(supplier).toHaveTextContent('Ali Bey · 0555 111 22 33');
  expect(supplier).toHaveTextContent('OSB 3. Cadde No: 5, Kayseri');

  fireEvent.click(within(dialog).getByRole('button', { name: 'Dönen İşi Teslim Al' }));
  const form = await screen.findByRole('dialog', { name: 'Dönen İşi Teslim Al' });
  // An irsaliye, or a note saying why there is none.
  fireEvent.click(within(form).getByRole('button', { name: 'Kaydet ve İşle' }));
  await waitFor(() => expect(notify.warning).toHaveBeenCalled());
  fireEvent.click(within(form).getByRole('checkbox', { name: /İrsaliye yok/ }));
  fireEvent.change(within(form).getByLabelText(/^Not/), {
    target: { value: 'Elden teslim, irsaliye sonra gelecek' },
  });
  // Half of it came back.
  fireEvent.change(within(form).getByLabelText('Teslim alınan BÜKÜM İŞLEMİ P-26'), {
    target: { value: '1' },
  });
  fireEvent.click(within(form).getByRole('button', { name: 'Kaydet ve İşle' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Dönen iş teslim alındı'));
  const post = calls().find((c) => c.method === 'POST')!;
  expect(post.url.pathname).toBe('/fason/jobs/5/receive_return/');
  expect(post.body).toEqual({
    purchase_order: 77,
    lines: [{ po_line: 501, quantity: '1' }],
    irsaliye_no: '',
    irsaliye_date: null,
    note: 'Elden teslim, irsaliye sonra gelecek',
  });
});

it('shows a step that has to wait, disabled, with the reason; the proposed supplier on the table', async () => {
  const waiting = {
    ...DETAIL,
    purchase_step: 'purchase_request',
    purchase_label: 'Satınalma talebi onayda',
    can_send: false,
    unsent_orders: [],
    suppliers: [],
    proposed_suppliers: ['Sezgin Metal'],
    actions: {
      hand_over: { done: true, enabled: false, reason: '' },
      receive: { done: true, enabled: false, reason: '' },
      send: {
        done: false,
        enabled: false,
        reason: 'Sipariş bekleniyor (satınalma talebi onayda).',
      },
      receive_return: {
        done: false,
        enabled: false,
        reason: 'Malzeme henüz tedarikçiye gönderilmedi.',
      },
    },
  };
  fetchMock.mockImplementation(async (url) => {
    const path = new URL(String(url)).pathname;
    if (path === '/fason/jobs/5/') return json(waiting);
    if (path === '/fason/jobs/') return json({ count: 1, results: [waiting] });
    return json({});
  });
  renderWithProviders(<WarehouseFasonPage />, { route: '/warehouse/fason?tab=to_send&job=5' });
  expect(await screen.findByText('Sezgin Metal (önerilen)')).toBeInTheDocument();
  const dialog = await screen.findByRole('dialog', { name: /Fason · DR-2026-0042/ });
  const send = await within(dialog).findByRole('button', { name: 'Tedarikçiye Gönder' });
  expect(send).toBeDisabled();
  expect(
    within(dialog).getByLabelText(
      'Tedarikçiye Gönder: Sipariş bekleniyor (satınalma talebi onayda).',
    ),
  ).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Dönen İşi Teslim Al' })).toBeDisabled();
  // Done steps leave no button.
  expect(within(dialog).queryByRole('button', { name: 'Malzemeyi Teslim Al' })).toBeNull();
});

it('follows a job split across suppliers: each line its own order and state, each order sent on its own', async () => {
  const split = {
    ...DETAIL,
    material_step: 'partly_sent',
    material_label: 'Kısmen fasonda',
    suppliers: ['Kaplamacı A.Ş.', 'Sezgin Metal', 'Tornacı'],
    can_send: true,
    lines: [
      {
        ...DETAIL.lines[0],
        id: 1,
        description: 'P-26',
        material_step: 'at_supplier',
        material_label: 'Fasonda',
      },
      {
        ...DETAIL.lines[0],
        id: 2,
        description: 'P-40',
        orders: [{ id: 78, supplier: 'Kaplamacı A.Ş.', sent: false }],
        material_step: 'to_send',
        material_label: 'Gönderilecek',
      },
    ],
    unsent_orders: [
      {
        id: 78,
        supplier: 'Kaplamacı A.Ş.',
        lines: 1,
        items: [
          { item_name: 'BÜKÜM İŞLEMİ', description: 'P-40', job_no: '304-02', quantity: '3.00' },
        ],
      },
    ],
    actions: {
      hand_over: { done: true, enabled: false, reason: '' },
      receive: { done: true, enabled: false, reason: '' },
      send: { done: false, enabled: true, reason: '' },
      receive_return: {
        done: false,
        enabled: false,
        reason: 'Gönderilen siparişlerde dönecek satır yok.',
      },
    },
  };
  fetchMock.mockImplementation(async (url) => {
    const path = new URL(String(url)).pathname;
    if (path === '/fason/jobs/5/') return json(split);
    if (path === '/fason/jobs/') return json({ count: 1, results: [split] });
    return json({});
  });
  renderWithProviders(<WarehouseFasonPage />, { route: '/warehouse/fason?tab=to_send&job=5' });
  // Three suppliers: two by name, the third as +1.
  expect(await screen.findByText('Kaplamacı A.Ş., Sezgin Metal +1')).toBeInTheDocument();
  const dialog = await screen.findByRole('dialog', { name: /Fason · DR-2026-0042/ });
  const lines = await within(dialog).findByRole('table', { name: 'Satınalma kalemleri' });
  expect(within(lines).getByText('Fasonda').closest('tr')).toHaveTextContent('P-26');
  expect(within(lines).getByText('Gönderilecek').closest('tr')).toHaveTextContent(
    '#78 Kaplamacı A.Ş.',
  );
  // The send form shows what this order carries.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Tedarikçiye Gönder' }));
  const send = await screen.findByRole('dialog', { name: 'Tedarikçiye Gönder' });
  expect(within(send).getByTestId('fason-send-items')).toHaveTextContent('P-40 · 304-02 × 3');
});

it('lists what changed on the request, newest first, and hides the section when nothing did', async () => {
  fetchMock.mockImplementation(async (url) => {
    const path = new URL(String(url)).pathname;
    if (path === '/fason/jobs/5/')
      return json({
        ...DETAIL,
        changes: [
          {
            id: 2,
            at: '2026-12-02T09:30:00Z',
            by: 'Satın Alma',
            entries: ['Dosya silindi: cizim-rev0.pdf (DR-2026-0042)'],
          },
          {
            id: 1,
            at: '2026-12-01T08:00:00Z',
            by: 'Ali Atölye',
            entries: [
              'Miktar: 2 → 3 (DR-2026-0042)',
              'Dosya eklendi: cizim-rev1.pdf (DR-2026-0042)',
            ],
          },
        ],
      });
    if (path === '/fason/jobs/') return json({ count: 1, results: [JOB] });
    return json({});
  });
  renderWithProviders(<FasonPage />, { route: '/general/fason?job=5' });
  const dialog = await screen.findByRole('dialog', { name: /Fason · DR-2026-0042/ });
  expect(await within(dialog).findByText('Değişiklikler')).toBeInTheDocument();
  const removed = within(dialog).getByText('Dosya silindi: cizim-rev0.pdf (DR-2026-0042)');
  const added = within(dialog).getByText('Dosya eklendi: cizim-rev1.pdf (DR-2026-0042)');
  expect(within(dialog).getByText(/Ali Atölye/)).toBeInTheDocument();
  // Newest first.
  expect(removed.compareDocumentPosition(added) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('shows no Değişiklikler section for a request nobody changed', async () => {
  renderWithProviders(<FasonPage />, { route: '/general/fason?job=5' });
  const dialog = await screen.findByRole('dialog', { name: /Fason · DR-2026-0042/ });
  expect(await within(dialog).findByText('P-26 × 2')).toBeInTheDocument();
  expect(within(dialog).queryByText('Değişiklikler')).not.toBeInTheDocument();
});
