import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { GoodsReceiptsPage } from './GoodsReceiptsPage';

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  // A warehouse user: may receive and cancel.
  isAdmin: () => false,
  isSuperuser: () => false,
  hasPerm: (code: string) => code === 'access_warehouse',
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

const RECEIPT = {
  id: 2,
  number: 'MK-2026-0002',
  purchase_order: 41,
  supplier_name: 'Tedarikçi A',
  pr_number: 'PR-2026-0100',
  irsaliye_no: 'IRS-77',
  irsaliye_date: '2026-11-09',
  note: '',
  status: 'posted',
  status_label: 'İşlendi',
  created_by_name: 'Depo',
  created_at: '2026-11-09T08:00:00Z',
  cancelled_by_name: null,
  cancelled_at: null,
  lines: [
    {
      id: 5,
      po_line: 301,
      item_code: '0018 0012 0040 000 001',
      item_description: 'Civata kalite belgesiyle',
      item_name: 'CİVATA M12x40',
      item_unit: 'adet',
      quantity: '4.00',
      job_no: '254-01',
      delivery: 9,
      note: '',
    },
  ],
};

const PENDING = [
  {
    po_line: 301,
    purchase_order: 41,
    supplier: 7,
    supplier_name: 'Tedarikçi A',
    pr_number: 'PR-2026-0100',
    ordered_at: '2026-11-01',
    item: 11,
    item_code: '0018 0012 0040 000 001',
    item_name: 'CİVATA M12x40',
    item_unit: 'adet',
    ordered: '10.00',
    received: '4.00',
    remaining: '6.00',
    delivery_days: 5,
    expected_date: '2026-11-06',
    overdue: true,
    job_no: '254-01',
    destination: 'İş Emri · 254-01',
    piece_kind: null,
  },
  {
    po_line: 302,
    purchase_order: 41,
    supplier: 7,
    supplier_name: 'Tedarikçi A',
    pr_number: 'PR-2026-0100',
    ordered_at: '2026-11-01',
    item: 12,
    item_code: '0003 0012 0000 000 001',
    item_description: 'M12 galvaniz somun, DIN 934',
    item_name: 'SOMUN M12',
    item_unit: 'adet',
    ordered: '20.00',
    received: '0.00',
    remaining: '20.00',
    delivery_days: null,
    expected_date: null,
    overdue: false,
    job_no: '',
    destination: 'Hammadde',
    piece_kind: null,
  },
];

const ORDER_LINES = [
  {
    po_line: 301,
    item: 7,
    item_code: '0018 0012 0040 000 001',
    item_name: 'CİVATA M12x40',
    item_unit: 'adet',
    ordered: '10.00',
    received: '4.00',
    outstanding: '6.00',
    receivable: '6.00',
    planning_item: 88,
    job_no: '254-01',
    destination: 'İş Emri · 254-01',
    reason: '',
    extra_to_hammadde: '2.000',
    note: "Planlama ihtiyacının üstündeki 2 adet Hammadde'ye girer.",
  },
  {
    po_line: 302,
    item: 8,
    item_code: '0003 0012 0000 000 001',
    item_description: 'M12 galvaniz somun, DIN 934',
    item_name: 'SOMUN M12',
    item_unit: 'adet',
    ordered: '20.00',
    received: '0.00',
    outstanding: '20.00',
    receivable: '20.00',
    planning_item: null,
    job_no: '1000',
    destination: 'Hammadde',
    reason: '',
  },
  {
    po_line: 303,
    item: 9,
    item_code: '0024 0012 0000 000 001',
    item_name: 'PUL M12',
    item_unit: 'adet',
    ordered: '5.00',
    received: '0.00',
    outstanding: '5.00',
    receivable: '0.00',
    planning_item: 90,
    job_no: '254-01',
    destination: 'İş Emri · 254-01',
    reason: 'Planlama kalemi zaten tamamen karşılanmış.',
  },
];

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

type Call = { url: URL; method: string; body: unknown };
function calls(): Call[] {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url: new URL(String(url), 'https://api.test'),
    method: init?.method ?? 'GET',
    body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
  }));
}

function renderPage(route = '/warehouse/goods-receipts') {
  return renderWithProviders(
    <ModalsProvider>
      <GoodsReceiptsPage />
    </ModalsProvider>,
    { route },
  );
}

let cancelled = false;
let plateOrder = false;

// A plate line: received with its pieces.
const PLATE_LINE = {
  po_line: 401,
  item: 12,
  item_code: '0100 0000 0010 000 000',
  item_name: '10 mm ST 37-2 SAC',
  item_unit: 'kg',
  ordered: '1000.00',
  received: '0.00',
  outstanding: '1000.00',
  receivable: '1000.00',
  planning_item: 91,
  job_no: '254-01',
  destination: 'İş Emri · 254-01',
  reason: '',
  piece_kind: 'plate',
  plate_thickness_mm: '10.00',
  kg_per_m: null,
  weight_missing: '',
};
const PLATE_RECEIPT = {
  ...RECEIPT,
  id: 3,
  number: 'MK-2026-0003',
  lines: [
    {
      id: 6,
      po_line: 401,
      item_code: PLATE_LINE.item_code,
      item_name: PLATE_LINE.item_name,
      item_unit: 'kg',
      quantity: '706.50',
      job_no: '254-01',
      delivery: 10,
      note: '',
      pieces: [
        {
          id: 70,
          width_mm: '1500.0',
          length_mm: '3000.0',
          quantity: 2,
          in_stock: 2,
          unit_kg: '353.250',
          heat_number: 'H-1',
          certificate_no: '',
        },
      ],
      pieces_kg: '706.500',
    },
  ],
};

