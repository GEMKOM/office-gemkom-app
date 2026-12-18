import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { callsTo, json, page } from '../testUtils';
import { applyWithSearchScope, emptyListMessage, listSummary } from './logic';
import { RegistryPage } from './RegistryPage';

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  hasPerm: vi.fn(() => true),
  isSuperuser: vi.fn(() => false),
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 5, username: 'ali', first_name: 'Ali', last_name: 'Kaya' } }),
}));

const ROWS = [
  { id: 1, request_number: 'SAT-1', title: 'Konveyör', status: 'submitted', po_count: 2, evaluated_po_count: 1, planning_request_keys: ['PLR-7'], purchase_orders: [44], supplier_names: ['Acme Çelik', 'Boya Kimya', 'Cem Metal', 'Demir Ltd.'], job_nos: ['293-05-01'] },
  { id: 2, request_number: 'SAT-2', title: 'Rulman', status: 'cancelled', po_count: 0 },
  { id: 3, request_number: 'SAT-3', title: 'Cıvata', status: 'completed', po_count: 1, evaluated_po_count: 1 },
];
const DETAIL = {
  ...ROWS[0],
  request_items: [],
  offers: [],
  approval: {
    current_stage_order: 1,
    stage_instances: [
      {
        order: 1,
        name: 'Müdür Onayı',
        required_approvals: 1,
        approved_count: 0,
        approvers: [{ id: 9, full_name: 'Ayşe Demir' }],
        decisions: [{ approver: 9, decision: 'reject', comment: 'Bütçe yok', approver_detail: { full_name: 'Ayşe Demir' } }],
        is_rejected: true,
      },
    ],
    is_rejected: true,
  },
};

function LocationProbe() {
  return <div data-testid="location">{useLocation().search}</div>;
}

const lastListParams = () =>
  Object.fromEntries(callsTo('/procurement/purchase-requests/').filter((c) => !c.url.searchParams.has('request_number') || c.url.searchParams.has('page')).at(-1)!.url.searchParams);

function renderPage(route = '/procurement/purchase-requests/registry/') {
  return renderWithProviders(
    <ModalsProvider>
      <RegistryPage />
      <LocationProbe />
    </ModalsProvider>,
    { route },
  );
}

