import {
  filterNavigationByAccess,
  hasRouteAccess,
  hasSectionAccess,
  inheritedAccessRoutes,
} from './accessControl';
import { hasHubAccess } from './RequireRoute';
import { NAVIGATION_STRUCTURE, type NavTree } from '@/shell/navigationStructure';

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

  it('opens Stok Sayımı, and nothing else in Depo, to someone who only keys a count in', () => {
    // The payload as the backend sends it: every codename, granted or not.
    grant({
      access_warehouse: { granted: false, name: 'Page: /warehouse/' },
      approve_stock_count: { granted: false, name: 'Sayımı onaylayabilir ve stoğa işleyebilir' },
      enter_stock_count: { granted: true, name: 'Sayım veri girişi yapabilir' },
    });
    expect(hasRouteAccess('/warehouse/counts')).toBe(true);
    expect(hasRouteAccess('/warehouse/counts?sayim=5&konum=4')).toBe(true);
    for (const route of [
      '/warehouse',
      '/warehouse/count-approvals',
      '/warehouse/goods-receipts',
      '/warehouse/pull-requests',
      '/warehouse/production-slips',
      '/warehouse/transfers',
      '/warehouse/cutting-plans',
      '/warehouse/fason',
      '/warehouse/stock',
      '/warehouse/locations',
      '/warehouse/stock-check',
      '/general/maintenance-requests',
    ]) {
      expect(hasRouteAccess(route), route).toBe(false);
    }
    // Their menu: Depo with Sayım › Stok Sayımı under it and nothing more.
    const depo = filterNavigationByAccess(NAVIGATION_STRUCTURE)['/warehouse'];
    expect(Object.keys(depo?.children ?? {})).toEqual(['/warehouse#sayim']);
    expect(Object.keys(depo?.children?.['/warehouse#sayim']?.children ?? {})).toEqual([
      '/warehouse/counts',
    ]);
    // The Depo landing page opens for them (its cards are filtered the same way).
    expect(hasHubAccess('/warehouse')).toBe(true);
    expect(hasHubAccess('/procurement')).toBe(false);
  });

  it('Sayım Onayları follows the warehouse grant and the approver, not Stok Sayımı', () => {
    grant({ access_warehouse: page('/warehouse/') });
    expect(hasRouteAccess('/warehouse/count-approvals')).toBe(true);
    expect(hasRouteAccess('/warehouse/counts')).toBe(true);
    grant({ approve_stock_count: { granted: true, name: 'Sayımı onaylayabilir' } });
    expect(hasRouteAccess('/warehouse/count-approvals')).toBe(true);
    expect(hasRouteAccess('/warehouse/counts')).toBe(false);
  });

  it('opens İş Emri Parçaları to the warehouse and to whoever loads its count lists', () => {
    grant({});
    expect(hasRouteAccess('/warehouse/job-parts')).toBe(false);
    grant({ access_warehouse: page('/warehouse/') });
    expect(hasRouteAccess('/warehouse/job-parts?state=on_hand')).toBe(true);
    // The loader holds no Depo grant: the page opens, and so does the Depo hub it sits under.
    grant({ manage_job_parts: { granted: true, name: 'Parça sayımı yükleyebilir' } });
    expect(hasRouteAccess('/warehouse/job-parts')).toBe(true);
    expect(hasHubAccess('/warehouse')).toBe(true);
    const depo = filterNavigationByAccess(NAVIGATION_STRUCTURE)['/warehouse'];
    expect(Object.keys(depo?.children?.['/warehouse#stoklar']?.children ?? {})).toEqual([
      '/warehouse/job-parts',
    ]);
    // Nobody else's menu changes: not the other departments', not the count keyers'.
    for (const codename of ['access_manufacturing', 'access_planning', 'access_procurement']) {
      grant({ [codename]: { granted: true, name: codename } });
      expect(hasRouteAccess('/warehouse/job-parts')).toBe(false);
    }
    grant({ enter_stock_count: { granted: true, name: 'Stok sayımı girebilir' } });
    expect(hasRouteAccess('/warehouse/job-parts')).toBe(false);
  });

  it('opens Mamul to the warehouse and to whoever keeps the list', () => {
    grant({});
    expect(hasRouteAccess('/warehouse/finished-goods')).toBe(false);
    grant({ access_warehouse: page('/warehouse/') });
    expect(hasRouteAccess('/warehouse/finished-goods?state=shipped')).toBe(true);
    // The keeper of the list holds no Depo grant: the page opens, and so does the Depo hub.
    grant({ manage_finished_goods: { granted: true, name: 'Mamul listesi yönetimi' } });
    expect(hasRouteAccess('/warehouse/finished-goods')).toBe(true);
    expect(hasHubAccess('/warehouse')).toBe(true);
    const depo = filterNavigationByAccess(NAVIGATION_STRUCTURE)['/warehouse'];
    expect(Object.keys(depo?.children?.['/warehouse#stoklar']?.children ?? {})).toEqual([
      '/warehouse/finished-goods',
    ]);
    // Nobody else's menu changes, and the other list's loader does not get this one.
    for (const codename of [
      'access_manufacturing',
      'access_planning',
      'access_procurement',
      'manage_job_parts',
      'enter_stock_count',
    ]) {
      grant({ [codename]: { granted: true, name: codename } });
      expect(hasRouteAccess('/warehouse/finished-goods')).toBe(false);
    }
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
