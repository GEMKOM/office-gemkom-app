import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, type ApiFetchOptions } from '@/api/client';
import { renderWithProviders } from '@/test/render';
import { DrawingQualityPage } from './DrawingQualityPage';

vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/client')>()),
  apiFetch: vi.fn(),
}));

const row = (code: string, label: string, count: number, unconfirmed: number) => ({
  code,
  label,
  count,
  confirmed: count - unconfirmed,
  unconfirmed,
});

const REPORT = {
  totals: {
    returns: 3,
    design_errors: 2,
    unconfirmed_returns: 1,
    uncategorized_returns: 0,
    unrecorded_revisions: 4,
    requests_pending: 1,
    requests_refused: 0,
    estimated_cost_eur: '500.00',
    hours_lost: '8.00',
    releases: 4,
    approvals: 7,
    approvals_without_checklist: 2,
    timed_approvals: 7,
    median_seconds: 120,
    within_5_minutes: 5,
  },
  by_kind: [row('revision_request', 'Revizyon talebi', 2, 1)],
  by_cause: [
    row('design_error', 'Tasarım hatası', 2, 1),
    row('customer_change', 'Müşteri değişikliği', 1, 0),
  ],
  by_error_type: [row('dimension', 'Ölçü', 2, 1)],
  by_severity: [row('high', 'Yüksek', 3, 1)],
  by_caught_at: [row('manufacturing', 'İmalat', 3, 1)],
  by_releaser: [
    {
      user_id: 11,
      name: 'Tasarımcı Bir',
      releases: 4,
      returns: 3,
      design_errors: 2,
      design_errors_unconfirmed: 1,
    },
  ],
  by_approver: [
    {
      user_id: 12,
      name: 'Onaylayan İki',
      approvals: 5,
      without_checklist: 2,
      design_errors: 2,
      design_errors_unconfirmed: 1,
      timed_approvals: 5,
      median_seconds: 90,
      fastest_seconds: 20,
      within_5_minutes: 4,
    },
  ],
  fastest_approvals: [
    {
      approval_id: 7,
      release_id: 41,
      job_order_no: '293-12',
      revision: 'B2',
      approver_id: 12,
      approver_name: 'Onaylayan İki',
      role: 'design',
      review_round: 2,
      seconds: 20,
      approved_at: '2026-11-01T09:00:20Z',
      has_checklist: false,
    },
  ],
  waiting_external_review: [
    {
      release_id: 55,
      job_order_no: '900-15',
      revision: 'A1',
      released_by_name: 'Tasarımcı Bir',
      submitted_at: '2026-11-05T08:00:00Z',
      reasons: ['Rastgele örneklem'],
      design_approvals_done: true,
      has_external_approval: false,
      waits_for_external_review: true,
    },
  ],
  external_reviewers: ['Dış İnceleyici'],
  sample_percent: 20,
};

const RETURNS = {
  count: 1,
  results: [
    {
      id: 9,
      release: 41,
      job_order_no: '293-12',
      revision: 'B2',
      kind_display: 'Revizyon talebi',
      reason: 'Flanş ölçüsü tutmuyor',
      effective_cause: 'design_error',
      effective_cause_display: 'Tasarım hatası',
      effective_error_type_display: 'Ölçü',
      severity_display: 'Yüksek',
      caught_at_display: 'İmalat',
      released_by_name: 'Tasarımcı Bir',
      is_confirmed: false,
      created_at: '2026-11-03T09:00:00Z',
    },
  ],
};

let canEdit = false;
let reportError: ApiError | null = null;

type Call = { path: string; options: ApiFetchOptions };
const calls = (): Call[] =>
  vi.mocked(apiFetch).mock.calls.map(([path, options]) => ({ path, options: options ?? {} }));
const callsTo = (path: string, method = 'GET') =>
  calls().filter((c) => c.path === path && (c.options.method ?? 'GET') === method);

beforeEach(() => {
  canEdit = false;
  reportError = null;
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation(async (path: string, options: ApiFetchOptions = {}) => {
    const method = options.method ?? 'GET';
    if (path === '/projects/drawing-quality/report/') {
      if (reportError) throw reportError;
      return REPORT;
    }
    if (path === '/projects/drawing-returns/') return RETURNS;
    if (path === '/projects/drawing-quality/settings/' && method === 'GET')
      return { external_sample_percent: 20, can_edit: canEdit };
    if (path === '/projects/drawing-quality/settings/' && method === 'PATCH')
      return { external_sample_percent: 35, can_edit: true };
    throw new Error(`unexpected ${method} ${path}`);
  });
});

