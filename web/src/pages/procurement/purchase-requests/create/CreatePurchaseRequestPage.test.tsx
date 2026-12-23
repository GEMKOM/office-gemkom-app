import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { utils, type WorkBook } from 'xlsx';
import { renderWithProviders } from '@/test/render';
import { downloadFilesAsZip, notify } from '@/ui';
import { callsTo, json, page } from '../testUtils';
import { CreatePurchaseRequestPage } from './CreatePurchaseRequestPage';
import { emptyState, STORAGE_KEY, toStorage, type PrState } from './model';

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  hasPerm: vi.fn(() => false),
  isSuperuser: vi.fn(() => false),
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
vi.mock('@/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/ui')>()),
  downloadFilesAsZip: vi.fn(async (files: readonly unknown[]) => ({ status: 'done', count: files.length })),
}));

const writeFile = vi.fn<(book: WorkBook, name: string) => void>();
vi.mock('xlsx', async (importOriginal) => ({
  ...(await importOriginal<typeof import('xlsx')>()),
  writeFile: (book: WorkBook, name: string) => writeFile(book, name),
}));

const offer = (unitPrice: number, qty: number) => ({ unitPrice, totalPrice: unitPrice * qty, deliveryDays: 5, notes: '' });

function readyState(): PrState {
  const supplier = (id: string, name: string) => ({
    id,
    name,
    contact_person: '',
    phone: '',
    email: '',
    default_currency: 'TRY',
    default_payment_terms: '3',
    default_tax_rate: 20,
  });
  return {
    ...emptyState(),
    title: 'Konveyör malzemeleri',
    needed_date: '2026-11-20',
    items: [
      {
        id: 'i1',
        code: 'A1',
        name: 'Flanş',
        job_no: '254-01',
        quantity: 4,
        unit: 'adet',
        specs: '',
        specifications: '',
        item_description: '',
        source_planning_request_item_id: 11,
      },
    ],
    planning_request_item_ids: [11],
    suppliers: [supplier('s1', 'Acme'), supplier('s2', 'Beta')],
    offers: { s1: { i1: offer(10, 4) }, s2: { i1: offer(12, 4) } },
    recommendations: { i1: 's1' },
  };
}

const LINES = [
  {
    id: 21,
    planning_request: 5,
    planning_request_number: 'PLR-2026-0005',
    item_code: '0018 0016 0035 000 002',
    item_name: 'CİVATA M16x35',
    item_unit: 'adet',
    job_no: '254-01',
    quantity: '40',
    quantity_to_purchase: '40',
    quantity_remaining_for_purchase: '40',
    needed_date: '2026-12-20',
    request_priority: 'urgent',
    department: 'manufacturing',
    files_count: 0,
    procurement_assignee: null,
    procurement_assignee_name: null,
  },
  {
    id: 22,
    planning_request: 5,
    planning_request_number: 'PLR-2026-0005',
    item_code: '0003 0016 0000 000 001',
    item_name: 'SOMUN M16',
    item_unit: 'adet',
    job_no: '254-01',
    quantity: '40',
    quantity_to_purchase: '40',
    quantity_remaining_for_purchase: '25',
    is_partially_converted: true,
    needed_date: '2026-12-20',
    files_count: 0,
    procurement_assignee: 7,
    procurement_assignee_name: 'Elvan Güneş',
    procurement_assigned_by_name: 'Abdullah Anlaş',
    procurement_assigned_at: '2026-12-08T09:00:00Z',
  },
  {
    // A sized plate line: 3 sheets of 1500×6000, 211.95 kg each.
    id: 23,
    planning_request: 6,
    planning_request_number: 'PLR-2026-0006',
    item_code: '0100 0010',
    item_name: 'SAC 10 mm',
    item_unit: 'kg',
    job_no: '254-02',
    quantity: '635.85',
    quantity_to_purchase: '635.85',
    quantity_remaining_for_purchase: '635.85',
    piece_width_mm: '1500',
    piece_length_mm: '6000',
    piece_count: 3,
    piece_quantity: '211.95',
    files_count: 0,
  },
];