beforeEach(() => {
  cancelled = false;
  plateOrder = false;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const u = new URL(String(url), 'https://api.test');
    const current = cancelled
      ? { ...RECEIPT, status: 'cancelled', status_label: 'İptal Edildi' }
      : RECEIPT;
    if (method === 'GET' && u.pathname === '/warehouse/goods-receipts/') {
      return json({ count: 1, results: [current] });
    }
    if (method === 'POST' && u.pathname === '/warehouse/goods-receipts/') {
      return json(plateOrder ? PLATE_RECEIPT : RECEIPT, 201);
    }
    if (method === 'POST' && u.pathname === '/warehouse/goods-receipts/close-line/') {
      return json({ po_line: 302, closed_at: '2026-12-01T09:00:00Z', close_reason: 'x' });
    }
    if (method === 'POST' && u.pathname === '/warehouse/goods-receipts/reopen-line/') {
      return json({ po_line: 302, closed_at: null, close_reason: '' });
    }
    if (
      u.pathname === '/warehouse/goods-receipts/pending-lines/' &&
      u.searchParams.get('closed') === 'true'
    ) {
      return json({
        count: 1,
        overdue_count: 0,
        suppliers: [{ id: 7, name: 'Tedarikçi A', lines: 1 }],
        results: [
          {
            ...PENDING[1],
            closed_at: '2026-12-01T09:00:00Z',
            closed_by: 'Depo Sorumlusu',
            close_reason: 'Mal Kabul öncesi teslim alındı',
          },
        ],
      });
    }
    if (u.pathname === '/warehouse/goods-receipts/pending-lines/') {
      return json({
        count: 2,
        overdue_count: 1,
        suppliers: [{ id: 7, name: 'Tedarikçi A', lines: 2 }],
        results: PENDING,
      });
    }
    if (u.pathname === '/warehouse/goods-receipts/orders/') {
      return json({
        count: 1,
        results: [
          {
            id: 41,
            supplier_name: 'Tedarikçi A',
            pr_number: 'PR-2026-0100',
            pr_title: 'Bağlantı elemanları',
            status: 'awaiting_payment',
            status_label: 'Ödeme Bekliyor',
            created_at: '2026-11-01T08:00:00Z',
            line_count: 3,
          },
        ],
      });
    }
    if (u.pathname === '/warehouse/goods-receipts/order-lines/') {
      return json(plateOrder ? [PLATE_LINE] : ORDER_LINES);
    }
    if (method === 'POST' && u.pathname === '/warehouse/pieces/weight-preview/') {
      return json({
        unit_kg: '353.250',
        total_kg: '353.250',
        density_g_cm3: '7.850',
        plate_thickness_mm: '10.00',
        kg_per_m: null,
        missing: '',
      });
    }
    if (method === 'GET' && u.pathname === '/warehouse/goods-receipts/3/')
      return json(PLATE_RECEIPT);
    if (method === 'POST' && u.pathname === '/warehouse/goods-receipts/2/cancel/') {
      cancelled = true;
      return json({ ...RECEIPT, status: 'cancelled' });
    }
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
  vi.spyOn(notify, 'warning');
});

afterEach(() => vi.restoreAllMocks());

