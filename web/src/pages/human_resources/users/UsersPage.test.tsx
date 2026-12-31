import { authedFetch, hasPerm, impersonateUser, isSuperuser } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { todayIso } from './userForm';
import { UsersPage } from './UsersPage';

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  isSuperuser: vi.fn(() => false),
  hasPerm: vi.fn(() => true),
  impersonateUser: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
vi.mock('@/auth/accessControl', () => ({ hasRouteAccess: () => true }));

const fetchMock = vi.mocked(authedFetch);

const USERS = [
  {
    id: 7,
    username: 'aliveli',
    first_name: 'Ali',
    last_name: 'Veli',
    email: 'ali@example.test',
    personel_kodu: 'P0007',
    birth_date: '1986-05-15',
    position_title: 'Kaynakçı',
    is_active: true,
    shift_rule_id: 3,
    gender: 'M',
  },
  { id: 8, username: 'aysekara', first_name: 'Ayşe', last_name: 'Kara', is_active: false },
];
const POSITIONS = [
  { id: 11, title: 'Kaynakçı', level: 4, department_code: 'welding', department_name: 'Kaynak' },
  {
    id: 12,
    title: 'Planlamacı',
    level: 3,
    department_code: 'planning',
    department_name: 'Planlama',
  },
];
const SHIFT_RULES = [
  { id: 3, name: 'Gündüz', expected_start: '08:00:00', expected_end: '17:30:00', is_active: true },
  { id: 4, name: 'Eski', expected_start: '07:00:00', expected_end: '16:00:00', is_active: false },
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
const listCalls = () => calls().filter((c) => c.method === 'GET' && c.url.pathname === '/users/');
const callTo = (method: string, path: string) =>
  calls().find((c) => c.method === method && c.url.pathname === path);

function LocationProbe() {
  return <div data-testid="location">{useLocation().search}</div>;
}

function renderPage(route = '/human_resources/users/') {
  return renderWithProviders(
    <ModalsProvider>
      <UsersPage />
      <LocationProbe />
    </ModalsProvider>,
    { route },
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const path = new URL(String(url)).pathname;
    if (method === 'GET' && path === '/users/')
      return json({ count: 2, next: null, previous: null, results: USERS });
    if (method === 'GET' && path === '/organization/positions/') return json(POSITIONS);
    if (method === 'GET' && path === '/attendance/hr/shift-rules/') return json(SHIFT_RULES);
    if (method === 'POST' && path === '/users/') return json({ id: 99, username: 'yeni' }, 201);
    if (method === 'POST' && path === '/users/wages/') return json({ id: 1 }, 201);
    if (method === 'PATCH') return json({ id: 7 });
    if (method === 'POST') return json({});
    if (method === 'DELETE') return json(undefined, 204);
    return json({});
  });
  vi.mocked(isSuperuser).mockReturnValue(false);
  vi.mocked(hasPerm).mockReturnValue(true);
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
  vi.spyOn(notify, 'warning');
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('lists the employees with the legacy default params', async () => {
  renderPage();
  expect(screen.getByRole('heading', { name: 'Çalışanlar' })).toBeInTheDocument();
  expect(await screen.findByText('aliveli')).toBeInTheDocument();
  expect(screen.getByText('15 Mayıs 1986')).toBeInTheDocument();
  expect(screen.getByText('Kaynakçı')).toBeInTheDocument();
  expect(screen.getByText('Pasif')).toBeInTheDocument();
  expect(within(document.getElementById('total-users-count')!).getByText('2')).toBeInTheDocument();

  expect(Object.fromEntries(listCalls()[0]!.url.searchParams)).toEqual({
    page: '1',
    page_size: '20',
    is_active: 'true',
    ordering: 'username',
  });
});

it('filters write the URL and reach the request', async () => {
  renderPage('/human_resources/users/?page=2');
  await screen.findByText('aliveli');

  fireEvent.change(screen.getByLabelText('Kullanıcı Adı'), { target: { value: 'ali' } });
  fireEvent.keyDown(screen.getByLabelText('Kullanıcı Adı'), { key: 'Enter' });

  await waitFor(() => {
    const search = new URLSearchParams(screen.getByTestId('location').textContent ?? '');
    expect(search.get('username')).toBe('ali');
    expect(search.has('page')).toBe(false);
  });
  await waitFor(() => expect(listCalls().at(-1)!.url.searchParams.get('username')).toBe('ali'));
  expect(listCalls().at(-1)!.url.searchParams.get('page')).toBe('1');
});

it('position sort asks for the nested ordering field', async () => {
  renderPage('/human_resources/users/?ordering=-profile__position__title&is_active=all');
  await screen.findByText('aliveli');
  expect(Object.fromEntries(listCalls()[0]!.url.searchParams)).toMatchObject({
    ordering: '-profile__position__title',
    is_active: 'all',
  });
});

it('Impersonate is offered to superusers only', async () => {
  const { unmount } = renderPage();
  await screen.findByText('aliveli');
  expect(screen.queryAllByRole('button', { name: 'Impersonate' })).toHaveLength(0);
  unmount();

  vi.mocked(isSuperuser).mockReturnValue(true);
  renderPage();
  await screen.findByText('aliveli');
  fireEvent.click(screen.getAllByRole('button', { name: 'Impersonate' })[0]!);
  expect(
    await screen.findByText('@aliveli kullanıcısı olarak impersonate yapmak istiyor musunuz?'),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Evet' }));
  await waitFor(() => expect(impersonateUser).toHaveBeenCalledWith(7));
});

it('creates an employee, then the first wage', async () => {
  renderPage();
  await screen.findByText('aliveli');
  fireEvent.click(screen.getByRole('button', { name: 'Yeni Çalışan' }));
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Çalışan Oluştur' });

  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  expect(await within(dialog).findAllByText('Bu alan gereklidir')).toHaveLength(3);
  expect(callTo('POST', '/users/')).toBeUndefined();

  fireEvent.change(within(dialog).getByLabelText(/Kullanıcı Adı/), { target: { value: ' yeni ' } });
  fireEvent.change(within(dialog).getByLabelText(/^Ad/), { target: { value: 'Yeni' } });
  fireEvent.change(within(dialog).getByLabelText(/^Soyad/), { target: { value: 'Kişi' } });
  fireEvent.change(within(dialog).getByLabelText('Aylık Ücret'), { target: { value: '25000' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));

  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Çalışan başarıyla oluşturuldu'));
  // Blank email, birth date and position stay out of the payload.
  expect(callTo('POST', '/users/')!.body).toEqual({
    username: 'yeni',
    first_name: 'Yeni',
    last_name: 'Kişi',
    is_active: true,
  });
  expect(callTo('POST', '/users/wages/')!.body).toEqual({
    user: 99,
    effective_from: new Date().toISOString().split('T')[0],
    base_monthly: '25000.0000',
  });
});

it('shows the backend field errors when create fails', async () => {
  fetchMock.mockImplementation((url, init) => {
    const path = new URL(String(url)).pathname;
    if (init?.method === 'POST' && path === '/users/')
      return json({ username: ['Bu kullanıcı adı alınmış.'] }, 400);
    return json({ count: 0, next: null, previous: null, results: [] });
  });
  renderPage();
  fireEvent.click(screen.getByRole('button', { name: 'Yeni Çalışan' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText(/Kullanıcı Adı/), {
    target: { value: 'aliveli' },
  });
  fireEvent.change(within(dialog).getByLabelText(/^Ad/), { target: { value: 'Ali' } });
  fireEvent.change(within(dialog).getByLabelText(/^Soyad/), { target: { value: 'Veli' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() =>
    expect(notify.error).toHaveBeenCalledWith('username: Bu kullanıcı adı alınmış.'),
  );
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('edits an employee: patches the fields, then assigns the shift rule', async () => {
  renderPage();
  await screen.findByText('aliveli');
  fireEvent.click(screen.getAllByRole('button', { name: 'Düzenle' })[0]!);
  const dialog = await screen.findByRole('dialog', { name: 'Çalışan Düzenle' });

  expect(within(dialog).getByLabelText(/Kullanıcı Adı/)).toHaveValue('aliveli');
  fireEvent.change(within(dialog).getByLabelText(/^Soyad/), { target: { value: 'Yılmaz' } });
  fireEvent.change(within(dialog).getByLabelText('TC Kimlik No'), {
    target: { value: ' 12345678901 ' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));

  await waitFor(() => expect(callTo('POST', '/attendance/hr/shift-rules/assign/')).toBeDefined());
  expect(callTo('PATCH', '/users/7/')!.body).toEqual({
    username: 'aliveli',
    email: 'ali@example.test',
    first_name: 'Ali',
    last_name: 'Yılmaz',
    tc_kimlik_no: '12345678901',
    gender: 'M',
    sigorta_yuzde_grubu: null,
    birth_date: '1986-05-15',
    is_active: true,
  });
  expect(callTo('POST', '/attendance/hr/shift-rules/assign/')!.body).toEqual({
    user_id: 7,
    shift_rule_id: 3,
  });
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Çalışan Düzenle' })).toBeNull());
});

async function openEdit() {
  renderPage();
  await screen.findByText('aliveli');
  fireEvent.click(screen.getAllByRole('button', { name: 'Düzenle' })[0]!);
  return screen.findByRole('dialog', { name: 'Çalışan Düzenle' });
}

it('edits the personel kodu: tidied, or null when emptied', async () => {
  const dialog = await openEdit();
  const input = within(dialog).getByLabelText('Personel Kodu');
  expect(input).toHaveValue('P0007');
  fireEvent.change(input, { target: { value: '394' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  expect(await within(dialog).findByText(/P ve 4 rakam girin/)).toBeInTheDocument();
  expect(callTo('PATCH', '/users/7/')).toBeUndefined();

  fireEvent.change(input, { target: { value: ' p0394 ' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(callTo('PATCH', '/users/7/')).toBeDefined());
  expect(callTo('PATCH', '/users/7/')!.body).toMatchObject({ personel_kodu: 'P0394' });
});

it('clears the personel kodu with null', async () => {
  const dialog = await openEdit();
  fireEvent.change(within(dialog).getByLabelText('Personel Kodu'), { target: { value: '' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(callTo('PATCH', '/users/7/')).toBeDefined());
  expect(callTo('PATCH', '/users/7/')!.body).toMatchObject({ personel_kodu: null });
});

it('shows on the field who already has the personel kodu, and stays open', async () => {
  const base = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) =>
    init?.method === 'PATCH'
      ? json({ personel_kodu: ['Bu personel kodu başka bir çalışanda kayıtlı: Ayşe Kara.'] }, 400)
      : base(url, init),
  );
  const dialog = await openEdit();
  fireEvent.change(within(dialog).getByLabelText('Personel Kodu'), { target: { value: 'P0394' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  expect(await within(dialog).findByText(/Ayşe Kara/)).toBeInTheDocument();
  expect(notify.error).not.toHaveBeenCalled();
});

it('the İzinler tab loads lazily, saves itself and hides the footer Kaydet', async () => {
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const path = new URL(String(url)).pathname;
    if (path === '/vacation-requests/users/7/leave-setup/' && method === 'GET') {
      return json({
        hire_date: '2020-01-01',
        total_days: '14.0',
        used_days: '3.0',
        remaining_days: '11.0',
      });
    }
    if (path === '/vacation-requests/users/7/leave-setup/' && method === 'PATCH') return json({});
    if (path === '/vacation-requests/requests/') {
      return json({
        count: 2,
        results: [
          {
            id: 501,
            requester: 7,
            leave_type_label: 'Yıllık İzin',
            status: 'approved',
            status_label: 'Onaylandı',
          },
          { id: 502, requester: 9, leave_type_label: 'Başkası', status: 'approved' },
        ],
      });
    }
    if (path === '/users/') return json({ count: 2, next: null, previous: null, results: USERS });
    return json([]);
  });
  renderPage();
  await screen.findByText('aliveli');
  fireEvent.click(screen.getAllByRole('button', { name: 'Düzenle' })[0]!);
  const dialog = await screen.findByRole('dialog', { name: 'Çalışan Düzenle' });
  expect(calls().some((c) => c.url.pathname.includes('leave-setup'))).toBe(false);

  fireEvent.click(within(dialog).getByRole('tab', { name: 'İzinler' }));
  expect(await within(dialog).findByText('#501')).toBeInTheDocument();
  expect(within(dialog).queryByText('#502')).toBeNull();
  await waitFor(() => expect(within(dialog).getByLabelText('Toplam Gün')).toHaveValue(14));
  expect(within(dialog).getByText('11.0')).toBeInTheDocument();
  // Only the tab's own Kaydet is left; the footer submit is gone.
  expect(dialog.querySelector('button[type="submit"]')).toBeNull();
  expect(
    calls()
      .find((c) => c.url.pathname === '/vacation-requests/requests/')!
      .url.searchParams.get('requester'),
  ).toBe('7');

  fireEvent.change(within(dialog).getByLabelText('Toplam Gün'), { target: { value: '20' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('İzin tanımı güncellendi'));
  expect(callTo('PATCH', '/vacation-requests/users/7/leave-setup/')!.body).toEqual({
    hire_date: '2020-01-01',
    total_days: '20.0',
  });
});

it('deletes an employee only after the confirm', async () => {
  renderPage();
  await screen.findByText('aliveli');
  fireEvent.click(screen.getAllByRole('button', { name: 'Sil' })[0]!);
  expect(
    await screen.findByText('"aliveli" kullanıcısını silmek istediğinize emin misiniz?'),
  ).toBeInTheDocument();
  expect(calls().some((c) => c.method === 'DELETE')).toBe(false);

  const confirmDialog = screen.getByRole('dialog', { name: 'Çalışan Silme Onayı' });
  fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Sil' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Çalışan silindi'));
  // The leaving date starts at today.
  expect(callTo('DELETE', '/users/7/')!.body).toEqual({ leave_date: todayIso() });
  await waitFor(() => expect(listCalls().length).toBeGreaterThan(1));
});

it('closes an account without a leaving date when it is emptied', async () => {
  renderPage();
  await screen.findByText('aliveli');
  fireEvent.click(screen.getAllByRole('button', { name: 'Sil' })[0]!);
  fireEvent.change(await screen.findByLabelText('İşten Ayrılış Tarihi'), { target: { value: '' } });
  const confirmDialog = screen.getByRole('dialog', { name: 'Çalışan Silme Onayı' });
  fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Sil' }));
  await waitFor(() => expect(callTo('DELETE', '/users/7/')).toBeDefined());
  expect(callTo('DELETE', '/users/7/')!.body).toBeUndefined();
});

it('asks for the leaving date when Aktif is unticked, and sends the hire date only when changed', async () => {
  renderPage();
  await screen.findByText('aliveli');
  fireEvent.click(screen.getAllByRole('button', { name: 'Düzenle' })[0]!);
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).queryByLabelText('İşten Ayrılış Tarihi')).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByLabelText('Aktif'));
  expect(within(dialog).getByLabelText('İşten Ayrılış Tarihi')).toHaveValue(todayIso());
  fireEvent.change(within(dialog).getByLabelText('İşten Ayrılış Tarihi'), {
    target: { value: '2026-12-18' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(callTo('PATCH', '/users/7/')).toBeDefined());
  const body = callTo('PATCH', '/users/7/')!.body as Record<string, unknown>;
  expect(body).toMatchObject({ is_active: false, leave_date: '2026-12-18' });
  expect(body).not.toHaveProperty('hire_date');
});

it('PDKS Özeti: adds an HR record for a day without one', async () => {
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const path = new URL(String(url)).pathname;
    if (path === '/attendance/monthly-summary/') {
      return json({
        shift_rule: {
          expected_start: '08:00:00',
          expected_end: '17:00:00',
          overtime_threshold_minutes: 30,
        },
        summary: { total_working_days: 21, total_present: 20 },
        days: [
          {
            date: '2026-11-02',
            weekday: 'monday',
            day_type: 'working',
            flag: 'absent',
            record: null,
          },
        ],
      });
    }
    if (path === '/attendance/hr/records/' && method === 'POST') return json({ id: 900 }, 201);
    if (path === '/users/') return json({ count: 2, next: null, previous: null, results: USERS });
    return json({});
  });
  renderPage();
  await screen.findByText('aliveli');
  fireEvent.click(screen.getAllByRole('button', { name: 'Düzenle' })[0]!);
  const dialog = await screen.findByRole('dialog', { name: 'Çalışan Düzenle' });
  fireEvent.click(within(dialog).getByRole('tab', { name: 'PDKS Özeti' }));

  expect(await within(dialog).findByText('Gelmedi', { selector: 'span' })).toBeInTheDocument();
  expect(within(dialog).getByText('Pazartesi')).toBeInTheDocument();
  const summary = calls().find((c) => c.url.pathname === '/attendance/monthly-summary/')!;
  expect(summary.url.searchParams.get('user_id')).toBe('7');

  fireEvent.click(within(dialog).getByRole('button', { name: 'Ekle' }));
  const record = await screen.findByRole('dialog', { name: 'PDKS Kaydı' });
  fireEvent.click(within(record).getByRole('button', { name: 'Kaydet' }));
  expect(notify.warning).toHaveBeenCalledWith('En az bir alan giriniz (Giriş veya Çıkış).');

  fireEvent.change(within(record).getByLabelText('Giriş'), { target: { value: '08:15:00' } });
  fireEvent.click(within(record).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('PDKS kaydı oluşturuldu'));
  expect(callTo('POST', '/attendance/hr/records/')!.body).toEqual({
    user: 7,
    date: '2026-11-02',
    check_in_time: new Date('2026-11-02T08:15:00').toISOString(),
  });
});

it('Yetkiler & Gruplar copes with an empty answer and toggles portal access', async () => {
  renderPage();
  await screen.findByText('aliveli');
  fireEvent.click(screen.getAllByRole('button', { name: 'Düzenle' })[0]!);
  const dialog = await screen.findByRole('dialog', { name: 'Çalışan Düzenle' });
  fireEvent.click(within(dialog).getByRole('tab', { name: /Yetkiler/ }));

  expect(await within(dialog).findByText('Bireysel geçersiz kılma yok.')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: /Ofis: Kapalı/ }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Portal erişimi güncellendi'));
  expect(callTo('POST', '/users/7/permission-overrides/')!.body).toEqual({
    codename: 'office_access',
    granted: true,
    reason: '',
  });
});

describe('data checks from the HR hub (?issue=)', () => {
  // Ali's wage is in force; Ayşe has none.
  const WAGES = [
    { id: 7, has_wage: true, current_wage: { id: 1, effective_from: '2026-07-01' } },
    { id: 8, has_wage: false, current_wage: null },
  ];

  beforeEach(() => {
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url, init) => {
      const { pathname } = new URL(String(url));
      if ((init?.method ?? 'GET') === 'GET' && pathname === '/users/wages/')
        return json({ count: 2, next: null, previous: null, results: WAGES });
      if (pathname === '/users/8/wages/') return json([]);
      return base(url, init);
    });
  });

  it('lists the employees without a wage and opens one on Maaşlar', async () => {
    renderPage('/human_resources/users/?issue=missing_wage');

    const banner = await screen.findByTestId('user-issue');
    expect(banner).toHaveTextContent('Veri kontrolü: Ücreti girilmemiş');
    expect(await screen.findByText('aysekara')).toBeInTheDocument();
    expect(screen.queryByText('aliveli')).toBeNull();
    expect(
      within(document.getElementById('total-users-count')!).getByText('1'),
    ).toBeInTheDocument();

    // Every active employee in one page, and the wage overview; no server page.
    expect(listCalls().map((c) => Object.fromEntries(c.url.searchParams))).toEqual([
      { is_active: 'true', page_size: '1000' },
    ]);
    expect(Object.fromEntries(callTo('GET', '/users/wages/')!.url.searchParams)).toEqual({
      active: 'true',
      page_size: '1000',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    const dialog = await screen.findByRole('dialog', { name: 'Çalışan Düzenle' });
    expect(within(dialog).getByRole('tab', { name: 'Maaşlar' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await waitFor(() => expect(callTo('GET', '/users/8/wages/')).toBeDefined());
  });

  it('Tüm Çalışanlar drops the check and goes back to the server list', async () => {
    renderPage('/human_resources/users/?issue=no_hire_date');
    await screen.findByTestId('user-issue');
    fireEvent.click(screen.getByRole('button', { name: 'Tüm Çalışanlar' }));

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^$/));
    expect(screen.queryByTestId('user-issue')).toBeNull();
    await waitFor(() =>
      expect(listCalls().some((c) => c.url.searchParams.get('page_size') === '20')).toBe(true),
    );
  });

  it('wage checks need manage_hr: without it the page is the plain list', async () => {
    vi.mocked(hasPerm).mockReturnValue(false);
    renderPage('/human_resources/users/?issue=missing_wage');

    expect(await screen.findByText('aliveli')).toBeInTheDocument();
    expect(screen.queryByTestId('user-issue')).toBeNull();
    expect(callTo('GET', '/users/wages/')).toBeUndefined();
  });
});