const renderPage = (route = '/design/drawing-quality') =>
  renderWithProviders(<DrawingQualityPage />, { route });

describe('DrawingQualityPage', () => {
  it('shows the totals, the breakdowns and who released and approved', async () => {
    renderPage();
    expect(await screen.findByText('Geri Dönen Çizim')).toBeInTheDocument();
    expect(screen.getByText('5 (%71,4)')).toBeInTheDocument();
    expect(screen.getByText(/Nedeni hiç kaydedilmemiş eski revizyon: 4/)).toBeInTheDocument();
    expect(screen.getByText(/Kontrol listesi olmayan onay:\s*2/)).toBeInTheDocument();

    const releaser = screen.getAllByText('Tasarımcı Bir', { selector: 'td' })[0]!.closest('tr')!;
    expect(within(releaser).getByText('%50')).toBeInTheDocument();
    expect(within(releaser).getByText(/1 doğrulanmamış/)).toBeInTheDocument();

    const approver = screen.getAllByText('Onaylayan İki', { selector: 'td' })[0]!.closest('tr')!;
    expect(within(approver).getByText('1 dk')).toBeInTheDocument();
    expect(within(approver).getByText('20 sn')).toBeInTheDocument();
    expect(within(approver).getByText('4 (%80)')).toBeInTheDocument();

    // The fastest approval and the waiting release both lead to the release.
    expect(screen.getByRole('link', { name: '293-12 · B2' })).toHaveAttribute(
      'href',
      '/design/release-approvals?release_id=41',
    );
    expect(screen.getByRole('link', { name: '900-15 · A1' })).toHaveAttribute(
      'href',
      '/design/release-approvals?release_id=55',
    );
    expect(screen.getByText('Dış inceleme bekleniyor')).toBeInTheDocument();
  });

  it('asks the server with the date and job filters from the URL', async () => {
    renderPage('/design/drawing-quality?date_from=2026-11-01&date_to=2026-11-30&job_order=293');
    await screen.findByText('Geri Dönen Çizim');
    expect(callsTo('/projects/drawing-quality/report/')[0]!.options.params).toMatchObject({
      date_from: '2026-11-01',
      date_to: '2026-11-30',
      job_order: '293',
    });
  });

  it('a count opens the returns behind it, with the report filters kept', async () => {
    renderPage('/design/drawing-quality?date_from=2026-11-01');
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Onaylayan İki: onayladığı çizimlerde 2 tasarım hatası',
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: /Geri Dönüşler/ });
    expect(await within(dialog).findByText('Flanş ölçüsü tutmuyor')).toBeInTheDocument();
    expect(within(dialog).getByText('Neden doğrulanmadı')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: '293-12 · B2' })).toHaveAttribute(
      'href',
      '/design/release-approvals?release_id=41',
    );
    expect(callsTo('/projects/drawing-returns/')[0]!.options.params).toMatchObject({
      date_from: '2026-11-01',
      approver: '12',
      cause: 'design_error',
      page: 1,
    });
  });

  it('a breakdown row drills down by its own code', async () => {
    renderPage();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Nerede Fark Edildi: İmalat, 3 geri dönüş' }),
    );
    await screen.findByRole('dialog', { name: /Geri Dönüşler/ });
    await waitFor(() =>
      expect(callsTo('/projects/drawing-returns/')[0]!.options.params).toMatchObject({
        caught_at: 'manufacturing',
      }),
    );
  });

  it('only a superuser can change the sample rate', async () => {
    renderPage();
    const input = await screen.findByLabelText(/Rastgele örneklem oranı/);
    await waitFor(() => expect(input).toHaveValue('20'));
    expect(input).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull();
    expect(screen.getByText(/Dış İnceleyici/)).toBeInTheDocument();
  });

  it('a superuser saves a new sample rate', async () => {
    canEdit = true;
    renderPage();
    const save = await screen.findByRole('button', { name: 'Kaydet' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Rastgele örneklem oranı/), {
      target: { value: '35' },
    });
    fireEvent.click(save);
    await waitFor(() =>
      expect(callsTo('/projects/drawing-quality/settings/', 'PATCH')[0]?.options.body).toEqual({
        external_sample_percent: 35,
      }),
    );
  });

  it('tells someone the API refuses who may see the report', async () => {
    reportError = new ApiError(403, {}, 'Forbidden');
    renderPage();
    expect(
      await screen.findByText(
        'Bu raporu yalnızca süper kullanıcılar ve dış inceleyici yetkisi olanlar görebilir.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Geri Dönen Çizim')).toBeNull();
  });
});

