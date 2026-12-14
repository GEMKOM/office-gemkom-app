import { authedFetch } from '@/auth/authService';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { CuttingPlanHandOutPage } from './CuttingPlanHandOutPage';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

const item = (missing: number) => ({
  item_id: 5,
  item_code: 'BR-40',
  item_name: 'Boru 40x40',
  length_mm: 6000,
  length_label: '6 m',
  needed: 2,
  ready: 2 - missing,
  missing,
});
const plan = (key: string, missing: number) => ({
  key,
  title: `Plan ${key}`,
  planning_request_number: missing ? 'GR-0042' : null,
  confirmed_at: '2026-12-10T08:00:00Z',
  handed_out_at: null,
  handed_out_by: null,
  jobs: ['293-17', '293-18'],
  readiness: { ready: missing === 0, bars: 2, items: [item(missing)] },
});

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const u = new URL(String(url));
    const method = init?.method ?? 'GET';
    if (method === 'GET' && u.pathname === '/linear_cutting/plans/hand-out/') {
      return u.searchParams.get('done')
        ? json({
            results: [
              {
                ...plan('LC-0007', 0),
                handed_out_at: '2026-12-09T12:00:00Z',
                handed_out_by: 'Depo Ali',
              },
            ],
          })
        : json({ results: [plan('LC-0010', 0), plan('LC-0011', 1)] });
    }
    if (method === 'POST' && u.pathname === '/linear_cutting/sessions/LC-0010/hand-out/') {
      return json({ ...plan('LC-0010', 0), handed_out_at: '2026-12-10T09:00:00Z' });
    }
    return json({ detail: 'not mocked' }, 404);
  });
  vi.spyOn(notify, 'success');
});

afterEach(() => vi.restoreAllMocks());

function renderPage() {
  return renderWithProviders(
    <ModalsProvider>
      <CuttingPlanHandOutPage />
    </ModalsProvider>,
    { route: '/warehouse/cutting-plans' },
  );
}

it('lists confirmed plans; only a plan whose bars are all here can be handed out', async () => {
  renderPage();
  const ready = (await screen.findByText('LC-0010 · Plan LC-0010')).closest('section, div[class]')!;
  expect(screen.getByText('LC-0011 · Plan LC-0011')).toBeInTheDocument();
  const buttons = screen.getAllByRole('button', { name: 'İmalata Ver' });
  expect(buttons[0]).toBeEnabled();
  expect(buttons[1]).toBeDisabled();
  expect(screen.getAllByText('Boylar bekleniyor')).toHaveLength(1);
  expect(ready).toBeTruthy();

  fireEvent.click(buttons[0]!);
  fireEvent.click(await screen.findByRole('button', { name: 'Evet, İmalata Ver' }));
  await waitFor(() => expect(notify.success).toHaveBeenCalledWith('LC-0010 imalata verildi.'));
  const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
  expect(posts.map(([u]) => new URL(String(u)).pathname)).toEqual([
    '/linear_cutting/sessions/LC-0010/hand-out/',
  ]);
});

it('shows the plans already handed out', async () => {
  renderPage();
  await screen.findByText('LC-0010 · Plan LC-0010');
  fireEvent.click(screen.getByText('İmalata Verilen'));
  const row = (await screen.findByText('LC-0007')).closest('tr')!;
  expect(within(row).getByText('Depo Ali')).toBeInTheDocument();
  expect(within(row).getByText('293-17, 293-18')).toBeInTheDocument();
});
