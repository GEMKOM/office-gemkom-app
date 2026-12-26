import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, type ApiFetchOptions } from '@/api/client';
import { pickShape as pickOption } from '@/test/plateShape';
import { renderWithProviders } from '@/test/render';
import { notify } from '@/ui';
import { ReleaseApprovalsPage } from './ReleaseApprovalsPage';

vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/client')>()),
  apiFetch: vi.fn(),
  apiUpload: vi.fn(),
}));
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 7, username: 'ben' } }) }));

const PENDING = [
  {
    id: 41,
    job_order_no: '293-12',
    job_order_title: 'COPPER PANEL',
    revision_code: 'B2',
    released_by_name: 'Ayşe Yılmaz',
    folder_path: '\\\\nas\\cizim\\293-12\\B2',
    changelog: 'Flanş delikleri güncellendi',
    status: 'pending_approval',
    status_display: 'İnceleme Bekliyor',
    approval_state: { approval_count: 1, required_count: 2 },
    released_at: '2026-11-01T09:00:00Z',
    can_approve: true,
    release_topic_id: 77,
  },
];

const COMPLETED = {
  count: 1,
  results: [
    {
      id: 40,
      job_order_no: '290-01',
      revision_code: 'A1',
      status: 'released',
      status_display: 'Yayınlandı',
      reviewers_summary: 'Caner Şahin (Olumlu), Ben (Olumlu)',
      review_completed_at: '2026-10-28T10:00:00Z',
    },
  ],
};

let approveResponse: { message?: string; published?: boolean } = {
  message: 'Değerlendirmeniz kaydedildi',
  published: false,
};
/** What the release's own page adds to its list row: the user's vote roles, rounds, returns. */
let detailExtra: Record<string, unknown> = {};

const CHECKLIST = [
  'Ölçüler',
  'Toleranslar',
  'Malzeme',
  'Malzeme listesi (BOM)',
  'Kaynak sembolleri',
  'Karşı parçalarla uyum',
];

/** Answers one checklist item in the approval window. */
function answer(dialog: HTMLElement, item: string, choice: 'Kontrol edildi' | 'Bu çizimde yok') {
  const group = within(dialog).getByRole('radiogroup', { name: item });
  fireEvent.click(within(group).getByRole('radio', { name: choice }));
}

type Call = { path: string; options: ApiFetchOptions };
const calls = (): Call[] =>
  vi.mocked(apiFetch).mock.calls.map(([path, options]) => ({ path, options: options ?? {} }));
const callsTo = (path: string, method = 'GET') =>
  calls().filter((c) => c.path === path && (c.options.method ?? 'GET') === method);

function LocationProbe() {
  return <div data-testid="location">{useLocation().search}</div>;
}

beforeEach(() => {
  approveResponse = { message: 'Değerlendirmeniz kaydedildi', published: false };
  detailExtra = {};
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation(async (path: string, options: ApiFetchOptions = {}) => {
    const method = options.method ?? 'GET';
    if (path === '/projects/drawing-releases/pending_approvals/') return PENDING;
    if (path === '/projects/drawing-releases/completed_reviews/') return COMPLETED;
    if (path === '/projects/drawing-releases/41/') return { ...PENDING[0], ...detailExtra };
    if (path === '/projects/drawing-releases/41/set_external_review/' && method === 'POST')
      return { message: 'Dış inceleme zorunluluğu kaldırıldı.', published: false };
    if (path === '/projects/drawing-returns/9/confirm/' && method === 'POST') return { id: 9 };
    if (path === '/projects/drawing-releases/41/approve/' && method === 'POST')
      return approveResponse;
    if (path === '/projects/drawing-releases/41/reject/' && method === 'POST') return {};
    if (path === '/projects/discussion-topics/77/')
      return { id: 77, title: 'Rev B2', content: 'Lütfen **flanşlara** bakın' };
    if (path === '/projects/discussion-topics/77/comments/') return [];
    if (path === '/users/dropdown/')
      return [{ id: 1, username: 'caner', full_name: 'Caner Şahin' }];
    if (path === '/organization/groups/') return [];
    throw new Error(`unexpected ${method} ${path}`);
  });
});

