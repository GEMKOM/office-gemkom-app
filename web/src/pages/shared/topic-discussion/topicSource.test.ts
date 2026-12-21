import type { TopicSource } from '@/api/projects/topics';
import { linkPath, openableTargets, topicSourceLink, topicSourceText } from './topicSource';

// The real permission cache, as a signed-in session leaves it (see accessControl.test.ts).
function grant(routes: string[]) {
  const perms = Object.fromEntries(
    routes.map((route, i) => [`p${i}`, { granted: true, name: `Page: ${route}` }]),
  );
  localStorage.setItem('permissions', JSON.stringify(perms));
  localStorage.setItem('user', JSON.stringify({ id: 1 }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'permissions' }));
}

afterEach(() => localStorage.clear());

// An offer consultation's topic, as the backend sends it to a designer.
const CONSULT: TopicSource = {
  kind: 'offer',
  kind_display: 'Teklif danışması',
  label: 'OF-2026-0375',
  detail: 'Dizayn · TUNDISH',
  customer: 'ASIL CELIK',
  link: '/design/projects?task=8378',
  targets: [
    { label: 'Görevi aç', link: '/design/projects?task=8378' },
    { label: 'Teklifi aç', link: '/sales/offers?offer_no=OF-2026-0375&tab=consultations&consult_task=8378' },
  ],
};

describe('topic source', () => {
  it('names the record in one line', () => {
    expect(topicSourceText(CONSULT)).toBe('Teklif danışması OF-2026-0375 · Dizayn · TUNDISH · ASIL CELIK');
    expect(topicSourceText({ kind: 'other', label: '' })).toBe('');
    expect(topicSourceText(null)).toBe('');
  });

  it('goes to the first page the user may open', () => {
    grant(['/design/projects/', '/sales/offers/']);
    expect(topicSourceLink(CONSULT)).toBe('/design/projects?task=8378');

    // Sales cannot open the design department's page: the offer instead.
    grant(['/sales/offers/']);
    expect(topicSourceLink(CONSULT)).toBe(
      '/sales/offers?offer_no=OF-2026-0375&tab=consultations&consult_task=8378',
    );

    // Neither page: nothing to go to, the topic is read in place.
    grant([]);
    expect(topicSourceLink(CONSULT)).toBeNull();
  });

  it('leaves out the page the user is on', () => {
    grant(['/design/projects/', '/sales/offers/']);
    expect(openableTargets(CONSULT, '/design/projects/').map((t) => t.label)).toEqual(['Teklifi aç']);
  });

  it('falls back to the plain link of an older payload', () => {
    expect(topicSourceLink({ label: 'İSG-1', link: '/isg/issues/?issue=İSG-1' })).toBe(
      '/isg/issues/?issue=İSG-1',
    );
  });

  it('reads a link down to its page', () => {
    expect(linkPath('/sales/offers/?offer_no=1#x')).toBe('/sales/offers');
    expect(linkPath('/')).toBe('/');
  });
});
