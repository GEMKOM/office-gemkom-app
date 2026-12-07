import { authedFetch } from '@/auth/authService';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { PlanningRequestDraft } from '@/api/planning/planningRequestDrafts';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { draftRows, itemRow, nextRow, rowsFromDraft } from './logic';
import { PlanningRequestFormModal } from './PlanningRequestFormModal';

vi.mock('@/auth/authService', () => ({
  authedFetch: vi.fn(),
  isSuperuser: () => true,
  hasPerm: () => false,
}));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

const DRAFT: PlanningRequestDraft = {
  id: 5,
  title: 'Kazan bağlantıları',
  description: '',
  priority: 'urgent',
  needed_date: '2026-12-20',
  check_inventory: true,
  department_request: null,
  items: [
    { item_code: 'K-1', item_name: 'Rulman', item_unit: 'adet', job_no: '254-01', quantity: 4 },
  ],
  files: [
    {
      id: 9,
      asset_id: 31,
      file_name: 'cizim.pdf',
      file_url: 'https://files.test/cizim.pdf',
      description: '',
      attach_to: ['request', 0],
    },
  ],
  item_count: 1,
  created_by: 1,
  created_by_name: 'Pelin',
  created_at: '2026-12-05T09:00:00Z',
  updated_at: '2026-12-06T16:30:00Z',
};

type Call = { path: string; method: string; body: unknown };
const calls = (): Call[] =>
  fetchMock.mock.calls.map(([url, init]) => ({
    path: new URL(String(url)).pathname,
    method: init?.method ?? 'GET',
    body: init?.body,
  }));
const draftSaves = () => calls().filter((c) => c.path.startsWith('/planning/request-drafts/'));

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const method = init?.method ?? 'GET';
    const path = new URL(String(url)).pathname;
    if (method === 'GET' && path === '/projects/job-orders/dropdown/') {
      return json([{ job_no: '254-01', title: 'Vinç' }]);
    }
    if (method === 'GET' && path === '/planning/standard-sizes/')
      return json({ plate: [], bar: [] });
    if (method === 'GET' && path === '/procurement/items/') return json([]);
    if (method === 'POST' && path === '/planning/request-drafts/') return json({ ...DRAFT, id: 6 });
    if (method === 'PUT' && path === '/planning/request-drafts/5/') return json(DRAFT);
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
  vi.spyOn(notify, 'error');
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('Taslak olarak kaydet saves the form as a new draft and sends nothing on', async () => {
  const onClose = vi.fn();
  const onCreateReady = vi.fn();
  renderWithProviders(
    <PlanningRequestFormModal
      mode={{ kind: 'create' }}
      onClose={onClose}
      onCreateReady={onCreateReady}
    />,
  );
  fireEvent.change(await screen.findByLabelText(/Başlık/), {
    target: { value: 'Yarım kalan talep' },
  });
  // No needed date and no rows yet: fine for a draft.
  fireEvent.click(screen.getByRole('button', { name: 'Taslak olarak kaydet' }));

  await waitFor(() => expect(onClose).toHaveBeenCalled());
  const [save] = draftSaves();
  expect(save!.method).toBe('POST');
  const body = save!.body as FormData;
  expect(body.get('title')).toBe('Yarım kalan talep');
  expect(body.get('needed_date')).toBe('');
  expect(JSON.parse(String(body.get('items')))).toEqual([]);
  expect(onCreateReady).not.toHaveBeenCalled();
  expect(calls().some((c) => c.path === '/planning/requests/')).toBe(false);
  expect(notify.success).toHaveBeenCalled();
});