function renderPage(route = '/design/release-approvals') {
  return renderWithProviders(
    <ModalsProvider>
      <ReleaseApprovalsPage />
      <LocationProbe />
    </ModalsProvider>,
    { route },
  );
}

describe('ReleaseApprovalsPage', () => {
  it('lists the releases waiting for review with their progress', async () => {
    renderPage();
    expect(await screen.findByText('Flanş delikleri güncellendi')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Olumlu' })).toBeInTheDocument();
    expect(callsTo('/projects/drawing-releases/completed_reviews/')).toHaveLength(0);
  });

  it('the history tab keeps its state in the URL and asks the server with the legacy defaults', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('tab', { name: /Tamamlanan/ }));
    expect(await screen.findByText('Caner Şahin (Olumlu), Ben (Olumlu)')).toBeInTheDocument();
    expect(screen.getByTestId('location').textContent).toContain('tab=completed');
    expect(
      callsTo('/projects/drawing-releases/completed_reviews/')[0]!.options.params,
    ).toMatchObject({
      status__in: 'released,rejected',
      ordering: '-review_completed_at',
      page: 1,
      page_size: 20,
    });
  });

  it('opens a release from ?release_id= with its discussion', async () => {
    renderPage('/design/release-approvals?release_id=41');
    const dialog = await screen.findByRole('dialog', { name: '293-12 — Rev.B2' });
    expect(within(dialog).getByText('1/2')).toBeInTheDocument();
    expect((await within(dialog).findByText('flanşlara')).tagName).toBe('STRONG');
    expect(within(dialog).getByRole('textbox', { name: 'Yorum' })).toBeInTheDocument();
  });

  it('approving asks for every checklist item and sends the answers with the vote', async () => {
    const success = vi.spyOn(notify, 'success');
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Olumlu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Olumlu Değerlendirme' });

    // Five of six answered: nothing is sent, and the missing one is pointed out.
    for (const item of CHECKLIST.slice(0, 5)) answer(dialog, item, 'Kontrol edildi');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Olumlu Değerlendir' }));
    expect(await within(dialog).findByText('Bu madde yanıtlanmalıdır')).toBeInTheDocument();
    expect(callsTo('/projects/drawing-releases/41/approve/', 'POST')).toHaveLength(0);

    answer(dialog, 'Karşı parçalarla uyum', 'Bu çizimde yok');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Olumlu Değerlendir' }));
    await waitFor(() => expect(success).toHaveBeenCalledWith('Değerlendirmeniz kaydedildi'));
    const sent = callsTo('/projects/drawing-releases/41/approve/', 'POST');
    expect(sent).toHaveLength(1);
    // No role: only someone who can choose sends one.
    expect(sent[0]!.options.body).toEqual({
      checklist: {
        dimensions: 'checked',
        tolerances: 'checked',
        material: 'checked',
        bom: 'checked',
        weld_symbols: 'checked',
        mating_fit: 'na',
      },
    });
  });

  it('there is no way to answer the whole checklist at once', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Olumlu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Olumlu Değerlendirme' });
    expect(within(dialog).getAllByRole('radiogroup')).toHaveLength(6);
    expect(within(dialog).getAllByRole('radio')).toHaveLength(12);
    expect(within(dialog).queryAllByRole('radio', { checked: true })).toHaveLength(0);
    expect(within(dialog).queryByRole('button', { name: /tümü|hepsi/i })).toBeNull();
  });

  it('a superuser chooses what the vote counts as, opening on the external review', async () => {
    detailExtra = { vote_roles: ['external', 'design'], external_review_required: true };
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Olumlu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Olumlu Değerlendirme' });
    const role = await within(dialog).findByRole('radiogroup', {
      name: 'Bu onay ne olarak sayılsın?',
    });
    expect(within(role).getByRole('radio', { name: 'Dış inceleme' })).toBeChecked();
    fireEvent.click(within(role).getByRole('radio', { name: 'Tasarım onayı' }));
    for (const item of CHECKLIST) answer(dialog, item, 'Kontrol edildi');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Olumlu Değerlendir' }));
    await waitFor(() =>
      expect(
        callsTo('/projects/drawing-releases/41/approve/', 'POST')[0]?.options.body,
      ).toMatchObject({ role: 'design' }),
    );
  });

  it('an external reviewer is told the approval is not a design approval', async () => {
    detailExtra = { vote_roles: ['external'] };
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Olumlu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Olumlu Değerlendirme' });
    expect(
      await within(dialog).findByText(
        /dış inceleme olarak kaydedilir; iki tasarım onayından biri sayılmaz/,
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('radiogroup', { name: /ne olarak sayılsın/ })).toBeNull();
  });

  it('rejecting needs a reason and the return categories', async () => {
    renderPage('/design/release-approvals?release_id=41');
    const dialog = await screen.findByRole('dialog', { name: '293-12 — Rev.B2' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reddet' }));
    const reject = await screen.findByRole('dialog', { name: 'Yayını Reddet' });
    fireEvent.click(within(reject).getByRole('button', { name: 'Reddet' }));
    expect(await within(reject).findByText('Reddetme nedeni gereklidir')).toBeInTheDocument();
    fireEvent.change(within(reject).getByLabelText(/Reddetme Nedeni/), {
      target: { value: 'Ölçü hatası' },
    });

    // A reason alone is not enough: cause and severity are asked for.
    fireEvent.click(within(reject).getByRole('button', { name: 'Reddet' }));
    expect(await within(reject).findByText('Neden türü seçilmelidir')).toBeInTheDocument();
    expect(within(reject).getByText('Önem derecesi seçilmelidir')).toBeInTheDocument();
    expect(callsTo('/projects/drawing-releases/41/reject/', 'POST')).toHaveLength(0);

    // A design error also asks which kind.
    await pickOption(reject, 'Neden Türü', 'Tasarım hatası');
    await pickOption(reject, 'Önem Derecesi', 'Yüksek');
    fireEvent.click(within(reject).getByRole('button', { name: 'Reddet' }));
    expect(await within(reject).findByText('Hata türü seçilmelidir')).toBeInTheDocument();
    await pickOption(reject, 'Hata Türü', 'Tolerans');
    fireEvent.change(within(reject).getByLabelText(/Tahmini Maliyet/), {
      target: { value: '250' },
    });

    fireEvent.click(within(reject).getByRole('button', { name: 'Reddet' }));
    await waitFor(() =>
      expect(callsTo('/projects/drawing-releases/41/reject/', 'POST')[0]?.options.body).toEqual({
        reason: 'Ölçü hatası',
        cause: 'design_error',
        error_type: 'tolerance',
        severity: 'high',
        // A rejection in review was caught at the design review.
        caught_at: 'design_review',
        estimated_cost_eur: '250',
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('location').textContent).not.toContain('release_id'),
    );
  });

  it('shows every round of the review, the old votes marked as not counting', async () => {
    detailExtra = {
      review_round: 2,
      review_rounds: [
        {
          round: 1,
          is_current: false,
          submitted_at: '2026-11-01T09:00:00Z',
          submitted_at_reliable: true,
          submitted_by_name: 'Ayşe Yılmaz',
          approvals: [
            {
              id: 1,
              approver_name: 'Caner Şahin',
              decision: 'approved',
              decision_display: 'Olumlu',
              role: 'design',
              role_display: 'Tasarım onayı',
              created_at: '2026-11-01T09:02:00Z',
              seconds_from_submission: 120,
              checklist: null,
            },
            {
              id: 2,
              approver_name: 'Deniz Kaya',
              decision: 'rejected',
              decision_display: 'Reddedildi',
              role: 'design',
              role_display: 'Tasarım onayı',
              created_at: '2026-11-01T12:00:00Z',
              seconds_from_submission: 10800,
            },
          ],
        },
        {
          round: 2,
          is_current: true,
          submitted_at: '2026-11-02T08:00:00Z',
          submitted_at_reliable: true,
          submitted_by_name: 'Ayşe Yılmaz',
          approvals: [],
        },
      ],
    };
    renderPage('/design/release-approvals?release_id=41');
    const dialog = await screen.findByRole('dialog', { name: '293-12 — Rev.B2' });
    expect(await within(dialog).findByText('1. tur')).toBeInTheDocument();
    expect(within(dialog).getByText('Önceki tur, sayılmaz')).toBeInTheDocument();
    expect(within(dialog).getByText('2. tur')).toBeInTheDocument();
    expect(within(dialog).getByText('Güncel')).toBeInTheDocument();
    const firstVote = within(dialog).getByText('Caner Şahin').closest('tr')!;
    expect(within(firstVote).getByText('2 dk')).toBeInTheDocument();
    expect(within(firstVote).getByText('Kontrol listesi yok')).toBeInTheDocument();
    expect(
      within(within(dialog).getByText('Deniz Kaya').closest('tr')!).getByText('3 sa'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Bu turda henüz değerlendirme yok')).toBeInTheDocument();
  });

  it('says why a release needs the external review and lets a reviewer remove that', async () => {
    detailExtra = {
      external_review_required: true,
      external_review_reasons: [{ code: 'random_sample', label: 'Rastgele örneklem' }],
      can_set_external_review: true,
      approval_state: { approval_count: 2, required_count: 2, has_external_approval: false },
      external_review_log: [
        {
          id: 1,
          action: 'set',
          action_display: 'Eklendi',
          reasons: ['Rastgele örneklem'],
          actor_name: '',
          created_at: '2026-11-01T09:00:00Z',
        },
      ],
    };
    renderPage('/design/release-approvals?release_id=41');
    const dialog = await screen.findByRole('dialog', { name: '293-12 — Rev.B2' });
    expect(await within(dialog).findByText(/Neden: Rastgele örneklem\./)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/İki tasarım onayına ek olarak dış inceleme onayı bekleniyor/),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/Eklendi \(Rastgele örneklem\) · sistem/)).toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Dış inceleme zorunluluğunu kaldır' }),
    );
    const change = await screen.findByRole('dialog', { name: 'Dış İnceleme Zorunluluğunu Kaldır' });
    fireEvent.change(within(change).getByLabelText(/Not/), {
      target: { value: 'Küçük değişiklik' },
    });
    fireEvent.click(within(change).getByRole('button', { name: 'Kaldır' }));
    await waitFor(() =>
      expect(
        callsTo('/projects/drawing-releases/41/set_external_review/', 'POST')[0]?.options.body,
      ).toEqual({ required: false, note: 'Küçük değişiklik' }),
    );
  });

  it('only someone allowed sees the control that changes the external review', async () => {
    detailExtra = { external_review_required: false, can_set_external_review: false };
    renderPage('/design/release-approvals?release_id=41');
    const dialog = await screen.findByRole('dialog', { name: '293-12 — Rev.B2' });
    expect(await within(dialog).findByText(/dış inceleme gerekmiyor/)).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: /Dış inceleme zorunluluğu ekle/ }),
    ).toBeNull();
  });

  it('a reviewer confirms or corrects why the drawing came back', async () => {
    detailExtra = {
      can_confirm_returns: true,
      returns: [
        {
          id: 9,
          release: 41,
          job_order_no: '293-12',
          revision: 'B2',
          kind_display: 'Revizyon talebi',
          reason: 'Flanş ölçüsü tutmuyor',
          cause: 'customer_change',
          cause_display: 'Müşteri değişikliği',
          effective_cause: 'customer_change',
          effective_cause_display: 'Müşteri değişikliği',
          severity_display: 'Orta',
          caught_at_display: 'İmalat',
          is_confirmed: false,
          created_by_name: 'Planlama',
          created_at: '2026-11-03T09:00:00Z',
          changes: [],
        },
      ],
    };
    renderPage('/design/release-approvals?release_id=41');
    const dialog = await screen.findByRole('dialog', { name: '293-12 — Rev.B2' });
    expect(await within(dialog).findByText('Neden doğrulanmadı')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Nedeni doğrula / düzelt' }));
    const confirm = await screen.findByRole('dialog', { name: 'Nedeni Doğrula veya Düzelt' });
    expect(within(confirm).getByText(/İlk seçilen: Müşteri değişikliği/)).toBeInTheDocument();
    await pickOption(confirm, 'Neden Türü', 'Tasarım hatası');
    await pickOption(confirm, 'Hata Türü', 'Ölçü');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(callsTo('/projects/drawing-returns/9/confirm/', 'POST')[0]?.options.body).toEqual({
        cause: 'design_error',
        error_type: 'dimension',
      }),
    );
  });

  it('someone who is not a reviewer sees the returns without the confirm button', async () => {
    detailExtra = {
      can_confirm_returns: false,
      returns: [
        {
          id: 9,
          release: 41,
          kind_display: 'Revizyon talebi',
          effective_cause: 'design_error',
          effective_cause_display: 'Tasarım hatası',
          is_confirmed: true,
          changes: [],
        },
      ],
    };
    renderPage('/design/release-approvals?release_id=41');
    const dialog = await screen.findByRole('dialog', { name: '293-12 — Rev.B2' });
    expect(await within(dialog).findByText('Neden doğrulandı')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Düzelt/ })).toBeNull();
  });
});

