import { screen, within } from '@testing-library/react';
import { apiFetch } from '@/api/client';
import { renderWithProviders } from '@/test/render';
import { TopicDetailModal } from './TopicDetailModal';

vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/client')>()),
  apiFetch: vi.fn(),
}));
// The thread has its own tests; here only the topic's header fields.
vi.mock('@/pages/shared/topic-discussion/TopicDiscussion', () => ({ TopicDiscussion: () => null }));

function grantPages(routes: string[]) {
  const perms = Object.fromEntries(
    routes.map((route, i) => [`p${i}`, { granted: true, name: `Page: ${route}` }]),
  );
  localStorage.setItem('permissions', JSON.stringify(perms));
  localStorage.setItem('user', JSON.stringify({ id: 7 }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'permissions' }));
}

const CONSULT_TOPIC = {
  id: 2455,
  title: 'Danışmanlık: TUNDISH',
  content: '',
  job_order: null,
  source: {
    kind: 'offer',
    kind_display: 'Teklif danışması',
    label: 'OF-2026-0375',
    detail: 'Dizayn · TUNDISH',
    customer: 'ASIL CELIK',
    targets: [
      { label: 'Görevi aç', link: '/design/projects?task=8378' },
      {
        label: 'Teklifi aç',
        link: '/sales/offers?offer_no=OF-2026-0375&tab=consultations&consult_task=8378',
      },
    ],
  },
};
const JOB_TOPIC = {
  id: 12,
  title: 'Boya',
  content: '',
  job_order: '275-08',
  source: {
    kind: 'job_order',
    kind_display: 'İş Emri',
    label: '275-08',
    detail: 'Kapak',
    targets: [{ label: 'İş emrini aç', link: '/projects/project-tracking/?job_no=275-08&topic_id=12' }],
  },
};

beforeEach(() => {
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation(async (path: string) => {
    if (path === '/projects/discussion-topics/2455/') return CONSULT_TOPIC;
    if (path === '/projects/discussion-topics/12/') return JOB_TOPIC;
    throw new Error(`unexpected ${path}`);
  });
});

afterEach(() => {
  localStorage.clear();
  window.dispatchEvent(new StorageEvent('storage', { key: 'permissions' }));
});

it('names the record the topic belongs to, with the pages the user may open', async () => {
  grantPages(['/sales/offers/']);
  renderWithProviders(<TopicDetailModal topicId={2455} jobNo={null} onClose={() => {}} />, {
    route: '/projects/project-tracking/?topic_id=2455',
  });
  const dialog = await screen.findByRole('dialog');
  expect(
    await within(dialog).findByText('Teklif danışması OF-2026-0375 · Dizayn · TUNDISH · ASIL CELIK'),
  ).toBeInTheDocument();
  // Without the design department's page only the offer is offered.
  expect(within(dialog).getByRole('link', { name: /Teklifi aç/ })).toHaveAttribute(
    'href',
    '/sales/offers?offer_no=OF-2026-0375&tab=consultations&consult_task=8378',
  );
  expect(within(dialog).queryByRole('link', { name: /Görevi aç/ })).not.toBeInTheDocument();
});

it('leaves out the job order inside its own window', async () => {
  grantPages(['/projects/project-tracking/']);
  renderWithProviders(<TopicDetailModal topicId={12} jobNo="275-08" onClose={() => {}} />, {
    route: '/projects/project-tracking/?job_no=275-08&topic_id=12',
  });
  const dialog = await screen.findByRole('dialog');
  expect(await within(dialog).findByText('Başlık')).toBeInTheDocument();
  expect(within(dialog).queryByText('Bağlı olduğu kayıt')).not.toBeInTheDocument();
});
