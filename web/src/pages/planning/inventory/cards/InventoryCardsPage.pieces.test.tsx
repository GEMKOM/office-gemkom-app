import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { formatDateTime } from '@/lib/format';
import { renderWithProviders } from '@/test/render';
import { exportToExcel } from '@/ui/DataTable/exportExcel';
import { InventoryCardsPage } from './InventoryCardsPage';

// Plate / bar cards on Tüm Stok Kartları: their stock is pieces, which the
// ledger columns (always 0 for them) never showed.

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  isSuperuser: () => true,
  isAdmin: () => true,
  hasPerm: () => false,
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
vi.mock('@/ui/DataTable/exportExcel', () => ({ exportToExcel: vi.fn(() => Promise.resolve()) }));

const fetchMock = vi.mocked(authedFetch);

const place = (pieces: number, length_m: string | null, kg: string, kg_unknown = false) => ({
  lots: pieces,
  pieces,
  length_m,
  kg,
  kg_unknown,
});

const BAR = {
  id: 10,
  code: '0900 0100 0000 000 000',
  name: 'DENEME PROFİL 100',
  unit: 'metre',
  unit_label: 'Metre',
  item_type: 'stock',
  item_type_label: 'Stok',
  material_class: 'boy',
  stock_quantity: '0.00',
  job_area_quantity: '0.000',
  finished_quantity: '0.000',
  piece_stock: {
    kind: 'boy',
    places: {
      HAMMADDE: place(1, '2.500', '25.000'),
      IS_EMRI: place(12, '66.000', '660.000'),
    },
  },
};
const PLATE = {
  id: 11,
  code: '0100 0000 0010 000 000',
  name: '10 mm SAC',
  unit: 'kg',
  unit_label: 'KG',
  material_class: 'plate',
  stock_quantity: '0.00',
  job_area_quantity: '0.000',
  finished_quantity: '0.000',
  piece_stock: { kind: 'plate', places: { HAMMADDE: place(2, null, '706.500') } },
};
// A plate card without its thickness: sheets in stock, no weight to show.
const UNWEIGHED = {
  ...PLATE,
  id: 12,
  code: '0100 0000 0012 000 000',
  name: '12 mm SAC',
  piece_stock: { kind: 'plate', places: { HAMMADDE: place(3, null, '0.000', true) } },
};
const BOLT = {
  id: 13,
  code: '0018 0012 0040 000 001',
  name: 'CİVATA M12x40',
  unit: 'adet',
  unit_label: 'Adet',
  material_class: 'normal',
  stock_quantity: '12.00',
  job_area_quantity: '3.000',
  finished_quantity: '0.000',
  piece_stock: null,
};

let items: unknown[] = [];

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}
const paths = () => fetchMock.mock.calls.map(([url]) => new URL(String(url)));

