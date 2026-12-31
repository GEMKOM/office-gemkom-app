// Who may open which page, from the cached permission payload (authService).
// Ported from the legacy apis/accessControl.js; the rules are unchanged.
//
// Convention: route `/manufacturing/cnc-cutting/dashboard` -> codename
// `access_manufacturing_cnc_cutting_dashboard` (dashes become underscores),
// checked only when no "Page: /route/" grant decides it.

import { getGrantedPageRoutes, getPermissions, hasPerm, isAdmin } from './authService';
import { MOVED_ROUTES } from '@/routes/movedRoutes';
import { REPORT_CATALOG } from '@/routes/reportCatalog';
import type { NavTree } from '@/shell/navigationStructure';

// '/general/notifications' and '/general/discussions' are personal rather than
// departmental: they only ever show the signed-in user's own notifications,
// topics and comments, so they need no page permission. So is Raporlarım
// ('/general/my-reports'): a report shows only data the viewer's own grants
// reach, which the API checks on every run.
//
// The İSG pages are open by design: a safety finding concerns everyone in the
// plant, and anyone can be assigned one. Raising or closing an issue still
// needs `create_isg_issues`, which the API enforces (isg/views.py) and the
// page reads from /isg/issues/my-permissions/ to hide the buttons.
//
// İSG Bildirimleri now hangs off Genel in the menus, so '/general' is open too
// — otherwise the entry would disappear for anyone without an access_general
// grant. Both Genel landing pages filter their cards by route access, so this
// only opens the hub, not the pages under it.
const ALWAYS_ALLOWED_ROUTES = new Set([
  '/',
  '/login',
  '/login/',
  '/general',
  '/general/notifications',
  '/general/discussions',
  '/general/my-reports',
  '/isg',
  '/isg/issues',
  // Onaylar is personal: each tab shows only for a queue the user can open.
  '/approvals',
  // Günün Quizi is personal too; the quiz API admits office users only.
  '/quiz',
  '/quiz/leaderboard',
  '/quiz/review',
]);

// Routes that are additionally unlocked by a non-page permission codename.
const ROUTE_EXTRA_CODENAMES: Record<string, string[]> = {
  // Quiz Onayı: the quiz API gates it by manage_quiz, not a page grant.
  '/quiz/manage': ['manage_quiz'],
  // The Neo analytics page is gated in the backend by manage_assistant_analytics
  // (not a page grant), so holders must see the menu entry and pass the guard.
  '/it/neo': ['manage_assistant_analytics'],
  // Feedback management is gated by manage_feedback in the backend.
  '/it/feedback': ['manage_feedback'],
  // Dönemsel iş maliyeti reads the cost table's data; the endpoint needs
  // view_job_costs, so holders of it can open the page.
  '/accounting/job-cost-by-period': ['view_job_costs'],
  // Stock value and its costs: whoever sees costs, or loads them (the API checks the same two).
  '/accounting/stock-value': ['view_job_costs', 'manage_stock_costs'],
  '/accounting/stock-costs': ['view_job_costs', 'manage_stock_costs'],
  // Sayım Onayları: whoever approves counts (approve_stock_count), besides the warehouse.
  '/warehouse/count-approvals': ['approve_stock_count'],
  // Stok Sayımı: the people who only key a count in (enter_stock_count), besides the
  // warehouse. It opens nothing else in Depo, Sayım Onayları included.
  '/warehouse/counts': ['enter_stock_count'],
  // Stok Kontrolü replaces blue-app's inventory-allocation page: its grant, or the warehouse.
  '/warehouse/stock-check': ['access_warehouse_inventory_allocation', 'access_warehouse'],
  // Fason: the workshop's outsourced work is followed by manufacturing, the
  // warehouse, planning and procurement (the API checks the same four).
  '/general/fason': [
    'access_manufacturing',
    'access_warehouse',
    'access_planning',
    'access_procurement',
  ],
  // Talepler › Bakım Talepleri: whoever holds the Talepler grant ("Page: /general/",
  // access_general), and the warehouse staff (access_warehouse), who report
  // faults too but hold no Talepler grant. '/general' itself is always allowed,
  // so the codenames are asked here rather than inheriting the route. The API
  // admits any signed-in user.
  '/general/maintenance-requests': ['access_general', 'access_warehouse'],
  // İş Emri Parçaları: whoever loads its count lists (manage_job_parts),
  // besides the warehouse (ROUTE_ACCESS_INHERITS below).
  '/warehouse/job-parts': ['manage_job_parts'],
  // Their own views of the fason jobs: the warehouse's and procurement's.
  '/warehouse/fason': ['access_warehouse'],
  // Kesim Planı Çıkışı: the warehouse hands Lineer Kesim plans to the workshop.
  '/warehouse/cutting-plans': ['access_warehouse'],
  '/procurement/fason': ['access_procurement'],
  // Özel gün önizlemesi: the backend honours a previewed date for manage_hr
  // (and staff/superusers), so the page opens for the same people.
  '/human_resources/special-days': ['manage_hr'],
  // Ücret ve Personel Analizi shows wages: manage_hr, which the API checks too.
  '/human_resources/reports/wages': ['manage_hr'],
  // Bakım Deposu: the saha app's maintenance grant opens it too (the API admits both).
  '/manufacturing/maintenance/stock': ['access_maintenance'],
  // The external drawing reviewer may sit outside the design department: the
  // permission opens the review page, the revision requests they may decide,
  // and the quality report (which the API gives to its holders and superusers only).
  // The Dizayn hub opens too; its cards and figures show only what the user can open.
  '/design': ['review_drawings_externally'],
  '/design/release-approvals': ['review_drawings_externally'],
  '/design/revision-requests': ['review_drawings_externally'],
  '/design/drawing-quality': ['review_drawings_externally'],
};

