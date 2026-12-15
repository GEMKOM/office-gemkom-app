import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { authedFetch } from '@/auth/authService';
import type { PlanningRequest, PlanningRequestItem } from '@/api/planning/planningRequests';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { PlanningRequestDetailModal } from './PlanningRequestDetailModal';

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  hasPerm: vi.fn(() => false),
  isAdmin: vi.fn(() => false),
  isSuperuser: vi.fn(() => false),
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

const BOLT: PlanningRequestItem = {
  id: 11,
  item_code: '153.02.0118',
  item_name: 'CIVATA M16X60',
  item_unit: 'adet',
  job_no: '286-01',
  quantity: '20',
  quantity_from_inventory: '0',
  quantity_to_purchase: '20',
  stock_switch: { allowed: true, reason: '', max_quantity: '20.000', hammadde_quantity: '50.00' },
  stock_fills: [],
};

const ON_PR: PlanningRequestItem = {
  ...BOLT,
  id: 12,
  item_code: '150.01.0042',
  item_name: 'RULMAN',
  purchase_request_info: [{ request_number: 'SAT-2026-0412', status: 'submitted' }],
  stock_switch: {
    allowed: false,
    reason: 'Satın alma talebine bağlı (SAT-2026-0412).',
    max_quantity: '20.000',
    hammadde_quantity: '50.00',
  },
};

const request = (items: PlanningRequestItem[], status = 'ready'): PlanningRequest => ({
  id: 41,
  request_number: 'GR-2026-0871',
  title: 'Bakım',
  status,
  items,
});

function render(items: PlanningRequestItem[], status = 'ready') {
  return renderWithProviders(
    <PlanningRequestDetailModal
      request={request(items, status)}
      loading={false}
      onClose={() => {}}
    />,
  );
}

const button = (code: string) => screen.getByRole('button', { name: `Stoktan Karşıla ${code}` });

beforeEach(() => {
  fetchMock.mockReset();
  vi.spyOn(notify, 'success');
});

it('shows the button per line while the request is with procurement; off with the reason', async () => {
  render([BOLT, ON_PR]);
  await screen.findAllByTestId('item-name');
  expect(button('153.02.0118')).toBeEnabled();
  expect(button('150.01.0042')).toBeDisabled();
  fireEvent.mouseEnter(button('150.01.0042').parentElement!);
  expect(await screen.findByRole('tooltip')).toHaveTextContent(
    'Stoktan karşılanamaz: Satın alma talebine bağlı (SAT-2026-0412).',
  );
});

it('has no button once the request left procurement', async () => {
  render([BOLT], 'completed');
  await screen.findByTestId('item-name');
  expect(screen.queryByRole('button', { name: /Stoktan Karşıla/ })).not.toBeInTheDocument();
});

it('gives the line from stock: quantity, note, then the request reloads', async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify({ detail: 'ok' }), { status: 200 })),
  );
  render([BOLT]);
  await screen.findByTestId('item-name');
  fireEvent.click(button('153.02.0118'));

  const dialog = await screen.findByRole('dialog', { name: /Stoktan Karşıla/ });
  expect(within(dialog).getByTestId('switch-remaining')).toHaveTextContent('20 adet');
  expect(within(dialog).getByTestId('switch-hammadde')).toHaveTextContent('50 adet');
  const qty = within(dialog).getByRole('textbox', { name: /Miktar/ });
  expect(qty).toHaveValue('20');
  fireEvent.change(qty, { target: { value: '8' } });
  expect(within(dialog).getByText('Kalan 12 adet satın almada kalır.')).toBeInTheDocument();
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Not' }), {
    target: { value: 'Rafta bulundu' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Stoktan Karşıla' }));

  await waitFor(() =>
    expect(notify.success).toHaveBeenCalledWith(
      '153.02.0118 stoktan karşılandı; satın almadan çıkarıldı',
    ),
  );
  // The modal also loads the request's questions to planning; find the fill call.
  const [url, init] = fetchMock.mock.calls.find(([u]) => String(u).includes('/fill_from_stock/'))!;
  expect(new URL(String(url)).pathname).toBe('/planning/items/11/fill_from_stock/');
  expect(init?.method).toBe('POST');
  expect(JSON.parse(String(init?.body))).toEqual({ quantity: '8', note: 'Rafta bulundu' });
});

it('caps the quantity at what Hammadde holds and says the rest stays to buy', async () => {
  const short = {
    ...BOLT,
    stock_switch: { ...BOLT.stock_switch!, hammadde_quantity: '6.00' },
  };
  render([short]);
  await screen.findByTestId('item-name');
  fireEvent.click(button('153.02.0118'));
  const dialog = await screen.findByRole('dialog', { name: /Stoktan Karşıla/ });
  expect(within(dialog).getByText(/Hammadde’de 6 adet var/)).toBeInTheDocument();
  const qty = within(dialog).getByRole('textbox', { name: /Miktar/ });
  expect(qty).toHaveValue('6');
});

it('shows the backend refusal in the form', async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(
      new Response(JSON.stringify({ detail: "Hammadde'de yeterli stok yok (mevcut: 3)." }), {
        status: 400,
      }),
    ),
  );
  render([BOLT]);
  await screen.findByTestId('item-name');
  fireEvent.click(button('153.02.0118'));
  const dialog = await screen.findByRole('dialog', { name: /Stoktan Karşıla/ });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Stoktan Karşıla' }));
  expect(await within(dialog).findByText(/yeterli stok yok \(mevcut: 3\)/)).toBeInTheDocument();
  expect(notify.success).not.toHaveBeenCalled();
});

