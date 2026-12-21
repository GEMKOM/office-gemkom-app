import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { DepartmentRequestsPage } from './DepartmentRequestsPage';

// Mantine modals with many fields are slow in jsdom when the whole suite runs in parallel.
vi.setConfig({ testTimeout: 30_000 });
// A tab's list loads after the bubble counts: two round trips before the first row.
configure({ asyncUtilTimeout: 5_000 });

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  // A stock-card manager: edit, delete and "Yeni kart" are shown.
  isSuperuser: () => true,
  hasPerm: () => false,
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 7, username: 'ben', first_name: 'Ben', last_name: 'Kendim' } }),
}));

const fetchMock = vi.mocked(authedFetch);

const APPROVED = [
  {
    id: 3,
    requestor_username: 'ayse',
    department: 'maintenance',
    priority: 'urgent',
    needed_date: '2026-12-01',
    status: 'approved',
    status_label: 'Onaylandı',
    items_count: 2,
  },
];

const DEPARTMENT_DETAIL = {
  ...APPROVED[0],
  title: 'Bakım malzemesi',
  description: 'Hat 2',
  requestor_full_name: 'Ayşe Yılmaz',
  items: [
    { item_code: 'K-1', item_name: 'Rulman', quantity: 4, item_unit: 'adet', job_no: '254-01' },
    { code: 'K-2', name: 'Kayış', quantity: 1, unit: 'metre', job_no: '254-02' },
  ],
  files: [],
  approvals: [
    {
      stage_instances: [
        {
          name: 'Müdür',
          decisions: [{ decision: 'rejected', comment: 'Önce fiyat', approver_name: 'Can' }],
        },
      ],
    },
  ],
};

const PLANNING = [
  {
    id: 7,
    request_number: 'PT-7',
    title: 'Rulman alımı',
    created_by_username: 'ben',
    priority: 'normal',
    status: 'draft',
    status_label: 'Taslak',
    items_count: 1,
  },
  {
    id: 9,
    request_number: 'PT-9',
    title: 'Tamamlanan',
    status: 'completed',
    status_label: 'Tamamlandı',
  },
];

const PENDING_ERP = [
  {
    id: 8,
    title: 'ERP bekleyen',
    status: 'pending_erp_entry',
    status_label: 'ERP Girişi Bekliyor',
    items_count: 1,
  },
];

const PLANNING_DETAIL = {
  ...PLANNING[0],
  description: '',
  needed_date: '2026-12-10',
  check_inventory: false,
  files: [],
  items: [
    {
      id: 101,
      item_code: 'K-1',
      item_name: 'Rulman',
      item_unit: 'adet',
      job_no: '254-01',
      quantity: '4.00',
      quantity_to_purchase: '4.00',
      purchase_request_info: [{ request_number: 'SAT-1', status: 'approved' }],
    },
  ],
};

const ERP_DETAIL = {
  ...PENDING_ERP[0],
  items: [{ id: 201, item_code: 'K-9', job_no: '254-01', quantity: 2 }],
  files: [],
};

function json(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );
}

type Call = { url: URL; method: string; body: unknown };
function calls(): Call[] {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url: new URL(String(url)),
    method: init?.method ?? 'GET',
    body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
  }));
}
const callsTo = (path: string, method = 'GET') =>
  calls().filter((c) => c.method === method && c.url.pathname === path);
const params = (call: Call | undefined) => Object.fromEntries(call!.url.searchParams);

function LocationProbe() {
  return <div data-testid="location">{useLocation().search}</div>;
}

function renderPage(route = '/planning/department-requests') {
  return renderWithProviders(
    <ModalsProvider>
      <DepartmentRequestsPage />
      <LocationProbe />
    </ModalsProvider>,
    { route },
  );
}