// Routes that inherit access from another page's grant: whoever can open the
// base page can also open the derived page. The derived page can still be
// granted independently via its own "Page:" permission — this is an OR.
const ROUTE_ACCESS_INHERITS: Record<string, string[]> = {
  // Talepler › Bakım Talepleri is the İmalat fault list in its requester mode:
  // the maintenance team that opens that list opens this one too.
  '/general/maintenance-requests': ['/manufacturing/maintenance/fault-requests'],
  // Bakım Deposu is the maintenance department's own stock: whoever opens
  // the Bakım section opens it (the API checks the same grant).
  '/manufacturing/maintenance/stock': ['/manufacturing/maintenance'],
  // Puantaj Formları are printed by whoever keys the welding time entries;
  // the backend page grant (users 0062) mirrors the same rule.
  '/manufacturing/welding/timesheets': ['/manufacturing/welding/time-entries'],
  // Kritik Malzemeler is a companion view of Malzeme Takibi and the PR
  // create flow — whoever marks or buys critical items can monitor them.
  '/procurement/critical-items': [
    '/manufacturing/material-tracking',
    '/procurement/purchase-requests/create',
  ],
  // Teslimat Farkları: procurement confirms what the supplier bills, finance corrects it
  // from the fatura and follows refunds (the API checks the same grants).
  '/procurement/delivery-differences': [
    '/procurement',
    '/procurement/purchase-requests/create',
    '/procurement/purchase-requests/registry',
    '/finance/purchase-orders',
  ],
  // Satın Alma Kalemleri tracks the planning lines procurement buys: whoever
  // creates purchase requests can follow them.
  '/procurement/planning-items': ['/procurement/purchase-requests/create'],
  // The Depo section's pages follow the warehouse grant ("Page: /warehouse/",
  // codename access_warehouse).
  '/warehouse/counts': ['/warehouse'],
  '/warehouse/count-approvals': ['/warehouse'],
  '/warehouse/production-slips': ['/warehouse'],
  '/warehouse/transfers': ['/warehouse'],
  '/warehouse/raw-materials': ['/warehouse'],
  '/warehouse/job-stock': ['/warehouse'],
  '/warehouse/job-parts': ['/warehouse'],
  '/warehouse/goods-receipts': ['/warehouse'],
  // Ana Stok and Ekipman moved here from Planlama › Stok: their old grants
  // still open them (movedRoutes.ts), and the warehouse grant opens them too.
  '/warehouse/stock': ['/warehouse'],
  '/warehouse/equipment': ['/warehouse'],
  // Sac Stoğu holds the old Fire Plakalar too (retired, its URLs forward
  // there): whoever could open that page (CNC planning) sees the plates.
  // The CNC / Lineer Kesim planners write their kind's pieces (backend
  // PLANNER_GRANTS), so they open the Depo page of that kind too.
  '/warehouse/plate-stock': [
    '/warehouse',
    '/planning/cnc-cutting/remnants',
    '/manufacturing/cnc-cutting/remnants',
    '/planning/cnc-cutting/cuts',
  ],
  '/warehouse/bar-stock': ['/warehouse', '/planning/linear-cutting/cuts'],
  // The same pages under Planlama: CNC Kesim / Lineer Kesim planners see them.
  '/planning/cnc-cutting/plate-stock': ['/warehouse/plate-stock', '/planning/cnc-cutting/cuts'],
  '/planning/linear-cutting/bar-stock': ['/warehouse/bar-stock', '/planning/linear-cutting/cuts'],
  '/warehouse/mikro-comparison': ['/warehouse'],
  // Konumlar: planning and the warehouse keep them (the API checks the same two).
  '/warehouse/locations': ['/warehouse', '/planning'],
  '/planning/stock-locations': ['/warehouse/locations'],
  // İş Emri Reçetesi joins planning, purchasing and warehouse documents of a
  // job (read-only, no prices): whoever opens one of those lists opens it.
  // Teklif Dönüşüm Onayı: planning staff who open Görevler (access_planning_projects,
  // the grant the API checks) review the job tree before an offer becomes İş Emri.
  '/planning/offer-conversions': ['/planning/projects'],
  '/planning/job-recipe': [
    '/planning/department-requests',
    '/planning/items',
    '/procurement/planning-items',
    '/procurement/purchase-requests/registry',
    '/warehouse',
    '/manufacturing/material-tracking',
  ],
  '/warehouse/weight-reduction': ['/warehouse'],
  // Hakediş ve Boya Düşüşleri (temporary, for Mikro): the saha Depo page it
  // replaces was shown to access_warehouse; the API admits the same grant.
  '/warehouse/accounting-export': ['/warehouse'],
  // İmalata Çıkış Talepleri lists what Malzeme Takibi creates — same audience — and the
  // warehouse hands them out there (Teslim Et), so the warehouse grant opens it too.
  '/manufacturing/material-tracking/pull-requests': [
    '/manufacturing/material-tracking',
    '/warehouse',
  ],
  // The same page under Depo: whoever opens it under İmalat opens it here.
  '/warehouse/pull-requests': [
    '/manufacturing/material-tracking/pull-requests',
    '/manufacturing/material-tracking',
    '/warehouse',
  ],
  // Reports merged from one page per department: the grants stay on the old
  // pages, and the merged page shows each user only the views whose old page
  // they can open (useReportView in pages/manufacturing/reports-shared).
  '/manufacturing/reports/finished-timers': [
    '/manufacturing/cnc-cutting/reports/finished-timers',
    '/manufacturing/machining/reports/finished-timers',
  ],
  '/manufacturing/reports/user-report': [
    '/manufacturing/cnc-cutting/reports/user-report',
    '/manufacturing/machining/reports/user-report',
  ],
  '/manufacturing/reports/job-costs': [
    '/manufacturing/reports/combined-job-costs',
    '/manufacturing/machining/reports/cost-analysis',
    '/manufacturing/welding/reports/cost-analysis',
  ],
};

