import { authedFetch } from '@/auth/authService';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { WagePerson } from '@/api/human_resources/wageReport';
import { renderWithProviders } from '@/test/render';
import {
  bands,
  coverageOf,
  groupRows,
  inLastYear,
  monthsSinceRaise,
  movementByYear,
  raiseRounds,
  statsOf,
  wageOf,
} from './wageReport';
import { WageReportPage } from './WageReportPage';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
vi.mock('@/auth/accessControl', () => ({ hasRouteAccess: () => true }));

const fetchMock = vi.mocked(authedFetch);
const AS_OF = '2026-12-22';

function person(id: number, over: Partial<WagePerson> = {}): WagePerson {
  return {
    id,
    username: `user${id}`,
    full_name: `Kişi ${id}`,
    personel_kodu: null,
    position_title: 'Kaynakçı',
    department_code: 'manufacturing',
    hire_date: null,
    birth_date: null,
    wage: null,
    currency: null,
    wage_from: null,
    first_wage_from: null,
    previous_wage: null,
    raise_from: null,
    raise_pct: null,
    raises: [],
    ...over,
  };
}

const paid = (id: number, wage: string, over: Partial<WagePerson> = {}) =>
  person(id, {
    wage,
    currency: 'TRY',
    wage_from: '2026-07-01',
    first_wage_from: '2025-07-01',
    ...over,
  });

const PEOPLE = [
  paid(1, '60000.0000', {
    full_name: 'Ali Işık',
    previous_wage: '50000.0000',
    raise_from: '2026-07-01',
    raise_pct: 20,
    raises: [
      { from: '2026-02-01', pct: 25 },
      { from: '2026-07-01', pct: 20 },
    ],
    hire_date: '2023-01-02',
  }),
  paid(2, '40000.0000', { full_name: 'Berk Can', position_title: 'Montajcı' }),
  person(3, { full_name: 'Cem Eksik' }),
  person(4, { full_name: 'Deniz Ofis', department_code: 'design', position_title: 'Tasarımcı' }),
  person(5, { full_name: 'Ece Ofis', department_code: 'design', position_title: 'Tasarımcı' }),
];
const REPORT = {
  as_of: AS_OF,
  people: PEOPLE,
  leavers: [
    {
      ...person(9),
      full_name: 'Fuat Giden',
      hire_date: '2024-05-01',
      leave_date: '2026-11-03',
    },
  ],
  undated_leavers: 11,
};

const reply = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url) =>
    reply(new URL(String(url)).pathname === '/users/wage-report/' ? REPORT : {}),
  );
});

describe('the sums', () => {
  it('statistics of an even, an odd and an empty list', () => {
    expect(statsOf([3, 1, 2])).toEqual({
      count: 3,
      total: 6,
      average: 2,
      median: 2,
      min: 1,
      max: 3,
    });
    expect(statsOf([4, 1, 2, 3]).median).toBe(2.5);
    expect(statsOf([])).toMatchObject({ count: 0, total: 0, average: null, median: null });
  });

  it('leaves other currencies out of the sums', () => {
    expect(wageOf(paid(1, '1500', { currency: 'EUR' }))).toBeNull();
    expect(wageOf(paid(1, '1500.5000'))).toBe(1500.5);
  });

  it('a department counts as recorded from half of its people', () => {
    const c = coverageOf(PEOPLE);
    expect(c.open).toEqual([{ key: 'design', name: 'Dizayn', people: 2 }]);
    expect(c.missing).toBe(1);
    // One of two offices paid: it joins, and the other one is now missing.
    expect(
      coverageOf([...PEOPLE.slice(0, 4), paid(5, '1', { department_code: 'design' })]),
    ).toMatchObject({ open: [], missing: 2 });
  });

  it('keeps the same title of two departments apart', () => {
    const rows = groupRows(
      [paid(1, '1'), paid(2, '3', { department_code: 'rollingmill' })],
      'position',
    );
    expect(rows.map((r) => [r.name, r.wages.total])).toEqual([
      ['Kaynakçı', 1],
      ['Kaynakçı', 3],
    ]);
  });

  it('raise rounds by month, and months since the last raise or the first wage', () => {
    expect(raiseRounds(PEOPLE)).toEqual([
      { month: '2026-02', label: 'Şub 2026', people: 1, median: 25 },
      { month: '2026-07', label: 'Tem 2026', people: 1, median: 20 },
    ]);
    expect(PEOPLE.slice(0, 3).map((p) => monthsSinceRaise(p, AS_OF))).toEqual([5, 17, null]);
  });

  it('bands, the last 12 months, and joiners and leavers by year', () => {
    expect(bands([0.5, 1, 2.9, 12, null], [0, 1, 3])).toEqual([
      { label: '1 altı', people: 1 },
      { label: '1–3', people: 2 },
      { label: '3+', people: 1 },
    ]);
    expect(
      ['2025-12-22', '2025-12-23', AS_OF, '2026-12-23'].map((d) => inLastYear(d, AS_OF)),
    ).toEqual([false, true, true, false]);
    expect(movementByYear(PEOPLE, REPORT.leavers, AS_OF)).toEqual([
      { year: '2023', joined: 1, left: 0 },
      { year: '2024', joined: 1, left: 0 },
      { year: '2025', joined: 0, left: 0 },
      { year: '2026', joined: 0, left: 1 },
    ]);
  });
});