const DRAFT = {
  id: 21,
  title: 'Yarım kalan bakım talebi',
  description: '',
  priority: 'normal',
  needed_date: '2026-12-15',
  check_inventory: false,
  department_request: 3,
  department_request_number: 'DR-2026-0003',
  items: [
    {
      item_code: 'K-1',
      item_name: 'Rulman',
      item_unit: 'adet',
      job_no: '254-01',
      quantity: 4,
      sourceIndex: 0,
    },
  ],
  files: [],
  item_count: 1,
  created_by: 5,
  created_by_name: 'Plan Ci',
  created_at: '2026-12-05T09:00:00Z',
  updated_at: '2026-12-06T16:30:00Z',
};
let drafts: (typeof DRAFT)[] = [];
let approvedRows: typeof APPROVED = APPROVED;
let erpRows: typeof PENDING_ERP = PENDING_ERP;

const LINES = [
  {
    id: 301,
    planning_request: 7,
    planning_request_number: 'PT-7',
    department_request_number: 'DR-2026-0003',
    job_no: '254-01',
    item_code: '0018 0001',
    item_name: 'Cıvata M12',
    item_category_code: '0018',
    item_category_name: 'Civata',
    item_unit: 'adet',
    quantity: '10.00',
    quantity_from_inventory: '0.00',
    quantity_to_purchase: '10.00',
    line_status: 'in_pr',
    line_status_label: 'Satın Alma Talebinde',
    requestor_name: 'Ayşe Yılmaz',
    created_by_name: 'Plan Ci',
    department: 'maintenance',
    request_priority: 'urgent',
    request_priority_label: 'Acil',
    needed_date: '2026-12-20',
    request_created_at: '2026-12-01T08:00:00Z',
    is_delivered: false,
    delivered_quantity: '0.00',
    procurement: {
      pr_number: 'SAT-12',
      pr_status: 'submitted',
      pr_status_label: 'Onay Bekliyor',
      pr_count: 1,
      po_id: null,
      po_supplier_name: null,
      po_ordered_at: null,
      po_delivery_days: null,
      po_expected_delivery: null,
      po_unit_price: null,
      po_currency: null,
      po_count: 0,
      ordered_quantity: '0.00',
    },
  },
];

// A Lineer Kesim plan waiting for the warehouse's stock check (Depo onayı).
const CUTTING_PLAN = {
  key: 'LC-0034',
  title: 'GS-10460',
  planning_request_number: null,
  confirmed_at: '2026-12-18T06:36:42Z',
  confirmed_by: 'Birhan İşbilir',
  handed_out_at: null,
  handed_out_by: null,
  jobs: ['293-15'],
  warehouse_review: 'pending',
  readiness: {
    ready: false,
    bars: 2,
    items: [{ from_stock: 1, to_buy: 1, needed: 2, ready: 1, missing: 1 }],
  },
};