// A moved page keeps its old route's grants: hasRouteAccess asks the old
// route (movedRoutes.ts), so it opens for exactly whoever could open it before.
const MOVED_FROM: Record<string, string> = Object.fromEntries(
  Object.entries(MOVED_ROUTES).map(([oldRoute, newRoute]) => [newRoute, oldRoute]),
);

/** Routes opened through another page's grant (ROUTE_ACCESS_INHERITS). */
export function inheritedAccessRoutes(): string[] {
  return Object.keys(ROUTE_ACCESS_INHERITS);
}

const REPORT_CENTER_ROUTE = '/reports';

// Everything from the first "?" or "#" on is dropped.
const stripQueryAndHash = (path: string) => path.replace(/[?#][\s\S]*$/, '');

function normalizePath(path: string | null | undefined): string {
  if (!path) return '/';
  const noQuery = stripQueryAndHash(String(path));
  if (noQuery.length > 1 && noQuery.endsWith('/')) return noQuery.slice(0, -1);
  return noQuery || '/';
}

function routeIsAllowedByGrantedPages(route: string): boolean {
  const normalized = normalizePath(route);
  if (ALWAYS_ALLOWED_ROUTES.has(normalized)) return true;
  return getGrantedPageRoutes().has(normalized);
}

/** Whether the current user may open `route` (query and hash are ignored). */
export function hasRouteAccess(route: string): boolean {
  try {
    const normalized = normalizePath(route);

    if (ALWAYS_ALLOWED_ROUTES.has(normalized)) return true;

    // Admin users have access to everything
    if (isAdmin()) return true;

    // The Rapor Merkezi lists only the reports the user can open, so it
    // opens for anyone who can open one of them (reportCatalog.ts).
    if (normalized === REPORT_CENTER_ROUTE) {
      return REPORT_CATALOG.some((report) => hasRouteAccess(report.route));
    }
    // The permission payload names pages: "name": "Page: /some/route/".
    if (routeIsAllowedByGrantedPages(normalized)) return true;

    // Codename-unlocked routes (see ROUTE_EXTRA_CODENAMES above).
    const extraCodenames = ROUTE_EXTRA_CODENAMES[normalized];
    if (extraCodenames && extraCodenames.some((codename) => hasPerm(codename))) {
      return true;
    }

    // A moved page keeps the grants of its old route (movedRoutes.ts).
    const oldRoute = MOVED_FROM[normalized];
    if (oldRoute && hasRouteAccess(oldRoute)) return true;

    // Inherited access: some pages follow another page's grant.
    const inheritsFrom = ROUTE_ACCESS_INHERITS[normalized];
    if (inheritsFrom && inheritsFrom.some((base) => hasRouteAccess(base))) {
      return true;
    }

    // Backward compatibility: codename-based checks for payloads that still
    // carry boolean permissions.
    const segments = normalized
      .split('/')
      .filter(Boolean)
      .map((s) => s.replace(/-/g, '_'));
    if (!segments.length) return false;
    return hasPerm(`access_${segments.join('_')}`);
  } catch (error) {
    console.error('Error checking route access:', error);
    return false; // Default to no access on error
  }
}

/**
 * Whether a navigation section (e.g. "quality_control") has any page the user
 * may open under it ("/quality-control/...").
 */
export function hasSectionAccess(section: string): boolean {
  try {
    if (isAdmin()) return true;

    const s = String(section || '').trim();
    if (!s) return false;

    const normalizedPrefix = normalizePath('/' + s.replace(/_/g, '-'));

    for (const r of getGrantedPageRoutes()) {
      if (!r) continue;
      if (r === normalizedPrefix) return true;
      if (r.startsWith(normalizedPrefix + '/')) return true;
    }

    // Backward compatibility: codename-based section checks
    const base = `access_${s.replace(/-/g, '_')}`;
    if (hasPerm(base)) return true;
    return Object.keys(getPermissions() || {}).some(
      (code) => code === base || code.startsWith(base + '_'),
    );
  } catch (error) {
    console.error('Error checking section access:', error);
    return false;
  }
}

/**
 * The navigation tree without the pages the user cannot open. A section stays
 * when the user may open it or any page under it.
 */
export function filterNavigationByAccess(navigationStructure: NavTree): NavTree {
  try {
    if (isAdmin()) {
      return navigationStructure;
    }

    const filteredStructure: NavTree = {};

    for (const [path, item] of Object.entries(navigationStructure)) {
      // Filter the children first so a section stays visible when the user
      // may open only some pages under it.
      const filteredChildren = filterNavigationByAccess(item.children || {});
      const hasDirectAccess = hasRouteAccess(path);
      const hasVisibleChildren = Object.keys(filteredChildren).length > 0;

      if (hasDirectAccess || hasVisibleChildren) {
        filteredStructure[path] = { ...item, children: filteredChildren };
      }
    }

    return filteredStructure;
  } catch (error) {
    console.error('Error filtering navigation:', error);
    return {};
  }
}