beforeEach(() => {
  vi.mocked(authedFetch).mockReset();
  vi.mocked(authedFetch).mockImplementation((url, init) => {
    const u = new URL(String(url));
    const method = init?.method ?? 'GET';
    if (u.pathname === '/procurement/purchase-requests/' && method === 'GET') {
      if (u.searchParams.has('request_number') && !u.searchParams.has('page')) return json(page([ROWS[0]]));
      return json({ count: 30, next: null, previous: null, results: ROWS });
    }
    if (u.pathname === '/procurement/purchase-requests/suppliers/')
      return json([
        { id: 3, name: 'Acme Çelik', count: 4 },
        { id: 8, name: 'Boya Kimya', count: 1 },
      ]);
    if (u.pathname === '/procurement/purchase-requests/1/') return json(DETAIL);
    if (u.pathname === '/procurement/status-choices/') return json([{ value: 'submitted', label: 'Gönderildi' }]);
    if (u.pathname === '/users/dropdown/') return json([{ id: 7, username: 'veli' }]);
    if (u.pathname === '/currency-rates/') return json({ rates: null });
    if (method === 'POST') return json({ ok: true });
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
  vi.spyOn(notify, 'info');
});
afterEach(() => vi.restoreAllMocks());

describe('RegistryPage', () => {
  it("opens on the current user's requests and counts each status", async () => {
    renderPage();
    expect(await screen.findByText('Konveyör')).toBeInTheDocument();
    expect(lastListParams()).toEqual({ requestor: '5', ordering: '-request_number', page: '1', page_size: '20' });
    expect(callsTo('/users/dropdown/')[0]!.url.searchParams.get('group')).toBe('satn-alma');
    // Bekleyen 1 (submitted), Tamamlanan 1, İptal Edilen 1, from the page rows.
    const band = screen.getByText('Bekleyen').parentElement!;
    expect(band).toHaveTextContent('1');
    const row1 = screen.getByText('Konveyör').closest('tr')!;
    expect(within(row1).getByRole('button', { name: 'Tedarikçi Değerlendir' })).toBeInTheDocument();
    expect(within(row1).getByRole('link', { name: /PLR-7/ })).toHaveAttribute('href', '/planning/department-requests/?talep=PLR-7');
    expect(within(row1).getByRole('link', { name: /44/ })).toHaveAttribute('href', '/finance/purchase-orders/?order=44');
    const row2 = screen.getByText('Rulman').closest('tr')!;
    expect(within(row2).getByRole('button', { name: 'Revize Et' })).toBeInTheDocument();
    const row3 = screen.getByText('Cıvata').closest('tr')!;
    expect(within(row3).getByRole('button', { name: 'Değerlendirildi' })).toBeInTheDocument();
    // Not a status the backend revises.
    expect(within(row3).queryByRole('button', { name: 'Revize Et' })).toBeNull();
  });

  it('reads filters from the URL and Temizle shows every user', async () => {
    renderPage('/procurement/purchase-requests/registry/?status=submitted&priority=urgent&page=2');
    await screen.findByText('Konveyör');
    expect(lastListParams()).toMatchObject({ requestor: '5', status: 'submitted', priority: 'urgent', page: '2' });
    fireEvent.click(screen.getByRole('button', { name: /Temizle/ }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('?requestor='));
    await waitFor(() => expect(lastListParams()).toEqual({ ordering: '-request_number', page: '1', page_size: '20' }));
  });

  it('sends the search and the new filters in the URL to the list', async () => {
    renderPage(
      '/procurement/purchase-requests/registry/?q=boru&supplier=3&job_no=293-05&requestor=' +
        '&created_start=2026-11-01&created_end=2026-11-30',
    );
    await screen.findByText('Konveyör');
    expect(lastListParams()).toEqual({
      q: 'boru',
      supplier: '3',
      job_no: '293-05',
      created_after: '2026-11-01',
      created_before: '2026-11-30',
      ordering: '-request_number',
      page: '1',
      page_size: '20',
    });
    // the supplier pill names the supplier from /purchase-requests/suppliers/
    expect(await screen.findByText('Tedarikçi: Acme Çelik (4)')).toBeInTheDocument();
    expect(screen.getByLabelText('Arama')).toHaveValue('boru');
  });

  it("a search typed on the user's own list looks across every user", async () => {
    renderPage('/procurement/purchase-requests/registry/?page=3');
    await screen.findByText('Konveyör');
    expect(lastListParams()).toMatchObject({ requestor: '5', page: '3' });
    fireEvent.change(screen.getByLabelText('Arama'), { target: { value: '293-05' } });
    await waitFor(() => expect(lastListParams().q).toBe('293-05'));
    expect(lastListParams()).toEqual({ q: '293-05', ordering: '-request_number', page: '1', page_size: '20' });
    expect(screen.getByTestId('location')).toHaveTextContent('q=293-05');
    expect(screen.getByTestId('location')).toHaveTextContent('requestor=');
  });

  it('a search keeps a requestor picked before it', async () => {
    renderPage('/procurement/purchase-requests/registry/?requestor=7');
    await screen.findByText('Konveyör');
    fireEvent.change(screen.getByLabelText('Arama'), { target: { value: 'boya' } });
    await waitFor(() => expect(lastListParams().q).toBe('boya'));
    expect(lastListParams().requestor).toBe('7');
  });

  it('a planning request (GS) number with no purchase request says why the list is empty', async () => {
    const base = vi.mocked(authedFetch).getMockImplementation()!;
    vi.mocked(authedFetch).mockImplementation((url, init) => {
      const u = new URL(String(url));
      return u.pathname === '/procurement/purchase-requests/' && u.searchParams.get('q') === 'GS-10460'
        ? json({ count: 0, next: null, previous: null, results: [] })
        : base(url, init);
    });
    renderPage('/procurement/purchase-requests/registry/?q=GS-10460&requestor=');
    expect(
      await screen.findByText(
        'GS-10460 kalemlerinden açılmış satın alma talebi yok. Kalemleri stoktan karşılanmış ya da Satın Alma Talebi Oluştur sayfasında bekliyor olabilir.',
      ),
    ).toBeInTheDocument();
    expect(lastListParams()).toMatchObject({ q: 'GS-10460' });
    expect(screen.getByLabelText('Arama')).toHaveAttribute(
      'placeholder',
      'Talep no, planlama talebi (GS) no, başlık, tedarikçi, malzeme, iş emri…',
    );
  });

  it('fits the page: laptop screens start without Öncelik, Talep Eden and Satın Alma Emirleri', async () => {
    const realMatchMedia = window.matchMedia;
    const viewport = (width: number) => {
      window.matchMedia = ((query: string) => {
        const max = /max-width:\s*([\d.]+)px/.exec(query);
        return {
          matches: max ? width <= Number(max[1]) : false,
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        };
      }) as typeof window.matchMedia;
    };
    const headers = () => screen.getAllByRole('columnheader').map((th) => th.textContent ?? '');
    try {
      viewport(1366);
      const { unmount } = renderPage();
      await screen.findByText('Konveyör');
      expect(headers().join('|')).not.toMatch(/Öncelik|Talep Eden|Satın Alma Emirleri/);
      expect(headers().join('|')).toMatch(/Tedarikçi.*İş Emri.*Planlama Talepleri/);
      unmount();

      viewport(1536);
      renderPage();
      await screen.findByText('Konveyör');
      expect(headers().join('|')).toMatch(/Talep Eden.*Satın Alma Emirleri/);
      expect(headers().join('|')).not.toMatch(/Öncelik/);
    } finally {
      window.matchMedia = realMatchMedia;
    }
  });

  it('the cut Başlık shows the title and description in full on hover', async () => {
    const base = vi.mocked(authedFetch).getMockImplementation()!;
    vi.mocked(authedFetch).mockImplementation((url, init) => {
      const u = new URL(String(url));
      return u.pathname === '/procurement/purchase-requests/' && !u.searchParams.has('request_number')
        ? json(page([{ ...ROWS[0], description: 'Proje için gerekli malzemeler', created_at: '2026-12-18T08:30:00Z' }]))
        : base(url, init);
    });
    renderPage();
    const title = await screen.findByText('Konveyör');
    expect(title.closest('[title]')).toHaveAttribute('title', 'Konveyör\nProje için gerekli malzemeler');
    // the date and the time on two short lines
    const row = title.closest('tr')!;
    expect(within(row).getByText(/2026/).innerHTML).toMatch(/2026<br>\d{2}:\d{2}/);
  });

  it('shows the suppliers and jobs of each request', async () => {
    renderPage();
    const row = (await screen.findByText('Konveyör')).closest('tr')!;
    expect(within(row).getByText('Acme Çelik, Boya Kimya, Cem Metal +1')).toBeInTheDocument();
    expect(within(row).getByText('293-05-01')).toBeInTheDocument();
    const row2 = screen.getByText('Rulman').closest('tr')!;
    expect(within(row2).getAllByText('-').length).toBeGreaterThan(0);
  });

  it('opens ?talep= with the approval workflow and cancels the request', async () => {
    renderPage('/procurement/purchase-requests/registry/?talep=SAT-1');
    const dialog = await screen.findByRole('dialog', { name: 'Talep Detayları - SAT-1' });
    expect(within(dialog).getByText('Onay Süreci')).toBeInTheDocument();
    expect(within(dialog).getByText('1. Müdür Onayı')).toBeInTheDocument();
    expect(within(dialog).getByText('Reddetme Gerekçeleri')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Bütçe yok').length).toBeGreaterThan(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'İptal Et' }));
    expect(
      await screen.findByText('"SAT-1" numaralı talebi iptal etmek istediğinizden emin misiniz? Bu işlem geri alınamaz.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Evet' }));
    await waitFor(() => expect(callsTo('/procurement/purchase-requests/1/cancel/', 'POST')).toHaveLength(1));
    expect(notify.success).toHaveBeenCalledWith('Talep başarıyla iptal edildi');
  });

  it('Teklif İste turns the request into an RFQ form', async () => {
    const base = vi.mocked(authedFetch).getMockImplementation()!;
    vi.mocked(authedFetch).mockImplementation((url, init) =>
      new URL(String(url)).pathname === '/procurement/purchase-requests/1/'
        ? json({
            ...DETAIL,
            needed_date: '2027-01-15',
            request_items: [{ id: 11, quantity: '12.5', item: { code: 'B1', name: 'Boru', unit: 'm' }, specifications: 'Ø48' }],
          })
        : base(url, init),
    );
    renderPage('/procurement/purchase-requests/registry/?talep=SAT-1');
    const details = await screen.findByRole('dialog', { name: 'Talep Detayları - SAT-1' });
    fireEvent.click(within(details).getByRole('button', { name: 'Teklif İste' }));
    const dialog = await screen.findByRole('dialog', { name: 'Teklif İste' });
    expect((within(dialog).getByLabelText('Teklif isteme no') as HTMLInputElement).value).toMatch(/^TI-SAT-1-\d{6}$/);
    expect(within(dialog).getByLabelText('İstenen teslim')).toHaveValue('2027-01-15');
    expect(within(dialog).getByLabelText('B1 teklife dahil')).toBeChecked();
    expect(within(dialog).getByLabelText('B1 miktar')).toHaveValue('12,5');
    expect(within(dialog).getByLabelText('B1 teknik özellik')).toHaveValue('Ø48');
  });

  it('revises from the row after confirming', async () => {
    renderPage();
    const row = (await screen.findByText('Konveyör')).closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Revize Et' }));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Revize Et' });
    expect(confirmDialog).toHaveTextContent('Talep iptal edilecektir');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Revize Et' }));
    await waitFor(() => expect(callsTo('/procurement/purchase-requests/1/revise/', 'POST')).toHaveLength(1));
    expect(notify.success).toHaveBeenCalledWith('Talep başarıyla revize edildi');
  });

  it('revises a cancelled request (e.g. its order was deleted) into a draft', async () => {
    renderPage();
    const row = (await screen.findByText('Rulman')).closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Revize Et' }));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Revize Et' });
    expect(confirmDialog).toHaveTextContent(
      '"SAT-2" numaralı talep iptal edilmiş. Revize etmek istediğinize emin misiniz? Talep iptal olarak kalacaktır ve talebin bir kopyası taslaklara kaydedilecektir.',
    );
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Revize Et' }));
    await waitFor(() => expect(callsTo('/procurement/purchase-requests/2/revise/', 'POST')).toHaveLength(1));
    expect(notify.success).toHaveBeenCalledWith('Talep başarıyla revize edildi');
  });
});

