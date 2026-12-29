import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { apiFetch } from '@/api/client';
import type { OfferDetail } from '@/api/sales/offers';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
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

it('counts the comments and goes to them only when a notification opened the window', async () => {
  const scrollIntoView = vi.fn();
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = scrollIntoView;
  try {
    // From the row button: the window starts at the top.
    listReturns([TASK]);
    const first = renderWithProviders(<ConsultationsTab offer={OFFER} />, {
      route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations',
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Detay ve Yorumlar' }));
    expect(await screen.findByRole('heading', { name: 'Yorumlar (1)' })).toBeInTheDocument();
    expect(scrollIntoView).not.toHaveBeenCalled();
    first.unmount();

    // From a comment notification's link: the discussion is brought into view.
    renderWithProviders(<ConsultationsTab offer={OFFER} />, {
      route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations&consult_task=8378',
    });
    const heading = await screen.findByRole('heading', { name: 'Yorumlar (1)' });
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
    expect(scrollIntoView.mock.contexts[0]).toContainElement(heading);
  } finally {
    Element.prototype.scrollIntoView = original;
  }
});

it('shows the saved note at once after Düzenle, in the window and in the next Düzenle', async () => {
  listReturns([TASK]);
  const base = vi.mocked(apiFetch).getMockImplementation()!;
  let saved = false;
  vi.mocked(apiFetch).mockImplementation(async (path: string, options?: { method?: string }) => {
    if (path === '/sales/offers/5/files/') return [];
    if (path === '/sales/offers/5/consultations/8378/') {
      if (options?.method === 'PATCH') {
        saved = true;
        return { ...TASK, description: 'YENİ NOT', discussion_topic: { id: 2455 } };
      }
      // After the save the server is slow: the window must not wait for it.
      if (saved) return new Promise(() => {});
    }
    return (base as (...args: unknown[]) => Promise<unknown>)(path, options);
  });
  renderWithProviders(<ConsultationsTab offer={OFFER} />, {
    route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations',
  });

  // The window has been open once, so an older copy of the task is kept.
  fireEvent.click(await screen.findByRole('button', { name: 'Detay ve Yorumlar' }));
  const before = await screen.findByRole('dialog', { name: 'TUNDISH - Danışma Detayı' });
  fireEvent.keyDown(before, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
  const form = await screen.findByRole('dialog', { name: 'Danışma Görevini Düzenle' });
  fireEvent.change(within(form).getByLabelText('Notlar'), { target: { value: 'YENİ NOT' } });
  fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  fireEvent.click(screen.getByRole('button', { name: 'Detay ve Yorumlar' }));
  const after = await screen.findByRole('dialog', { name: 'TUNDISH - Danışma Detayı' });
  expect(within(after).getByRole('region', { name: 'Danışma Notu' })).toHaveTextContent('YENİ NOT');
  expect(within(after).getByRole('status')).toHaveTextContent('Güncelleniyor');
  fireEvent.keyDown(after, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  // The form too: saving it again must not send the old note back.
  fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
  const again = await screen.findByRole('dialog', { name: 'Danışma Görevini Düzenle' });
  expect(within(again).getByLabelText('Notlar')).toHaveValue('YENİ NOT');
});

it('stays open with what it has when a refresh fails, and opens again afterwards', async () => {
  listReturns([TASK]);
  const base = vi.mocked(apiFetch).getMockImplementation()!;
  let fail = false;
  vi.mocked(apiFetch).mockImplementation(async (path: string, ...rest: unknown[]) => {
    if (fail && path === '/sales/offers/5/consultations/8378/') throw new Error('502');
    return (base as (...args: unknown[]) => Promise<unknown>)(path, ...rest);
  });
  renderWithProviders(<ConsultationsTab offer={OFFER} />, {
    route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations',
  });
  const open = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Detay ve Yorumlar' }));
    return screen.findByRole('dialog', { name: 'TUNDISH - Danışma Detayı' });
  };
  const close = async (dialog: HTMLElement) => {
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  };

  await close(await open());

  // The server fails once: the earlier copy stays on screen and says it may be old.
  fail = true;
  const stale = await open();
  expect(await within(stale).findByRole('alert')).toHaveTextContent('Son hali alınamadı');
  expect(within(stale).getByRole('region', { name: 'Yanıt Notu' })).toHaveTextContent(
    'Çizimler incelendi, uygundur.',
  );
  await close(stale);

  // Healthy again: the window opens and the warning is gone.
  fail = false;
  const fresh = await open();
  await waitFor(() => expect(within(fresh).queryByRole('alert')).not.toBeInTheDocument());
  expect(within(fresh).getByRole('region', { name: 'Yanıt Notu' })).toBeInTheDocument();
});

it('closes with a message when the consultation cannot be loaded at all', async () => {
  const error = vi.spyOn(notify, 'error').mockImplementation(() => '');
  listReturns([{ ...TASK, id: 9999 }]);
  renderWithProviders(<ConsultationsTab offer={OFFER} />, {
    route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations',
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Detay ve Yorumlar' }));
  await waitFor(() =>
    expect(error).toHaveBeenCalledWith('unexpected /sales/offers/5/consultations/9999/'),
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('asks the server again on each opening, also while the earlier copy still counts as fresh', async () => {
  listReturns([TASK]);
  const { queryClient } = renderWithProviders(<ConsultationsTab offer={OFFER} />, {
    route: '/sales/offers?offer_no=OF-2026-0375&tab=consultations',
  });
  // As in the app, where a loaded record counts as fresh for 30 seconds.
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 30_000 } });
  const taskLoads = () =>
    vi
      .mocked(apiFetch)
      .mock.calls.filter(([path]) => path === '/sales/offers/5/consultations/8378/').length;

  fireEvent.click(await screen.findByRole('button', { name: 'Detay ve Yorumlar' }));
  const first = await screen.findByRole('dialog', { name: 'TUNDISH - Danışma Detayı' });
  expect(taskLoads()).toBe(1);
  fireEvent.keyDown(first, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  // The department may have answered in the meantime.
  fireEvent.click(screen.getByRole('button', { name: 'Detay ve Yorumlar' }));
  await screen.findByRole('dialog', { name: 'TUNDISH - Danışma Detayı' });
  await waitFor(() => expect(taskLoads()).toBe(2));
});
