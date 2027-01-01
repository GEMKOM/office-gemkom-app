import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { searchOpenJobOrders, searchStockItems } from '@/api/manufacturing/linearCuttingSessions';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { LinearCuttingCutsPage } from './LinearCuttingCutsPage';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

const SESSION = {
  key: 'LC-0001',
  title: 'Korkuluk',
  stock_length_mm: 6000,
  kerf_mm: '3.00',
  notes: 'not',
  tasks_created: false,
  planning_request_created: false,
  stock_entry_complete: true,
  optimization_summary: [{ bars_needed: 2 }],
  stock_bars: [
    {
      item_code: 'BR-40',
      item_name: 'Boru 40x40',
      length_mm: 6000,
      quantity: 2,
      item_unit: 'adet',
      declared_by_username: 'ayse',
    },
    { item_code: 'BR-40', item_name: 'Boru 40x40', length_mm: 3000, quantity: 1 },
  ],
  optimization_result: {
    warnings: ['Kesit şüpheli görünüyor'],
    groups: [
      {
        item_name: 'Boru 40x40',
        stock_length_mm: 6000,
        kerf_mm: 3,
        bars_needed: 2,
        efficiency_pct: 91.5,
        total_waste_mm: 800,
        total_pass_count: 3,
        bars: [
          {
            bar_index: 1,
            global_bar_index: 1,
            stock_length_mm: 6000,
            waste_mm: 400,
            is_remnant: true,
            cuts: [{ label: 'Dikme', nominal_mm: 1000, offset_mm: 0 }],
            passes: [{ seq: 1, kind: 'end', releases: 'Dikme' }],
          },
        ],
      },
      { item_code: 'NPU-80', bars_needed: 0, efficiency_pct: 80, total_waste_mm: 0, bars: [] },
    ],
  },
};

const PARTS = [
  {
    id: 12,
    item: 5,
    item_name: 'Boru 40x40',
    item_code: 'BR-40',
    label: '',
    nominal_length_mm: '800.00',
    quantity: 1,
    angle_left_deg: 45,
    angle_right_deg: 0,
    profile_height_mm: 0,
    setback_left_mm: '40.00',
    job_no: '',
    order: 2,
  },
  {
    id: 11,
    item: 5,
    item_name: 'Boru 40x40',
    item_code: 'BR-40',
    label: 'Dikme',
    image_no: 'R-7',
    nominal_length_mm: '1000.00',
    quantity: 2,
    angle_left_deg: 0,
    angle_right_deg: 0,
    profile_height_mm: 40,
    job_no: '254-01',
    order: 1,
  },
];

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
    body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
  }));
}
const callsTo = (method: string, path: string) =>
  calls().filter((c) => c.method === method && c.url.pathname === path);

type Handler = (call: { method: string; path: string; body: unknown }) => Promise<Response> | null;
let extra: Handler = () => null;

function LocationProbe() {
  return <div data-testid="location">{useLocation().search}</div>;
}

function renderPage(route = '/planning/linear-cutting/cuts/?session=LC-0001') {
  return renderWithProviders(
    <ModalsProvider>
      <LinearCuttingCutsPage />
      <LocationProbe />
    </ModalsProvider>,
    { route },
  );
}

beforeEach(() => {
  extra = () => null;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const path = new URL(String(url)).pathname;
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const custom = extra({ method, path, body });
    if (custom) return custom;
    if (method === 'GET' && path === '/linear_cutting/sessions/') {
      return json({ count: 2, results: [SESSION, { key: 'LC-0002', title: 'Merdiven' }] });
    }
    if (method === 'GET' && path === '/linear_cutting/sessions/LC-0001/') return json(SESSION);
    if (method === 'GET' && path === '/linear_cutting/parts/') return json(PARTS);
    if (method === 'GET' && path === '/linear_cutting/tasks/LC-0001-01/') {
      return json({ key: 'LC-0001-01', session: 'LC-0001' });
    }
    if (method === 'PATCH' && path.startsWith('/linear_cutting/parts/')) return json({ id: 1 });
    if (method === 'DELETE') return json(undefined, 204);
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'info');
  vi.spyOn(notify, 'warning');
  vi.spyOn(notify, 'error');
});

afterEach(() => {
  vi.restoreAllMocks();
});

const partRow = (id: number | string) =>
  screen.getAllByRole('row').find((r) => r.getAttribute('data-row-id') === `p-${id}`)!;

it('shows the empty state until a plan is chosen', async () => {
  renderPage('/planning/linear-cutting/cuts/');
  expect(screen.getByRole('heading', { name: 'Lineer Kesim' })).toBeInTheDocument();
  expect(screen.getByText(/Bir kesim planı seçin veya/)).toBeInTheDocument();
  await waitFor(() => expect(callsTo('GET', '/linear_cutting/sessions/')).toHaveLength(1));
  expect(callsTo('GET', '/linear_cutting/sessions/')[0]!.url.searchParams.get('ordering')).toBe(
    '-created_at',
  );
});

