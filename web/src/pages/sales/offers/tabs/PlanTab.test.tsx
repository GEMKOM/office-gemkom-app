import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { issueOfferPlanLink } from '@/api/sales/offerPlan';
import { theme } from '@/theme';
import { LinksPanel } from './PlanTab';

vi.mock('@/api/sales/offerPlan', () => ({
  issueOfferPlanLink: vi.fn(),
  revokeOfferPlanLink: vi.fn(),
  offerPlanShareUrl: (token: string) => `https://ofis.test/sales/offer-plan/?share=${token}`,
  offerPlanLinksQueryOptions: (offerId: number) => ({
    queryKey: ['sales', 'offers', offerId, 'plan', 'links'],
    queryFn: async () => [],
  }),
}));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(issueOfferPlanLink).mockReset();
  vi.mocked(issueOfferPlanLink).mockResolvedValue({
    token: 'tok',
    offer_id: 7,
    options: {},
    created_at: '',
    expires_at: '2027-01-01T00:00:00Z',
    revoked_at: null,
    view_count: 0,
    last_viewed_at: null,
    active: true,
  });
});

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MantineProvider theme={theme}>
      <QueryClientProvider client={client}>
        <LinksPanel offerId={7} planSaved dirty={false} language="en" />
      </QueryClientProvider>
    </MantineProvider>,
  );
}

describe('Plan tab: making a customer link', () => {
  it('sends the fields left out, week-only dates and the table view', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /Bağlantı oluştur/ }));
    fireEvent.click(await screen.findByLabelText('Sorumlu'));
    fireEvent.click(screen.getByLabelText('Satır açıklamaları'));
    fireEvent.click(screen.getByText("Hafta (H20 '27)"));
    fireEvent.click(screen.getByText('Yalnız tablo'));
    fireEvent.click(screen.getByText('Oluştur ve kopyala'));
    await waitFor(() => expect(issueOfferPlanLink).toHaveBeenCalled());
    expect(vi.mocked(issueOfferPlanLink).mock.calls[0]![1]).toEqual({
      days: 14,
      language: 'en',
      hidden: ['responsible', 'note'],
      dates: 'week',
      view: 'table',
    });
    // The next link starts from this choice.
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem('gk.offerPlan.linkOptions') ?? '{}')).toMatchObject({
        dates: 'week',
        view: 'table',
      }),
    );
  });
});