beforeEach(() => {
  items = [BAR, PLATE, UNWEIGHED, BOLT];
  fetchMock.mockReset();
  vi.mocked(exportToExcel).mockClear();
  fetchMock.mockImplementation((url) => {
    const { pathname } = new URL(String(url));
    if (pathname === '/procurement/items/') {
      return json({ count: items.length, next: null, previous: null, results: items });
    }
    if (pathname === '/warehouse/pieces/card-stock/') {
      return json({
        kind: 'boy',
        missing: '',
        places: [
          {
            warehouse_code: 'HAMMADDE',
            job_no: '',
            supplier: null,
            supplier_name: null,
            ...place(1, '2.500', '25.000'),
          },
          {
            warehouse_code: 'IS_EMRI',
            job_no: 'T-01',
            supplier: null,
            supplier_name: null,
            ...place(11, '60.000', '600.000'),
          },
          {
            warehouse_code: 'IS_EMRI',
            job_no: 'T-02',
            supplier: null,
            supplier_name: null,
            ...place(1, '6.000', '60.000'),
          },
        ],
      });
    }
    if (pathname === '/warehouse/pieces/card-movements/') {
      return json({
        count: 2,
        next: null,
        previous: null,
        results: [
          // A whole lot that moved: its count did not change (quantity 0),
          // the line says how many bars went.
          {
            id: 901,
            piece: 390,
            movement_type: 'transfer',
            movement_type_label: 'Transfer',
            quantity: 0,
            moved_quantity: 11,
            unit_kg: '60.000',
            from_warehouse_code: 'HAMMADDE',
            from_job_no: '',
            from_supplier: null,
            from_supplier_name: null,
            to_warehouse_code: 'IS_EMRI',
            to_job_no: 'T-03',
            to_supplier: null,
            to_supplier_name: null,
            related_piece: null,
            note: '',
            created_by_username: 'depo',
            created_by_name: 'Deneme Kullanıcı',
            created_at: '2026-12-11T08:00:00Z',
            piece_code: null,
            width_mm: null,
            length_mm: '6000.0',
            shape: 'rectangle',
            area_m2: null,
          },
          {
            id: 900,
            piece: 391,
            movement_type: 'receipt',
            movement_type_label: 'Mal kabul',
            quantity: 1,
            moved_quantity: null,
            unit_kg: '60.000',
            from_warehouse_code: null,
            from_job_no: '',
            from_supplier: null,
            from_supplier_name: null,
            to_warehouse_code: 'IS_EMRI',
            to_job_no: 'T-02',
            to_supplier: null,
            to_supplier_name: null,
            related_piece: null,
            note: 'deneme notu',
            created_by_username: 'depo',
            created_by_name: 'Deneme Kullanıcı',
            created_at: '2026-12-10T08:00:00Z',
            piece_code: null,
            width_mm: null,
            length_mm: '6000.0',
            shape: 'rectangle',
            area_m2: null,
          },
        ],
      });
    }
    if (pathname === '/warehouse/pieces/') {
      return json({
        count: 2,
        next: null,
        previous: null,
        results: [
          {
            id: 695,
            code: null,
            item: 10,
            kind: 'boy',
            width_mm: null,
            length_mm: '6000.0',
            quantity: 11,
            unit_kg: '60.000',
            total_kg: '660.000',
            heat_number: 'H-1',
            warehouse_code: 'IS_EMRI',
            job_no: 'T-01',
            supplier: null,
            supplier_name: null,
            location_code: 'B3',
          },
          {
            id: 697,
            code: null,
            item: 10,
            kind: 'boy',
            width_mm: null,
            length_mm: '2500.0',
            quantity: 1,
            unit_kg: '25.000',
            total_kg: '25.000',
            heat_number: '',
            warehouse_code: 'HAMMADDE',
            job_no: '',
            supplier: null,
            supplier_name: null,
            location_code: null,
          },
        ],
      });
    }
    return json({ count: 0, results: [] });
  });
});

function renderPage() {
  return renderWithProviders(
    <ModalsProvider>
      <InventoryCardsPage />
    </ModalsProvider>,
    { route: '/warehouse/stock' },
  );
}

const rowOf = async (code: string) => (await screen.findByText(code)).closest('tr')!;
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((cell) => cell.textContent?.trim());

it('a bar card shows its total length per warehouse, not the 0 of the ledger', async () => {
  renderPage();
  const row = await rowOf(BAR.code);
  expect(cells(row)).toEqual(expect.arrayContaining(['2,5 m', '66 m', '0 m']));
  expect(within(row).queryByText('0,00')).not.toBeInTheDocument();
  // The count and the weight are a hover away.
  expect(within(row).getByText('66 m')).toHaveAttribute('title', '12 boy · 66 m · 660 kg');
});

it('a plate card shows its total kg; without a thickness, how many sheets and a warning', async () => {
  renderPage();
  const plate = await rowOf(PLATE.code);
  expect(cells(plate)).toEqual(expect.arrayContaining(['706,5 kg', '0 kg']));
  // Hammadde, and Toplam beside İş Emri.
  const weights = within(plate).getAllByText('706,5 kg');
  expect(weights).toHaveLength(2);
  expect(weights[0]).toHaveAttribute('title', '2 sac · 706,5 kg');

  const unweighed = await rowOf(UNWEIGHED.code);
  const [amount, totalAmount] = within(unweighed).getAllByText('3 sac');
  expect(amount).toHaveAttribute(
    'title',
    '3 sac · ağırlık hesaplanamıyor (kartta sac kalınlığı yok)',
  );
  expect(totalAmount).toBeInTheDocument();
  expect(within(unweighed).getAllByLabelText('Ağırlığı eksik')).toHaveLength(2);
  expect(within(unweighed).getAllByText('0 kg').length).toBe(2); // İş Emri, Mamul: nothing there
});