it('loads the plan from ?session=: details, parts in order, stock bars and the result', async () => {
  renderPage();
  expect(await screen.findByDisplayValue('Korkuluk')).toBeInTheDocument();
  expect(screen.getByLabelText('Plan No')).toHaveValue('LC-0001');
  // The stock bar reads in metres (never mm); the cut lengths stay in mm.
  expect(screen.getByLabelText('Stok Boyu (m)')).toHaveValue('6');
  expect(screen.getByDisplayValue('3')).toBeInTheDocument();
  expect(screen.getByDisplayValue('not')).toBeInTheDocument();
  // (The matcher collapses the label's double spaces.)
  expect(
    await screen.findByDisplayValue('LC-0001 — Korkuluk · 2 bar · Stok: Tamam'),
  ).toBeInTheDocument();

  // Sorted by order; a part without a name shows a dash.
  expect(await screen.findByText('Dikme', { selector: 'div' })).toBeInTheDocument();
  const bodyRows = screen.getAllByRole('row').filter((r) => r.getAttribute('data-row-id'));
  expect(bodyRows.map((r) => r.getAttribute('data-row-id'))).toEqual(['p-11', 'p-12']);
  expect(within(bodyRows[1]!).getByText('45° (alt uzun)')).toBeInTheDocument();
  expect(within(bodyRows[0]!).getByText('254-01')).toBeInTheDocument();
  // Uzunluk reads in metres, like every bar length.
  expect(within(bodyRows[1]!).getByText('0,8')).toBeInTheDocument();

  // Result: summary, warnings (also as toasts), a tab per material.
  expect(screen.getByText('91.5%', { exact: false })).toBeInTheDocument();
  expect(screen.getByText('800 mm')).toBeInTheDocument();
  expect(screen.getByText('2 profil grubu')).toBeInTheDocument();
  expect(screen.getByText('Kesit şüpheli görünüyor')).toBeInTheDocument();
  expect(notify.warning).toHaveBeenCalledWith('Kesit şüpheli görünüyor');
  expect(screen.getByRole('tab', { name: 'NPU-80' })).toBeInTheDocument();
  expect(screen.getByText('Bar #1')).toBeInTheDocument();
  expect(screen.getAllByText('6 m').length).toBeGreaterThan(0);
  expect(screen.getByText('Stoktan')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Kesim sırası (1)' }));
  expect(await screen.findByText('Parça ayırma')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Stok Barlar (3)' }));
  const modal = await screen.findByRole('dialog');
  expect(within(modal).getByText('ayse')).toBeInTheDocument();
  // A stock bar's length reads in metres.
  expect(within(modal).getByText('3 m')).toBeInTheDocument();
});

it('opens the plan of a ?task= link', async () => {
  renderPage('/planning/linear-cutting/cuts/?task=LC-0001-01');
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('?session=LC-0001'));
  expect(await screen.findByDisplayValue('Korkuluk')).toBeInTheDocument();
});

it('saves the plan details', async () => {
  extra = ({ method, path }) =>
    method === 'PATCH' && path === '/linear_cutting/sessions/LC-0001/'
      ? json({ ...SESSION, title: 'Korkuluk B' })
      : null;
  renderPage();
  fireEvent.change(await screen.findByDisplayValue('Korkuluk'), {
    target: { value: 'Korkuluk B' },
  });
  fireEvent.change(screen.getByLabelText('Stok Boyu (m)'), { target: { value: '100' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(notify.warning).toHaveBeenCalledWith(
    'Boy 100 m olamaz; en fazla 20 m girilebilir. Boy metre girilir: 100 mm ise 0,1 yazın.',
  );
  expect(callsTo('PATCH', '/linear_cutting/sessions/LC-0001/')).toHaveLength(0);

  fireEvent.change(screen.getByLabelText('Stok Boyu (m)'), { target: { value: '6' } });
  fireEvent.change(screen.getByLabelText('Kerf (mm)'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Plan kaydedildi.'));
  expect(callsTo('PATCH', '/linear_cutting/sessions/LC-0001/')[0]!.body).toEqual({
    title: 'Korkuluk B',
    stock_length_mm: 6000,
    kerf_mm: 3,
    notes: 'not',
  });
});

it('copies a part into a new row and bulk-saves it, naming unnamed parts in one go', async () => {
  extra = ({ method, path }) =>
    method === 'POST' && path === '/linear_cutting/parts/'
      ? json([{ id: 21 }, { id: 22 }], 201)
      : null;
  renderPage();
  await screen.findByText('Dikme', { selector: 'div' });
  expect(screen.getByRole('button', { name: 'Toplu Kaydet' })).toBeDisabled();

  fireEvent.click(within(partRow(11)).getByRole('button', { name: 'Kopyala' }));
  fireEvent.click(within(partRow(12)).getByRole('button', { name: 'Kopyala' }));

  const newRows = screen
    .getAllByRole('row')
    .filter((r) => r.getAttribute('data-row-id')?.startsWith('new-'));
  expect(newRows).toHaveLength(2);
  // The newest copy comes first and takes the next order.
  expect(within(newRows[0]!).getByLabelText('Sıra')).toHaveValue(4);
  expect(within(newRows[1]!).getByLabelText('Parça Adı')).toHaveValue('Dikme');
  fireEvent.change(within(newRows[1]!).getByLabelText('Adet'), { target: { value: '5' } });

  fireEvent.click(screen.getByRole('button', { name: 'Toplu Kaydet' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('2 parça kaydedildi.'));
  const [post] = callsTo('POST', '/linear_cutting/parts/');
  expect(post!.body).toEqual([
    expect.objectContaining({
      session: 'LC-0001',
      item: 5,
      label: '',
      nominal_length_mm: 800,
      angle_left_deg: 45,
      setback_left_mm: 40,
      order: 4,
    }),
    expect.objectContaining({ label: 'Dikme', quantity: 5, job_no: '254-01', order: 3 }),
  ]);
  // Only the unnamed one is renamed.
  expect(callsTo('PATCH', '/linear_cutting/parts/21/').map((c) => c.body)).toEqual([
    { label: 'Parça 21' },
  ]);
  expect(callsTo('PATCH', '/linear_cutting/parts/22/')).toHaveLength(0);
  await waitFor(() => expect(callsTo('GET', '/linear_cutting/parts/')).toHaveLength(2));
});

it('refuses to bulk-save an invalid new row', async () => {
  renderPage();
  await screen.findByText('Dikme', { selector: 'div' });
  fireEvent.click(screen.getByRole('button', { name: 'Parça Ekle' }));
  fireEvent.click(screen.getByRole('button', { name: 'Toplu Kaydet' }));
  expect(notify.warning).toHaveBeenCalledWith('Satır 1: Malzeme seçilmelidir.');
  expect(callsTo('POST', '/linear_cutting/parts/')).toHaveLength(0);

  // A new row can be removed again.
  const newRow = screen
    .getAllByRole('row')
    .find((r) => r.getAttribute('data-row-id')?.startsWith('new-'))!;
  fireEvent.click(within(newRow).getByRole('button', { name: 'Satırı Kaldır' }));
  expect(screen.getByRole('button', { name: 'Toplu Kaydet' })).toBeDisabled();
});

it('searches stock items and open job orders as the legacy dropdowns did', async () => {
  extra = ({ method, path }) => {
    if (method === 'GET' && path === '/procurement/items/') {
      return json({ results: [{ id: 8, name: 'Lama 40x5', code: 'LM-40', unit: 'kg' }] });
    }
    if (method === 'GET' && path === '/projects/job-orders/') {
      return json({ results: [{ job_no: '254-01', title: 'Kazan' }, { job_no: '254-02' }] });
    }
    return null;
  };
  expect(await searchStockItems('la')).toEqual([{ value: '8', label: 'Lama 40x5 — LM-40 • kg' }]);
  expect(Object.fromEntries(callsTo('GET', '/procurement/items/')[0]!.url.searchParams)).toEqual({
    search: 'la',
    page_size: '20',
    item_type: 'stock',
  });
  expect(await searchOpenJobOrders('25')).toEqual([
    { value: '254-01', label: '254-01 — Kazan' },
    { value: '254-02', label: '254-02' },
  ]);
  expect(Object.fromEntries(callsTo('GET', '/projects/job-orders/')[0]!.url.searchParams)).toEqual({
    search: '25',
    page_size: '20',
    ordering: '-created_at',
    status__in: 'active,draft,on_hold',
  });
});

it('edits a saved part in place and saves it with a default name', async () => {
  renderPage();
  await screen.findByText('Dikme', { selector: 'div' });
  const unnamed = () => partRow(12);
  fireEvent.click(within(unnamed()).getByRole('button', { name: 'Düzenle' }));
  fireEvent.change(within(unnamed()).getByLabelText('Uzunluk (m)'), { target: { value: '0.9' } });
  fireEvent.click(within(unnamed()).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Parça güncellendi.'));
  expect(callsTo('PATCH', '/linear_cutting/parts/12/')[0]!.body).toMatchObject({
    label: 'Parça 12',
    nominal_length_mm: 900,
    setback_left_mm: 40,
    profile_height_mm: 0,
  });

  // Cancel leaves the row as it was.
  fireEvent.click(within(partRow(11)).getByRole('button', { name: 'Düzenle' }));
  fireEvent.change(within(partRow(11)).getByLabelText('Parça Adı'), { target: { value: 'X' } });
  fireEvent.click(screen.getByRole('button', { name: 'İptal' }));
  expect(screen.getByText('Dikme', { selector: 'div' })).toBeInTheDocument();
});

it('derives an angle from the corner offset in the measurement panel', async () => {
  renderPage();
  await screen.findByText('Dikme', { selector: 'div' });
  const row = () => partRow(11);
  fireEvent.click(within(row()).getByRole('button', { name: 'Düzenle' }));
  fireEvent.click(within(row()).getByRole('button', { name: 'Ölçü paneli' }));
  expect(screen.getByText('Kenar ölçüsünden açı')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Sağ uç köşe farkı (mm)'), { target: { value: '40' } });
  fireEvent.change(screen.getByLabelText('Sağ uç uzun kenar'), { target: { value: 'far' } });
  expect(within(row()).getByLabelText('Sağ Açı')).toHaveValue(-45);
  // Typing the angle by hand clears the measurement.
  fireEvent.change(within(row()).getByLabelText('Sağ Açı'), { target: { value: '10' } });
  expect(screen.getByLabelText('Sağ uç köşe farkı (mm)')).toHaveValue(null);
  fireEvent.click(within(row()).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(callsTo('PATCH', '/linear_cutting/parts/11/')).toHaveLength(1));
  expect(callsTo('PATCH', '/linear_cutting/parts/11/')[0]!.body).toMatchObject({
    angle_right_deg: 10,
    setback_right_mm: null,
  });
});

it('deletes a part after confirmation', async () => {
  renderPage();
  await screen.findByText('Dikme', { selector: 'div' });
  fireEvent.click(within(partRow(11)).getByRole('button', { name: 'Sil' }));
  expect(await screen.findByText('"Dikme" parçasını silmek istiyor musunuz?')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Evet, Sil' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Parça silindi.'));
  expect(callsTo('DELETE', '/linear_cutting/parts/11/')).toHaveLength(1);
});

it('optimizes with the plan inputs, but not while new rows are unsaved', async () => {
  const result = { groups: [{ item_name: 'Yeni Sonuç', bars_needed: 1, bars: [] }] };
  extra = ({ method, path }) =>
    method === 'POST' && path === '/linear_cutting/sessions/LC-0001/optimize/'
      ? json(result)
      : null;
  renderPage();
  await screen.findByText('Dikme', { selector: 'div' });

  fireEvent.click(screen.getByRole('button', { name: 'Parça Ekle' }));
  fireEvent.click(screen.getByRole('button', { name: 'Optimize Et' }));
  expect(notify.warning).toHaveBeenCalledWith('Önce yeni parçaları "Toplu Kaydet" ile kaydedin.');
  const newRow = screen
    .getAllByRole('row')
    .find((r) => r.getAttribute('data-row-id')?.startsWith('new-'))!;
  fireEvent.click(within(newRow).getByRole('button', { name: 'Satırı Kaldır' }));

  fireEvent.change(screen.getByLabelText('Stok Boyu (m)'), { target: { value: '12,5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Optimize Et' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Optimizasyon tamamlandı.'));
  expect(callsTo('POST', '/linear_cutting/sessions/LC-0001/optimize/')[0]!.body).toEqual({
    stock_length_mm: 12500,
    kerf_mm: 3,
  });
  expect(await screen.findByRole('tab', { name: 'Yeni Sonuç' })).toBeInTheDocument();
  // The typed stock length survives the new result.
  expect(screen.getByLabelText('Stok Boyu (m)')).toHaveValue('12,5');
});

it('confirms the plan and lists what was created', async () => {
  let confirmed = false;
  extra = ({ method, path }) => {
    if (method === 'POST' && path === '/linear_cutting/sessions/LC-0001/confirm/') {
      confirmed = true;
      return json({ created_tasks: ['LC-0001-01'], planning_request_number: 'PR-0042' });
    }
    if (method === 'GET' && path === '/linear_cutting/sessions/LC-0001/' && confirmed) {
      return json({ ...SESSION, tasks_created: true });
    }
    return null;
  };
  renderPage();
  await screen.findByDisplayValue('Korkuluk');
  fireEvent.click(screen.getByRole('button', { name: 'Onayla & Görevler' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, Onayla' }));
  const result = await screen.findByText('Onay Sonucu');
  const modal = result.closest('[role="dialog"]') as HTMLElement;
  expect(within(modal).getByText('LC-0001-01')).toBeInTheDocument();
  const links = within(modal).getAllByRole('link', { name: 'Aç' });
  expect(links.map((a) => a.getAttribute('href'))).toEqual([
    '/planning/linear-cutting/cuts/?task=LC-0001-01',
    '/planning/department-requests/?talep=PR-0042',
  ]);
  expect(await screen.findByText('Görevler Oluşturuldu')).toBeInTheDocument();
  expect(screen.getByText('Bu plan daha önce onaylanmış.')).toBeInTheDocument();
});

it('says so when the plan was already confirmed', async () => {
  extra = ({ method, path }) =>
    method === 'POST' && path === '/linear_cutting/sessions/LC-0001/confirm/'
      ? json({ error: 'Already confirmed' }, 409)
      : null;
  renderPage();
  await screen.findByDisplayValue('Korkuluk');
  fireEvent.click(screen.getByRole('button', { name: 'Onayla & Görevler' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, Onayla' }));
  await waitFor(() => expect(notify.warning).toHaveBeenCalledWith('Bu plan zaten onaylanmış.'));
});

it('creates a plan and opens it', async () => {
  extra = ({ method, path }) => {
    if (method === 'POST' && path === '/linear_cutting/sessions/') {
      return json({ ...SESSION, key: 'LC-0003', title: 'Yeni' }, 201);
    }
    if (method === 'GET' && path === '/linear_cutting/sessions/LC-0003/') {
      return json({ ...SESSION, key: 'LC-0003', title: 'Yeni', optimization_result: null });
    }
    return null;
  };
  renderPage('/planning/linear-cutting/cuts/');
  fireEvent.click(screen.getByRole('button', { name: 'Yeni Kesim Planı' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Plan Oluştur' }));
  expect(await within(dialog).findByText('Başlık zorunludur.')).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText(/Başlık/), { target: { value: ' Yeni ' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Plan Oluştur' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('LC-0003 oluşturuldu.'));
  expect(callsTo('POST', '/linear_cutting/sessions/')[0]!.body).toEqual({
    title: 'Yeni',
    stock_length_mm: 6000,
    kerf_mm: 3,
    notes: '',
    parts_data: [],
  });
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('?session=LC-0003'));
  expect(await screen.findByText(/Optimizasyon henüz çalıştırılmadı/)).toBeInTheDocument();
});

describe('cutting plan flow (bars from stock, backend linear_cutting/plans.py)', () => {
  const PLAN = {
    ...SESSION,
    uses_piece_stock: true,
    stock_entry_complete: false,
    confirmed_at: null,
  };
  const PREVIEW = {
    preview: true,
    stock: [{ piece_id: 7, count: 1, item_code: 'BR-40', length_mm: 6000, warehouse: 'Hammadde' }],
    lines: [
      {
        item_id: 5,
        item_code: 'BR-40',
        item_name: 'Boru 40x40',
        unit: 'metre',
        stock_length_mm: 6000,
        length_label: '6 m',
        job_no: '254-01',
        count: 2,
        quantity: '12.000',
        specs: 'Dikme 1000mm ×2',
      },
    ],
  };

  function plan(session: object) {
    extra = ({ method, path, body }) => {
      if (method === 'GET' && path === '/linear_cutting/sessions/LC-0001/') return json(session);
      if (method === 'GET' && path === '/linear_cutting/sessions/') {
        return json({ count: 1, results: [session] });
      }
      if (method === 'POST' && path === '/linear_cutting/sessions/LC-0001/confirm/') {
        return (body as { preview?: boolean }).preview
          ? json(PREVIEW)
          : json({ ...PREVIEW, planning_request_number: 'GR-0099', created_tasks: ['LC-0001-B1'] });
      }
      if (method === 'GET' && path === '/linear_cutting/sessions/LC-0001/readiness/') {
        return json({
          key: 'LC-0001',
          title: 'Korkuluk',
          planning_request_number: 'GR-0099',
          confirmed_at: '2026-12-10T10:00:00Z',
          handed_out_at: null,
          handed_out_by: null,
          jobs: ['254-01'],
          readiness: {
            ready: false,
            bars: 3,
            items: [
              {
                item_id: 5,
                item_code: 'BR-40',
                item_name: 'Boru',
                length_mm: 6000,
                length_label: '6 m',
                needed: 3,
                ready: 1,
                missing: 2,
              },
            ],
          },
        });
      }
      if (method === 'POST' && path === '/linear_cutting/sessions/LC-0001/unconfirm/')
        return json({ ok: true });
      if (method === 'GET' && path === '/linear_cutting/settings/')
        return json({ min_remnant_mm: 500 });
      if (method === 'POST' && path === '/linear_cutting/sessions/LC-0001/optimize/') {
        return json(SESSION.optimization_result);
      }
      if (method === 'GET' && path === '/linear_cutting/sessions/LC-0001/stock-lots/') {
        return json(lots());
      }
      if (method === 'POST' && path === '/linear_cutting/sessions/LC-0001/stock-lots/') {
        const changes = (body as { lots: { id: number; state: string }[] }).lots;
        return json(lots(Object.fromEntries(changes.map((c) => [c.id, c.state])), true));
      }
      return null;
    };
  }

  const LOT = {
    quantity: 1,
    free: 1,
    warehouse_code: 'HAMMADDE',
    job_no: '',
    location: null,
    heat_number: null,
    used: 0,
  };
  function lots(states: Record<number, string> = {}, changed = false) {
    return {
      editable: true,
      uses_stock: true,
      optimized: true,
      choice_changed: changed,
      cards: [
        {
          item_id: 5,
          item_code: 'BR-40',
          item_name: 'Boru 40x40',
          unit: 'metre',
          lots: [
            {
              ...LOT,
              id: 7,
              length_mm: 700,
              warehouse: 'Hammadde',
              used: 1,
              state: states[7] ?? 'auto',
            },
            {
              ...LOT,
              id: 8,
              length_mm: 1000,
              warehouse: 'İş Emri · 254-01',
              location: 'R-02',
              heat_number: 'D-55',
              state: states[8] ?? 'auto',
            },
          ],
        },
      ],
    };
  }

  it('lists the stock lots the plan may use; untick one, star another, then optimize again', async () => {
    plan(PLAN);
    renderPage();
    const panel = (await screen.findByText('Stoktaki Boylar')).closest('section, div[class]')!;
    expect(await screen.findByText('İş Emri · 254-01')).toBeInTheDocument();
    expect(screen.getByText('D-55')).toBeInTheDocument();
    expect(panel).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: '700 mm lotunu kullan' }));
    await waitFor(() =>
      expect(callsTo('POST', '/linear_cutting/sessions/LC-0001/stock-lots/')).toHaveLength(1),
    );
    expect(callsTo('POST', '/linear_cutting/sessions/LC-0001/stock-lots/')[0]!.body).toEqual({
      lots: [{ id: 7, state: 'exclude' }],
    });
    expect(await screen.findByText(/Seçim değişti; sonuç güncel değil/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '700 mm lotunu kullan' })).not.toBeChecked();
    const stars = screen.getAllByRole('button', { name: 'Önce bu lotu kullan' });
    expect(stars[0]).toBeDisabled(); // a lot left out can't go first
    fireEvent.click(stars[1]!);
    await waitFor(() =>
      expect(callsTo('POST', '/linear_cutting/sessions/LC-0001/stock-lots/')).toHaveLength(2),
    );
    expect(callsTo('POST', '/linear_cutting/sessions/LC-0001/stock-lots/')[1]!.body).toEqual({
      lots: [{ id: 8, state: 'require' }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Optimize Et' }));
    await waitFor(() =>
      expect(callsTo('POST', '/linear_cutting/sessions/LC-0001/optimize/')).toHaveLength(1),
    );
    // The panel asks again after the optimize (its counts follow the new layout).
    await waitFor(() =>
      expect(callsTo('GET', '/linear_cutting/sessions/LC-0001/stock-lots/').length).toBeGreaterThan(
        1,
      ),
    );
  });

  it('does not confirm a layout made before the stock choice changed', async () => {
    plan(PLAN);
    const base = extra;
    extra = (call) => {
      if (call.method === 'POST' && call.path === '/linear_cutting/sessions/LC-0001/confirm/') {
        return json({ ...PREVIEW, stock_choice_changed: true });
      }
      return base(call);
    };
    renderPage();
    await screen.findByDisplayValue('Korkuluk');
    fireEvent.click(screen.getByRole('button', { name: 'Planı Onayla' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(/seçimi son optimizasyondan sonra değişti/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Onayla' })).toBeDisabled();
  });

  it('shows each remnant and what the warehouse did with it after the hand-out', async () => {
    plan({ ...PLAN, confirmed_at: '2026-12-10T10:00:00Z', handed_out_at: '2026-12-11T09:00:00Z' });
    const base = extra;
    const remnant = (id: number, status: string, extraFields = {}) => ({
      id,
      session: 'LC-0001',
      session_title: 'Korkuluk',
      bar_index: id,
      item_id: 5,
      item_code: 'BR-40',
      item_name: 'Boru 40x40',
      unit: 'metre',
      stock_length_mm: 6000,
      cut_mm: 4000,
      expected_mm: 1994,
      received_mm: null,
      loss_mm: 6,
      status,
      note: '',
      decided_by: null,
      decided_at: null,
      handed_out_at: '2026-12-11T09:00:00Z',
      heat_number: null,
      certificate_no: null,
      source: { id: 7, length_mm: 6000, warehouse: 'Hammadde', location: null },
      remnant_piece: null,
      jobs: ['254-01'],
      ...extraFields,
    });
    extra = (call) => {
      if (call.method === 'GET' && call.path === '/linear_cutting/sessions/LC-0001/readiness/') {
        return json({
          key: 'LC-0001',
          title: 'Korkuluk',
          planning_request_number: null,
          confirmed_at: '2026-12-10T10:00:00Z',
          handed_out_at: '2026-12-11T09:00:00Z',
          handed_out_by: 'Depo',
          jobs: ['254-01'],
          remnants: [
            remnant(1, 'awaited'),
            remnant(2, 'received', {
              received_mm: 1900,
              remnant_piece: { id: 40, length_mm: 1900, location: 'R-01' },
            }),
            remnant(3, 'not_coming', { note: 'Hurdaya gitti' }),
          ],
        });
      }
      return base(call);
    };
    renderPage();
    expect(await screen.findByText(/İmalata çıkışı yapıldı/)).toBeInTheDocument();
    expect(await screen.findByText('Bekleniyor')).toBeInTheDocument();
    const received = screen.getByText('Teslim alındı').closest('tr')!;
    expect(within(received).getByText('1.900 mm')).toBeInTheDocument();
    expect(within(received).getByText('Konum R-01')).toBeInTheDocument();
    const gone = screen.getByText('Gelmeyecek / hurda').closest('tr')!;
    expect(within(gone).getByText('Hurdaya gitti')).toBeInTheDocument();
  });

  it('optimizes from stock, previews what it holds and buys, and confirms with the date', async () => {
    plan(PLAN);
    renderPage();
    await screen.findByDisplayValue('Korkuluk');
    expect(
      await screen.findByDisplayValue(/LC-0001 — Korkuluk · 2 bar · Taslak/),
    ).toBeInTheDocument();
    // The warehouse no longer declares stock bars for a plan.
    expect(screen.queryByRole('button', { name: /Stok Barlar/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Stoktaki boyları kullan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Optimize Et' }));
    await waitFor(() =>
      expect(callsTo('POST', '/linear_cutting/sessions/LC-0001/optimize/')).toHaveLength(1),
    );
    expect(callsTo('POST', '/linear_cutting/sessions/LC-0001/optimize/')[0]!.body).toMatchObject({
      use_stock: false,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Planı Onayla' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Hammadde')).toBeInTheDocument();
    expect(within(dialog).getByText('254-01')).toBeInTheDocument();
    expect(within(dialog).getAllByText('6 m')).toHaveLength(2);
    fireEvent.change(within(dialog).getByLabelText('İhtiyaç Tarihi'), {
      target: { value: '2026-12-24' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    await waitFor(() =>
      expect(notify.success).toHaveBeenCalledWith(
        'Plan onaylandı; planlama talebi GR-0099 satın almaya hazır.',
      ),
    );
    const sent = callsTo('POST', '/linear_cutting/sessions/LC-0001/confirm/').map((c) => c.body);
    expect(sent).toEqual([{ preview: true }, { needed_date: '2026-12-24', priority: 'normal' }]);
  });

  it('says the planning request opens when the warehouse approves', async () => {
    plan(PLAN);
    const base = extra;
    extra = (call) => {
      if (call.method === 'POST' && call.path === '/linear_cutting/sessions/LC-0001/confirm/') {
        return (call.body as { preview?: boolean }).preview
          ? json(PREVIEW)
          : json({
              ...PREVIEW,
              planning_request_number: null,
              request_after_review: true,
              created_tasks: ['LC-0001-B1'],
            });
      }
      return base(call);
    };
    renderPage();
    await screen.findByDisplayValue('Korkuluk');
    fireEvent.click(screen.getByRole('button', { name: 'Planı Onayla' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(
        'Talep, depo planı onaylayınca bu tarih ve öncelikle açılır.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    await waitFor(() =>
      expect(notify.success).toHaveBeenCalledWith(
        'Plan onaylandı; stoktaki boylar ayrıldı. Planlama talebi depo onaylayınca açılır.',
      ),
    );
    expect(await screen.findByText('Depo onaylayınca açılır.')).toBeInTheDocument();
  });

  it('shows a confirmed plan waiting for its bars and undoes the confirm', async () => {
    plan({ ...PLAN, confirmed_at: '2026-12-10T10:00:00Z', tasks_created: true });
    renderPage();
    expect(await screen.findByText('Boylar bekleniyor')).toBeInTheDocument();
    expect(screen.getByText('Planlama Talebi GR-0099')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Planı Onayla' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Optimize Et' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Onayı Geri Al' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Evet, Geri Al' }));
    await waitFor(() =>
      expect(callsTo('POST', '/linear_cutting/sessions/LC-0001/unconfirm/')).toHaveLength(1),
    );
  });

  it('shows a plan whose planning request was cancelled and how to confirm again', async () => {
    plan({
      ...PLAN,
      confirmed_at: '2026-12-10T10:00:00Z',
      tasks_created: true,
      planning_request_number: 'GR-0099',
      planning_request_status: 'cancelled',
    });
    const base = extra;
    extra = (call) => {
      if (call.method === 'GET' && call.path === '/linear_cutting/sessions/LC-0001/readiness/') {
        return json({
          key: 'LC-0001',
          title: 'Korkuluk',
          planning_request_number: 'GR-0099',
          planning_request_status: 'cancelled',
          request_cancelled: true,
          confirmed_at: '2026-12-10T10:00:00Z',
          handed_out_at: null,
          handed_out_by: null,
          jobs: ['254-01'],
          readiness: { ready: false, bars: 3, items: [], request_cancelled: true },
        });
      }
      return base(call);
    };
    renderPage();
    expect(await screen.findByText('Planlama talebi iptal edildi')).toBeInTheDocument();
    expect(
      await screen.findByDisplayValue(/LC-0001 — Korkuluk · 2 bar · Talep iptal/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Onaylandı')).not.toBeInTheDocument();
    expect(screen.queryByText('Boylar bekleniyor')).not.toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Planlama Talebi GR-0099/ });
    expect(link).toHaveAttribute(
      'href',
      '/planning/department-requests?tab=planning&pr_request_number=GR-0099&talep=GR-0099',
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByText(/yeniden onaylamak için/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Onayı Geri Al' })).toBeEnabled();
  });

  // Planı Revize Et (backend linear_cutting/revision.py, 2026-12-23).
  const APPROVED = {
    ...PLAN,
    confirmed_at: '2026-12-10T10:00:00Z',
    tasks_created: true,
    planning_request_number: 'GR-0099',
    warehouse_review: 'approved',
    revision_no: 0,
    revision: null,
  };
  const CHANGE = {
    source: 'stock',
    kind: 'added',
    item_id: 5,
    item_code: 'BR-40',
    item_name: 'Boru 40x40',
    length_mm: 3000,
    length_label: '3 m',
    job_no: '254-01',
    piece_id: 9,
    expected_from: null,
    place: 'Hammadde · R-03',
    old_count: 0,
    new_count: 1,
    old_specs: '',
    new_specs: 'Dikme 1000.00mm ×2',
  };
  const REVISION = {
    state: 'draft',
    number: 1,
    started_at: '2026-12-23T09:00:00Z',
    started_by: 'Planlama Ayşe',
    locked_bars: [
      { bar_index: 1, reason: 'satın almada (PR-2026-0101)' },
      { bar_index: 3, reason: 'satın almada (PR-2026-0101)' },
      { bar_index: 4, reason: 'teslim alındı' },
    ],
    locked_parts: { '11': 2 },
    held_lines: 2,
    changes: [] as object[],
  };
  const DRAFT = { ...APPROVED, revision: REVISION };
  const revisionCalls = () =>
    callsTo('POST', '/linear_cutting/sessions/LC-0001/revision/').map((c) => c.body);

  /** The plan as `first`, then whatever the revision endpoint made of it. */
  function revisable(first: object, after: Record<string, object>) {
    let current = first;
    plan(first);
    const base = extra;
    extra = (call) => {
      if (call.path === '/linear_cutting/sessions/LC-0001/revision/') {
        current = after[(call.body as { action: string }).action]!;
        return json(current);
      }
      if (call.method === 'GET' && call.path === '/linear_cutting/sessions/LC-0001/') {
        return json(current);
      }
      return base(call);
    };
  }

  it('revises an approved plan: fixed bars and parts stay, the rest opens', async () => {
    revisable(APPROVED, { start: DRAFT, cancel: APPROVED });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Planı Revize Et' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revizyonu Başlat' }));
    expect(await screen.findByText('Revizyon 1 · Düzenleniyor')).toBeInTheDocument();
    expect(revisionCalls()).toEqual([{ action: 'start' }]);
    expect(screen.getByText(/Sabit kalan 3 boy/)).toBeInTheDocument();
    expect(screen.getByText('Boy 1, 3: satın almada (PR-2026-0101)')).toBeInTheDocument();
    expect(screen.getByText('Boy 4: teslim alındı')).toBeInTheDocument();
    expect(screen.getByText(/açık 2 kalemini revizyon bitene kadar alamaz/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Optimize Et' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Onayı Geri Al' })).not.toBeInTheDocument();

    // The part with pieces on fixed bars: only its order and quantity; it can't be deleted.
    const fixed = screen.getByText('2 sabit').closest('tr')!;
    const open = [...document.querySelectorAll<HTMLElement>('tr[data-row-id]')].find(
      (row) => row !== fixed,
    )!;
    expect(within(fixed).queryByRole('button', { name: 'Sil' })).not.toBeInTheDocument();
    expect(within(open).getByRole('button', { name: 'Sil' })).toBeInTheDocument();
    fireEvent.click(within(fixed).getByRole('button', { name: 'Düzenle' }));
    expect(within(fixed).getByLabelText('Adet')).toHaveAttribute('min', '2');
    expect(within(fixed).queryByLabelText('Uzunluk (m)')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Revizyondan Vazgeç' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Evet, Vazgeç' }));
    expect(await screen.findByRole('button', { name: 'Planı Revize Et' })).toBeInTheDocument();
    expect(revisionCalls()).toEqual([{ action: 'start' }, { action: 'cancel' }]);
    expect(screen.getByRole('button', { name: 'Optimize Et' })).toBeDisabled();
  });

  it('shows what the revision changes before sending it to the warehouse', async () => {
    plan(DRAFT);
    const base = extra;
    extra = (call) => {
      if (call.method === 'POST' && call.path === '/linear_cutting/sessions/LC-0001/confirm/') {
        return json({
          ...PREVIEW,
          planning_request_number: 'GR-0099',
          created_tasks: [],
          revision: { ...REVISION, changes: [CHANGE] },
        });
      }
      return base(call);
    };
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Revizyonu Gönder' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Eklendi')).toBeInTheDocument();
    expect(within(dialog).getByText('Stoktan · Hammadde · R-03')).toBeInTheDocument();
    expect(within(dialog).getByText('Dikme 1000 mm ×2')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('İhtiyaç Tarihi')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Depoya Gönder' }));
    await waitFor(() =>
      expect(notify.success).toHaveBeenCalledWith('Revizyon depo onayına gönderildi.'),
    );
    expect(screen.queryByText('Onay Sonucu')).not.toBeInTheDocument();
  });

  it('does not send a revision that changes nothing', async () => {
    plan(DRAFT);
    const base = extra;
    extra = (call) =>
      call.method === 'POST' && call.path === '/linear_cutting/sessions/LC-0001/confirm/'
        ? json({ ...PREVIEW, revision: REVISION })
        : base(call);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Revizyonu Gönder' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Onaylı plandan farkı yok.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Depoya Gönder' })).toBeDisabled();
  });

  it('shows a revision waiting for the warehouse and takes it back', async () => {
    revisable(
      {
        ...DRAFT,
        warehouse_review: 'pending',
        revision: { ...REVISION, state: 'review', changes: [CHANGE] },
      },
      { withdraw: DRAFT },
    );
    renderPage();
    expect(await screen.findByText('Revizyon 1 · Depo onayı bekliyor')).toBeInTheDocument();
    expect(screen.getByText('Stoktan · Hammadde · R-03')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Optimize Et' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Geri Çek' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Evet, Geri Çek' }));
    expect(await screen.findByText('Revizyon 1 · Düzenleniyor')).toBeInTheDocument();
    expect(revisionCalls()).toEqual([{ action: 'withdraw' }]);
  });

  it("shows the warehouse's note on a rejected revision", async () => {
    plan({
      ...DRAFT,
      warehouse_review: 'rejected',
      last_review: {
        decision: 'rejected',
        decision_label: 'Reddedildi',
        note: '3 m boy eğri',
        decided_by: 'Depo Ali',
        decided_at: '2026-12-23T11:00:00Z',
      },
    });
    renderPage();
    expect(await screen.findByText('Depo revizyonu reddetti')).toBeInTheDocument();
    expect(screen.getByText('3 m boy eğri')).toBeInTheDocument();
    expect(screen.getByText(/onaylı plan değişmedi/)).toBeInTheDocument();
  });

  it('offers no revision while the plan waits for its first approval', async () => {
    plan({ ...APPROVED, warehouse_review: 'pending' });
    renderPage();
    expect(await screen.findByText('Onaylandı · Depo onayı bekliyor')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Planı Revize Et' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Onayı Geri Al' })).toBeInTheDocument();
  });
});
