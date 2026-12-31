import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { isAmbiguousAmount } from './amounts';
import { ConsumablesPage } from './ConsumablesPage';

let canWrite = true;
vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  isAdmin: () => false,
  isSuperuser: () => false,
  hasPerm: (code: string) => canWrite && code === 'access_warehouse',
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);
const BASE = '/warehouse/consumable-slips/';

const LINES = [
  {
    id: 91,
    item: 7,
    item_code: '9999 K1 030',
    item_name: 'GAZ ALTI TELİ 1,2 MM',
    item_unit: 'kg',
    quantity: '15.000',
    returned_quantity: '5.000',
  },
];
const SLIP = {
  id: 4,
  number: 'SRF-2026-0004',
  team: 3,
  subcontractor: null,
  destination_type: 'team',
  destination_name: 'EKİP A',
  note: '',
  went_negative: false,
  status: 'posted',
  status_label: 'Verildi',
  created_by_name: 'Depo',
  created_at: '2026-12-31T08:00:00Z',
  cancelled_by_name: null,
  cancelled_at: null,
  lines: LINES,
};
const CARD = {
  id: 7,
  code: '9999 K1 030',
  name: 'GAZ ALTI TELİ 1,2 MM',
  unit: 'kg',
  is_active: true,
};

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

function calls(method: string, path: string) {
  return fetchMock.mock.calls
    .map(([url, init]) => ({
      url: new URL(String(url), 'https://api.test'),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    }))
    .filter((c) => c.method === method && c.url.pathname === path);
}

function renderPage(route = '/warehouse/consumables') {
  return renderWithProviders(
    <ModalsProvider>
      <ConsumablesPage />
    </ModalsProvider>,
    { route },
  );
}

beforeEach(() => {
  canWrite = true;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const u = new URL(String(url), 'https://api.test');
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    if (method === 'GET' && u.pathname === BASE) return json({ count: 1, results: [SLIP] });
    if (method === 'POST' && u.pathname === BASE) {
      if (Number(body.lines[0].quantity) > 20 && !body.allow_negative) {
        return json(
          {
            detail: 'Depoda yeterli stok yok.',
            shortages: [
              {
                item: 7,
                item_code: CARD.code,
                item_name: CARD.name,
                available: '20.000',
                quantity: '25.000',
              },
            ],
          },
          409,
        );
      }
      return json(SLIP, 201);
    }
    if (method === 'POST' && u.pathname.startsWith(`${BASE}4/`)) return json(SLIP);
    if (u.pathname === `${BASE}destinations/`) {
      return json({
        teams: [
          { id: 3, name: 'EKİP A', is_active: true },
          { id: 5, name: 'KAPALI EKİP', is_active: false },
        ],
        subcontractors: [{ id: 8, name: 'TAŞERON B', is_active: true }],
      });
    }
    if (u.pathname === '/procurement/items/') {
      return json({ count: 1, results: u.searchParams.get('is_active') === 'true' ? [CARD] : [] });
    }
    if (u.pathname === '/warehouse/stock-balances/') {
      return json([{ id: 1, item: 7, warehouse_code: 'HAMMADDE', job_no: '', quantity: '20.000' }]);
    }
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
  vi.spyOn(notify, 'warning');
});

afterEach(() => vi.restoreAllMocks());

async function openForm() {
  fireEvent.click(await screen.findByRole('button', { name: 'Yeni Sarf Çıkışı' }));
  return screen.findByRole('dialog', { name: 'Yeni Sarf Çıkışı' });
}

async function fill(dialog: HTMLElement, who: string, quantity: string) {
  fireEvent.click(within(dialog).getByRole('combobox', { name: /Kime verildi/ }));
  fireEvent.click(await screen.findByRole('option', { name: who, hidden: true }));
  const product = within(dialog).getByLabelText('Ürün 1');
  product.focus();
  fireEvent.change(product, { target: { value: 'gaz altı' } });
  fireEvent.click(await screen.findByRole('option', { name: /9999 K1 030/, hidden: true }));
  const amount = within(dialog).getByLabelText('Miktar 1');
  fireEvent.focus(amount);
  fireEvent.change(amount, { target: { value: quantity } });
  fireEvent.blur(amount);
}

const save = (dialog: HTMLElement) =>
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));