beforeEach(() => {
  drafts = [];
  approvedRows = APPROVED;
  erpRows = PENDING_ERP;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const u = new URL(String(url));
    const path = u.pathname;
    if (method === 'GET' && path === '/planning/department-requests/approved_requests/') {
      return json({ count: approvedRows.length, results: approvedRows });
    }
    if (method === 'GET' && path === '/planning/department-requests/3/') {
      return json(DEPARTMENT_DETAIL);
    }
    if (method === 'GET' && path === '/planning/requests/') {
      if (u.searchParams.get('status') === 'pending_erp_entry') {
        return json({ count: erpRows.length, results: erpRows });
      }
      if (u.searchParams.get('request_number') === 'PT-7') {
        return json({ count: 1, results: [PLANNING[0]] });
      }
      return json({ count: 2, results: PLANNING });
    }
    if (method === 'GET' && path === '/planning/request-drafts/') {
      const dr = u.searchParams.get('department_request');
      const rows = drafts.filter((d) => !dr || String(d.department_request) === dr);
      return json({ count: rows.length, results: rows });
    }
    if (method === 'GET' && path === '/planning/request-drafts/21/') return json(DRAFT);
    if (method === 'GET' && path === '/planning/items/') return json({ count: 1, results: LINES });
    if (method === 'GET' && path === '/procurement/item-categories/') {
      return json([
        { id: 1, code: '0018', name: 'Civata' },
        { id: 2, code: '0003', name: 'Somun' },
      ]);
    }
    if (method === 'PUT' && path === '/planning/request-drafts/21/') return json(DRAFT);
    if (method === 'GET' && path === '/planning/requests/7/') return json(PLANNING_DETAIL);
    if (method === 'GET' && path === '/planning/requests/8/') return json(ERP_DETAIL);
    if (method === 'GET' && path === '/users/dropdown/') {
      return json(
        u.searchParams.get('group') === 'planlama'
          ? [{ id: 5, username: 'plan', full_name: 'Plan Ci' }]
          : [{ id: 6, username: 'ayse', full_name: 'Ayşe Yılmaz' }],
      );
    }
    if (method === 'GET' && path === '/projects/job-orders/dropdown/') {
      return json([
        { job_no: '254-01', title: 'Vinç' },
        { job_no: '254-02', title: 'Konveyör' },
      ]);
    }
    if (method === 'GET' && path === '/linear_cutting/plans/hand-out/') {
      return json({ results: u.searchParams.get('stage') === 'review' ? [CUTTING_PLAN] : [] });
    }
    if (method === 'POST' && path === '/planning/requests/') return json({ id: 50 }, 201);
    if (method === 'PATCH') return json({ id: 7 });
    if (method === 'POST') return json({});
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
  vi.spyOn(notify, 'info');
  vi.spyOn(notify, 'warning');
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const row = (text: string) => screen.getByText(text).closest('tr')!;
/** The form's job order list (open ones); the İş Emri filter loads all of them. */
const formJobOrderCalls = () =>
  callsTo('/projects/job-orders/dropdown/').filter(
    (c) => c.url.searchParams.get('open_only') === 'true',
  );
const tab = (name: RegExp) => screen.getByRole('tab', { name });

/** A row's stock-code search box (Mantine's select also labels a hidden input). */
const codeInput = (scope: Pick<typeof screen, 'getAllByLabelText'>, n: number) =>
  scope
    .getAllByLabelText(`Ürün kodu ${n}`)
    .find((el) => (el as HTMLInputElement).type !== 'hidden')!;

it('shows each list in its own tab, with a bubble on the lists waiting on planning', async () => {
  renderPage('/planning/department-requests?dr_department=maintenance&pr_status=draft');
  expect(await screen.findByText('ayse')).toBeInTheDocument();
  expect(screen.getByText('Acil')).toBeInTheDocument();
  // Opens on the first tab with a bubble; the others' lists wait for their tab.
  expect(tab(/^Departman Talepleri/)).toHaveAttribute('aria-selected', 'true');
  expect(tab(/^Departman Talepleri/)).toHaveTextContent('1');
  expect(tab(/^ERP Girişi Bekleyen/)).toHaveAccessibleName(
    /^ERP Girişi Bekleyen\s*1 ERP kodu bekliyor$/,
  );
  expect(tab(/^Planlama Talepleri/)).toHaveAccessibleName('Planlama Talepleri');
  expect(tab(/^Taslaklar/)).toHaveAccessibleName('Taslaklar');
  expect(screen.queryByText('Rulman alımı')).toBeNull();

  const approvedCalls = callsTo('/planning/department-requests/approved_requests/').map(params);
  expect(approvedCalls).toContainEqual({ page_size: '1' });
  expect(approvedCalls).toContainEqual({
    page: '1',
    page_size: '20',
    ordering: '-id',
    department: 'maintenance',
  });
  expect(callsTo('/planning/requests/').map(params)).toEqual([
    { status: 'pending_erp_entry', page_size: '1' },
  ]);
  expect(params(callsTo('/planning/request-drafts/')[0])).toEqual({ page_size: '1' });
  // "Oluştur" lists the planlama group; job orders wait for the form.
  expect(params(callsTo('/users/dropdown/').find((c) => c.url.searchParams.has('group')))).toEqual({
    group: 'planlama',
  });
  // The form's open job orders wait for the form; the İş Emri filter box lists all of them.
  expect(callsTo('/projects/job-orders/dropdown/').map(params)).not.toContainEqual({
    open_only: 'true',
  });

  fireEvent.click(tab(/^ERP Girişi Bekleyen/));
  expect(await screen.findByText('ERP bekleyen')).toBeInTheDocument();
  expect(screen.getByTestId('location')).toHaveTextContent('tab=erp');
  expect(within(row('ERP bekleyen')).queryByRole('button', { name: 'Düzenle' })).toBeNull();
  expect(callsTo('/planning/requests/').map(params)).toContainEqual({
    page: '1',
    page_size: '20',
    ordering: '-id',
    status: 'pending_erp_entry',
  });

  fireEvent.click(tab(/^Planlama Talepleri/));
  expect(await screen.findByText('Rulman alımı')).toBeInTheDocument();
  expect(callsTo('/planning/requests/').map(params)).toContainEqual({
    page: '1',
    page_size: '20',
    ordering: '-id',
    status: 'draft',
  });
  // Cancel is offered until converted / completed.
  expect(within(row('Rulman alımı')).getByRole('button', { name: 'İptal Et' })).toBeInTheDocument();
  expect(within(row('Tamamlanan')).queryByRole('button', { name: 'İptal Et' })).toBeNull();
});

it('lists the cutting plans in the warehouse stock check on their own tab', async () => {
  renderPage('/planning/department-requests?tab=cutting');
  expect(await screen.findByText('LC-0034')).toBeInTheDocument();
  expect(tab(/^Stok Kontrolündeki Kesim Planları/)).toHaveAttribute('aria-selected', 'true');
  expect(tab(/^Stok Kontrolündeki Kesim Planları/)).toHaveTextContent('1');
  const plan = row('LC-0034');
  expect(within(plan).getByText('Depo stok kontrolünde')).toBeInTheDocument();
  expect(within(plan).getByText('293-15')).toBeInTheDocument();
  expect(within(plan).getByRole('link', { name: 'LC-0034' })).toHaveAttribute(
    'href',
    '/planning/linear-cutting/cuts/?session=LC-0034',
  );
  expect(params(callsTo('/linear_cutting/plans/hand-out/')[0])).toEqual({ stage: 'review' });
});

it('opens on Planlama Talepleri when nothing waits on planning', async () => {
  approvedRows = [];
  erpRows = [];
  renderPage();
  expect(await screen.findByText('Rulman alımı')).toBeInTheDocument();
  expect(tab(/^Planlama Talepleri/)).toHaveAttribute('aria-selected', 'true');
  expect(tab(/^Departman Talepleri/)).toHaveAccessibleName('Departman Talepleri');
  expect(tab(/^ERP Girişi Bekleyen/)).toHaveAccessibleName('ERP Girişi Bekleyen');
  // Nothing was put in the URL: a reload decides again.
  expect(screen.getByTestId('location')).not.toHaveTextContent('tab=');
});

it('filters every request list by İş Emri from the URL', async () => {
  renderPage(
    '/planning/department-requests?tab=department&dr_job_no=293-11&erp_job_no=304-05&pr_job_no=293-15',
  );
  expect(await screen.findByText('ayse')).toBeInTheDocument();
  expect(callsTo('/planning/department-requests/approved_requests/').map(params)).toContainEqual({
    page: '1',
    page_size: '20',
    ordering: '-id',
    job_no: '293-11',
  });

  fireEvent.click(tab(/^ERP Girişi Bekleyen/));
  expect(await screen.findByText('ERP bekleyen')).toBeInTheDocument();
  expect(callsTo('/planning/requests/').map(params)).toContainEqual({
    page: '1',
    page_size: '20',
    ordering: '-id',
    status: 'pending_erp_entry',
    job_no: '304-05',
  });

  fireEvent.click(tab(/^Planlama Talepleri/));
  expect(await screen.findByText('Rulman alımı')).toBeInTheDocument();
  expect(callsTo('/planning/requests/').map(params)).toContainEqual({
    page: '1',
    page_size: '20',
    ordering: '-id',
    job_no: '293-15',
  });
});

it('lists the lines of the planning requests, with their filters in the URL', async () => {
  renderPage(
    '/planning/department-requests?tab=planning&view=lines&ln_line_status=in_pr&ln_line_status=to_buy' +
      '&ln_item_category=0018&ln_department=maintenance&ln_po=%2342&ln_created_start=2026-12-01',
  );
  expect(await screen.findByText('Cıvata M12')).toBeInTheDocument();
  const line = row('Cıvata M12');
  expect(within(line).getByText('Satın Alma Talebinde')).toBeInTheDocument();
  expect(within(line).getByText('SAT-12')).toBeInTheDocument();
  expect(within(line).getByText('DR-2026-0003')).toBeInTheDocument();
  // The request list does not load in the line view.
  expect(callsTo('/planning/requests/').map(params)).toEqual([
    { status: 'pending_erp_entry', page_size: '1' },
  ]);
  expect(params(callsTo('/planning/items/')[0])).toEqual({
    include_procurement: 'true',
    line_status: 'in_pr,to_buy',
    item_category: '0018',
    department: 'maintenance',
    po: '42',
    request_created_after: '2026-12-01',
    request_created_before: '2026-12-01',
    ordering: '-id',
    page: '1',
    page_size: '20',
  });

  fireEvent.click(within(line).getByRole('button', { name: 'Talebi Aç' }));
  expect(await screen.findByText('Planlama Talebi Detayları')).toBeInTheDocument();
  expect(callsTo('/planning/requests/7/').length).toBeGreaterThan(0);
});

it('switches Planlama Talepleri between requests and lines', async () => {
  renderPage('/planning/department-requests?tab=planning');
  expect(await screen.findByText('Rulman alımı')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Kalemler'));
  expect(await screen.findByText('Cıvata M12')).toBeInTheDocument();
  expect(screen.getByTestId('location')).toHaveTextContent('view=lines');
  // The less used filters wait behind a button.
  expect(screen.getByRole('button', { name: /^Durum/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Tedarikçi/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Daha fazla filtre (14)' }));
  expect(screen.getByRole('button', { name: /^Tedarikçi/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Daha az filtre' }));
  expect(screen.queryByRole('button', { name: /^Tedarikçi/ })).toBeNull();
  fireEvent.click(screen.getByText('Talepler'));
  expect(await screen.findByText('Rulman alımı')).toBeInTheDocument();
  expect(screen.getByTestId('location')).not.toHaveTextContent('view=');
});

it('shows a department request with its rejection comments, then transfers it through the 3 steps', async () => {
  renderPage();
  await screen.findByText('ayse');
  fireEvent.click(within(row('ayse')).getByRole('button', { name: 'Detayları Görüntüle' }));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('request=3'));
  expect(await screen.findByText('Önce fiyat')).toBeInTheDocument();
  expect(screen.getByText('Can - Müdür')).toBeInTheDocument();
  expect(screen.getByText('Kayış')).toBeInTheDocument();

  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Transfer Et' }));
  expect(
    await screen.findByText('Planlama Talebi Oluştur (Departman Talebinden)'),
  ).toBeInTheDocument();
  await waitFor(() => expect(screen.getByTestId('location')).not.toHaveTextContent('request='));
  const rows = screen.getAllByTestId('item-row');
  expect(rows).toHaveLength(2);
  expect(codeInput(within(rows[1]!), 2)).toHaveValue('K-2');
  // One job-order request for every row.
  await waitFor(() => expect(formJobOrderCalls()).toHaveLength(1));

  fireEvent.click(screen.getByRole('button', { name: 'Oluştur' }));
  expect(await screen.findByText('Departman Talebi Transfer İşlemi')).toBeInTheDocument();
  expect(callsTo('/planning/requests/', 'POST')).toHaveLength(0);

  fireEvent.click(screen.getByRole('button', { name: 'Excel Dışa Aktar' }));
  expect(notify.success).toHaveBeenCalledWith('Ürünler CSV olarak dışa aktarıldı');
  fireEvent.click(await screen.findByRole('button', { name: 'Devam Et' }));
  expect(notify.warning).toHaveBeenCalledWith('Lütfen ERP kodunu girin');
  fireEvent.change(screen.getByRole('textbox', { name: /ERP Kodu/ }), {
    target: { value: ' ERP-55 ' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Devam Et' }));
  expect(await screen.findByText('ERP-55')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Talebi Gönder' }));

  await waitFor(() => expect(callsTo('/planning/requests/', 'POST')).toHaveLength(1));
  const body = callsTo('/planning/requests/', 'POST')[0]!.body as FormData;
  expect(body.get('department_request_id')).toBe('3');
  expect(body.get('request_number')).toBe('ERP-55');
  expect(body.get('needed_date')).toBe('2026-12-01');
  expect(body.get('priority')).toBe('urgent');
  expect(body.has('check_inventory')).toBe(false);
  expect(JSON.parse(String(body.get('items')))).toEqual([
    {
      job_no: '254-01',
      quantity: 4,
      item_code: 'K-1',
      item_name: 'Rulman',
      item_unit: 'adet',
      source_item_index: 0,
    },
    {
      job_no: '254-02',
      quantity: 1,
      item_code: 'K-2',
      item_name: 'Kayış',
      item_unit: 'metre',
      source_item_index: 1,
    },
  ]);
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Talep başarıyla gönderildi'));
});

it('creates a standalone request only with a title, a date and items', async () => {
  renderPage('/planning/department-requests?tab=planning');
  await screen.findByText('Rulman alımı');
  fireEvent.click(screen.getByRole('button', { name: 'Yeni Planlama Talebi' }));
  expect(await screen.findByText('Yeni Planlama Talebi Oluştur')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Oluştur' }));
  expect(await screen.findAllByText('Bu alan gereklidir')).toHaveLength(2);

  fireEvent.change(screen.getByRole('textbox', { name: /Başlık/ }), { target: { value: 'Yeni' } });
  fireEvent.change(screen.getByLabelText(/İhtiyaç Tarihi/), { target: { value: '2026-12-20' } });
  fireEvent.click(screen.getByRole('button', { name: 'Oluştur' }));
  await waitFor(() =>
    expect(notify.warning).toHaveBeenCalledWith('En az bir ürün eklemeniz gerekiyor'),
  );

  fireEvent.click(screen.getByRole('button', { name: 'Ürün Ekle' }));
  fireEvent.change(codeInput(screen, 1), { target: { value: 'K-5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Oluştur' }));
  await waitFor(() =>
    expect(notify.error).toHaveBeenCalledWith('Tüm ürünler için iş no gereklidir'),
  );
  expect(screen.queryByText('Departman Talebi Transfer İşlemi')).toBeNull();
});

it('edits a planning request with a PATCH of the changed fields only', async () => {
  renderPage('/planning/department-requests?tab=planning');
  await screen.findByText('Rulman alımı');
  fireEvent.click(within(row('Rulman alımı')).getByRole('button', { name: 'Düzenle' }));
  expect(await screen.findByText('Planlama Talebi Düzenle')).toBeInTheDocument();
  expect(codeInput(screen, 1)).toHaveValue('K-1');

  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(notify.info).toHaveBeenCalledWith('Değişiklik yapılmadı'));
  expect(callsTo('/planning/requests/7/', 'PATCH')).toHaveLength(0);

  fireEvent.change(screen.getByRole('textbox', { name: /Başlık/ }), {
    target: { value: 'Rulman alımı 2' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(callsTo('/planning/requests/7/', 'PATCH')).toHaveLength(1));
  expect(callsTo('/planning/requests/7/', 'PATCH')[0]!.body).toEqual({ title: 'Rulman alımı 2' });
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('Planlama talebi başarıyla güncellendi'),
  );
});

it('cancels a planning request after the confirm', async () => {
  renderPage('/planning/department-requests?tab=planning');
  await screen.findByText('Rulman alımı');
  fireEvent.click(within(row('Rulman alımı')).getByRole('button', { name: 'İptal Et' }));
  expect(
    await screen.findByText('Bu planlama talebini iptal etmek istediğinizden emin misiniz?'),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Evet, İptal Et' }));
  await waitFor(() => expect(callsTo('/planning/requests/7/cancel/', 'POST')).toHaveLength(1));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('Planlama talebi başarıyla iptal edildi'),
  );
});

it('opens ?talep=<number> as the planning request and drops the param on close', async () => {
  renderPage('/planning/department-requests?talep=PT-7');
  expect(await screen.findByText('Planlama Talebi Detayları')).toBeInTheDocument();
  expect(await screen.findByText('SAT-1')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'CSV Dışa Aktar' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Satın Alma İçin Hazır İşaretle' })).toBeNull();
  // The header's close button and the footer's Kapat.
  fireEvent.click(
    within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Kapat' }).at(-1)!,
  );
  await waitFor(() => expect(screen.getByTestId('location')).not.toHaveTextContent('talep='));
});

it('marks a pending ERP request ready with its ERP code', async () => {
  renderPage('/planning/department-requests?tab=erp');
  await screen.findByText('ERP bekleyen');
  fireEvent.click(within(row('ERP bekleyen')).getByRole('button', { name: 'Detayları Görüntüle' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Satın Alma İçin Hazır İşaretle' }));
  fireEvent.change(await screen.findByRole('textbox', { name: /ERP Kodu/ }), {
    target: { value: 'E-1' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() =>
    expect(callsTo('/planning/requests/8/mark_ready_for_procurement/', 'POST')).toHaveLength(1),
  );
  expect(callsTo('/planning/requests/8/mark_ready_for_procurement/', 'POST')[0]!.body).toEqual({
    erp_code: 'E-1',
    request_number: 'E-1',
  });
  await waitFor(() => expect(screen.queryByText('Planlama Talebi Detayları')).toBeNull());
});

it('puts a bubble on Taslaklar only when there are drafts', async () => {
  renderPage();
  expect(await screen.findByText('ayse')).toBeInTheDocument();
  expect(tab(/^Taslaklar/)).toHaveAccessibleName('Taslaklar');
  fireEvent.click(tab(/^Taslaklar/));
  expect(await screen.findByText('Taslak yok.')).toBeInTheDocument();
});

it('a draft is reopened, sent through the 3 steps with draft_id, and Transfer Et finds it', async () => {
  drafts = [DRAFT];
  renderPage('/planning/department-requests?tab=drafts');
  expect(await screen.findByText('Yarım kalan bakım talebi')).toBeInTheDocument();
  expect(screen.getAllByText('Planlama Taslakları').length).toBeGreaterThan(0);
  expect(within(row('Yarım kalan bakım talebi')).getByText('Taslak')).toBeInTheDocument();
  expect(tab(/^Taslaklar/)).toHaveAccessibleName(/^Taslaklar\s*1 gönderilmeyi bekliyor$/);

  // Transfer Et on its department request opens the draft, not a fresh form.
  fireEvent.click(tab(/^Departman Talepleri/));
  await screen.findByText('ayse');
  fireEvent.click(within(row('ayse')).getByRole('button', { name: 'Transfer Et' }));
  expect(await screen.findByText('Taslak Planlama Talebi')).toBeInTheDocument();
  expect(notify.info).toHaveBeenCalledWith('Bu departman talebi için kaydedilmiş taslak açıldı');
  expect(callsTo('/planning/department-requests/3/')).toHaveLength(0);
  await waitFor(() => expect(formJobOrderCalls()).toHaveLength(1));

  fireEvent.click(screen.getByRole('button', { name: 'Gönder' }));
  expect(await screen.findByText('Departman Talebi Transfer İşlemi')).toBeInTheDocument();
  expect(callsTo('/planning/request-drafts/21/', 'PUT')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Excel Dışa Aktar' }));
  fireEvent.change(await screen.findByRole('textbox', { name: /ERP Kodu/ }), {
    target: { value: 'ERP-77' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Devam Et' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Talebi Gönder' }));

  await waitFor(() => expect(callsTo('/planning/requests/', 'POST')).toHaveLength(1));
  const body = callsTo('/planning/requests/', 'POST')[0]!.body as FormData;
  expect(body.get('draft_id')).toBe('21');
  expect(body.get('department_request_id')).toBe('3');
  expect(body.get('request_number')).toBe('ERP-77');
  expect(JSON.parse(String(body.get('items')))).toEqual([
    {
      job_no: '254-01',
      quantity: 4,
      item_code: 'K-1',
      item_name: 'Rulman',
      item_unit: 'adet',
      source_item_index: 0,
    },
  ]);
});