describe('the page', () => {
  const show = (route = '/human_resources/reports/wages') =>
    renderWithProviders(<WageReportPage />, { route });
  const text = (id: string) => document.getElementById(id)?.textContent ?? '';

  it('says the wages are net and names the departments without them', async () => {
    show();
    const scope = await screen.findByTestId('wage-scope');
    expect(scope).toHaveTextContent('net aylık ücret');
    expect(scope).toHaveTextContent('Dizayn (2)');
    expect(scope).toHaveTextContent('1 kişinin ücreti eksik');
    expect(within(scope).getByRole('link')).toHaveAttribute(
      'href',
      expect.stringContaining('issue=missing_wage'),
    );
    expect(text('kpi-total')).toContain('₺100.000');
    expect(text('kpi-total')).toContain('2 kişi');
    expect(text('kpi-median')).toContain('₺50.000');
  });

  it('the filters narrow the figures and the lists together', async () => {
    show('/human_resources/reports/wages?q=IŞIK');
    await screen.findByText('Ali Işık');
    expect(screen.queryByText('Berk Can')).not.toBeInTheDocument();
    expect(text('kpi-total')).toContain('₺60.000');
  });

  it('lists who is missing apart from the departments not entered yet', async () => {
    show('/human_resources/reports/wages?wage=missing');
    await screen.findByText('Cem Eksik');
    expect(screen.queryByText('Deniz Ofis')).not.toBeInTheDocument();
    expect(text('kpi-total')).toContain('–');
  });

  it('Zamlar: the last raise and who has waited a year', async () => {
    show();
    fireEvent.click(await screen.findByRole('tab', { name: 'Zamlar' }));
    await waitFor(() => expect(text('kpi-round')).toContain('Tem 2026'));
    expect(text('kpi-stale')).toContain('1');
    expect(screen.getByText('17 ay')).toBeInTheDocument();
    expect(screen.queryByText('Cem Eksik')).not.toBeInTheDocument();
  });

  it('Personel: head count, leavers and what is not dated', async () => {
    show('/human_resources/reports/wages?tab=staff');
    await waitFor(() => expect(text('kpi-people')).toContain('5'));
    expect(text('kpi-left')).toContain('11 kişinin ayrılış tarihi yok');
    expect(text('kpi-tenure')).toContain('1 / 5');
    expect(screen.getByText('Fuat Giden')).toBeInTheDocument();
  });

  it('shows the refusal instead of an empty report', async () => {
    fetchMock.mockImplementation(() => reply({ detail: 'Yetkiniz yok.' }, 403));
    show();
    expect(await screen.findByText('Rapor yüklenemedi')).toBeInTheDocument();
    expect(screen.queryByTestId('wage-scope')).not.toBeInTheDocument();
  });
});
