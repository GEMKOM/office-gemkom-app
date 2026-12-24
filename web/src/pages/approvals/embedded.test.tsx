import { authedFetch } from '@/auth/authService';
import { screen, waitFor } from '@testing-library/react';
import type { ComponentType } from 'react';
import { renderWithProviders } from '@/test/render';
import { ReleaseApprovalsPage } from '@/pages/design/release-approvals/ReleaseApprovalsPage';
import { CraneRequestsPendingPage } from '@/pages/general/crane-requests/pending/CraneRequestsPendingPage';
import { PendingDepartmentRequestsPage } from '@/pages/general/department-requests/pending/PendingDepartmentRequestsPage';
import { OvertimePendingPage } from '@/pages/general/overtime/pending/OvertimePendingPage';
import { VacationPendingPage } from '@/pages/general/vacation/pending/VacationPendingPage';
import { PendingOverridesPage } from '@/pages/human_resources/attendance/pending-overrides/PendingOverridesPage';
import { PendingRequestsPage } from '@/pages/procurement/purchase-requests/pending/PendingRequestsPage';
import type { EmbeddableProps } from './embedded';

// Every pending page Onaylar shows: inside a tab it leaves out its own band
// (title, figures, back arrow) and keeps its tables, past decisions included.

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 7, username: 'onayci', department_code: 'design' } }),
}));
vi.mock('@/auth/accessControl', () => ({ hasRouteAccess: () => true }));
vi.setConfig({ testTimeout: 20_000 });

const fetchMock = vi.mocked(authedFetch);

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () =>
    new Response(JSON.stringify({ count: 0, next: null, previous: null, results: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
});

const PAGES: [string, ComponentType<EmbeddableProps>, string][] = [
  ['Satın alma', PendingRequestsPage, 'Onayladığınız Talepler'],
  ['İzin', VacationPendingPage, 'Karar Verdiğim Talepler'],
  ['Mesai', OvertimePendingPage, 'Onayladığım Mesai Talepleri'],
  ['Departman', PendingDepartmentRequestsPage, 'Onay Bekleyen Departman Talepleri'],
  ['Vinç', CraneRequestsPendingPage, 'Onay Bekleyen Vinç Talepleri'],
  ['Çizim', ReleaseApprovalsPage, 'İnceleme Bekleyen Yayınlar'],
  ['PDKS', PendingOverridesPage, 'Bekleyen Talepler'],
];

it.each(PAGES)('%s: its band only on its own page', async (_name, Page, table) => {
  const { unmount } = renderWithProviders(<Page />);
  expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  expect(await screen.findAllByText(table)).not.toHaveLength(0);
  unmount();

  renderWithProviders(<Page embedded />);
  expect(await screen.findAllByText(table)).not.toHaveLength(0);
  expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
});

// The list each page reads, asked for everything when Onaylar shows a superuser all of it.
const LISTS: [string, ComponentType<EmbeddableProps>, string][] = [
  ['Satın alma', PendingRequestsPage, '/procurement/purchase-requests/pending_approval/'],
  ['İzin', VacationPendingPage, '/vacation-requests/requests/pending_approval/'],
  ['Mesai', OvertimePendingPage, '/overtime/requests/pending_approval/'],
  ['Departman', PendingDepartmentRequestsPage, '/planning/department-requests/pending_approval/'],
  ['Vinç', CraneRequestsPendingPage, '/cranes/requests/pending_approval/'],
];

it.each(LISTS)('%s: asks for every waiting request only in the "all" scope', async (_name, Page, path) => {
  const scopes = () =>
    fetchMock.mock.calls
      .map(([url]) => new URL(String(url)))
      .filter((url) => url.pathname === path)
      .map((url) => url.searchParams.get('scope'));
  const { unmount } = renderWithProviders(<Page embedded />);
  await waitFor(() => expect(scopes()).toEqual([null]));
  unmount();

  fetchMock.mockClear();
  renderWithProviders(<Page embedded scope="all" />);
  await waitFor(() => expect(scopes()).toEqual(['all']));
});
