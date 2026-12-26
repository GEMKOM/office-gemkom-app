import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { pickShape as pickOption } from '@/test/plateShape';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import {
  DESIGN_TASKS,
  MANUFACTURING_TASKS,
  PLANNING_TASKS,
  type DepartmentTasksConfig,
} from './config';
import { DepartmentTasksPage } from './DepartmentTasksPage';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ user: { username: 'ali' } }) }));
/** Pages the user may open; null leaves route access to the real check. */
const access = vi.hoisted(() => ({ routes: null as Set<string> | null }));
vi.mock('@/auth/accessControl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/accessControl')>();
  return {
    ...actual,
    hasRouteAccess: (route: string) =>
      access.routes ? access.routes.has(route) : actual.hasRouteAccess(route),
  };
});

const fetchMock = vi.mocked(authedFetch);

const MAIN = {
  id: 1,
  job_order: '254-01',
  job_order_title: 'Konveyör Hattı',
  title: 'Dizayn',
  customer_name: 'Arçelik',
  status: 'in_progress',
  department: 'planning',
  subtasks_count: 2,
  weight: 10,
  completion_percentage: 40,
  assigned_to: 7,
  assigned_to_name: 'Ali Veli',
};
const STANDALONE = {
  id: 2,
  job_order: null,
  title: 'Kendi işimiz',
  status: 'pending',
  subtasks_count: 0,
};
const SUB = {
  id: 11,
  parent: 1,
  job_order: '254-01',
  title: 'Alt iş',
  status: 'pending',
  subtasks_count: 0,
};

let detail: Record<string, unknown> = { ...MAIN };
let rows: Record<string, unknown>[] = [MAIN, STANDALONE];
let standalone: Record<string, unknown> = STANDALONE;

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
const listCalls = () =>
  calls().filter(
    (c) =>
      c.method === 'GET' &&
      c.url.pathname === '/projects/department-tasks/' &&
      !c.url.searchParams.has('parent'),
  );
const lastParams = () => Object.fromEntries(listCalls().at(-1)!.url.searchParams);

function LocationProbe() {
  return <div data-testid="location">{useLocation().search}</div>;
}

function renderPage(config: DepartmentTasksConfig = PLANNING_TASKS, route = '/planning/projects/') {
  return renderWithProviders(
    <ModalsProvider>
      <DepartmentTasksPage config={config} />
      <LocationProbe />
    </ModalsProvider>,
    { route },
  );
}

function cell(rowId: string, col: string): HTMLElement {
  const td = document.querySelector<HTMLElement>(
    `tr[data-row-id="${rowId}"] td[data-col="${col}"]`,
  );
  if (!td) throw new Error(`no cell ${rowId}/${col}`);
  return td;
}