describe('applyWithSearchScope', () => {
  const base = { q: '', supplier: '', job_no: '', requestor: '5' };

  it("clears the default requestor when a search starts", () => {
    expect(applyWithSearchScope(base, { q: 'boru' }, '5')).toEqual({ q: 'boru', requestor: '' });
    expect(applyWithSearchScope(base, { ...base, supplier: '3' }, '5')).toMatchObject({ requestor: '' });
    expect(applyWithSearchScope(base, { job_no: '293-05' }, '5')).toMatchObject({ requestor: '' });
  });

  it('keeps a requestor picked in the same apply, another user, or an ongoing search', () => {
    expect(applyWithSearchScope(base, { q: 'boru', requestor: '7' }, '5')).toEqual({ q: 'boru', requestor: '7' });
    expect(applyWithSearchScope({ ...base, requestor: '7' }, { q: 'boru' }, '5')).toEqual({ q: 'boru' });
    expect(applyWithSearchScope({ ...base, q: 'bor' }, { q: 'boru' }, '5')).toEqual({ q: 'boru' });
    expect(applyWithSearchScope(base, { status: 'submitted' } as never, '5')).toEqual({ status: 'submitted' });
    expect(applyWithSearchScope(base, { q: '   ' }, '5')).toEqual({ q: '   ' });
  });
});

describe('emptyListMessage', () => {
  it('explains an empty planning request search and keeps the plain message otherwise', () => {
    expect(emptyListMessage('')).toBe('Satın alma talebi bulunamadı.');
    expect(emptyListMessage('boru')).toBe('Satın alma talebi bulunamadı.');
    expect(emptyListMessage('PR-2026-1070')).toBe('Satın alma talebi bulunamadı.');
    expect(emptyListMessage('GS-10460 boru')).toBe('Satın alma talebi bulunamadı.');
    for (const q of ['GS-10460', ' gs-10460 ', 'GR-2026-0012', 'SF-2629']) {
      expect(emptyListMessage(q)).toMatch(/^(GS|GR|SF)-[\d-]+ kalemlerinden açılmış satın alma talebi yok\./);
    }
  });
});

describe('listSummary', () => {
  it('shows three values then +N', () => {
    expect(listSummary(undefined)).toBe('-');
    expect(listSummary([])).toBe('-');
    expect(listSummary(['a', 'b'])).toBe('a, b');
    expect(listSummary(['a', 'b', 'c', 'd', 'e'])).toBe('a, b, c +2');
  });
});