it('hands sarf to a team: only sarf cards, active teams, the unit beside the amount', async () => {
  renderPage();
  expect(await screen.findByText('SRF-2026-0004')).toBeInTheDocument();
  expect(screen.getByText('15 kg')).toBeInTheDocument();
  expect(screen.getByText('(5 kg iade)')).toBeInTheDocument();

  const dialog = await openForm();
  save(dialog);
  expect(notify.warning).toHaveBeenCalledWith('Kime verildiğini seçin');
  await fill(dialog, 'EKİP A', '12,5'); // typed with a comma, as people here write it
  expect(screen.queryByRole('option', { name: 'KAPALI EKİP', hidden: true })).toBeNull();
  expect(within(dialog).getByLabelText('Birim 1')).toHaveTextContent('kg');
  expect(await within(dialog).findByText('Stokta: 20 kg')).toBeInTheDocument();
  save(dialog);
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('SRF-2026-0004 kaydedildi: EKİP A'),
  );

  const [post] = calls('POST', BASE);
  expect(post!.body).toEqual({
    team: 3,
    subcontractor: null,
    note: '',
    request_key: expect.stringMatching(/^[0-9a-f-]{36}$/),
    lines: [{ item: 7, quantity: '12.5' }],
  });
  for (const c of calls('GET', '/procurement/items/')) {
    expect(c.url.searchParams.get('direct_handout')).toBe('true');
  }
});

