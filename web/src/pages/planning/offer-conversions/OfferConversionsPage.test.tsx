import { authedFetch } from '@/auth/authService';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { PlanJob, ReviewDetail } from '@/api/sales/conversionReviews';
import { renderWithProviders } from '@/test/render';
import { OfferConversionsPage } from './OfferConversionsPage';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn(), hasPerm: () => false }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));
vi.mock('@/ui/confirm', () => ({ confirm: vi.fn(() => Promise.resolve(true)) }));

const fetchMock = vi.mocked(authedFetch);

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

const ROW = {
  offer_id: 322,
  offer_no: 'OF-2026-0315',
  offer_title: 'EBT PANEL',
  customer_name: 'Acme',
  customer_code: '009',
  delivery_date_requested: '2027-03-01',
  status: 'pending',
  status_display: 'Planlama Onayı Bekliyor',
  round: 1,
  requested_by_name: 'Satış Kişisi',
  requested_at: '2026-12-15T06:20:00Z',
  decided_by_name: '',
  decided_at: null,
  item_count: 2,
  open_comment_count: 0,
  converted_job_order: null,
};

const child: PlanJob = {
  job_no: '009-38-01',
  title: 'EBT ORTA PANEL',
  quantity: 2,
  item_id: 1284,
  item_title: 'EBT ORTA PANEL',
  is_wrapper: false,
  has_price: true,
  weight_kg: '795.00',
  catalog_title: '',
  merged_from: [],
  merge: null,
  children: [],
};

const nested: PlanJob = {
  ...child,
  job_no: '009-38',
  title: 'EBT PANEL',
  quantity: 1,
  item_id: 1283,
  item_title: 'EBT PANEL',
  has_price: false,
  weight_kg: null,
  catalog_title: 'EBT PANEL',
  merge: {
    parent_item_id: 1283,
    child_item_id: 1284,
    child_title: 'EBT ORTA PANEL',
    allowed: true,
    reason: '',
  },
  children: [child],
};

const merged: PlanJob = {
  ...child,
  job_no: '009-38',
  catalog_title: 'EBT PANEL',
  merged_from: [{ item_id: 1283, title: 'EBT PANEL', quantity: 1 }],
};

const DETAIL: ReviewDetail = {
  offer: {
    id: 322,
    offer_no: 'OF-2026-0315',
    title: 'EBT PANEL',
    status: 'submitted_customer',
    status_display: 'Müşteriye Sunuldu',
    customer_name: 'Acme',
    customer_code: '009',
    delivery_date_requested: '2027-03-01',
    created_by_name: 'Satış Kişisi',
    converted_job_order: null,
  },
  review: {
    id: 1,
    status: 'pending',
    status_display: 'Planlama Onayı Bekliyor',
    round: 1,
    requested_by_name: 'Satış Kişisi',
    requested_at: '2026-12-15T06:20:00Z',
    decided_by_name: '',
    decided_at: null,
    open_comment_count: 0,
  },
  merges: [],
  kalemler: [
    {
      id: 1283,
      title: 'EBT PANEL',
      quantity: 1,
      catalog_title: 'EBT PANEL',
      is_custom: false,
      has_price: false,
      weight_kg: null,
      children: [
        {
          id: 1284,
          title: 'EBT ORTA PANEL',
          quantity: 2,
          catalog_title: '',
          is_custom: true,
          has_price: true,
          weight_kg: '795.00',
          children: [],
        },
      ],
    },
  ],
  plan: [nested],
  plan_error: '',
  merge_problems: [],
  merge_suggestion_count: 1,
  conversion_blockers: [],
  jobs: [],
  undo_blockers: [],
  comments: [],
  can_review: true,
  can_request: false,
};

const calls = (path: string) =>
  fetchMock.mock.calls.filter(([url]) => new URL(String(url)).pathname === path);

const bodyOf = (call: unknown[]) =>
  JSON.parse(String((call[1] as RequestInit | undefined)?.body ?? '{}')) as Record<string, unknown>;

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url) => {
    const path = new URL(String(url)).pathname;
    if (path === '/sales/conversion-reviews/')
      return json({ results: [ROW], counts: { pending: 1 } });
    if (path === '/sales/conversion-reviews/322/') return json(DETAIL);
    if (path === '/sales/conversion-reviews/322/preview/')
      return json({ ...DETAIL, plan: [merged], merge_suggestion_count: 0 });
    if (path === '/sales/conversion-reviews/322/approve/')
      return json({ ...DETAIL, review: { ...DETAIL.review!, status: 'approved' } });
    return json({});
  });
});

it('lists the offers waiting for planning', async () => {
  renderWithProviders(<OfferConversionsPage />, { route: '/planning/offer-conversions' });
  expect(await screen.findByText('OF-2026-0315')).toBeInTheDocument();
  expect(
    new URL(String(calls('/sales/conversion-reviews/')[0]![0])).searchParams.get('status'),
  ).toBe('pending');
});

it('folds the needless parent and approves with that merge', async () => {
  renderWithProviders(<OfferConversionsPage />, {
    route: '/planning/offer-conversions?offer=OF-2026-0315',
  });
  // The e-mail link opens the offer; the single-child parent is flagged.
  const toggle = await screen.findByLabelText('Alt kalemle tek iş emri');
  expect(screen.getByText(/1 iş emri tek bir alt kalem taşıyor/)).toBeInTheDocument();

  fireEvent.click(toggle);
  await waitFor(() => expect(calls('/sales/conversion-reviews/322/preview/')).toHaveLength(1));
  expect(bodyOf(calls('/sales/conversion-reviews/322/preview/')[0]!)).toEqual({
    merges: [{ parent: 1283, title: '' }],
  });
  const jobs = await screen.findByText(/Birleştirildi: EBT PANEL ×1/);
  expect(
    within(jobs.closest('div')!.parentElement!).getByText('EBT ORTA PANEL'),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /Onayla, İş Emirlerini Oluştur/ }));
  await waitFor(() => expect(calls('/sales/conversion-reviews/322/approve/')).toHaveLength(1));
  expect(bodyOf(calls('/sales/conversion-reviews/322/approve/')[0]!)).toEqual({
    merges: [{ parent: 1283, title: '' }],
  });
});

it('shows no prices, only which kalem carries one', async () => {
  renderWithProviders(<OfferConversionsPage />, {
    route: '/planning/offer-conversions?offer=OF-2026-0315',
  });
  await screen.findByText('Satışın Kalemleri');
  expect(screen.getAllByText('Fiyatlı').length).toBeGreaterThan(0);
  expect(document.body.textContent).not.toMatch(/10[.,]?800/);
});