const SUGGESTIONS = {
  items: [{ id: 1, code: '0018 0016 0035 000 002', name: 'CİVATA M16x35', family_code: '0018', family_name: 'CİVATA', similar_prefix: '0018 0016' }],
  total: 1,
  suppliers: [
    {
      supplier: {
        id: 41,
        name: 'Cıvatacı A.Ş.',
        contact_person: 'Ali',
        phone: '',
        email: '',
        default_currency: 'EUR',
        default_payment_terms: 3,
        default_tax_rate: '20.00',
        status: 'approved',
        status_label: 'Onaylı',
        rating_score: null,
        rating_count: 0,
        is_active: true,
      },
      tier: 'code',
      tier_label: 'Aynı kod',
      matched_items: 1,
      times_used: 4,
      times_recommended: 2,
      times_ordered: 2,
      last: {
        item_code: '0018 0016 0035 000 002',
        item_name: 'CİVATA M16x35',
        unit_price: '2.40',
        currency: 'EUR',
        delivery_days: 5,
        date: '2026-11-12',
        pr_id: 3,
        pr_number: 'PR-2026-1300',
        pr_status: 'approved',
        pr_status_label: 'Onaylandı',
        recommended: true,
        ordered: true,
      },
      matches: [],
    },
  ],
};

let submitFails = false;

