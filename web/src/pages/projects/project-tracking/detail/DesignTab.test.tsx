import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, type ApiFetchOptions } from '@/api/client';
import { pickShape as pickOption } from '@/test/plateShape';
import { renderWithProviders } from '@/test/render';
import { DesignTab } from './DesignTab';

vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/client')>()),
  apiFetch: vi.fn(),
}));

const RELEASE = {
  id: 40,
  revision_code: 'A1',
  revision_number: 1,
  status: 'released',
  status_display: 'Yayınlandı',
  released_by_name: 'Tasarımcı',
  released_at: '2026-11-01T09:00:00Z',
  folder_path: 'C:\\X',
};

const posts = () =>
  vi
    .mocked(apiFetch)
    .mock.calls.filter(([, options]) => options?.method === 'POST')
    .map(([path, options]) => ({ path, body: options?.body }));

// The form's reason field grows with its text and listens for font loads to
// re-measure; jsdom has no document.fonts.
Object.defineProperty(document, 'fonts', {
  configurable: true,
  value: { addEventListener: () => {}, removeEventListener: () => {} },
});

beforeEach(() => {
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation(async (path: string, options: ApiFetchOptions = {}) => {
    if (path === '/projects/drawing-releases/current/') return RELEASE;
    if (path === '/projects/drawing-releases/') return [RELEASE];
    if (path === '/projects/drawing-releases/40/request_revision/' && options.method === 'POST')
      return {};
    throw new Error(`unexpected ${options.method ?? 'GET'} ${path}`);
  });
});

describe('DesignTab: Revizyon İste', () => {
  it('asks why the drawing comes back before the request is sent', async () => {
    renderWithProviders(<DesignTab jobNo="254-01" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Revizyon İste' }));
    const dialog = await screen.findByRole('dialog', { name: 'Revizyon İste' });
    fireEvent.change(within(dialog).getByLabelText(/Revizyon Nedeni/), {
      target: { value: 'Delik çapı montajda tutmadı' },
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
    expect(await within(dialog).findByText('Neden türü seçilmelidir')).toBeInTheDocument();
    expect(within(dialog).getByText('Önem derecesi seçilmelidir')).toBeInTheDocument();
    expect(within(dialog).getByText('Nerede fark edildiği seçilmelidir')).toBeInTheDocument();
    expect(posts()).toHaveLength(0);

    await pickOption(dialog, 'Neden Türü', 'Tasarım hatası');
    await pickOption(dialog, 'Hata Türü', 'Ölçü');
    await pickOption(dialog, 'Önem Derecesi', 'Yüksek');
    await pickOption(dialog, 'Nerede Fark Edildi', 'Saha');
    fireEvent.change(within(dialog).getByLabelText(/Kaybedilen Süre/), { target: { value: '6' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(posts()).toEqual([
        {
          path: '/projects/drawing-releases/40/request_revision/',
          body: {
            reason: 'Delik çapı montajda tutmadı',
            cause: 'design_error',
            error_type: 'dimension',
            severity: 'high',
            caught_at: 'site',
            hours_lost: '6',
          },
        },
      ]),
    );
  });

  it('changing the cause away from a design error drops the error type', async () => {
    renderWithProviders(<DesignTab jobNo="254-01" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Revizyon İste' }));
    const dialog = await screen.findByRole('dialog', { name: 'Revizyon İste' });
    fireEvent.change(within(dialog).getByLabelText(/Revizyon Nedeni/), {
      target: { value: 'Müşteri istedi' },
    });
    await pickOption(dialog, 'Neden Türü', 'Tasarım hatası');
    await pickOption(dialog, 'Hata Türü', 'Kaynak');
    await pickOption(dialog, 'Neden Türü', 'Müşteri değişikliği');
    expect(within(dialog).queryByRole('combobox', { name: 'Hata Türü' })).toBeNull();
    await pickOption(dialog, 'Önem Derecesi', 'Düşük');
    await pickOption(dialog, 'Nerede Fark Edildi', 'Planlama');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(posts()[0]?.body).toEqual({
        reason: 'Müşteri istedi',
        cause: 'customer_change',
        severity: 'low',
        caught_at: 'planning',
      }),
    );
  });
});