beforeEach(() => {
  access.routes = null;
  detail = { ...MAIN };
  rows = [MAIN, STANDALONE];
  standalone = STANDALONE;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const u = new URL(String(url));
    const path = u.pathname;
    if (method === 'GET' && path === '/projects/department-tasks/') {
      if (u.searchParams.get('parent') === '1')
        return json({ count: 1, next: null, previous: null, results: [SUB] });
      return json({ count: rows.length, next: null, previous: null, results: rows });
    }
    if (path === '/projects/department-tasks/status_choices/') {
      return json([
        { value: 'pending', label: 'Bekliyor' },
        { value: 'in_progress', label: 'Devam Ediyor' },
        { value: 'completed', label: 'Tamamlandı' },
      ]);
    }
    if (path === '/users/dropdown/')
      return json([{ id: 7, username: 'ali', full_name: 'Ali Veli' }]);
    if (method === 'GET' && path === '/projects/department-tasks/1/') return json(detail);
    if (method === 'GET' && path === '/projects/department-tasks/2/') return json(standalone);
    if (method === 'PATCH') return json({ ...MAIN });
    if (method === 'DELETE') return json(undefined, 204);
    if (path === '/projects/department-tasks/1/complete/')
      return json({ status: 'success', task: { ...MAIN, status: 'completed' } });
    if (method === 'POST') return json({ ok: true });
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
  vi.spyOn(notify, 'warning');
  vi.spyOn(notify, 'info');
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('lists main tasks of the department with the legacy params', async () => {
  renderPage();
  expect(
    screen.getByRole('heading', { name: 'Planlama Departmanı Görevleri' }),
  ).toBeInTheDocument();
  expect(await screen.findByText('Konveyör Hattı')).toBeInTheDocument();
  expect(screen.getByText('Bağımsız')).toBeInTheDocument();
  expect(lastParams()).toEqual({
    department: 'planning',
    status__in: 'pending,in_progress',
    main_only: 'true',
    page: '1',
    page_size: '20',
  });
  // Users come from the cached dropdown, scoped to the department.
  const users = calls().find((c) => c.url.pathname === '/users/dropdown/')!;
  expect(Object.fromEntries(users.url.searchParams)).toEqual({
    is_active: 'true',
    department_code: 'planning',
  });
});

it('reads the filters from the URL; Tümü (status=) sends no status', async () => {
  renderPage(
    PLANNING_TASKS,
    '/planning/projects/?status=&search=abc&assigned_to=__unassigned__&page=2',
  );
  await screen.findByText('Konveyör Hattı');
  expect(lastParams()).toEqual({
    department: 'planning',
    assigned_to__isnull: 'true',
    main_only: 'true',
    search: 'abc',
    page: '2',
    page_size: '20',
  });
});

it('Temizle empties every filter, Durum included, and says so', async () => {
  renderPage(PLANNING_TASKS, '/planning/projects/?search=abc');
  await screen.findByText('Konveyör Hattı');
  fireEvent.click(screen.getByRole('button', { name: /Temizle/ }));
  await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('?status='));
  expect(notify.info).toHaveBeenCalledWith('Filtreler temizlendi');
});

it('expands a row: subtasks by parent and sequence, indented under it', async () => {
  renderPage();
  await screen.findByText('Konveyör Hattı');
  fireEvent.click(screen.getByRole('button', { name: 'Genişlet' }));
  expect(await screen.findByText('Alt iş')).toBeInTheDocument();
  const sub = calls().find((c) => c.url.searchParams.get('parent') === '1')!;
  expect(Object.fromEntries(sub.url.searchParams)).toEqual({
    department: 'planning',
    parent: '1',
    ordering: 'sequence',
  });
  const rows = [...document.querySelectorAll('tr[data-row-id]')].map((tr) =>
    tr.getAttribute('data-row-id'),
  );
  expect(rows).toEqual(['1', '11', '2']);
  fireEvent.click(screen.getByRole('button', { name: 'Daralt' }));
  await waitFor(() => expect(screen.queryByText('Alt iş')).not.toBeInTheDocument());
});

it('inline edit: PATCHes only the edited field and keeps the row', async () => {
  renderPage();
  await screen.findByText('Konveyör Hattı');
  fireEvent.click(cell('1', 'weight'));
  const input = screen.getByRole('textbox', { name: 'Ağırlık' });
  fireEvent.change(input, { target: { value: '7,5' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Ağırlık güncellendi'));
  const patch = calls().find((c) => c.method === 'PATCH')!;
  expect(patch.url.pathname).toBe('/projects/department-tasks/1/');
  expect(patch.body).toEqual({ weight: 7.5 });
  // No list reload for an inline edit.
  expect(listCalls()).toHaveLength(1);
});

it('inline progress refuses values over 99 without a request', async () => {
  renderPage();
  await screen.findByText('Konveyör Hattı');
  fireEvent.click(cell('1', 'completion_percentage'));
  const input = screen.getByRole('textbox', { name: 'Tamamlanma' });
  fireEvent.change(input, { target: { value: '120' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() =>
    expect(cell('1', 'completion_percentage')).toHaveAttribute('data-cell-state', 'error'),
  );
  expect(calls().some((c) => c.method === 'PATCH')).toBe(false);
});

it('Tamamla asks, completes and swaps in the returned task', async () => {
  renderPage();
  await screen.findByText('Konveyör Hattı');
  fireEvent.click(screen.getByRole('button', { name: 'Tamamla' }));
  expect(
    await screen.findByText('Bu görevi tamamlamak istediğinize emin misiniz?'),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Evet, Tamamla' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Görev tamamlandı'));
  expect(
    calls().find((c) => c.url.pathname === '/projects/department-tasks/1/complete/')!.body,
  ).toEqual({});
  expect(await within(cell('1', 'status')).findByText('Tamamlandı')).toBeInTheDocument();
});

it('manufacturing main tasks need the ERP acknowledgement', async () => {
  rows = [
    {
      ...MAIN,
      department: 'manufacturing',
      erp_product_codes: ' ABC-1\nABC-2 ',
      job_order_total_weight_kg: '1250.5',
    },
  ];
  renderPage(MANUFACTURING_TASKS, '/manufacturing/projects/');
  await screen.findByText('Konveyör Hattı');
  expect(screen.getByRole('columnheader', { name: 'İş Emri Ağırlığı' })).toBeInTheDocument();
  expect(screen.getByText('1.250,50 kg')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Tamamla' }));
  const dialog = await screen.findByRole('dialog', { name: 'Ürün Girişi Onayı' });
  expect(within(dialog).getByText(/ABC-1/)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Onayla ve Tamamla' }));
  expect(notify.warning).toHaveBeenCalledWith(
    'Devam etmek için ürün girişini onaylamanız gerekir.',
  );
  fireEvent.click(within(dialog).getByRole('checkbox'));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Onayla ve Tamamla' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Görev tamamlandı'));
  expect(
    calls().find((c) => c.url.pathname === '/projects/department-tasks/1/complete/')!.body,
  ).toEqual({
    erp_acknowledged: true,
  });
});

it('?task= opens the task modal with its tabs; closing drops the param', async () => {
  renderPage(PLANNING_TASKS, '/planning/projects/?task=1');
  const dialog = await screen.findByRole('dialog', { name: 'Görev İşlemleri' });
  expect(await within(dialog).findByRole('tab', { name: 'Düzenle' })).toBeInTheDocument();
  // in_progress, has subtasks: no start, no delete.
  expect(within(dialog).queryByRole('tab', { name: 'Başlat' })).not.toBeInTheDocument();
  expect(within(dialog).queryByRole('tab', { name: 'Sil' })).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Görev güncellendi'));
  const patch = calls().find((c) => c.method === 'PATCH')!;
  expect(patch.body).toEqual({
    description: null,
    assigned_to: 7,
    target_start_date: null,
    target_completion_date: null,
    estimated_duration_wd: null,
    notes: null,
  });
  await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(''));
});

it('Detay opens the modal through the URL', async () => {
  renderPage();
  await screen.findByText('Konveyör Hattı');
  fireEvent.click(screen.getAllByRole('button', { name: 'Detay' })[0]!);
  await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('?task=1'));
  expect(await screen.findByRole('dialog', { name: 'Görev İşlemleri' })).toBeInTheDocument();
});

it('Sil re-reads the task, confirms, deletes and reloads the list', async () => {
  renderPage();
  await screen.findByText('Konveyör Hattı');
  // Only the standalone row (no subtasks) shows Sil.
  fireEvent.click(screen.getByRole('button', { name: 'Sil' }));
  expect(
    await screen.findByText('Bu alt görevi silmek istediğinize emin misiniz?'),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Evet, Sil' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Görev silindi'));
  expect(calls().find((c) => c.method === 'DELETE')!.url.pathname).toBe(
    '/projects/department-tasks/2/',
  );
  await waitFor(() => expect(listCalls().length).toBeGreaterThan(1));
});

it('Sil is refused when the fresh task has subtasks', async () => {
  standalone = { ...STANDALONE, subtasks_count: 3 };
  renderPage();
  await screen.findByText('Konveyör Hattı');
  fireEvent.click(screen.getByRole('button', { name: 'Sil' }));
  await waitFor(() =>
    expect(notify.warning).toHaveBeenCalledWith('Alt görevi olan görev silinemez.'),
  );
  expect(calls().some((c) => c.method === 'DELETE')).toBe(false);
});

it('design: Tamamla on a job order task opens the release form and posts the release', async () => {
  detail = { ...MAIN, department: 'design' };
  renderPage(DESIGN_TASKS, '/design/projects/');
  await screen.findByText('Konveyör Hattı');
  expect(screen.getByRole('button', { name: /Yeni Görev/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Tamamla' }));
  const dialog = await screen.findByRole('dialog', { name: 'Teknik Çizim Yayını Oluştur' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(notify.error).toHaveBeenCalledWith('Klasör yolu gereklidir'));
  fireEvent.change(within(dialog).getByLabelText(/Klasör Yolu/), { target: { value: 'C:\\X' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith(
      'Teknik çizim yayını incelemeye gönderildi. Görev, 2 değerlendirme sonrası tamamlanacaktır.',
    ),
  );
  const post = calls().find((c) => c.url.pathname === '/projects/drawing-releases/')!;
  expect(post.body).toEqual({
    job_order: '254-01',
    folder_path: 'C:\\X',
    changelog: '',
    revision_code: '',
    auto_complete_design_task: true,
  });
});

it('design: "Yüksek riskli" goes with the release only when ticked', async () => {
  detail = { ...MAIN, department: 'design' };
  renderPage(DESIGN_TASKS, '/design/projects/');
  await screen.findByText('Konveyör Hattı');
  fireEvent.click(screen.getByRole('button', { name: 'Tamamla' }));
  const dialog = await screen.findByRole('dialog', { name: 'Teknik Çizim Yayını Oluştur' });
  fireEvent.change(within(dialog).getByLabelText(/Klasör Yolu/), { target: { value: 'C:\\X' } });
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Yüksek riskli' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() =>
    expect(calls().find((c) => c.url.pathname === '/projects/drawing-releases/')?.body).toEqual({
      job_order: '254-01',
      folder_path: 'C:\\X',
      changelog: '',
      revision_code: '',
      auto_complete_design_task: true,
      high_risk: true,
    }),
  );
});

it('design: the review tab approves through the checklist', async () => {
  detail = { ...MAIN, department: 'design', pending_approval_release_id: 41 };
  const release = {
    id: 41,
    revision_code: 'B2',
    folder_path: 'C:\\X',
    status: 'pending_approval',
    can_approve: true,
    vote_roles: ['design'],
    approval_state: { approval_count: 2, required_count: 2, has_lead_approval: true },
    external_review_required: true,
    external_review_reasons: [
      { code: 'high_risk', label: 'Yayınlayan yüksek riskli olarak işaretledi' },
    ],
    approvals: [],
  };
  const base = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) => {
    const path = new URL(String(url)).pathname;
    if (path === '/projects/drawing-releases/41/') return json(release);
    if (path === '/projects/drawing-releases/41/approve/')
      return json({ message: 'Değerlendirmeniz kaydedildi', published: false });
    return base(url, init);
  });
  renderPage(DESIGN_TASKS, '/design/projects/?task=1');
  const dialog = await screen.findByRole('dialog', { name: 'Görev İşlemleri' });
  // Two design approvals are in; what is missing is said.
  expect(await within(dialog).findByText('Dış inceleme:')).toBeInTheDocument();
  expect(within(dialog).getAllByText('Bekleniyor').length).toBeGreaterThan(0);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Olumlu' }));

  const approve = await screen.findByRole('dialog', { name: 'Olumlu Değerlendirme' });
  fireEvent.click(within(approve).getByRole('button', { name: 'Olumlu Değerlendir' }));
  await waitFor(() =>
    expect(notify.error).toHaveBeenCalledWith('Kontrol listesindeki her madde yanıtlanmalıdır'),
  );
  expect(calls().some((c) => c.url.pathname.endsWith('/approve/'))).toBe(false);
  for (const group of within(approve).getAllByRole('radiogroup')) {
    fireEvent.click(within(group).getByRole('radio', { name: 'Kontrol edildi' }));
  }
  fireEvent.click(within(approve).getByRole('button', { name: 'Olumlu Değerlendir' }));
  await waitFor(() =>
    expect(calls().find((c) => c.url.pathname.endsWith('/approve/'))?.body).toEqual({
      checklist: {
        dimensions: 'checked',
        tolerances: 'checked',
        material: 'checked',
        bom: 'checked',
        weld_symbols: 'checked',
        mating_fit: 'checked',
      },
    }),
  );
});

it('design: a refresh that fails keeps the open approval window, and sends no vote', async () => {
  detail = { ...MAIN, department: 'design', pending_approval_release_id: 41 };
  const release = {
    id: 41,
    revision_code: 'B2',
    folder_path: 'C:\\X',
    status: 'pending_approval',
    can_approve: true,
    vote_roles: ['design'],
    approval_state: { approval_count: 1, required_count: 2, has_lead_approval: false },
    approvals: [],
  };
  let releaseReads = 0;
  const base = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) => {
    const path = new URL(String(url)).pathname;
    // The first read fills the tab; every later one (the window refreshes it) fails.
    if (path === '/projects/drawing-releases/41/')
      return (releaseReads += 1) === 1 ? json(release) : json({ detail: 'boom' }, 500);
    return base(url, init);
  });
  renderPage(DESIGN_TASKS, '/design/projects/?task=1');
  const dialog = await screen.findByRole('dialog', { name: 'Görev İşlemleri' });
  fireEvent.click(await within(dialog).findByRole('button', { name: 'Olumlu' }));
  const approve = await screen.findByRole('dialog', { name: 'Olumlu Değerlendirme' });

  // The window stays, says the release could not be loaded, and cannot send.
  expect(await within(approve).findByText(/Yayın bilgisi yüklenemedi/)).toBeInTheDocument();
  expect(within(approve).getByRole('button', { name: 'Olumlu Değerlendir' })).toBeDisabled();
  expect(screen.getByRole('dialog', { name: 'Olumlu Değerlendirme' })).toBeInTheDocument();
  expect(calls().some((c) => c.url.pathname.endsWith('/approve/'))).toBe(false);
});

it('design: starting a revision asks why, but not where it was caught', async () => {
  detail = { ...MAIN, department: 'design', current_release_id: 40 };
  renderPage(DESIGN_TASKS, '/design/projects/?task=1');
  const dialog = await screen.findByRole('dialog', { name: 'Görev İşlemleri' });
  fireEvent.click(await within(dialog).findByRole('tab', { name: 'Revizyonu Kendi Başlat' }));
  fireEvent.change(await within(dialog).findByLabelText(/Revizyon Nedeni/), {
    target: { value: 'Müşteri flanşı değiştirdi' },
  });
  expect(within(dialog).queryByRole('combobox', { name: 'Nerede Fark Edildi' })).toBeNull();

  // The reason alone does not start it.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Revizyonu Başlat' }));
  expect(await within(dialog).findByText('Neden türü seçilmelidir')).toBeInTheDocument();
  expect(calls().some((c) => c.url.pathname.endsWith('/self_revision/'))).toBe(false);

  await pickOption(dialog, 'Neden Türü', 'Müşteri değişikliği');
  await pickOption(dialog, 'Önem Derecesi', 'Orta');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Revizyonu Başlat' }));
  await waitFor(() =>
    expect(calls().find((c) => c.url.pathname.endsWith('/self_revision/'))?.body).toEqual({
      reason: 'Müşteri flanşı değiştirdi',
      cause: 'customer_change',
      severity: 'medium',
    }),
  );
});

it('Gantt view asks for the visible month, ordered by start date', async () => {
  renderPage();
  await screen.findByText('Konveyör Hattı');
  fireEvent.click(screen.getByText('Gantt'));
  await waitFor(() => expect(lastParams().date_range_start).toBeDefined());
  expect(lastParams().ordering).toBe('target_start_date');
  expect(lastParams().date_range_start).toMatch(/-01$/);
  expect(await screen.findByText('Gantt Gorunumu')).toBeInTheDocument();
  // The table is gone; the rows-by-user switch shows up.
  expect(screen.queryByRole('columnheader', { name: 'Görev Başlığı' })).not.toBeInTheDocument();
  expect(screen.getByText('Kullanıcılara Göre')).toBeInTheDocument();
});

it('a sibling consult shows its answer note, files and discussion comments', async () => {
  const SIBLING = {
    id: 5,
    task_type: 'sales_consult',
    department: 'design',
    department_display: 'Dizayn',
    status: 'completed',
    status_display: 'Tamamlandı',
    notes: 'Çizimler hazır',
    completion_files: [],
    discussion_topic: {
      id: 80,
      comments: [
        {
          id: 9,
          content: 'Ölçüler müşteriyle teyit edildi',
          created_by_name: 'Ayşe Yılmaz',
          created_by_username: 'ayse',
          created_at: '2026-11-20T09:00:00Z',
        },
      ],
    },
  };
  detail = {
    ...MAIN,
    task_type: 'sales_consult',
    department: 'logistics',
    status: 'pending',
    sibling_consult_tasks: [
      {
        id: 5,
        department: 'design',
        department_display: 'Dizayn',
        status: 'completed',
        status_display: 'Tamamlandı',
      },
    ],
    discussion_topic: { id: 81, comments: [] },
  };
  const base = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) =>
    new URL(String(url)).pathname === '/projects/department-tasks/5/'
      ? json(SIBLING)
      : base(url, init),
  );
  renderPage(PLANNING_TASKS, '/planning/projects/?task=1');
  const modal = await screen.findByRole('dialog', { name: 'Görev İşlemleri' });
  fireEvent.click(await within(modal).findByRole('button', { name: /Dizayn/ }));
  const sibling = await screen.findByRole('dialog', { name: /Dizayn/ });
  expect(await within(sibling).findByText('Çizimler hazır')).toBeInTheDocument();
  expect(within(sibling).getByText('Tartışma Yorumları (1)')).toBeInTheDocument();
  expect(within(sibling).getByText('Ölçüler müşteriyle teyit edildi')).toBeInTheDocument();
  expect(within(sibling).getByText('Ayşe Yılmaz')).toBeInTheDocument();
  // Read-only here: no edit pencil, no new-comment box.
  expect(within(sibling).queryByRole('button', { name: 'Düzenle' })).not.toBeInTheDocument();
  expect(within(sibling).queryByRole('button', { name: /Yorum Ekle/ })).not.toBeInTheDocument();
});

it('a won consultation links the job order it became, and its offer, in new tabs', async () => {
  access.routes = new Set(['/projects/project-tracking', '/sales/offers']);
  const CONSULT = {
    id: 3,
    job_order: null,
    title: 'Teklif danışma',
    task_type: 'sales_consult',
    is_consultation: true,
    department: 'planning',
    status: 'completed',
    status_display: 'Tamamlandı',
    subtasks_count: 0,
    offer_summary: { offer_no: 'TKL-26-009' },
    offer_job_orders: [
      { job_no: '254-07', title: 'Silo', status: 'active', status_display: 'Aktif' },
    ],
  };
  rows = [MAIN, CONSULT];
  detail = { ...CONSULT, discussion_topic: null };
  const base = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) =>
    new URL(String(url)).pathname === '/projects/department-tasks/3/'
      ? json(detail)
      : base(url, init),
  );
  renderPage(PLANNING_TASKS, '/planning/projects/?task=3');

  // The list's İş Emri cell names the job order instead of the task id.
  await screen.findByText('Konveyör Hattı');
  const listLink = within(cell('3', 'job_order')).getByRole('link', { name: '254-07' });
  expect(listLink).toHaveAttribute('href', '/projects/project-tracking?job_no=254-07');
  expect(listLink).toHaveAttribute('target', '_blank');

  const modal = await screen.findByRole('dialog', { name: 'Görev İşlemleri' });
  expect(await within(modal).findByText('İş Emirleri (1)')).toBeInTheDocument();
  const jobLink = within(modal).getByRole('link', { name: /254-07/ });
  expect(jobLink).toHaveAttribute('href', '/projects/project-tracking?job_no=254-07');
  expect(jobLink).toHaveAttribute('target', '_blank');
  expect(within(modal).getByText('Aktif')).toBeInTheDocument();
  const offerLink = within(modal).getByRole('link', { name: /TKL-26-009/ });
  expect(offerLink).toHaveAttribute('href', '/sales/offers?offer_no=TKL-26-009&tab=genel');
  expect(offerLink).toHaveAttribute('target', '_blank');
});

it('a consultation not yet won keeps its task id, and links stay text without access', async () => {
  access.routes = new Set();
  const CONSULT = {
    id: 3,
    job_order: null,
    title: 'Teklif danışma',
    task_type: 'sales_consult',
    is_consultation: true,
    status: 'pending',
    subtasks_count: 0,
    offer_summary: { offer_no: 'TKL-26-010' },
    offer_job_orders: [],
  };
  rows = [MAIN, CONSULT];
  renderPage();
  await screen.findByText('Konveyör Hattı');
  expect(within(cell('3', 'job_order')).getByText('3')).toBeInTheDocument();
  expect(within(cell('3', 'job_order')).queryByRole('link')).toBeNull();
});