it('marks a line given from stock with who, when and the note', async () => {
  const filled = {
    ...BOLT,
    quantity_from_inventory: '8',
    quantity_to_purchase: '12',
    stock_fills: [
      {
        quantity: '8.000',
        by: 'Pelin Plan',
        at: '2026-12-09T07:12:00Z',
        note: 'Satın almadan stoğa çevrildi: Rafta bulundu',
      },
    ],
  };
  render([filled]);
  const mark = await screen.findByTestId('stock-fills');
  fireEvent.mouseEnter(mark);
  const tip = await screen.findByRole('tooltip');
  expect(tip).toHaveTextContent('8 adet · Pelin Plan · 09.12.2026');
  expect(tip).toHaveTextContent('Satın almadan stoğa çevrildi: Rafta bulundu');
});

describe('bar (boy) lines', () => {
  const lot = (id: number, length_mm: string, available: number) => ({
    id,
    item: 77,
    item_code: '0010 0610 0030',
    length_mm,
    quantity: available,
    available_quantity: available,
    unit_kg: null,
  });
  const LOTS = [lot(1, '6000.0', 2), lot(2, '870.0', 1), lot(3, '280.0', 1)];
  const PIPE: PlanningRequestItem = {
    id: 21,
    item: 77,
    item_code: '0010 0610 0030',
    item_name: '610*30 BORU',
    item_unit: 'metre',
    item_material_class: 'boy',
    job_no: '035-172',
    quantity: '0.870',
    quantity_from_inventory: '0',
    quantity_to_purchase: '0.870',
    size_mode: 'custom',
    piece_length_mm: '870.0',
    piece_count: 1,
    stock_switch: {
      allowed: true,
      reason: '',
      kind: 'boy',
      max_quantity: '0.870',
      hammadde_quantity: '13.150',
    },
    stock_fills: [],
  };

  function routes(fill: () => Response = () => new Response(JSON.stringify({ detail: 'ok' }))) {
    fetchMock.mockImplementation((url) => {
      const path = new URL(String(url)).pathname;
      if (path === '/warehouse/pieces/') {
        return Promise.resolve(new Response(JSON.stringify({ count: 3, results: LOTS })));
      }
      return Promise.resolve(fill());
    });
  }
  const fillCall = () =>
    fetchMock.mock.calls.find(([url]) => String(url).includes('/fill_from_stock/'));

  async function openForm(item: PlanningRequestItem) {
    render([item]);
    await screen.findByTestId('item-name');
    fireEvent.click(button(item.item_code!));
    const dialog = await screen.findByRole('dialog', { name: /Stoktan Karşıla/ });
    await within(dialog).findByTestId('bar-picks');
    return dialog;
  }

  it('lists free Hammadde bars, greys out the too short, and pre-picks the shortest that covers', async () => {
    routes();
    const dialog = await openForm(PIPE);
    const params = fetchMock.mock.calls
      .map(([u]) => new URL(String(u)).searchParams)
      .find((p) => p.get('warehouse'))!;
    expect(params.get('item')).toBe('77');
    expect(params.get('warehouse')).toBe('HAMMADDE');
    expect(within(dialog).getByText(/parça boyu 0,87 m/)).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Seçilen 0,28 m' })).toBeDisabled();
    expect(within(dialog).getByRole('textbox', { name: 'Seçilen 0,87 m' })).toHaveValue('1');
    expect(within(dialog).getByRole('textbox', { name: 'Seçilen 6 m' })).toHaveValue('');
    expect(within(dialog).getByTestId('bar-total')).toHaveTextContent('= 0,87 metre');
    expect(within(dialog).queryByRole('textbox', { name: /Miktar/ })).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Stoktan Karşıla' }));
    await waitFor(() => expect(fillCall()).toBeTruthy());
    expect(JSON.parse(String(fillCall()![1]?.body))).toEqual({
      pieces: [{ piece: 2, quantity: 1 }],
    });
  });

  it('refuses a bar more than needed and says the extra of a whole bar goes to the job', async () => {
    routes();
    const metres = {
      ...PIPE,
      size_mode: null,
      piece_length_mm: null,
      quantity: '5',
      quantity_to_purchase: '5',
      stock_switch: { ...PIPE.stock_switch!, max_quantity: '5.000' },
    };
    const dialog = await openForm(metres);
    const six = within(dialog).getByRole('textbox', { name: 'Seçilen 6 m' });
    expect(six).toHaveValue('1');
    expect(within(dialog).getByTestId('bar-total')).toHaveTextContent(
      '= 6 metre (kalemin tamamı; fazla 1 metre iş emrine gider)',
    );
    fireEvent.change(six, { target: { value: '2' } });
    expect(within(dialog).getByTestId('bar-total')).toHaveTextContent('gerekenden fazla');
    expect(within(dialog).getByRole('button', { name: 'Stoktan Karşıla' })).toBeDisabled();
  });

  it('shows what stays to buy when the bars cover only part', async () => {
    routes();
    const long = {
      ...PIPE,
      size_mode: null,
      piece_length_mm: null,
      quantity: '20',
      quantity_to_purchase: '20',
      stock_switch: { ...PIPE.stock_switch!, max_quantity: '20.000' },
    };
    const dialog = await openForm(long);
    // Nothing alone covers 20 m: no pre-pick.
    expect(within(dialog).getByRole('button', { name: 'Stoktan Karşıla' })).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Seçilen 6 m' }), {
      target: { value: '2' },
    });
    expect(within(dialog).getByTestId('bar-total')).toHaveTextContent(
      '= 12 metre · kalan 8 metre satın almada kalır',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stoktan Karşıla' }));
    await waitFor(() => expect(fillCall()).toBeTruthy());
    expect(JSON.parse(String(fillCall()![1]?.body)).pieces).toEqual([{ piece: 1, quantity: 2 }]);
  });
});