it('asks once more over the stock, and sends the same form key again', async () => {
  renderPage();
  const dialog = await openForm();
  await fill(dialog, 'TAŞERON B', '25');
  save(dialog);
  expect(await screen.findByText('Stokta bu kadar yok')).toBeInTheDocument();
  expect(screen.getByText('25 kg')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Yine de Kaydet' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalled());
  const posts = calls('POST', BASE);
  expect(posts).toHaveLength(2);
  expect(posts[1]!.body).toMatchObject({ team: null, subcontractor: 8, allow_negative: true });
  expect(posts[1]!.body.request_key).toBe(posts[0]!.body.request_key);
});

it('does not drop a half-filled row silently', async () => {
  renderPage();
  const dialog = await openForm();
  await fill(dialog, 'EKİP A', '5');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Ürün Ekle' }));
  fireEvent.change(within(dialog).getByLabelText('Miktar 2'), { target: { value: '3' } });
  save(dialog);
  expect(notify.warning).toHaveBeenCalledWith(
    'Her satırda ürün ve miktar olmalı; boş satırı silin',
  );
  expect(calls('POST', BASE)).toHaveLength(0);
});

it('takes back at most what is still out', async () => {
  renderPage('/warehouse/consumables?slip=4');
  fireEvent.click(await screen.findByRole('button', { name: 'İade Al' }));
  const amount = await screen.findByLabelText('GAZ ALTI TELİ 1,2 MM iade miktarı');
  fireEvent.change(amount, { target: { value: '11' } });
  fireEvent.click(screen.getByRole('button', { name: 'İadeyi Kaydet' }));
  expect(notify.warning).toHaveBeenCalledWith(
    'GAZ ALTI TELİ 1,2 MM: en fazla 10 kg iade edilebilir',
  );
  fireEvent.change(amount, { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: 'İadeyi Kaydet' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalled());
  expect(calls('POST', `${BASE}4/return/`)[0]!.body).toEqual({
    lines: [{ line: 91, quantity: '4' }],
    seen: { '91': '5.000' },
  });
});

it('does not book a return twice when the first answer is lost', async () => {
  const answer = fetchMock.getMockImplementation()!;
  let returned = '5.000';
  fetchMock.mockImplementation((url, init) => {
    const u = new URL(String(url), 'https://api.test');
    const now = { ...SLIP, lines: [{ ...LINES[0], returned_quantity: returned }] };
    if (u.pathname === `${BASE}4/return/`) {
      returned = '9.000'; // booked, but the connection drops
      return Promise.reject(new TypeError('Failed to fetch'));
    }
    if (u.pathname === BASE) return json({ count: 1, results: [now] });
    return answer(url, init);
  });
  renderPage('/warehouse/consumables?slip=4');
  fireEvent.click(await screen.findByRole('button', { name: 'İade Al' }));
  fireEvent.change(await screen.findByLabelText('GAZ ALTI TELİ 1,2 MM iade miktarı'), {
    target: { value: '4' },
  });
  const press = () => fireEvent.click(screen.getByRole('button', { name: 'İadeyi Kaydet' }));
  const lists = calls('GET', BASE).length;
  press();
  await waitFor(() =>
    expect(notify.error).toHaveBeenCalledWith(expect.stringContaining('kaydedilmiş olabilir')),
  );
  await screen.findByText('(9 kg iade)'); // the list under the form is refetched
  expect(calls('GET', BASE).length).toBeGreaterThan(lists);
  press();
  await waitFor(() => expect(calls('POST', `${BASE}4/return/`)).toHaveLength(2));
  // What this form showed, so the backend refuses the second one.
  expect(calls('POST', `${BASE}4/return/`)[1]!.body.seen).toEqual({ '91': '5.000' });
});

it('knows which amounts read two ways', () => {
  expect(
    ['1.500', '1,500', 1.255, '120.000', '01.500'].filter((v) => isAmbiguousAmount(v)),
  ).toHaveLength(5);
  expect(
    ['', 5, 1.5, '1.50', 0.125, '0.500', 1500, '1500'].filter((v) => isAmbiguousAmount(v)),
  ).toEqual([]);
  // Only 2 are out: 1875 cannot be meant.
  expect(isAmbiguousAmount(1.875, 2)).toBe(false);
  expect(isAmbiguousAmount(1.875, 5000)).toBe(true);
});

it.each(['1,500', '1,255'])('asks again about %s instead of guessing', async (typed) => {
  renderPage();
  const dialog = await openForm();
  await fill(dialog, 'EKİP A', typed);
  save(dialog);
  expect(notify.warning).toHaveBeenCalledWith(
    expect.stringContaining(`${typed.replace(',', '')} mı, ${typed} mı`),
  );
  expect(calls('POST', BASE)).toHaveLength(0);
});

it('says a hand-out may be saved when the answer is lost, and keeps the form and its key', async () => {
  const answer = fetchMock.getMockImplementation()!;
  let lost = true;
  fetchMock.mockImplementation((url, init) => {
    if (init?.method === 'POST' && lost) {
      lost = false;
      return Promise.reject(new TypeError('Failed to fetch'));
    }
    return answer(url, init);
  });
  renderPage();
  const dialog = await openForm();
  await fill(dialog, 'EKİP A', '5');
  save(dialog);
  await waitFor(() =>
    expect(notify.error).toHaveBeenCalledWith(expect.stringContaining('iki kez kaydedilmez')),
  );
  fireEvent.click(within(dialog).getByRole('button', { name: 'İptal' }));
  expect(await screen.findByText(/Bu çıkış kaydedilmiş olabilir/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Forma Dön' }));
  save(dialog);
  await waitFor(() => expect(notify.success).toHaveBeenCalled());
  const posts = calls('POST', BASE);
  expect(posts[1]!.body.request_key).toBe(posts[0]!.body.request_key);
});

it('asks before a filled form is closed', async () => {
  renderPage();
  const dialog = await openForm();
  await fill(dialog, 'EKİP A', '5');
  fireEvent.click(within(dialog).getByRole('button', { name: 'İptal' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Forma Dön' }));
  expect(within(dialog).getByLabelText('Miktar 1')).toHaveValue('5');
});

it('cancels after the confirm', async () => {
  renderPage('/warehouse/consumables?slip=4');
  fireEvent.click(await screen.findByRole('button', { name: 'İptal Et' }));
  expect(calls('POST', `${BASE}4/cancel/`)).toHaveLength(0);
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, İptal Et' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalled());
  expect(calls('POST', `${BASE}4/cancel/`)).toHaveLength(1);
});

it('is read only without the warehouse permission, and filters by team and day', async () => {
  canWrite = false;
  renderPage('/warehouse/consumables?slip=4&who=team:3&date_start=2026-12-01&date_end=2026-12-31');
  expect(await screen.findByText('Verilenler', { selector: 'h4, h3, span, p, div' })).toBeTruthy();
  for (const name of ['Yeni Sarf Çıkışı', 'İade Al', 'İptal Et']) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
  const params = calls('GET', BASE)[0]!.url.searchParams;
  expect([params.get('team'), params.get('date_from'), params.get('date_to')]).toEqual([
    '3',
    '2026-12-01',
    '2026-12-31',
  ]);
});
