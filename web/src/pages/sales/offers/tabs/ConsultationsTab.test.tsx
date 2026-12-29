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

const LONG_NOTE =
  'Kaynaklı gövde için malzeme listesi ve boya şartnamesi ektedir. Ölçüler müşteri çizimine göredir, ' +
  'toleranslar ikinci sayfadadır.\nTermin için ayrıca bilgi verilecektir.';

const file = (id: number, filename: string) => ({
  id,
  filename,
  file_url: `https://files.test/${filename}`,
  file_size: 2048,
});

/** One consultation as the list and the detail endpoint both return it. */
const TASK = {
  id: 8378,
  title: 'TUNDISH',
  department: 'design',
  department_display: 'Dizayn',
  status: 'completed',
  assigned_to_name: 'Ayşe Yılmaz',
  target_completion_date: '2026-12-30',
  description: LONG_NOTE,
  notes: 'Çizimler incelendi, uygundur.',
  shared_files: [file(1, 'sartname.pdf'), file(2, 'cizim-1.dwg'), file(3, 'cizim-2.dwg')],
  completion_files: [file(4, 'yanit.xlsx')],
};

beforeEach(() => {
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation(async (path: string) => {
    if (path === '/sales/offers/5/consultations/') return [];
    if (path === '/sales/offers/5/consultations/8378/') {
      return { ...TASK, discussion_topic: { id: 2455 } };
    }
    if (path === '/sales/offers/5/consultations/8400/') {
      return { ...TASK, id: 8400, title: 'POTA', discussion_topic: null };
    }
    if (path === '/projects/discussion-topics/2455/comments/') {
      return [{ id: 1, content: 'Müşteri ismi nedir?', created_by_name: 'Cemalettin Koç' }];
    }
    throw new Error(`unexpected ${path}`);
  });
});

function listReturns(tasks: unknown[]) {
  const fallback = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation(async (path: string, ...rest: unknown[]) => {
    if (path === '/sales/offers/5/consultations/') {
      return [{ department: 'design', department_display: 'Dizayn', tasks }];
    }
    return (fallback as (...args: unknown[]) => Promise<unknown>)(path, ...rest);
  });
}