describe('ReleaseApprovalsPage: what the reviews of this change found', () => {
  /** Makes the release's own request answer as given; everything else as usual. */
  function detailAnswers(answer: () => Promise<unknown>) {
    const usual = vi.mocked(apiFetch).getMockImplementation()!;
    vi.mocked(apiFetch).mockImplementation(async (path: string, options: ApiFetchOptions = {}) =>
      path === '/projects/drawing-releases/41/' ? answer() : usual(path, options),
    );
  }

  it('sends no vote before the release has loaded: it says what the vote counts as', async () => {
    // A superuser's vote sent without the choice would be saved as the external review.
    detailAnswers(() => new Promise(() => {}));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Olumlu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Olumlu Değerlendirme' });
    expect(within(dialog).getByText('Yayın bilgisi yükleniyor…')).toBeInTheDocument();

    for (const item of CHECKLIST) answer(dialog, item, 'Kontrol edildi');
    const submit = within(dialog).getByRole('button', { name: 'Olumlu Değerlendir' });
    expect(submit).toBeDisabled();
    fireEvent.submit(submit.closest('form')!);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(callsTo('/projects/drawing-releases/41/approve/', 'POST')).toHaveLength(0);
  });

  it('sends no vote when the release cannot be loaded, and says so', async () => {
    detailAnswers(() => Promise.reject(new Error('500')));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Olumlu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Olumlu Değerlendirme' });
    expect(await within(dialog).findByText(/Yayın bilgisi yüklenemedi/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Tekrar dene' })).toBeInTheDocument();

    for (const item of CHECKLIST) answer(dialog, item, 'Kontrol edildi');
    const submit = within(dialog).getByRole('button', { name: 'Olumlu Değerlendir' });
    expect(submit).toBeDisabled();
    fireEvent.submit(submit.closest('form')!);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(callsTo('/projects/drawing-releases/41/approve/', 'POST')).toHaveLength(0);
  });

  it('sends no rejection before the release has loaded either', async () => {
    detailAnswers(() => new Promise(() => {}));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Reddet' }));
    const reject = await screen.findByRole('dialog', { name: 'Yayını Reddet' });
    expect(within(reject).getByRole('button', { name: 'Reddet' })).toBeDisabled();
    expect(within(reject).getByText('Yayın bilgisi yükleniyor…')).toBeInTheDocument();
  });

  it('a superuser who leaves the choice alone sends the external review, as shown', async () => {
    detailExtra = { vote_roles: ['external', 'design'], external_review_required: true };
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Olumlu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Olumlu Değerlendirme' });
    await within(dialog).findByRole('radiogroup', { name: 'Bu onay ne olarak sayılsın?' });
    for (const item of CHECKLIST) answer(dialog, item, 'Kontrol edildi');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Olumlu Değerlendir' }));
    await waitFor(() =>
      expect(
        callsTo('/projects/drawing-releases/41/approve/', 'POST')[0]?.options.body,
      ).toMatchObject({ role: 'external' }),
    );
  });

  it('tells someone the release no longer waits for, instead of taking the checklist', async () => {
    detailExtra = { can_approve: false };
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Olumlu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Olumlu Değerlendirme' });
    expect(
      await within(dialog).findByText('Bu yayın artık sizin değerlendirmenizi beklemiyor.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Olumlu Değerlendir' })).toBeDisabled();
  });

  it('reads an amount typed the Turkish way: 1.250,50 is 1250.5, not 1.25', async () => {
    renderPage('/design/release-approvals?release_id=41');
    const dialog = await screen.findByRole('dialog', { name: '293-12 — Rev.B2' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reddet' }));
    const reject = await screen.findByRole('dialog', { name: 'Yayını Reddet' });
    fireEvent.change(within(reject).getByLabelText(/Reddetme Nedeni/), {
      target: { value: 'Ölçü hatası' },
    });
    await pickOption(reject, 'Neden Türü', 'Müşteri değişikliği');
    await pickOption(reject, 'Önem Derecesi', 'Düşük');
    fireEvent.change(within(reject).getByLabelText(/Tahmini Maliyet/), {
      target: { value: '1.250,50' },
    });
    fireEvent.change(within(reject).getByLabelText(/Kaybedilen Süre/), {
      target: { value: '2,5' },
    });
    await waitFor(() =>
      expect(within(reject).getByRole('button', { name: 'Reddet' })).toBeEnabled(),
    );
    fireEvent.click(within(reject).getByRole('button', { name: 'Reddet' }));
    await waitFor(() =>
      expect(
        callsTo('/projects/drawing-releases/41/reject/', 'POST')[0]?.options.body,
      ).toMatchObject({ estimated_cost_eur: '1250.5', hours_lost: '2.5' }),
    );
  });

  it('a published release that needed the external review says the review was given', async () => {
    // Nothing is "in review" any more, so there is no live state: the votes say it.
    detailExtra = {
      status: 'released',
      can_approve: false,
      approval_state: null,
      external_review_required: true,
      external_review_reasons: [
        { code: 'high_risk', label: 'Yayınlayan yüksek riskli olarak işaretledi' },
      ],
      review_rounds: [
        {
          round: 1,
          is_current: true,
          submitted_at: '2026-11-01T09:00:00Z',
          approvals: [
            { id: 1, approver_name: 'Dış İnceleyici', decision: 'approved', role: 'external' },
          ],
        },
      ],
    };
    renderPage('/design/release-approvals?release_id=41');
    const dialog = await screen.findByRole('dialog', { name: '293-12 — Rev.B2' });
    expect(await within(dialog).findByText(/Dış inceleme onayı alındı\./)).toBeInTheDocument();
  });

  it('a release published with nobody left to review it says so', async () => {
    detailExtra = {
      status: 'released',
      can_approve: false,
      approval_state: null,
      external_review_required: true,
      review_rounds: [{ round: 1, is_current: true, approvals: [] }],
    };
    renderPage('/design/release-approvals?release_id=41');
    const dialog = await screen.findByRole('dialog', { name: '293-12 — Rev.B2' });
    expect(
      await within(dialog).findByText(/dış inceleme onayı olmadan yayınlandı/),
    ).toBeInTheDocument();
  });

  it('the small windows open in place of the release window, not on top of it', async () => {
    // Stacked, one Escape closed both and lost the release from the address.
    detailExtra = {
      external_review_required: true,
      can_set_external_review: true,
      approval_state: { approval_count: 2, required_count: 2, has_external_approval: false },
    };
    renderPage('/design/release-approvals?release_id=41');
    const dialog = await screen.findByRole('dialog', { name: '293-12 — Rev.B2' });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Dış inceleme zorunluluğunu kaldır' }),
    );
    const change = await screen.findByRole('dialog', {
      name: 'Dış İnceleme Zorunluluğunu Kaldır',
    });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '293-12 — Rev.B2' })).toBeNull(),
    );
    fireEvent.click(within(change).getByRole('button', { name: 'İptal' }));
    expect(await screen.findByRole('dialog', { name: '293-12 — Rev.B2' })).toBeInTheDocument();
    expect(screen.getByTestId('location').textContent).toContain('release_id=41');
  });
});