const cellOf = (row: HTMLElement, column: string) =>
  row.querySelector<HTMLElement>(`td[data-col="${column}"]`)?.textContent?.trim();

it('Toplam adds Hammadde and İş Emri, in the measure of the card', async () => {
  renderPage();
  // A bar card in metres, with the count and the weight a hover away.
  const bar = await rowOf(BAR.code);
  expect(cellOf(bar, 'total_quantity')).toBe('68,5 m');
  expect(within(bar).getByText('68,5 m')).toHaveAttribute('title', '13 boy · 68,5 m · 685 kg');
  // A plate card in kg; a card kept in the ledger in its own unit.
  expect(cellOf(await rowOf(PLATE.code), 'total_quantity')).toBe('706,5 kg');
  expect(cellOf(await rowOf(BOLT.code), 'total_quantity')).toBe('15,00');
  // The column stands between İş Emri and Mamul.
  const headers = screen.getAllByRole('columnheader').map((th) => th.textContent?.trim());
  expect(headers.slice(headers.indexOf('İş Emri'), headers.indexOf('Mamul') + 1)).toEqual([
    'İş Emri',
    'Toplam',
    'Mamul',
  ]);
});

it('one font down the row: no monospace code, no badges for Birim and Tip', async () => {
  renderPage();
  const row = await rowOf(BAR.code);
  const code = within(row).getByText(BAR.code);
  expect(code.className).toBe('');
  expect(cellOf(row, 'unit_label')).toBe('Metre');
  expect(row.querySelector('td[data-col="unit_label"] *')).toBeNull();
  expect(row.querySelector('td[data-col="item_type_label"] *')).toBeNull();
});

it('"Stokta olanlar" asks the backend for the cards that hold something, from page 1', async () => {
  renderPage();
  await rowOf(BAR.code);
  const asked = () => paths().filter((url) => url.pathname === '/procurement/items/');
  expect(asked().at(-1)!.searchParams.has('in_stock')).toBe(false);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Stokta olanlar' }));
  await waitFor(() => expect(asked().at(-1)!.searchParams.get('in_stock')).toBe('true'));
  expect(asked().at(-1)!.searchParams.get('page')).toBe('1');
  expect(screen.getByRole('checkbox', { name: 'Stokta olanlar' })).toBeChecked();
  // Off again: back to the whole list (already read, so not asked for twice).
  fireEvent.click(screen.getByRole('checkbox', { name: 'Stokta olanlar' }));
  await waitFor(() =>
    expect(screen.getByRole('checkbox', { name: 'Stokta olanlar' })).not.toBeChecked(),
  );
});

it('Dışa Aktar writes every card that matches the filters, with the columns on screen', async () => {
  // 2,500 cards match; the screen holds one page of them.
  const total = 2500;
  fetchMock.mockImplementation((url) => {
    const { pathname, searchParams } = new URL(String(url));
    if (pathname !== '/procurement/items/') return json({ count: 0, results: [] });
    const size = Number(searchParams.get('page_size'));
    const page = Number(searchParams.get('page'));
    const from = (page - 1) * size;
    const results = Array.from({ length: Math.max(0, Math.min(size, total - from)) }, (_, i) => ({
      ...BOLT,
      id: 1000 + from + i,
      code: `0900 ${String(from + i).padStart(4, '0')}`,
    }));
    return json({ count: total, next: null, previous: null, results });
  });
  renderWithProviders(
    <ModalsProvider>
      <InventoryCardsPage />
    </ModalsProvider>,
    { route: '/warehouse/stock?in_stock=true&name=civata&ordering=-name' },
  );
  await rowOf('0900 0000');
  fireEvent.click(screen.getByRole('button', { name: 'Dışa Aktar' }));
  await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(1));

  const [rows, columns, options] = vi.mocked(exportToExcel).mock.calls[0]!;
  expect(rows).toHaveLength(total);
  expect(new Set((rows as { id: number }[]).map((row) => row.id)).size).toBe(total);
  // Three requests of 1000, each with the filters and the order of the list.
  const asked = paths().filter((url) => url.searchParams.get('page_size') === '1000');
  expect(asked.map((url) => url.searchParams.get('page'))).toEqual(['1', '2', '3']);
  for (const url of asked) {
    expect(url.searchParams.get('in_stock')).toBe('true');
    expect(url.searchParams.get('name')).toBe('civata');
    expect(url.searchParams.get('is_active')).toBe('true');
    expect(url.searchParams.get('ordering')).toBe('-name');
  }
  // The columns on screen, plus what the quantities are counted in.
  const keys = columns.map((column) => column.key);
  expect(keys).toEqual(expect.arrayContaining(['code', 'name', 'total_quantity', 'stock_measure']));
  expect(keys).not.toContain('fason_quantity');
  expect(options.fileName).toMatch(/^stok-kartlari-\d{4}-\d{2}-\d{2}$/);
});