describe('DrawingQualityPage: what the reviews of this change found', () => {
  it('saves no sample rate that was not typed: an emptied field is not 0, 150 is not 100', async () => {
    canEdit = true;
    renderPage();
    const save = await screen.findByRole('button', { name: 'Kaydet' });
    const input = screen.getByLabelText(/Rastgele örneklem oranı/);
    await waitFor(() => expect(input).toHaveValue('20'));

    for (const typed of ['', '150']) {
      fireEvent.change(input, { target: { value: typed } });
      fireEvent.blur(input);
      await waitFor(() => expect(save).toBeEnabled());
      fireEvent.click(save);
      expect(await screen.findByText('0 ile 100 arasında bir tam sayı girin')).toBeInTheDocument();
    }
    expect(callsTo('/projects/drawing-quality/settings/', 'PATCH')).toHaveLength(0);

    // Zero typed on purpose is a real choice: it switches the sample off.
    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.click(save);
    await waitFor(() =>
      expect(callsTo('/projects/drawing-quality/settings/', 'PATCH')[0]?.options.body).toEqual({
        external_sample_percent: 0,
      }),
    );
  });

  it('says it is loading instead of showing an empty page', async () => {
    let finish: (value: unknown) => void = () => {};
    const usual = vi.mocked(apiFetch).getMockImplementation()!;
    vi.mocked(apiFetch).mockImplementation(async (path: string, options: ApiFetchOptions = {}) =>
      path === '/projects/drawing-quality/report/'
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : usual(path, options),
    );
    renderPage();
    expect(await screen.findByText('Rapor yükleniyor…')).toBeInTheDocument();
    finish(REPORT);
    expect(await screen.findByText('Geri Dönen Çizim')).toBeInTheDocument();
    expect(screen.queryByText('Rapor yükleniyor…')).toBeNull();
  });

  it('an error type row lists design errors only', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /^Hata Türü: / }));
    await screen.findByRole('dialog', { name: /Geri Dönüşler/ });
    await waitFor(() =>
      expect(callsTo('/projects/drawing-returns/')[0]!.options.params).toMatchObject({
        cause: 'design_error',
      }),
    );
    expect(callsTo('/projects/drawing-returns/')[0]!.options.params).toHaveProperty('error_type');
  });

  it('steps back when a correction empties the last page of a list', async () => {
    const usual = vi.mocked(apiFetch).getMockImplementation()!;
    vi.mocked(apiFetch).mockImplementation(async (path: string, options: ApiFetchOptions = {}) => {
      if (path === '/projects/drawing-returns/') {
        const page = Number((options.params as { page?: number } | undefined)?.page ?? 1);
        if (page > 1) throw new ApiError(404, { detail: 'Geçersiz sayfa.' }, 'Geçersiz sayfa.');
        return { ...RETURNS, count: 21 };
      }
      return usual(path, options);
    });
    renderPage();
    fireEvent.click(await screen.findByText('Geri Dönen Çizim'));
    const dialog = await screen.findByRole('dialog', { name: /Geri Dönüşler/ });
    fireEvent.click(await within(dialog).findByRole('button', { name: '2' }));
    // Page 2 was asked for and is gone; the list is back on page 1.
    await waitFor(() => {
      const pages = callsTo('/projects/drawing-returns/').map(
        (c) => (c.options.params as { page: number }).page,
      );
      expect(pages).toContain(2);
      expect(within(dialog).getByRole('button', { name: '1' })).toHaveAttribute(
        'aria-current',
        'page',
      );
    });
  });

  it('says which days each column counts, and that a reason is "doğrulanmış", not "onaylanmış"', async () => {
    renderPage();
    expect(await screen.findByText(/bu yüzden oran %100'ü geçebilir/)).toBeInTheDocument();
    expect(screen.getByText(/onayın kendisi daha önce verilmiş olabilir/)).toBeInTheDocument();
    expect(screen.getAllByText('Nedeni Doğrulanmamış').length).toBeGreaterThan(0);
    expect(screen.queryByText(/onaylanmamış/i)).toBeNull();
  });
});
