import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { apiFetch } from '@/api/client';
import type { OfferDetail } from '@/api/sales/offers';
import { renderWithProviders } from '@/test/render';
import { ConsultationsTab } from './ConsultationsTab';

vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/client')>()),
  apiFetch: vi.fn(),
}));

const OFFER = { id: 5, offer_no: 'OF-2026-0375', status: 'consultation' } as unknown as OfferDetail;

function LocationProbe() {
  return <div data-testid="location">{useLocation().search}</div>;
}

beforeEach(() => {
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation(async (path: string) => {
    if (path === '/sales/offers/5/consultations/') return [];
    if (path === '/sales/offers/5/consultations/8378/') {
      return { id: 8378, title: 'TUNDISH', discussion_topic: { id: 2455 } };
    }
    if (path === '/projects/discussion-topics/2455/comments/') {
      return [{ id: 1, content: 'Müşteri ismi nedir?', created_by_name: 'Cemalettin Koç' }];
    }
    throw new Error(`unexpected ${path}`);
  });
});

it("opens the comments of the consultation a notification links to (?consult_task=)", async () => {
  renderWithProviders(
    <>
      <ConsultationsTab offer={OFFER} />
      <LocationProbe />
    </>,
    { route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations&consult_task=8378' },
  );

  const dialog = await screen.findByRole('dialog', { name: 'TUNDISH - Yorumlar' });
  expect(await within(dialog).findByText('Müşteri ismi nedir?')).toBeInTheDocument();

  // Closing drops the parameter, so the offer does not reopen the comments.
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await waitFor(() => expect(screen.getByTestId('location')).not.toHaveTextContent('consult_task'));
  expect(screen.getByTestId('location')).toHaveTextContent('tab=consultations');
});

it('opens no comments without the parameter', async () => {
  renderWithProviders(<ConsultationsTab offer={OFFER} />, {
    route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations',
  });
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/sales/offers/5/consultations/', expect.anything()));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