it('opens on Bekleyen Siparişler and receives a whole order from one button', async () => {
  renderPage();
  expect(await screen.findByText('0003 0012 0000 000 001')).toBeInTheDocument();
  expect(screen.getByText('2 satır · 1 geciken')).toBeInTheDocument();
  // A line's description shows under the card name (general cards say what they are there).
  expect(screen.getByText('M12 galvaniz somun, DIN 934')).toBeInTheDocument();
  expect(screen.getByText(/gün gecikti/)).toBeInTheDocument();
  expect(screen.getByText('Teslim süresi yok')).toBeInTheDocument();
  // The default shows the last 3 months' orders.
  const pending = calls().find(
    (c) => c.url.pathname === '/warehouse/goods-receipts/pending-lines/',
  )!;
  expect(pending.url.searchParams.get('ordered_since')).toMatch(/^\d{4}-\d{2}-\d{2}$/);

  // One button per row; it opens the whole order with every line filled.
  expect(screen.queryByRole('button', { name: 'Siparişi Kabul Et' })).not.toBeInTheDocument();
  fireEvent.click(screen.getAllByRole('button', { name: 'Kabul Et' })[1]!);
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Mal Kabul' });
  expect(await within(dialog).findByLabelText('Bu teslimat 0003 0012 0000 000 001')).toHaveValue(
    '20.00',
  );
  expect(within(dialog).getByText('M12 galvaniz somun, DIN 934')).toBeInTheDocument();
  // The order's other line is filled too; this receipt only takes the first one.
  fireEvent.change(within(dialog).getByLabelText('Bu teslimat 0018 0012 0040 000 001'), {
    target: { value: '0' },
  });
  fireEvent.change(within(dialog).getByLabelText(/İrsaliye No/), { target: { value: 'IRS-80' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet ve İşle' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalled());
  const create = calls().find(
    (c) => c.method === 'POST' && c.url.pathname === '/warehouse/goods-receipts/',
  )!;
  expect(create.body).toMatchObject({
    purchase_order: 41,
    lines: [{ po_line: 302, quantity: '20' }],
  });
});

it('closes a line with a reason, posting nothing', async () => {
  renderPage();
  expect(await screen.findByText('0003 0012 0000 000 001')).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole('button', { name: 'Satırı Kapat' })[1]!);
  const dialog = await screen.findByRole('dialog', { name: 'Satırı Kapat' });
  expect(within(dialog).getByText(/stoğa bir şey işlenmez/)).toBeInTheDocument();

  // No reason, no close.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Satırı Kapat' }));
  expect(notify.warning).toHaveBeenCalledWith('Satırı neden kapattığınızı yazın');
  expect(calls().some((c) => c.url.pathname.endsWith('/close-line/'))).toBe(false);

  fireEvent.change(within(dialog).getByLabelText(/Neden kapatılıyor/), {
    target: { value: 'Mal Kabul öncesi teslim alındı' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Satırı Kapat' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('0003 0012 0000 000 001 satırı kapatıldı'),
  );
  const close = calls().find((c) => c.url.pathname === '/warehouse/goods-receipts/close-line/')!;
  expect(close.body).toEqual({ po_line: 302, reason: 'Mal Kabul öncesi teslim alındı' });
});

it('lists the closed lines with their reason and reopens one', async () => {
  renderPage('/warehouse/goods-receipts?closed=true');
  expect(await screen.findByText('Mal Kabul öncesi teslim alındı')).toBeInTheDocument();
  expect(screen.getByText('1 kapatılmış satır')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Kabul Et' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Geri Aç' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, Geri Aç' }));
  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith('0003 0012 0000 000 001 satırı yeniden açıldı'),
  );
  const reopen = calls().find((c) => c.url.pathname === '/warehouse/goods-receipts/reopen-line/')!;
  expect(reopen.body).toEqual({ po_line: 302 });
});

it('switches to the posted receipts', async () => {
  renderPage();
  fireEvent.click(await screen.findByText('Mal Kabuller'));
  expect(await screen.findByText('MK-2026-0002')).toBeInTheDocument();
});

it('dates: days since, days late', async () => {
  const { sinceDate, daysLate } = await import('./GoodsReceiptsPage');
  const now = new Date(2026, 10, 17);
  expect(sinceDate('30', now)).toBe('2026-10-18');
  expect(sinceDate('all', now)).toBeUndefined();
  expect(daysLate('2026-11-10', now)).toBe(7);
  expect(daysLate('2026-11-20', now)).toBe(0);
  expect(daysLate(null, now)).toBe(0);
});

it('receives a purchase order with the irsaliye, line by line', async () => {
  renderPage('/warehouse/goods-receipts?view=kabuller');
  expect(await screen.findByText('MK-2026-0002')).toBeInTheDocument();
  expect(screen.getByText('IRS-77 · 09.11.2026')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Yeni Mal Kabul' }));
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Mal Kabul' });

  const order = within(dialog).getByLabelText(/Sipariş/);
  order.focus();
  fireEvent.change(order, { target: { value: 'Tedarik' } });
  fireEvent.click(await screen.findByRole('option', { name: /#41 · Tedarikçi A/, hidden: true }));

  // The open lines are pre-filled; a fully covered planning line says why.
  expect(
    await within(dialog).findByText('Planlama kalemi zaten tamamen karşılanmış.'),
  ).toBeInTheDocument();
  expect(within(dialog).getByText('Hammadde')).toBeInTheDocument();
  expect(within(dialog).getByText('Planlama kalemi yok')).toBeInTheDocument();
  // Ordered above the planning need: the extra goes to Hammadde, and it says so.
  expect(
    within(dialog).getByText("Planlama ihtiyacının üstündeki 2 adet Hammadde'ye girer."),
  ).toBeInTheDocument();

  // No irsaliye number, no receipt.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet ve İşle' }));
  expect(notify.warning).toHaveBeenCalledWith(
    'İrsaliye numarasını girin (irsaliye yoksa "İrsaliye yok" işaretleyin)',
  );

  fireEvent.change(within(dialog).getByLabelText(/İrsaliye No/), { target: { value: 'IRS-77' } });
  fireEvent.change(within(dialog).getByLabelText('Bu teslimat 0018 0012 0040 000 001'), {
    target: { value: '4' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet ve İşle' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('MK-2026-0002 işlendi'));

  const create = calls().find(
    (c) => c.method === 'POST' && c.url.pathname === '/warehouse/goods-receipts/',
  )!;
  expect(create.body).toMatchObject({
    purchase_order: 41,
    irsaliye_no: 'IRS-77',
    lines: [
      { po_line: 301, quantity: '4' },
      { po_line: 302, quantity: '20' },
    ],
  });
});

it('receives without an irsaliye when ticked, with the reason in the note', async () => {
  renderPage('/warehouse/goods-receipts?view=kabuller');
  fireEvent.click(await screen.findByRole('button', { name: 'Yeni Mal Kabul' }));
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Mal Kabul' });

  const order = within(dialog).getByLabelText(/Sipariş/);
  order.focus();
  fireEvent.change(order, { target: { value: 'Tedarik' } });
  fireEvent.click(await screen.findByRole('option', { name: /#41 · Tedarikçi A/, hidden: true }));
  await within(dialog).findByText('Planlama kalemi yok');

  // Ticked: the number is off, and the note (why) is asked for instead.
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /İrsaliye yok/ }));
  expect(within(dialog).getByLabelText(/İrsaliye No/)).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet ve İşle' }));
  expect(notify.warning).toHaveBeenCalledWith('İrsaliye neden yok? Nedenini nota yazın');
  expect(
    calls().some((c) => c.method === 'POST' && c.url.pathname === '/warehouse/goods-receipts/'),
  ).toBe(false);

  fireEvent.change(within(dialog).getByLabelText(/irsaliye neden yok/), {
    target: { value: 'Elden teslim, irsaliye sonra gelecek' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet ve İşle' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('MK-2026-0002 işlendi'));

  const create = calls().find(
    (c) => c.method === 'POST' && c.url.pathname === '/warehouse/goods-receipts/',
  )!;
  expect(create.body).toMatchObject({
    purchase_order: 41,
    irsaliye_no: '',
    irsaliye_date: null,
    note: 'Elden teslim, irsaliye sonra gelecek',
  });
});

it('opens a receipt from the link and cancels it after the confirm', async () => {
  renderPage('/warehouse/goods-receipts?view=kabuller&mk=2');
  expect(await screen.findByText('CİVATA M12x40')).toBeInTheDocument();
  expect(screen.getByText('Civata kalite belgesiyle')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Geri Al' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, Geri Al' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('MK-2026-0002 geri alındı'));
  expect(calls().some((c) => c.url.pathname === '/warehouse/goods-receipts/2/cancel/')).toBe(true);
  await waitFor(() => expect(screen.getByText('İptal Edildi')).toBeInTheDocument());
});

it('receives a plate line with the pieces that came', async () => {
  plateOrder = true;
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Yeni Mal Kabul' }));
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Mal Kabul' });
  const order = within(dialog).getByLabelText(/Sipariş/);
  order.focus();
  fireEvent.change(order, { target: { value: 'Tedarik' } });
  fireEvent.click(await screen.findByRole('option', { name: /#41 · Tedarikçi A/, hidden: true }));
  fireEvent.change(within(dialog).getByLabelText(/İrsaliye No/), { target: { value: 'IRS-9' } });
  fireEvent.change(await within(dialog).findByLabelText('Bu teslimat 0100 0000 0010 000 000'), {
    target: { value: '706.5' },
  });

  // No pieces yet: not saved.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet ve İşle' }));
  expect(notify.warning).toHaveBeenCalledWith(
    '0100 0000 0010 000 000: gelen parçaları (ölçü ve adet) girin',
  );

  const piece = (field: string) =>
    within(dialog).getByLabelText(`0100 0000 0010 000 000 parça 1 ${field}`);
  fireEvent.change(piece('en'), { target: { value: '1500' } });
  fireEvent.change(piece('boy'), { target: { value: '3000' } });
  fireEvent.change(piece('adet'), { target: { value: '2' } });
  fireEvent.change(piece('döküm no'), { target: { value: 'H-1' } });
  // The weight comes from the backend preview.
  expect(await within(dialog).findByText('2 parça · 706,50 kg')).toBeInTheDocument();
  expect(within(dialog).queryByText(/İrsaliyedeki miktar/)).not.toBeInTheDocument();
  // An irsaliye kg far from what the pieces weigh is flagged.
  fireEvent.change(within(dialog).getByLabelText('Bu teslimat 0100 0000 0010 000 000'), {
    target: { value: '500' },
  });
  expect(await within(dialog).findByText(/İrsaliyedeki miktar \(500 kg\)/)).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText('Bu teslimat 0100 0000 0010 000 000'), {
    target: { value: '706.5' },
  });

  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet ve İşle' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('MK-2026-0003 işlendi'));
  const create = calls().find(
    (c) => c.method === 'POST' && c.url.pathname === '/warehouse/goods-receipts/',
  )!;
  expect(create.body).toMatchObject({
    lines: [
      {
        po_line: 401,
        quantity: '706.5',
        pieces: [
          {
            width_mm: '1500',
            length_mm: '3000',
            quantity: 2,
            heat_number: 'H-1',
            certificate_no: '',
          },
        ],
      },
    ],
  });
});

describe('a plate line ordered in whole sheets', () => {
  // PR-2026-1412: one 3000×6000 sheet of 1.413 kg; the kg must not be typed off the irsaliye.
  const SHEET_LINE = {
    ...PLATE_LINE,
    ordered: '2826.000',
    outstanding: '2826.000',
    receivable: '2826.000',
    outstanding_pieces: { width_mm: '3000.0', length_mm: '6000.0', count: 2 },
    sheet_quantity: '1413.000',
    receivable_sheets: 2,
  };

  async function openWith(line: object) {
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url, init) => {
      const u = new URL(String(url), 'https://api.test');
      if (u.pathname === '/warehouse/goods-receipts/order-lines/') return json([line]);
      return base(url, init);
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni Mal Kabul' }));
    const dialog = await screen.findByRole('dialog', { name: 'Yeni Mal Kabul' });
    const order = within(dialog).getByLabelText(/Sipariş/);
    order.focus();
    fireEvent.change(order, { target: { value: 'Tedarik' } });
    fireEvent.click(await screen.findByRole('option', { name: /#41 · Tedarikçi A/, hidden: true }));
    fireEvent.change(within(dialog).getByLabelText(/İrsaliye No/), { target: { value: 'IRS-9' } });
    return dialog;
  }

  const posted = () =>
    calls().find((c) => c.method === 'POST' && c.url.pathname === '/warehouse/goods-receipts/')!.body;

  it('takes only the sheet count; the size and kg come from the order', async () => {
    const dialog = await openWith(SHEET_LINE);
    const count = await within(dialog).findByLabelText('Bu teslimat 0100 0000 0010 000 000 adet');
    expect(count).toHaveValue('2');
    expect(within(dialog).getByText('3.000×6.000 mm · 2.826 kg')).toBeInTheDocument();
    // No kg box and no size rows for this line.
    expect(within(dialog).queryByLabelText('Bu teslimat 0100 0000 0010 000 000')).toBeNull();
    expect(within(dialog).queryByLabelText('0100 0000 0010 000 000 parça 1 en')).toBeNull();

    fireEvent.change(count, { target: { value: '1' } });
    expect(within(dialog).getByText('3.000×6.000 mm · 1.413 kg')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet ve İşle' }));
    await waitFor(() => expect(notify.success).toHaveBeenCalled());
    expect(posted()).toMatchObject({
      lines: [{ po_line: 401, quantity: '1413', pieces: [{ width_mm: '3000.0', length_mm: '6000.0', quantity: 1 }] }],
    });
  });

  // Billed by the weighed kg: the irsaliye's figure is entered beside the calculated one.
  const WEIGHED = { ...SHEET_LINE, billed_unit: 'kg' };
  const irsaliyeBox = 'İrsaliye miktarı 0100 0000 0010 000 000';
  const save = (dialog: HTMLElement) =>
    fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet ve İşle' }));

  it('asks for the kg on the irsaliye; the calculated kg still goes into stock', async () => {
    const dialog = await openWith(WEIGHED);
    const box = await within(dialog).findByLabelText(irsaliyeBox);
    save(dialog);
    expect(notify.warning).toHaveBeenCalledWith(
      '0100 0000 0010 000 000: irsaliyedeki ağırlığı (kg) girin',
    );
    fireEvent.change(box, { target: { value: '2950,5' } });
    expect(within(dialog).getByText('%4,4 fazla')).toBeInTheDocument();
    save(dialog);
    await waitFor(() => expect(notify.success).toHaveBeenCalled());
    expect(posted()).toMatchObject({
      lines: [{ po_line: 401, quantity: '2826', irsaliye_quantity: '2950.5' }],
    });
  });

  it('takes the calculated kg with one click', async () => {
    const dialog = await openWith(WEIGHED);
    fireEvent.click(
      await within(dialog).findByRole('button', { name: 'Hesaplananla aynı (2.826 kg)' }),
    );
    save(dialog);
    await waitFor(() => expect(notify.success).toHaveBeenCalled());
    expect(posted()).toMatchObject({ lines: [{ irsaliye_quantity: '2826' }] });
  });

  it('asks again when it is more than 10% off, and says procurement will confirm', async () => {
    const dialog = await openWith(WEIGHED);
    fireEvent.change(await within(dialog).findByLabelText(irsaliyeBox), {
      target: { value: '3300' },
    });
    expect(within(dialog).getByText(/satın alma onayına gider/)).toBeInTheDocument();
    save(dialog);
    expect(
      await screen.findByText(
        '0100 0000 0010 000 000: hesaplanan 2.826 kg, irsaliye 3.300 kg (%16,8 fazla)',
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Düzelt' }));
    await waitFor(() => expect(screen.queryByText('İrsaliye Miktarı Farklı')).toBeNull());
    expect(calls().some((c) => c.method === 'POST' && c.url.pathname === '/warehouse/goods-receipts/')).toBe(false);
    save(dialog);
    fireEvent.click(await screen.findByRole('button', { name: 'Evet, Doğru' }));
    await waitFor(() => expect(notify.success).toHaveBeenCalled());
    expect(posted()).toMatchObject({ lines: [{ irsaliye_quantity: '3300' }] });
  });

  it('does not ask for it when there is no irsaliye', async () => {
    const dialog = await openWith(WEIGHED);
    await within(dialog).findByLabelText(irsaliyeBox);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /İrsaliye yok/ }));
    expect(within(dialog).queryByLabelText(irsaliyeBox)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/irsaliye neden yok/), {
      target: { value: 'sonra gelecek' },
    });
    save(dialog);
    await waitFor(() => expect(notify.success).toHaveBeenCalled());
    expect(JSON.stringify(posted())).not.toContain('irsaliye_quantity');
  });

  it('refuses more sheets than are still to come', async () => {
    const dialog = await openWith(SHEET_LINE);
    fireEvent.change(await within(dialog).findByLabelText('Bu teslimat 0100 0000 0010 000 000 adet'), {
      target: { value: '3' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet ve İşle' }));
    expect(notify.warning).toHaveBeenCalledWith('0100 0000 0010 000 000: en fazla 2 adet');
    expect(calls().some((c) => c.method === 'POST' && c.url.pathname === '/warehouse/goods-receipts/')).toBe(false);
  });

  it('"Farklı ölçü geldi" switches the line to size and kg entry', async () => {
    const dialog = await openWith(SHEET_LINE);
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Farklı ölçü geldi' }));
    expect(within(dialog).getByLabelText('Bu teslimat 0100 0000 0010 000 000')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('0100 0000 0010 000 000 parça 1 en')).toBeInTheDocument();
  });

  it('says when what is left is not a whole sheet', async () => {
    const dialog = await openWith({
      ...SHEET_LINE,
      ordered: '1413.000',
      received: '1400.000',
      outstanding: '13.000',
      receivable: '13.000',
      outstanding_pieces: { width_mm: '3000.0', length_mm: '6000.0', count: null },
      receivable_sheets: 0,
    });
    expect(await within(dialog).findByText(/Kalan 13 kg tam sac etmiyor/)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Bu teslimat 0100 0000 0010 000 000 adet')).toBeNull();
  });
});

it('shows what the irsaliye said on a saved receipt', async () => {
  const base = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) => {
    const u = new URL(String(url), 'https://api.test');
    if (u.pathname !== '/warehouse/goods-receipts/3/') return base(url, init);
    const [line] = PLATE_RECEIPT.lines;
    return json({
      ...PLATE_RECEIPT,
      lines: [
        { ...line, irsaliye_quantity: '805.000', billed_quantity: null, billed_status: 'pending' },
      ],
    });
  });
  renderPage('/warehouse/goods-receipts?mk=3');
  expect(
    await screen.findByText('İrsaliye: 805 kg (%13,9 fazla) · satın alma onayı bekliyor'),
  ).toBeInTheDocument();
});

it('shows the pieces a receipt brought', async () => {
  renderPage('/warehouse/goods-receipts?mk=3');
  expect(
    await screen.findByText('Parçalar: 1500 × 3000 mm × 2 (döküm H-1) — 706,50 kg'),
  ).toBeInTheDocument();
});

describe('a sized plate / bar order line', () => {
  it('starts its pieces from what is still to come', async () => {
    const { startPieces } = await import('./ReceiptPiecesEditor');
    const line = {
      outstanding: '1413.00',
      outstanding_pieces: { width_mm: '1500.0', length_mm: '6000.0', count: 2 },
    };
    expect(startPieces(line, 1413)[0]).toMatchObject({ width: 1500, length: 6000, quantity: 2 });
    // The quantity lowered to one sheet: one sheet, not the two still outstanding.
    expect(startPieces(line, 706.5)[0]).toMatchObject({ quantity: 1 });
    expect(startPieces({ outstanding: '10', outstanding_pieces: null }, 10)[0]).toMatchObject({
      length: '',
      quantity: '',
    });
  });

  it("takes a bar's length in metres and sends it in mm", async () => {
    const { emptyPiece, pieceInput, startPieces } = await import('./ReceiptPiecesEditor');
    const bars = {
      outstanding: '18.00',
      outstanding_pieces: { width_mm: null, length_mm: '6000.0', count: 3 },
    };
    // Bars read in metres, never mm.
    expect(startPieces(bars, 18)[0]).toMatchObject({ width: '', length: 6, quantity: 3 });
    expect(pieceInput('boy', { ...emptyPiece(), length: '2,5', quantity: 2 })).toMatchObject({
      width_mm: null,
      length_mm: '2500',
      quantity: 2,
    });
    expect(pieceInput('boy', { ...emptyPiece(), length: 0.75, quantity: 1 })?.length_mm).toBe(
      '750',
    );
    // A plate stays in mm.
    expect(
      pieceInput('plate', { ...emptyPiece(), width: 1500, length: 3000, quantity: 1 })?.length_mm,
    ).toBe('3000');
  });
});

it('refuses a bar length typed in mm (MK-2026-0044: 6000 became 6 km)', async () => {
  const base = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) => {
    const u = new URL(String(url), 'https://api.test');
    if (u.pathname === '/warehouse/goods-receipts/order-lines/') {
      return json([
        { ...ORDER_LINES[0], po_line: 501, item_code: 'BOX-60', item_unit: 'metre', piece_kind: 'boy',
          outstanding: '20.000', receivable: '20.000', reason: '' },
      ]);
    }
    return base(url, init);
  });
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Yeni Mal Kabul' }));
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Mal Kabul' });
  const order = within(dialog).getByLabelText(/Sipariş/);
  order.focus();
  fireEvent.change(order, { target: { value: 'Tedarik' } });
  fireEvent.click(await screen.findByRole('option', { name: /#41 · Tedarikçi A/, hidden: true }));
  fireEvent.change(within(dialog).getByLabelText(/İrsaliye No/), { target: { value: 'IRS-9' } });
  fireEvent.change(await within(dialog).findByLabelText('BOX-60 parça 1 boy'), { target: { value: '6000' } });
  fireEvent.change(within(dialog).getByLabelText('BOX-60 parça 1 adet'), { target: { value: '4' } });
  const problem = 'Boy 6000 m olamaz; en fazla 20 m girilebilir. Boy metre girilir: 6000 mm ise 6 yazın.';
  expect(within(dialog).getByText(problem)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet ve İşle' }));
  expect(notify.warning).toHaveBeenCalledWith(`BOX-60: ${problem}`);
  expect(calls().some((c) => c.method === 'POST' && c.url.pathname === '/warehouse/goods-receipts/')).toBe(false);
  // Typed in metres: fine.
  fireEvent.change(within(dialog).getByLabelText('BOX-60 parça 1 boy'), { target: { value: '6' } });
  expect(within(dialog).queryByText(problem)).not.toBeInTheDocument();
});

it('takes a 100 m coil on a card whose name says KANGAL, and on no other card', async () => {
  const base = fetchMock.getMockImplementation()!;
  const tube = { ...ORDER_LINES[0], item_unit: 'metre', piece_kind: 'boy', reason: '' };
  fetchMock.mockImplementation((url, init) => {
    const u = new URL(String(url), 'https://api.test');
    if (u.pathname === '/warehouse/goods-receipts/order-lines/') {
      return json([
        { ...tube, po_line: 501, item_code: 'CU-8', item_name: '8*1 BORU (KANGAL)',
          outstanding: '100.000', receivable: '100.000' },
        { ...tube, po_line: 502, item_code: 'CU-88', item_name: '88,9*11,3 BORU',
          outstanding: '100.000', receivable: '100.000' },
      ]);
    }
    return base(url, init);
  });
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Yeni Mal Kabul' }));
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Mal Kabul' });
  const order = within(dialog).getByLabelText(/Sipariş/);
  order.focus();
  fireEvent.change(order, { target: { value: 'Tedarik' } });
  fireEvent.click(await screen.findByRole('option', { name: /#41 · Tedarikçi A/, hidden: true }));
  fireEvent.change(within(dialog).getByLabelText(/İrsaliye No/), { target: { value: 'IRS-9' } });
  for (const code of ['CU-8', 'CU-88']) {
    fireEvent.change(await within(dialog).findByLabelText(`${code} parça 1 boy`), { target: { value: '100' } });
    fireEvent.change(within(dialog).getByLabelText(`${code} parça 1 adet`), { target: { value: '1' } });
  }
  // Only the card that is not a coil is refused, and it says what a coil needs.
  const problem =
    'Boy 100 m olamaz; en fazla 20 m girilebilir. Boy metre girilir: 100 mm ise 0,1 yazın. ' +
    'Kangal ise stok kartının adında "KANGAL" yazmalı.';
  expect(within(dialog).getAllByText(problem)).toHaveLength(1);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet ve İşle' }));
  expect(notify.warning).toHaveBeenCalledWith(`CU-88: ${problem}`);
  const posted = () =>
    calls().find((c) => c.method === 'POST' && c.url.pathname === '/warehouse/goods-receipts/');
  expect(posted()).toBeUndefined();
  // The other tube did not come: the coil is saved at its 100 m.
  fireEvent.change(within(dialog).getByLabelText('CU-88 parça 1 boy'), { target: { value: '' } });
  fireEvent.change(within(dialog).getByLabelText('CU-88 parça 1 adet'), { target: { value: '0' } });
  expect(within(dialog).queryByText(problem)).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet ve İşle' }));
  await waitFor(() => expect(posted()).toBeDefined());
  expect(posted()!.body).toMatchObject({
    lines: [{ po_line: 501, pieces: [{ length_mm: '100000', quantity: 1 }] }],
  });
});

it('shows a bar line pieces first: in the pending list and in the receive window', async () => {
  const sized = { pieces: '3 adet × 6 m', total: 'toplam 18 m · 110 kg' };
  const BAR_PENDING = {
    ...PENDING[0],
    po_line: 501,
    item_code: 'PIPE-114',
    item_name: '114,3*15 BORU',
    item_unit: 'metre',
    ordered: '18.00',
    received: '6.00',
    remaining: '12.00',
    piece_kind: 'boy',
    size_summary: '6 m × 3 adet · 18 m · 110 kg',
    size_parts: sized,
  };
  const BAR_ORDER_LINE = {
    ...ORDER_LINES[0],
    po_line: 501,
    item_code: 'PIPE-114',
    item_name: '114,3*15 BORU',
    item_unit: 'metre',
    ordered: '18.00',
    received: '6.00',
    outstanding: '12.00',
    receivable: '0.00',
    reason: 'Tamamı alındı',
    size_summary: '6 m × 3 adet · 18 m · 110 kg',
    size_parts: sized,
  };
  const base = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) => {
    const u = new URL(String(url), 'https://api.test');
    if (u.pathname === '/warehouse/goods-receipts/pending-lines/' && !u.searchParams.get('closed'))
      return json({
        count: 1,
        overdue_count: 0,
        suppliers: [{ id: 7, name: 'Tedarikçi A', lines: 1 }],
        results: [BAR_PENDING],
      });
    if (u.pathname === '/warehouse/goods-receipts/order-lines/') return json([BAR_ORDER_LINE]);
    return base(url, init);
  });
  renderPage();
  expect(await screen.findByText('PIPE-114')).toBeInTheDocument();
  expect(screen.getByTestId('sized-quantity')).toHaveTextContent(
    '3 adet × 6 mtoplam 18 m · 110 kg',
  );
  expect(screen.getByText('gelen 6 metre')).toBeInTheDocument();
  expect(screen.queryByTestId('size-note')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Yeni Mal Kabul' }));
  const dialog = await screen.findByRole('dialog', { name: 'Yeni Mal Kabul' });
  const order = within(dialog).getByLabelText(/Sipariş/);
  order.focus();
  fireEvent.change(order, { target: { value: 'Tedarik' } });
  fireEvent.click(await screen.findByRole('option', { name: /#41 · Tedarikçi A/, hidden: true }));
  expect(await within(dialog).findByTestId('sized-quantity')).toHaveTextContent(
    '3 adet × 6 mtoplam 18 m · 110 kg',
  );
  expect(within(dialog).queryByTestId('size-note')).not.toBeInTheDocument();
});

describe('a bar line: the bars that came are the amount', () => {
  const BAR = {
    ...ORDER_LINES[0],
    po_line: 601,
    item: 21,
    item_code: 'LAMA-40',
    item_name: '40*10 LAMA',
    item_unit: 'metre',
    piece_kind: 'boy',
    ordered: '60.000',
    received: '0.000',
    outstanding: '60.000',
    receivable: '60.000',
    reason: '',
    note: '',
    extra_to_hammadde: '0.000',
    outstanding_pieces: { width_mm: null, length_mm: '6000.0', count: 10 },
  };

  const openForm = async (lines: object[]) => {
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url, init) => {
      const u = new URL(String(url), 'https://api.test');
      if (u.pathname === '/warehouse/goods-receipts/order-lines/') return json(lines);
      return base(url, init);
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni Mal Kabul' }));
    const dialog = await screen.findByRole('dialog', { name: 'Yeni Mal Kabul' });
    const order = within(dialog).getByLabelText(/Sipariş/);
    order.focus();
    fireEvent.change(order, { target: { value: 'Tedarik' } });
    fireEvent.click(await screen.findByRole('option', { name: /#41 · Tedarikçi A/, hidden: true }));
    fireEvent.change(within(dialog).getByLabelText(/İrsaliye No/), { target: { value: 'IRS-9' } });
    await within(dialog).findByLabelText('LAMA-40 parça 1 adet');
    return dialog;
  };
  const type = (dialog: HTMLElement, field: string, value: string) =>
    fireEvent.change(within(dialog).getByLabelText(`LAMA-40 parça 1 ${field}`), {
      target: { value },
    });
  const save = (dialog: HTMLElement) =>
    fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet ve İşle' }));
  const posted = () =>
    calls().find((c) => c.method === 'POST' && c.url.pathname === '/warehouse/goods-receipts/');

  it('asks for the metres on the irsaliye', async () => {
    const dialog = await openForm([{ ...BAR, billed_unit: 'metre' }]);
    expect(within(dialog).getByText('İrsaliyedeki metre')).toBeInTheDocument();
    save(dialog);
    expect(notify.warning).toHaveBeenCalledWith('LAMA-40: irsaliyedeki metreyi girin');
    fireEvent.change(within(dialog).getByLabelText('İrsaliye miktarı LAMA-40'), {
      target: { value: '62,3' },
    });
    save(dialog);
    await waitFor(() => expect(notify.success).toHaveBeenCalled());
    expect(posted()!.body).toMatchObject({
      lines: [{ po_line: 601, quantity: '60', irsaliye_quantity: '62.3' }],
    });
  });

  it('has no amount box; fewer bars leave the rest waiting', async () => {
    const dialog = await openForm([BAR]);
    expect(within(dialog).queryByLabelText('Bu teslimat LAMA-40')).toBeNull();
    type(dialog, 'adet', '7');
    expect(within(dialog).getByText('42 metre')).toBeInTheDocument();
    expect(within(dialog).getByText('18 metre beklemede kalır')).toBeInTheDocument();
    save(dialog);
    await waitFor(() => expect(posted()).toBeDefined());
    expect(posted()!.body).toMatchObject({
      lines: [{ po_line: 601, quantity: '42', pieces: [{ length_mm: '6000', quantity: 7 }] }],
    });
  });

  it('leaves a line out when 0 came, and still takes the others', async () => {
    const dialog = await openForm([BAR, ORDER_LINES[1]!]);
    type(dialog, 'adet', '0');
    expect(within(dialog).getByText('Bu teslimatta yok')).toBeInTheDocument();
    save(dialog);
    await waitFor(() => expect(posted()).toBeDefined());
    expect((posted()!.body as { lines: { po_line: number }[] }).lines.map((l) => l.po_line)).toEqual([302]);
  });

  it('asks for the bars of a line without a size instead of skipping it', async () => {
    const dialog = await openForm([{ ...BAR, outstanding_pieces: null }, ORDER_LINES[1]!]);
    save(dialog);
    expect(notify.warning).toHaveBeenCalledWith(
      'LAMA-40: gelen boyları girin; gelmediyse adet 0 yazın',
    );
    type(dialog, 'boy', '6');
    save(dialog);
    expect(notify.warning).toHaveBeenCalledWith(
      'LAMA-40: her parça satırında boy ve adet girilmeli',
    );
    expect(posted()).toBeUndefined();
  });

  it('refuses more bars than the order waits for', async () => {
    const dialog = await openForm([BAR]);
    type(dialog, 'adet', '11');
    const problem = 'Girilen boylar 66 metre, siparişte 60 metre kaldı; önce sipariş düzeltilmeli.';
    expect(within(dialog).getByText(problem)).toBeInTheDocument();
    save(dialog);
    expect(notify.warning).toHaveBeenCalledWith(`LAMA-40: ${problem}`);
    expect(posted()).toBeUndefined();
  });

  it('works out the amount: whole bars, short bushes, rounding, cards in adet', async () => {
    const { amountFromBars, barsAmount, emptyPiece } = await import('./ReceiptPiecesEditor');
    const bars = (length: string | number, quantity: number) => [
      { ...emptyPiece(), length, quantity },
    ];
    const metre = (receivable: string) => ({ item_unit: 'metre', receivable });
    // One 6 m bar for the 1.2 m still to come: the line is complete, the bar whole.
    expect(barsAmount(metre('1.200'), bars(6, 1))).toEqual({
      came: 6,
      quantity: 1.2,
      left: 0,
      tooMany: false,
    });
    expect(barsAmount(metre('1.200'), bars(6, 2)).tooMany).toBe(true);
    // 7 of 8 bushes of 50 mm: one is still to come, however small.
    expect(barsAmount(metre('0.400'), bars('0,05', 7))).toMatchObject({ quantity: 0.35, left: 0.05 });
    expect(barsAmount(metre('0.400'), bars('0,05', 9)).tooMany).toBe(true);
    // Ordered with 2 decimals (0,33 for 0,333 m): nothing left over.
    expect(barsAmount(metre('0.330'), bars('0,333', 1))).toMatchObject({ quantity: 0.33, left: 0 });
    expect(barsAmount({ item_unit: 'adet', receivable: '4.000' }, bars(3, 3))).toMatchObject({
      quantity: 3,
      left: 1,
    });
    // An irsaliye in kg is its own fact, and so is a plate's.
    expect(amountFromBars({ piece_kind: 'boy', item_unit: 'kg' })).toBe(false);
    expect(amountFromBars({ piece_kind: 'plate', item_unit: 'kg' })).toBe(false);
  });
});