beforeEach(() => {
  submitFails = false;
  localStorage.clear();
  vi.mocked(authedFetch).mockReset();
  vi.mocked(authedFetch).mockImplementation((url, init) => {
    const u = new URL(String(url));
    const method = init?.method ?? 'GET';
    if (u.pathname === '/currency-rates/') return json({ rates: { TRY: 1, EUR: 0.025 } });
    if (u.pathname === '/planning/items/available_count/') return json({ count: 3 });
    if (u.pathname === '/planning/items/') return json(page(LINES));
    if (u.pathname === '/planning/items/procurement_assignees/') {
      return json([
        { id: 7, username: 'elvan', full_name: 'Elvan Güneş' },
        { id: 8, username: 'coskun', full_name: 'Coşkun Aksu' },
      ]);
    }
    if (u.pathname === '/planning/items/assign_procurement/') return json({ updated: 1, assignee: 8, assignee_name: 'Coşkun Aksu' });
    if (u.pathname === '/planning/items/bulk_files/') {
      return json({
        items: [
          {
            item_id: 11,
            item_name: 'Flanş',
            planning_request_number: 'PLR-2026-0005',
            files: [
              { id: 1, file_url: 'https://f.test/detay.dxf', file_name: 'detay.dxf' },
              { id: 2, file_url: 'https://f.test/genel.pdf', file_name: 'genel.pdf' },
            ],
          },
        ],
        requests: [
          {
            planning_request: 5,
            planning_request_number: 'PLR-2026-0005',
            files: [
              // Also on the line: zipped once, under the line's name.
              { id: 3, file_url: 'https://f.test/genel.pdf', file_name: 'genel.pdf' },
              { id: 4, file_url: 'https://f.test/sartname.pdf', file_name: 'sartname.pdf' },
            ],
          },
        ],
      });
    }
    if (u.pathname === '/procurement/supplier-suggestions/') return json(SUGGESTIONS);
    if (u.pathname === '/procurement/item-categories/') return json([{ id: 1, code: '0018', name: 'CİVATA' }]);
    if (u.pathname === '/users/dropdown/') return json([]);
    if (u.pathname === '/procurement/payment-terms/') return json([{ id: 3, name: '30 gün' }]);
    if (u.pathname === '/procurement/purchase-requests/' && method === 'POST') return json({ id: 77 });
    if (u.pathname === '/procurement/purchase-requests/77/submit/') {
      return submitFails ? json({ error: 'Onay akışı yok' }, 400) : json({ ok: true });
    }
    if (u.pathname === '/procurement/purchase-request-draft/autosave/') return json({ id: 1 });
    if (u.pathname === '/procurement/purchase-request-draft/' && method === 'GET') {
      return json([{ id: 9, title: 'Eski taslak', item_count: 1, supplier_count: 0, created_at: '2026-12-01T10:00:00Z' }]);
    }
    if (u.pathname === '/procurement/purchase-request-draft/9/') {
      return json({
        id: 9,
        title: 'Eski taslak',
        needed_date: '2026-12-15',
        data: { items: [{ id: 'x1', code: 'B2', name: 'Rulman', job_no: '254-03', quantity: 2, unit: 'adet', source_planning_request_item_id: 31 }] },
      });
    }
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
  vi.spyOn(notify, 'info');
});
afterEach(() => vi.restoreAllMocks());

function renderPage(route = '/procurement/purchase-requests/create/') {
  return renderWithProviders(
    <ModalsProvider>
      <CreatePurchaseRequestPage />
    </ModalsProvider>,
    { route },
  );
}

const panel = () => screen.getByRole('complementary', { name: 'Talep Oluştur' });
const rowOf = async (text: string) =>
  (await screen.findAllByText(text)).map((el) => el.closest('tr')).find((tr): tr is HTMLTableRowElement => !!tr)!;
const tick = async (text: string) => fireEvent.click(within(await rowOf(text)).getByRole('checkbox'));

describe('CreatePurchaseRequestPage', () => {
  it('lists the waiting planning lines; the talep panel opens with the first ticked line', async () => {
    renderPage();
    expect(await screen.findByText('CİVATA M16x35')).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Talep Oluştur' })).toBeNull();
    const list = callsTo('/planning/items/')[0]!;
    expect(list.url.searchParams.get('available_for_procurement')).toBe('true');
    expect(list.url.searchParams.get('ordering')).toBe('needed_date');

    await tick('CİVATA M16x35');
    const items = within(panel()).getAllByTestId('talep-item');
    expect(items).toHaveLength(1);
    expect(within(items[0]!).getByLabelText('0018 0016 0035 000 002 miktar')).toHaveValue('40');

    // Another line while the talep is open joins it, with what is left of it.
    await tick('SOMUN M16');
    expect(within(panel()).getAllByTestId('talep-item')).toHaveLength(2);
    expect(within(panel()).getByLabelText('0003 0016 0000 000 001 miktar')).toHaveValue('25');

    // Unticking takes it off again.
    await tick('SOMUN M16');
    expect(within(panel()).getAllByTestId('talep-item')).toHaveLength(1);
  }, 15_000);

  it('Teklif İste opens the RFQ form on the talep lines, without changing the talep', async () => {
    localStorage.setItem(STORAGE_KEY, toStorage(readyState()));
    renderPage();
    fireEvent.click(await within(panel()).findByRole('button', { name: 'Acme menüsü' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Teklif İste' }));
    let dialog = await screen.findByRole('dialog', { name: 'Teklif İste' });
    expect(within(dialog).getByLabelText('Firma')).toHaveValue('Acme');
    expect(within(dialog).getByLabelText('A1 teklife dahil')).toBeChecked();
    expect(within(dialog).getByLabelText('İstenen teslim')).toHaveValue('2026-11-20');
    fireEvent.change(within(dialog).getByLabelText('A1 miktar'), { target: { value: '9' } });
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Teklif İste' })).toBeNull());
    expect(within(panel()).getByLabelText('A1 miktar')).toHaveValue('4');

    // The full view asks for one too, addressed to no one until a supplier is picked.
    fireEvent.click(within(panel()).getByRole('button', { name: 'Talebi genişlet' }));
    fireEvent.click((await screen.findAllByRole('button', { name: 'Teklif İste' }))[0]!);
    dialog = await screen.findByRole('dialog', { name: 'Teklif İste' });
    expect(within(dialog).getByLabelText('Firma')).toHaveValue('');
    expect(within(dialog).getByLabelText('A1 miktar')).toHaveValue('4');
  }, 15_000);

  it('a sized plate line goes on the talep in whole sheets', async () => {
    renderPage();
    await tick('SAC 10 mm');
    const item = within(panel()).getByTestId('talep-item');
    expect(within(item).getByText(/× 3 adet/)).toBeInTheDocument();
    expect(within(item).queryByRole('textbox')).toBeNull();
  });

  it('keeps the filters in the URL and asks the backend for them', async () => {
    renderPage('/procurement/purchase-requests/create/?status=partial&assignee=me&family=0018&critical=true');
    await screen.findByText('CİVATA M16x35');
    const params = callsTo('/planning/items/').at(-1)!.url.searchParams;
    expect(params.get('available_for_procurement')).toBe('true');
    expect(params.get('conversion')).toBe('partial');
    expect(params.get('procurement_assignee')).toBe('me');
    expect(params.get('item_category')).toBe('0018');
    expect(params.get('is_critical')).toBe('true');
  });

  it('Dışa Aktar writes the page on screen, without asking for the other pages', async () => {
    renderPage();
    await screen.findByText('CİVATA M16x35');
    const asked = callsTo('/planning/items/').length;
    fireEvent.click(screen.getByRole('button', { name: /Dışa Aktar/ }));
    await waitFor(() => expect(writeFile).toHaveBeenCalledTimes(1));
    const [book, name] = writeFile.mock.calls[0]!;
    expect(name).toMatch(/^planlama_talebi_kalemleri_sayfa_1_\d{4}-\d{2}-\d{2}\.xlsx$/);
    const rows = utils.sheet_to_json<Record<string, unknown>>(book.Sheets.Kalemler!);
    expect(rows).toHaveLength(LINES.length);
    expect(rows[1]).toMatchObject({
      'Planlama Talebi': 'PLR-2026-0005',
      'Malzeme Kodu': '0003 0016 0000 000 001',
      Malzeme: 'SOMUN M16',
      Kalan: 25,
      Birim: 'adet',
      Sorumlu: 'Elvan Güneş',
      Durum: 'Kısmen talepte',
    });
    expect(callsTo('/planning/items/')).toHaveLength(asked);
  });

  it('assigns a line from its Sorumlu cell', async () => {
    renderPage();
    const row = await rowOf('SOMUN M16');
    expect(within(row).getByText('Elvan Güneş')).toBeInTheDocument();
    fireEvent.click(await within(await rowOf('CİVATA M16x35')).findByRole('button', { name: '0018 0016 0035 000 002 ata' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Coşkun Aksu' }));
    await waitFor(() => expect(callsTo('/planning/items/assign_procurement/', 'POST')).toHaveLength(1));
    expect(callsTo('/planning/items/assign_procurement/', 'POST')[0]!.body).toEqual({ item_ids: [21], assignee: 8 });
  });

  it('İşlemler → Atama Yap assigns or unassigns the talep lines, in the panel and the full view', async () => {
    localStorage.setItem(STORAGE_KEY, toStorage(readyState()));
    renderPage();
    const openAssign = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'İşlemler' }));
      // One item, not a list of people.
      expect(screen.queryByRole('menuitem', { name: 'Elvan Güneş' })).toBeNull();
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Atama Yap' }));
      return screen.findByRole('dialog', { name: 'Atama Yap' });
    };
    const pick = async (dialog: HTMLElement, option: string) => {
      fireEvent.click(within(dialog).getByLabelText('Sorumlu'));
      fireEvent.click(await screen.findByRole('option', { name: option, hidden: true }));
    };

    let dialog = await openAssign();
    expect(within(dialog).getByRole('button', { name: 'Ata' })).toBeDisabled();
    await pick(dialog, 'Coşkun Aksu');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ata' }));
    await waitFor(() => expect(callsTo('/planning/items/assign_procurement/', 'POST')).toHaveLength(1));
    expect(callsTo('/planning/items/assign_procurement/', 'POST')[0]!.body).toEqual({ item_ids: [11], assignee: 8 });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Atama Yap' })).toBeNull());

    // The full view has the same menu; the picker also takes the assignment off.
    fireEvent.click(within(panel()).getByRole('button', { name: 'Talebi genişlet' }));
    dialog = await openAssign();
    await pick(dialog, 'Atamayı kaldır');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Atamayı Kaldır' }));
    await waitFor(() => expect(callsTo('/planning/items/assign_procurement/', 'POST')).toHaveLength(2));
    expect(callsTo('/planning/items/assign_procurement/', 'POST')[1]!.body).toEqual({ item_ids: [11], assignee: null });
  }, 15_000);

  it('Dosyaları İndir zips the line files and the files on their planning requests', async () => {
    localStorage.setItem(STORAGE_KEY, toStorage(readyState()));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'İşlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Dosyaları İndir' }));
    await waitFor(() => expect(downloadFilesAsZip).toHaveBeenCalledTimes(1));
    expect(callsTo('/planning/items/bulk_files/', 'POST')[0]!.body).toEqual({ item_ids: [11] });
    const zipped = vi.mocked(downloadFilesAsZip).mock.calls[0]![0].map((f) => [f.url, f.name]);
    expect(zipped).toEqual([
      ['https://f.test/detay.dxf', 'PLR-2026-0005_Flanş_detay.dxf'],
      ['https://f.test/genel.pdf', 'PLR-2026-0005_Flanş_genel.pdf'],
      ['https://f.test/sartname.pdf', 'PLR-2026-0005_Talep_sartname.pdf'],
    ]);
  });

  it('suggests suppliers for the talep and adds one in a click', async () => {
    renderPage();
    await tick('CİVATA M16x35');
    const card = await within(panel()).findByTestId('supplier-suggestion');
    expect(within(card).getByText('Cıvatacı A.Ş.')).toBeInTheDocument();
    expect(within(card).getByText('Aynı kod')).toBeInTheDocument();
    expect(within(card).getByText('4 talep · 2 kez seçildi')).toBeInTheDocument();
    expect(within(card).getByText('Onaylandı')).toBeInTheDocument();
    const asked = callsTo('/procurement/supplier-suggestions/')[0]!.url.searchParams;
    expect(asked.getAll('code')).toEqual(['0018 0016 0035 000 002']);

    fireEvent.click(within(card).getByRole('button', { name: 'Cıvatacı A.Ş. ekle' }));
    await waitFor(() => expect(within(panel()).getByRole('button', { name: 'Cıvatacı A.Ş. menüsü' })).toBeInTheDocument());
    expect(within(card).getByRole('button', { name: 'Cıvatacı A.Ş. ekle' })).toBeDisabled();
  });

  it('minimizes the panel to a bar and opens it again', async () => {
    localStorage.setItem(STORAGE_KEY, toStorage(readyState()));
    renderPage();
    fireEvent.click(within(panel()).getByRole('button', { name: 'Talebi küçült' }));
    expect(screen.queryByRole('complementary', { name: 'Talep Oluştur' })).toBeNull();
    const dock = screen.getByRole('button', { name: 'Talebi aç' });
    expect(dock).toHaveTextContent('1 malzeme · 2 tedarikçi');
    fireEvent.click(dock);
    expect(within(panel()).getByDisplayValue('Konveyör malzemeleri')).toBeInTheDocument();
  });

  it('loads a saved draft from Taslakları Görüntüle into the panel', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Taslakları Görüntüle' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Düzenle' }));
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Taslak yüklendi'));
    expect(within(panel()).getByDisplayValue('Eski taslak')).toBeInTheDocument();
    expect(within(panel()).getByText('Rulman')).toBeInTheDocument();
  });

  it('opens ?draft=<id> (Revize Et) full page', async () => {
    renderPage('/procurement/purchase-requests/create/?draft=9');
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Taslak yüklendi'));
    expect(await screen.findByRole('button', { name: 'Panele Dön' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('Eski taslak')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Taslağı Aç' })).toBeNull();
    expect(callsTo('/procurement/purchase-request-draft/9/')).toHaveLength(1);
  });

  it('asks before ?draft=<id> replaces work on the page', async () => {
    localStorage.setItem(STORAGE_KEY, toStorage(readyState()));
    renderPage('/procurement/purchase-requests/create/?draft=9');
    const ask = await screen.findByRole('dialog', { name: 'Taslağı Aç' });
    expect(ask).toHaveTextContent('("Konveyör malzemeleri")');
    fireEvent.click(within(ask).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Taslağı Aç' })).toBeNull());
    expect(callsTo('/procurement/purchase-request-draft/9/')).toHaveLength(0);
    expect(within(panel()).getByDisplayValue('Konveyör malzemeleri')).toBeInTheDocument();
  });

  it('opens ?draft=<id> over the page work once confirmed', async () => {
    localStorage.setItem(STORAGE_KEY, toStorage(readyState()));
    renderPage('/procurement/purchase-requests/create/?draft=9');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Taslağı Aç' })).getByRole('button', { name: 'Taslağı Aç' }));
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Taslak yüklendi'));
    expect(await screen.findByDisplayValue('Eski taslak')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Panele Dön' })).toBeInTheDocument();
  });

  it('refuses an empty request with the legacy messages', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Yeni Talep' }));
    fireEvent.click(within(panel()).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(notify.error).toHaveBeenCalledWith('Talep başlığı zorunludur'));
    expect(notify.error).toHaveBeenCalledWith('En az bir malzeme eklemelisiniz');
    expect(notify.error).toHaveBeenCalledWith('En az 2 tedarikçi eklemelisiniz');
    expect(callsTo('/procurement/purchase-requests/', 'POST')).toHaveLength(0);
    expect(screen.getByText('Talep başlığı zorunludur')).toBeInTheDocument();
  });

  it('restores the talep from localStorage and submits the legacy payload', async () => {
    localStorage.setItem(STORAGE_KEY, toStorage(readyState()));
    renderPage();
    expect(within(panel()).getByDisplayValue('Konveyör malzemeleri')).toBeInTheDocument();
    // Wait for the rates so total_amount_eur is computed.
    await waitFor(() => expect(callsTo('/currency-rates/')).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.click(within(panel()).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(callsTo('/procurement/purchase-requests/77/submit/', 'POST')).toHaveLength(1));
    const body = callsTo('/procurement/purchase-requests/', 'POST')[0]!.body as Record<string, unknown>;
    expect(body).toMatchObject({
      title: 'Konveyör malzemeleri',
      priority: 'normal',
      needed_date: '2026-11-20',
      items: [
        {
          code: 'A1',
          name: 'Flanş',
          unit: 'adet',
          quantity: '4.000',
          allocations: [{ job_no: '254-01', quantity: '4.000' }],
          planning_request_item_id: 11,
        },
      ],
      planning_request_item_ids: [11],
      offers: { s1: { 0: offer(10, 4) }, s2: { 0: offer(12, 4) } },
      recommendations: { 0: 's1' },
      total_amount_eur: 1,
      is_rolling_mill: false,
    });
    expect((body.suppliers as object[])[0]).toMatchObject({ id: 's1', currency: 'TRY', payment_terms_id: 3, tax_rate: 20 });
    expect(notify.success).toHaveBeenCalledWith('Talep başarıyla gönderildi!');
    // The talep is cleared and the panel goes away.
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Talep Oluştur' })).toBeNull());
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('after a failed submit, Gönder again submits the created request instead of creating another', async () => {
    submitFails = true;
    localStorage.setItem(STORAGE_KEY, toStorage(readyState()));
    renderPage();
    await waitFor(() => expect(callsTo('/currency-rates/')).toHaveLength(1));
    fireEvent.click(within(panel()).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(notify.error).toHaveBeenCalledWith('Talep gönderilirken hata oluştu: Onay akışı yok'));
    submitFails = false;
    fireEvent.click(within(panel()).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Talep başarıyla gönderildi!'));
    expect(callsTo('/procurement/purchase-requests/', 'POST')).toHaveLength(1);
    expect(callsTo('/procurement/purchase-requests/77/submit/', 'POST')).toHaveLength(2);
  });

  it('opens the full view for offers; a missing recommendation opens it on Gönder', async () => {
    const state = readyState();
    state.recommendations = {};
    localStorage.setItem(STORAGE_KEY, toStorage(state));
    renderPage();
    fireEvent.click(within(panel()).getByRole('button', { name: 'Gönder' }));
    const table = await screen.findByTestId('comparison-table');
    expect(callsTo('/procurement/purchase-requests/', 'POST')).toHaveLength(0);
    fireEvent.click(within(table).getByRole('button', { name: 'Beta öner' }));
    expect(within(table).getByRole('button', { name: 'Beta öner' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(table).getByRole('button', { name: 'Acme öner' })).toHaveAttribute('aria-pressed', 'false');
    // Back to the panel keeps the talep.
    fireEvent.click(screen.getByRole('button', { name: 'Panele Dön' }));
    expect(within(panel()).getByDisplayValue('Konveyör malzemeleri')).toBeInTheDocument();
  });

  it('adds rows only from planning: no free-line buttons, and a leftover free row is refused', async () => {
    const state = readyState();
    state.items = [{ ...state.items[0]!, source_planning_request_item_id: null }];
    state.planning_request_item_ids = [];
    localStorage.setItem(STORAGE_KEY, toStorage(state));
    renderPage();
    expect(screen.queryByRole('button', { name: 'Malzeme Ekle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Toplu İçe Aktar' })).toBeNull();
    fireEvent.click(within(panel()).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(notify.error).toHaveBeenCalled());
    // notifyLines wraps the text in a <span>.
    const shown = vi
      .mocked(notify.error)
      .mock.calls.map((c) => String((c[0] as { props?: { children?: unknown } }).props?.children ?? c[0]))
      .join(' ');
    expect(shown).toContain('yalnızca planlama talebi kalemlerinden');
    expect(callsTo('/procurement/purchase-requests/', 'POST')).toHaveLength(0);
  });
});
