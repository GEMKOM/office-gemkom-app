import { authedFetch } from '@/auth/authService';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { PlanningQuestion } from '@/api/planning/questions';
import { renderWithProviders } from '@/test/render';
import { AskPlanningModal, OpenQuestionBadge, RequestQuestions } from './PlanningQuestions';

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

const posts = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([u, init]) => ({
      path: new URL(String(u)).pathname,
      body: JSON.parse(String(init?.body ?? '{}')) as unknown,
    }));

const question = (over: Partial<PlanningQuestion> = {}): PlanningQuestion => ({
  id: 7,
  planning_request: 3,
  request_number: 'GR-2026-9400',
  reason: 'size',
  reason_label: 'Farklı boy / ölçü',
  status: 'open',
  status_label: 'Planlama Yanıtı Bekliyor',
  topic_id: 55,
  items: [
    {
      id: 11,
      item_code: 'MIL-70',
      item_name: 'ST37 Ø70 MİL',
      item_unit: 'm',
      job_no: '009-38',
      quantity: '6.000',
    },
  ],
  asked_by_name: 'Elvan',
  asked_at: '2026-12-15T09:00:00Z',
  answered_by_name: '',
  answered_at: null,
  answer_note: '',
  ...over,
});

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url, init) => {
    const u = new URL(String(url));
    if (init?.method === 'POST' && u.pathname === '/planning/items/ask_planning/') {
      return json([question()], 201);
    }
    if (init?.method === 'POST' && u.pathname === '/planning/questions/7/answer/') {
      return json(question({ status: 'rejected', status_label: 'Talep Olduğu Gibi Alınacak' }));
    }
    return json({});
  });
});

it('asks planning about the ticked lines', async () => {
  const onAsked = vi.fn();
  renderWithProviders(<AskPlanningModal lineIds={[11, 12]} onClose={vi.fn()} onAsked={onAsked} />);
  const ask = screen.getByRole('button', { name: /Sor$/ });
  expect(ask).toBeDisabled();

  fireEvent.click(screen.getAllByLabelText(/^Konu/)[0]!);
  fireEvent.click(await screen.findByRole('option', { name: 'Minimum sipariş miktarı', hidden: true }));
  expect(screen.getByText('Örn. tedarikçi en az 400 m satıyor, talep 260 m.')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: 'Açıklama' }), {
    target: { value: 'Tedarikçi en az 400 m satıyor.' },
  });
  fireEvent.click(ask);

  await waitFor(() => expect(onAsked).toHaveBeenCalledWith([11, 12]));
  expect(posts()).toEqual([
    {
      path: '/planning/items/ask_planning/',
      body: { item_ids: [11, 12], reason: 'min_order', text: 'Tedarikçi en az 400 m satıyor.' },
    },
  ]);
});

it('lets planning answer "buy as requested" only with a reason', async () => {
  renderWithProviders(<RequestQuestions questions={[question()]} />);
  expect(screen.getByText('MIL-70')).toBeInTheDocument();
  expect(screen.getByText('Planlama Yanıtı Bekliyor')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Olduğu gibi alınsın' }));
  const send = await screen.findByRole('button', { name: 'Yanıtla' });
  expect(send).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: 'Neden' }), {
    target: { value: '6 m kalsın.' },
  });
  fireEvent.click(send);

  await waitFor(() =>
    expect(posts()).toEqual([
      { path: '/planning/questions/7/answer/', body: { outcome: 'rejected', note: '6 m kalsın.' } },
    ]),
  );
});

it('shows an answered question with its answer and no answer buttons', () => {
  renderWithProviders(
    <RequestQuestions
      questions={[
        question({
          status: 'resolved',
          status_label: 'Planlama Düzeltti',
          answered_by_name: 'Ayşe',
          answer_note: 'Kesim planı 12 m ile yeniden yapıldı.',
        }),
      ]}
    />,
  );
  expect(screen.getByText('Planlama Düzeltti')).toBeInTheDocument();
  expect(screen.getByText('Kesim planı 12 m ile yeniden yapıldı.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Olduğu gibi alınsın' })).not.toBeInTheDocument();
});

it('marks a line that waits for planning', () => {
  renderWithProviders(
    <OpenQuestionBadge
      question={{
        id: 7,
        topic_id: 55,
        reason: 'size',
        reason_label: 'Farklı boy / ölçü',
        asked_by_name: 'Elvan',
        asked_at: '2026-12-15T09:00:00Z',
      }}
    />,
  );
  const badge = screen.getByRole('button', { name: /Planlamaya soruldu/ });
  expect(badge.getAttribute('title')).toContain('Farklı boy / ölçü — Elvan');
});