it('keeps a row short: one file link and "+N" for the rest, the note on one clipped line', async () => {
  listReturns([TASK]);
  renderWithProviders(<ConsultationsTab offer={OFFER} />, {
    route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations',
  });

  const row = (await screen.findByText('TUNDISH')).closest('tr')!;
  // Three shared files: the first is a link, the other two are counted and named on hover.
  const links = within(row).getAllByRole('link');
  expect(links.map((a) => a.textContent)).toEqual(['sartname.pdf', 'yanit.xlsx']);
  expect(links[0]).toHaveAttribute('href', 'https://files.test/sartname.pdf');
  const more = within(row).getByLabelText('ve 2 dosya daha');
  expect(more).toHaveTextContent('+2');
  expect(more).toHaveAttribute('title', 'cizim-1.dwg\ncizim-2.dwg');
  expect(within(row).queryByText('cizim-1.dwg')).not.toBeInTheDocument();
  // The note keeps its whole text for the hover (CSS cuts what does not fit).
  expect(within(row).getByText(/^Kaynaklı gövde/)).toHaveAttribute('title', LONG_NOTE);
  // Clicking a file link does not open the detail window.
  fireEvent.click(links[0]!);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('shows everything sent to the department and its answer in one window', async () => {
  listReturns([TASK]);
  renderWithProviders(<ConsultationsTab offer={OFFER} />, {
    route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations',
  });

  fireEvent.click(await screen.findByRole('button', { name: 'Detay ve Yorumlar' }));
  const dialog = await screen.findByRole('dialog', { name: 'TUNDISH - Danışma Detayı' });

  // The request: the whole note with its line break, and every shared file by name.
  const note = within(dialog).getByRole('region', { name: 'Danışma Notu' });
  expect(note).toHaveTextContent('toleranslar ikinci sayfadadır.');
  expect(note).toHaveTextContent('Termin için ayrıca bilgi verilecektir.');
  for (const name of ['sartname.pdf', 'cizim-1.dwg', 'cizim-2.dwg']) {
    expect(within(dialog).getByRole('button', { name })).toBeInTheDocument();
  }
  // The answer: the reply note and the reply file.
  expect(within(dialog).getByRole('region', { name: 'Yanıt Notu' })).toHaveTextContent(
    'Çizimler incelendi, uygundur.',
  );
  expect(within(dialog).getByRole('button', { name: 'yanit.xlsx' })).toBeInTheDocument();
  // Who and when.
  expect(within(dialog).getByText('Ayşe Yılmaz')).toBeInTheDocument();
  expect(within(dialog).getByText('Tamamlandı')).toBeInTheDocument();
  // And the discussion, as before.
  expect(await within(dialog).findByText('Müşteri ismi nedir?')).toBeInTheDocument();
});

it('opens the same window from a click on the row', async () => {
  listReturns([TASK]);
  renderWithProviders(<ConsultationsTab offer={OFFER} />, {
    route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations',
  });
  fireEvent.click(await screen.findByText('Dizayn'));
  expect(
    await screen.findByRole('dialog', { name: 'TUNDISH - Danışma Detayı' }),
  ).toBeInTheDocument();
});

it('still shows the request and the answer when the task has no discussion topic', async () => {
  listReturns([{ ...TASK, id: 8400, title: 'POTA' }]);
  renderWithProviders(<ConsultationsTab offer={OFFER} />, {
    route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations',
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Detay ve Yorumlar' }));
  const dialog = await screen.findByRole('dialog', { name: 'POTA - Danışma Detayı' });
  expect(within(dialog).getByRole('region', { name: 'Yanıt Notu' })).toHaveTextContent(
    'Çizimler incelendi, uygundur.',
  );
  expect(within(dialog).getByText('Bu görev için tartışma konusu bulunamadı.')).toBeInTheDocument();
});

it('says so when there is no note, no reply and no file yet', async () => {
  const empty = {
    ...TASK,
    status: 'pending',
    description: '',
    notes: '',
    shared_files: [],
    completion_files: [],
  };
  vi.mocked(apiFetch).mockImplementation(async (path: string) => {
    if (path === '/sales/offers/5/consultations/') {
      return [{ department: 'design', department_display: 'Dizayn', tasks: [empty] }];
    }
    if (path === '/sales/offers/5/consultations/8378/')
      return { ...empty, discussion_topic: { id: 2455 } };
    if (path === '/projects/discussion-topics/2455/comments/') return [];
    throw new Error(`unexpected ${path}`);
  });
  renderWithProviders(<ConsultationsTab offer={OFFER} />, {
    route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations',
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Detay ve Yorumlar' }));
  const dialog = await screen.findByRole('dialog', { name: 'TUNDISH - Danışma Detayı' });
  expect(within(dialog).getByText('Not yazılmamış.')).toBeInTheDocument();
  expect(within(dialog).getByText('Henüz yanıt notu yok.')).toBeInTheDocument();
  expect(within(dialog).getByText('Paylaşılan dosya yok.')).toBeInTheDocument();
  expect(within(dialog).getByText('Henüz yanıt dosyası yok.')).toBeInTheDocument();
  expect(await within(dialog).findByText('Henüz yorum yok.')).toBeInTheDocument();
});

it('opens the detail window of the consultation a notification links to (?consult_task=)', async () => {
  renderWithProviders(
    <>
      <ConsultationsTab offer={OFFER} />
      <LocationProbe />
    </>,
    { route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations&consult_task=8378' },
  );

  const dialog = await screen.findByRole('dialog', { name: 'TUNDISH - Danışma Detayı' });
  expect(await within(dialog).findByText('Müşteri ismi nedir?')).toBeInTheDocument();

  // Closing drops the parameter, so the offer does not reopen the window.
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await waitFor(() => expect(screen.getByTestId('location')).not.toHaveTextContent('consult_task'));
  expect(screen.getByTestId('location')).toHaveTextContent('tab=consultations');
});

it('opens no window without the parameter', async () => {
  renderWithProviders(<ConsultationsTab offer={OFFER} />, {
    route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations',
  });
  await waitFor(() =>
    expect(apiFetch).toHaveBeenCalledWith('/sales/offers/5/consultations/', expect.anything()),
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