it('a card that is not kept as pieces keeps its ledger balances', async () => {
  renderPage();
  const row = await rowOf(BOLT.code);
  expect(cells(row)).toEqual(expect.arrayContaining(['12,00', '3,00', '0,00']));
});

it('a piece card from a backend that does not send the totals yet shows as before', async () => {
  items = [{ ...BAR, piece_stock: undefined }];
  renderPage();
  const row = await rowOf(BAR.code);
  expect(within(row).getAllByText('0,00').length).toBe(4); // Hammadde, İş Emri, Toplam, Mamul
  expect(within(row).queryByRole('button', { name: 'Boylar ve Adetler' })).not.toBeInTheDocument();
});

it('Fasonda is a column only while a card on the page has pieces at a supplier', async () => {
  renderPage();
  await rowOf(BAR.code);
  expect(screen.queryByRole('columnheader', { name: /Fasonda/ })).not.toBeInTheDocument();
});

it('shows Fasonda when a card has pieces at a supplier', async () => {
  items = [
    { ...BAR, piece_stock: { kind: 'boy', places: { FASON: place(2, '12.000', '154.800') } } },
    BOLT,
  ];
  renderPage();
  const row = await rowOf(BAR.code);
  expect(screen.getByRole('columnheader', { name: /Fasonda/ })).toBeInTheDocument();
  expect(cells(row)).toEqual(expect.arrayContaining(['12 m']));
  // A card that holds no pieces has nothing to say there.
  expect(cells(await rowOf(BOLT.code))).toContain('-');
});

it('only plate and bar cards get the sizes button, named for what it lists', async () => {
  renderPage();
  expect(
    within(await rowOf(BAR.code)).getByRole('button', { name: 'Boylar ve Adetler' }),
  ).toBeInTheDocument();
  expect(
    within(await rowOf(PLATE.code)).getByRole('button', { name: 'Sac Ölçüleri' }),
  ).toBeInTheDocument();
  const bolt = await rowOf(BOLT.code);
  expect(within(bolt).queryByRole('button', { name: 'Boylar ve Adetler' })).toBeNull();
  expect(within(bolt).queryByRole('button', { name: 'Sac Ölçüleri' })).toBeNull();

  // It is one of the two icons on the row, beside Stok Hareketleri, not inside the menu:
  // on these rows Düzenle is the one that moves into the menu.
  const icons = (row: HTMLElement) =>
    within(row)
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));
  expect(icons(await rowOf(BAR.code))).toEqual([
    'Boylar ve Adetler',
    'Stok Hareketleri',
    'Diğer işlemler',
  ]);
  expect(icons(bolt)).toEqual(['Düzenle', 'Stok Hareketleri', 'Diğer işlemler']);
  fireEvent.click(within(await rowOf(BAR.code)).getByRole('button', { name: 'Diğer işlemler' }));
  expect(await screen.findByRole('menuitem', { name: 'Düzenle' })).toBeInTheDocument();
});