it('a draft reopens as saved and Gönder saves it, then hands it to the send steps with draft_id', async () => {
  const onClose = vi.fn();
  const onCreateReady = vi.fn();
  renderWithProviders(
    <PlanningRequestFormModal
      mode={{ kind: 'create', draft: DRAFT }}
      onClose={onClose}
      onCreateReady={onCreateReady}
    />,
  );
  expect(await screen.findByText('Taslak Planlama Talebi')).toBeInTheDocument();
  expect(screen.getByLabelText(/Başlık/)).toHaveValue('Kazan bağlantıları');
  expect(screen.getAllByTestId('item-row')).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: 'Gönder' }));

  await waitFor(() => expect(onCreateReady).toHaveBeenCalled());
  const [save] = draftSaves();
  expect(save!.method).toBe('PUT');
  expect(save!.path).toBe('/planning/request-drafts/5/');
  const [request, departmentRequestId] = onCreateReady.mock.calls[0]!;
  expect(departmentRequestId).toBeUndefined();
  expect(request).toMatchObject({
    draft_id: 5,
    title: 'Kazan bağlantıları',
    priority: 'urgent',
    needed_date: '2026-12-20',
    check_inventory: true,
    items: [{ item_code: 'K-1', job_no: '254-01', quantity: 4 }],
    // The draft's file goes by its asset, to the same targets.
    files: [{ asset_id: 31, attach_to: ['request', 0], description: '' }],
  });
  expect(onClose).toHaveBeenCalled();
});

it('a half-filled draft can be saved but not sent', async () => {
  const draft = { ...DRAFT, items: [{ item_code: 'K-1', job_no: null, quantity: '' }] };
  const onCreateReady = vi.fn();
  const onClose = vi.fn();
  renderWithProviders(
    <PlanningRequestFormModal
      mode={{ kind: 'create', draft }}
      onClose={onClose}
      onCreateReady={onCreateReady}
    />,
  );
  expect(await screen.findByText('Taslak Planlama Talebi')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Gönder' }));
  await waitFor(() =>
    expect(notify.error).toHaveBeenCalledWith('Tüm ürünler için iş no gereklidir'),
  );
  expect(draftSaves()).toHaveLength(0);
  expect(onCreateReady).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Taslak olarak kaydet' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(draftSaves()[0]!.method).toBe('PUT');
});

it('editing a sent planning request offers no draft', async () => {
  renderWithProviders(
    <PlanningRequestFormModal
      mode={{ kind: 'edit', request: { id: 7, title: 'x', items: [], files: [] } }}
      onClose={() => {}}
    />,
  );
  expect(await screen.findByText('Planlama Talebi Düzenle')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Taslak olarak kaydet' })).not.toBeInTheDocument();
});

it('draft rows drop line-only state and come back with fresh keys', () => {
  const row = itemRow({
    id: 101,
    item_code: 'K-1',
    job_no: '254-01',
    converted: true,
    prLocked: true,
    sourceIndex: 2,
    size_mode: 'standard',
    piece_count: '3',
  });
  const [saved] = draftRows([row]);
  expect(saved).not.toHaveProperty('id');
  expect(saved).not.toHaveProperty('key');
  expect(saved).not.toHaveProperty('converted');
  expect(saved).toMatchObject({ item_code: 'K-1', sourceIndex: 2, piece_count: '3' });

  const [back] = rowsFromDraft({ items: [saved!] });
  expect(back).toMatchObject({ item_code: 'K-1', job_no: '254-01', sourceIndex: 2 });
  expect(back!.id).toBeUndefined();
  expect(typeof back!.key).toBe('number');
});

it('Satır Ekle at the bottom adds a row that takes the job order of the row above', async () => {
  const onClose = vi.fn();
  renderWithProviders(
    <PlanningRequestFormModal mode={{ kind: 'create', draft: DRAFT }} onClose={onClose} />,
  );
  expect(await screen.findByText('Taslak Planlama Talebi')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Satır Ekle' }));
  expect(screen.getAllByTestId('item-row')).toHaveLength(2);

  fireEvent.click(screen.getByRole('button', { name: 'Taslak olarak kaydet' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  const rows = JSON.parse(String((draftSaves()[0]!.body as FormData).get('items')));
  expect(rows[1]).toMatchObject({ job_no: '254-01', item_code: '' });
});

it('a new row copies only the job order, and only when the row above has one', () => {
  const above = itemRow({ item_code: 'K-1', job_no: '254-01', quantity: 4 });
  expect(nextRow([above])).toMatchObject({ job_no: '254-01', item_code: '', quantity: 1 });
  expect(nextRow([above, itemRow({ job_no: null })]).job_no).toBeNull();
  expect(nextRow([]).job_no).toBeNull();
});
