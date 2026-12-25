import {
  filterNavigationByAccess,
  hasRouteAccess,
  hasSectionAccess,
  inheritedAccessRoutes,
} from './accessControl';
import type { NavTree } from '@/shell/navigationStructure';

// The access rules on top of the real permission cache (authService reads
// localStorage), as a signed-in session leaves it.

function grant(perms: Record<string, unknown>, user: object = { id: 1 }) {
  localStorage.setItem('permissions', JSON.stringify(perms));
  localStorage.setItem('user', JSON.stringify(user));
  // Another tab's write is how the cache learns about it.
  window.dispatchEvent(new StorageEvent('storage', { key: 'permissions' }));
}

const page = (route: string) => ({ granted: true, name: `Page: ${route}` });

afterEach(() => localStorage.clear());

describe('hasRouteAccess', () => {
  it('opens the always-open pages to everyone', () => {
    grant({});
    for (const route of ['/', '/general', '/general/notifications/', '/isg/issues?issue=3']) {
      expect(hasRouteAccess(route)).toBe(true);
    }
    expect(hasRouteAccess('/sales/offers')).toBe(false);
  });

  it('opens a granted page, with or without slash, query and hash', () => {
    grant({ p: page('/sales/offers/') });
    expect(hasRouteAccess('/sales/offers')).toBe(true);
    expect(hasRouteAccess('/sales/offers/?offer_no=1#x')).toBe(true);
    expect(hasRouteAccess('/sales/customers')).toBe(false);
  });

  it('the external drawing reviewer permission opens the review pages, not the rest of Dizayn', () => {
    grant({ review_drawings_externally: { granted: true, name: 'Çizim dış inceleyici' } });
    for (const route of [
      '/design',
      '/design/release-approvals?release_id=4',
      '/design/revision-requests',
      '/design/drawing-quality',
    ]) {
      expect(hasRouteAccess(route)).toBe(true);
    }
    expect(hasRouteAccess('/design/projects')).toBe(false);
  });

  it('a designer without that permission does not get the quality report', () => {
    grant({ a: page('/design/'), b: page('/design/release-approvals/') });
    expect(hasRouteAccess('/design/release-approvals')).toBe(true);
    expect(hasRouteAccess('/design/drawing-quality')).toBe(false);
  });

  it('lets admins through everywhere', () => {
    grant({}, { is_admin: true });
    expect(hasRouteAccess('/it/permissions')).toBe(true);
  });

  it('unlocks pages by codename, inheritance and the boolean fallback', () => {
    grant({
      manage_feedback: true,
      t: page('/manufacturing/welding/time-entries/'),
      access_quality_control_ncrs: true,
    });
    expect(hasRouteAccess('/it/feedback')).toBe(true);
    expect(hasRouteAccess('/manufacturing/welding/timesheets')).toBe(true);
    expect(hasRouteAccess('/quality-control/ncrs')).toBe(true);
    expect(inheritedAccessRoutes()).toContain('/manufacturing/welding/timesheets');
  });

  it('opens Bakım Talepleri to the Talepler grant, the warehouse and the maintenance team', () => {
    // '/general' is always allowed, so that alone must not open the page.
    grant({});
    expect(hasRouteAccess('/general/maintenance-requests')).toBe(false);
    grant({ access_general: page('/general/') });
    expect(hasRouteAccess('/general/maintenance-requests')).toBe(true);
    grant({ f: page('/manufacturing/maintenance/fault-requests/') });
    expect(hasRouteAccess('/general/maintenance-requests/')).toBe(true);
    // Ambar Personeli: the warehouse grant only.
    grant({ access_warehouse: page('/warehouse/') });
    expect(hasRouteAccess('/general/maintenance-requests')).toBe(true);
  });

  it('opens the report center for anyone who can open one report in it', () => {
    grant({});
    expect(hasRouteAccess('/reports')).toBe(false);
    grant({ p: page('/manufacturing/machining/reports/cost-analysis/') });
    expect(hasRouteAccess('/reports')).toBe(true);
  });
});

describe('sections and the menu', () => {
  const tree: NavTree = {
    '/sales': {
      label: 'Satış',
      icon: 'fas fa-handshake',
      children: {
        '/sales/offers': { label: 'Teklifler', icon: 'fas fa-file', children: {} },
        '/sales/customers': { label: 'Müşteriler', icon: 'fas fa-users', children: {} },
      },
    },
    '/finance': { label: 'Finans', icon: 'fas fa-coins', children: {} },
  };

  it('shows a section for a granted page under it', () => {
    grant({ p: page('/quality-control/ncrs/') });
    expect(hasSectionAccess('quality_control')).toBe(true);
    expect(hasSectionAccess('sales')).toBe(false);
  });

  it('keeps a parent for one visible child and drops the rest', () => {
    grant({ p: page('/sales/offers/') });
    expect(filterNavigationByAccess(tree)).toEqual({
      '/sales': {
        ...tree['/sales'],
        children: { '/sales/offers': tree['/sales']!.children['/sales/offers'] },
      },
    });
  });
});