it('the sizes button lists the bar lots: length, count, total, weight and where', async () => {
  renderPage();
  fireEvent.click(within(await rowOf(BAR.code)).getByRole('button', { name: 'Boylar ve Adetler' }));
  const dialog = await screen.findByRole('dialog', {
    name: /^Boylar ve Adetler - DENEME PROFİL 100/,
  });

  // The card's totals, with the counts.
  await within(dialog).findByText(/Hammadde: 2,5 m \(1 boy\)/);
  expect(dialog).toHaveTextContent('Hammadde: 2,5 m (1 boy) · İş Emri: 66 m (12 boy)');
  const lot = (await within(dialog).findByText('İş Emri · T-01')).closest('tr')!;
  expect(cells(lot)).toEqual(['6 m', '11', '66 m', '660 kg', 'İş Emri · T-01', 'B3', 'H-1']);
  const free = within(dialog).getByText('Hammadde').closest('tr')!;
  expect(cells(free)).toEqual(['2,5 m', '1', '2,5 m', '25 kg', 'Hammadde', '-', '-']);

  const asked = paths().find((url) => url.pathname === '/warehouse/pieces/')!;
  expect(asked.searchParams.get('item')).toBe('10');
  // Changing them is Boy Stoğu's job: a way there, for whoever may open it.
  expect(within(dialog).getByRole('button', { name: "Boy Stoğu'nda Aç" })).toBeInTheDocument();
});

it('the sizes window totals the whole card when the list is narrowed to one job', async () => {
  // İş No = T-02 on the page: the row shows that job's share only.
  items = [
    {
      ...BAR,
      piece_stock: {
        kind: 'boy',
        places: { HAMMADDE: place(1, '2.500', '25.000'), IS_EMRI: place(1, '6.000', '60.000') },
      },
    },
  ];
  renderPage();
  const row = await rowOf(BAR.code);
  expect(cells(row)).toEqual(expect.arrayContaining(['6 m']));
  fireEvent.click(within(row).getByRole('button', { name: 'Boylar ve Adetler' }));
  const dialog = await screen.findByRole('dialog', { name: /^Boylar ve Adetler/ });
  // The window lists every lot of the card, so its totals are the card's too.
  await within(dialog).findByText(/İş Emri: 66 m \(12 boy\)/);
  expect(dialog).toHaveTextContent('Hammadde: 2,5 m (1 boy) · İş Emri: 66 m (12 boy)');
});

it('Stok Hareketleri of a bar card reads its pieces, not the empty ledger', async () => {
  renderPage();
  fireEvent.click(within(await rowOf(BAR.code)).getByRole('button', { name: 'Stok Hareketleri' }));
  const dialog = await screen.findByRole('dialog', {
    name: 'Stok Hareketleri - DENEME PROFİL 100',
  });

  const job = (await within(dialog).findByText('İş Emri · T-01')).closest('tr')!;
  expect(cells(job)).toEqual(['İş Emri · T-01', '11 boy', '60 m', '600 kg']);
  const movement = (await within(dialog).findByText('Mal kabul')).closest('tr')!;
  expect(cells(movement)).toEqual([
    formatDateTime('2026-12-10T08:00:00Z'),
    'Mal kabul',
    '6 m',
    '+1',
    '-',
    'İş Emri · T-02',
    'Deneme Kullanıcı',
    'deneme notu',
  ]);

  // A move says how many pieces went, never the "0" its lot is booked with.
  const move = within(dialog).getByText('Transfer').closest('tr')!;
  expect(cells(move)).toEqual([
    formatDateTime('2026-12-11T08:00:00Z'),
    'Transfer',
    '6 m',
    '11',
    'Hammadde',
    'İş Emri · T-03',
    'Deneme Kullanıcı',
    '-',
  ]);

  const asked = paths().map((url) => url.pathname);
  expect(asked).toContain('/warehouse/pieces/card-stock/');
  expect(asked).toContain('/warehouse/pieces/card-movements/');
  expect(asked).not.toContain('/warehouse/stock-balances/');
  expect(asked).not.toContain('/warehouse/stock-movements/');
});

it('Stok Hareketleri of an ordinary card still reads the ledger', async () => {
  renderPage();
  fireEvent.click(within(await rowOf(BOLT.code)).getByRole('button', { name: 'Stok Hareketleri' }));
  await screen.findByRole('dialog', { name: 'Stok Hareketleri - CİVATA M12x40' });
  const asked = paths().map((url) => url.pathname);
  expect(asked).toContain('/warehouse/stock-balances/');
  expect(asked).not.toContain('/warehouse/pieces/card-stock/');
});
