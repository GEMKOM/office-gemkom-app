import {
  BAR_STOCK_ROUTE,
  MOVED_ROUTES,
  PIECES_FORWARD,
  PIECES_ROUTE,
  PLATE_STOCK_ROUTE,
  REPLACED_HUB_ROUTES,
  RETIRED_ROUTES,
} from '@/routes/movedRoutes';
import { createBrowserRouter, redirect, type RouteObject } from 'react-router';
import type { RouteAccessHandle } from '@/auth/RequireRoute';
import { NotFound } from '@/pages/NotFound';
import { RootLayout } from '@/shell/RootLayout';
import { MERGED_REPORT_ROUTES } from './mergedReports';
import { RouteError } from './RouteError';
import { RouteLoading } from './RouteLoading';

const hub: RouteAccessHandle = { access: 'hub' };

// One page for every manufacturing hub; it picks its cards by path.
const manufacturingHub = async () => ({
  Component: (await import('@/pages/manufacturing/ManufacturingHubPage')).ManufacturingHubPage,
});

// /manufacturing itself: a lane per area with live figures, not cards.
const manufacturingSectionHub = async () => ({
  Component: (await import('@/pages/manufacturing/section/ManufacturingSectionHubPage'))
    .ManufacturingSectionHubPage,
});

// Every report hub is the Rapor Merkezi filtered to its departments.
const reportHub = async () => ({
  Component: (await import('@/pages/reports/ReportHubPage')).ReportHubPage,
});

/**
 * The hash of the URL being loaded. A loader's Request carries no fragment, but
 * when an old bookmark is opened (a full page load) its hash is still in the
 * address bar, and the forward keeps it.
 */
function addressBarHash(request: Request): string {
  if (typeof window === 'undefined') return '';
  return window.location.pathname === new URL(request.url).pathname ? window.location.hash : '';
}

/**
 * The old URL of a report that was merged into another: forwards there with
 * the view preset, keeping the rest of the query (deep links such as ?edit=).
 * It stays in migrated-routes.json so bookmarks keep loading the SPA.
 */
function mergedInto(path: string, target: string, preset: Record<string, string>): RouteObject {
  return {
    path,
    loader: ({ request }) => {
      const params = new URL(request.url).searchParams;
      for (const [key, value] of Object.entries(preset)) params.set(key, value);
      return redirect(`${target}/?${params.toString()}${addressBarHash(request)}`);
    },
  };
}

/**
 * The old URL of a page that moved, or of a hub that gave way to its only page
 * (routes/movedRoutes.ts): forwards there with the query and hash (?machine=, ?cut=).
 * Listed in migrated-routes.json like mergedInto().
 */
function movedTo(path: string, target: string): RouteObject {
  return {
    path,
    loader: ({ request }) => {
      const url = new URL(request.url);
      return redirect(`${target}/${url.search}${url.hash || addressBarHash(request)}`);
    },
  };
}

// Each migrated page is a lazy route so it ships as its own chunk. A route added
// here must also be listed in migrated-routes.json (router.test.ts checks this).
export const appRoutes: RouteObject[] = [
  {
    // The landing page; every signed-in user may open it ('/' is always allowed).
    path: '/',
    handle: hub,
    lazy: async () => ({ Component: (await import('@/pages/home/HomePage')).HomePage }),
  },
  {
    // Rapor Merkezi: opens for anyone who can open one of its reports (accessControl.js).
    path: '/reports',
    lazy: async () => ({
      Component: (await import('@/pages/reports/ReportCenterPage')).ReportCenterPage,
    }),
  },
  {
    // Onaylar: a tab per approval queue. Open to everyone (accessControl.ts);
    // each tab shows only for a queue the user can open.
    path: '/approvals',
    lazy: async () => ({
      Component: (await import('@/pages/approvals/ApprovalsPage')).ApprovalsPage,
    }),
  },
  {
    path: '/general',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/general/GeneralHubPage')).GeneralHubPage,
    }),
  },
  {
    path: '/human_resources/overtime',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/general/OvertimeHubPage')).OvertimeHubPage,
    }),
  },
  {
    path: '/general/vacation',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/general/VacationHubPage')).VacationHubPage,
    }),
  },
  {
    path: '/it',
    handle: hub,
    lazy: async () => ({ Component: (await import('@/pages/it/ItHubPage')).ItHubPage }),
  },
  {
    path: '/isg',
    handle: hub,
    lazy: async () => ({ Component: (await import('@/pages/isg/IsgHubPage')).IsgHubPage }),
  },
  {
    path: '/sales',
    handle: hub,
    lazy: async () => ({ Component: (await import('@/pages/sales/SalesHubPage')).SalesHubPage }),
  },
  {
    path: '/sales/customers',
    lazy: async () => ({
      Component: (await import('@/pages/sales/customers/CustomersPage')).CustomersPage,
    }),
  },
  {
    path: '/sales/catalog',
    lazy: async () => ({
      Component: (await import('@/pages/sales/catalog/CatalogPage')).CatalogPage,
    }),
  },
  {
    path: '/sales/cost-table',
    lazy: async () => ({
      Component: (await import('@/pages/sales/cost-table/CostTablePage')).CostTablePage,
    }),
  },
  {
    path: '/sales/offers',
    lazy: async () => ({
      Component: (await import('@/pages/sales/offers/OffersPage')).OffersPage,
    }),
  },
  { path: '/manufacturing', handle: hub, lazy: manufacturingSectionHub },
  // CNC and linear cutting sit under Planlama; the page picks their cards by path.
  { path: '/planning/cnc-cutting', handle: hub, lazy: manufacturingHub },
  { path: '/planning/linear-cutting', handle: hub, lazy: manufacturingHub },
  { path: '/manufacturing/machining', handle: hub, lazy: manufacturingHub },
  { path: '/manufacturing/machining/tasks', handle: hub, lazy: manufacturingHub },
  { path: '/manufacturing/maintenance', handle: hub, lazy: manufacturingHub },
  { path: '/manufacturing/subcontracting', handle: hub, lazy: manufacturingHub },
  { path: '/manufacturing/welding', handle: hub, lazy: manufacturingHub },
  { path: '/manufacturing/welding/reports', handle: hub, lazy: reportHub },
  { path: '/manufacturing/maintenance/reports', handle: hub, lazy: reportHub },
  { path: '/manufacturing/reports', handle: hub, lazy: reportHub },
  {
    path: '/procurement',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/procurement/ProcurementHubPage')).ProcurementHubPage,
    }),
  },
  {
    path: '/procurement/purchase-requests',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/procurement/PurchaseRequestsHubPage'))
        .PurchaseRequestsHubPage,
    }),
  },
  {
    path: '/procurement/reports',
    handle: hub,
    lazy: reportHub,
  },
  {
    path: '/procurement/suppliers',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/procurement/SuppliersHubPage')).SuppliersHubPage,
    }),
  },
  {
    path: '/planning',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/planning/PlanningHubPage')).PlanningHubPage,
    }),
  },
  {
    path: '/warehouse',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/WarehouseHubPage')).WarehouseHubPage,
    }),
  },
  // Konumlar: the shelves and racks stock sits on (warehouse and planning keep them).
  {
    path: '/warehouse/locations',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/locations/LocationsPage')).WarehouseLocationsPage,
    }),
  },
  {
    path: '/planning/stock-locations',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/locations/LocationsPage')).PlanningLocationsPage,
    }),
  },
  {
    path: '/warehouse/counts',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/counts/StockCountsPage')).StockCountsPage,
    }),
  },
  {
    path: '/warehouse/count-approvals',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/counts/CountApprovalsPage')).CountApprovalsPage,
    }),
  },
  {
    path: '/warehouse/production-slips',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/production/ProductionSlipsPage'))
        .ProductionSlipsPage,
    }),
  },
  // Hammadde (free stock) and İş Emri (stock per job): the warehouse's daily inventories.
  {
    path: '/warehouse/raw-materials',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/inventories/InventoryPages')).HammaddePage,
    }),
  },
  {
    path: '/warehouse/job-stock',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/inventories/InventoryPages')).IsEmriPage,
    }),
  },
  // İş Emri Parçaları: made-to-order parts per job, and the count lists loaded from Excel.
  {
    path: '/warehouse/job-parts',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/job-parts/JobPartsPage')).JobPartsPage,
    }),
  },
  // Sarf Çıkışı: consumables handed out without a request.
  {
    path: '/warehouse/consumables',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/consumables/ConsumablesPage')).ConsumablesPage,
    }),
  },
  {
    path: '/warehouse/transfers',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/transfers/TransfersPage')).TransfersPage,
    }),
  },
  // Ana Stok and Ekipman (moved from Planlama › Stok; movedRoutes.ts).
  {
    path: '/warehouse/stock',
    lazy: async () => ({
      Component: (await import('@/pages/planning/inventory/cards/InventoryCardsPage'))
        .InventoryCardsPage,
    }),
  },
  {
    path: '/warehouse/equipment',
    lazy: async () => ({
      Component: (await import('@/pages/planning/inventory/equipment/EquipmentPage')).EquipmentPage,
    }),
  },
  // Sac Stoğu / Boy Stoğu: one page, one kind each, under Depo and under the
  // planning cutting sections (CNC Kesim / Lineer Kesim).
  {
    path: PLATE_STOCK_ROUTE,
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/pieces/PiecesPage')).WarehousePlateStockPage,
    }),
  },
  {
    path: BAR_STOCK_ROUTE,
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/pieces/PiecesPage')).WarehouseBarStockPage,
    }),
  },
  {
    path: '/planning/cnc-cutting/plate-stock',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/pieces/PiecesPage')).CncPlateStockPage,
    }),
  },
  {
    path: '/planning/linear-cutting/bar-stock',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/pieces/PiecesPage')).LinearBarStockPage,
    }),
  },
  {
    // The old Sac ve Boy Stoğu: Boy Stoğu for ?kind=boy, else Sac Stoğu; the
    // rest of the query (?piece=, ?item=) and the hash carry over.
    path: PIECES_ROUTE,
    loader: ({ request }) => {
      const url = new URL(request.url);
      const target =
        url.searchParams.get('kind') === 'boy' ? BAR_STOCK_ROUTE : PIECES_FORWARD[PIECES_ROUTE]!;
      url.searchParams.delete('kind');
      const query = url.searchParams.toString();
      return redirect(
        `${target}/${query ? `?${query}` : ''}${url.hash || addressBarHash(request)}`,
      );
    },
  },
  {
    path: '/warehouse/mikro-comparison',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/mikro-comparison/MikroComparisonPage'))
        .MikroComparisonPage,
    }),
  },
  {
    path: '/warehouse/weight-reduction',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/weight-reduction/WeightReductionPage'))
        .WeightReductionPage,
    }),
  },
  {
    path: '/warehouse/accounting-export',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/accounting-export/AccountingExportPage'))
        .AccountingExportPage,
    }),
  },
  {
    path: '/warehouse/stock-check',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/stock-check/StockCheckPage')).StockCheckPage,
    }),
  },
  {
    path: '/warehouse/goods-receipts',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/receipts/GoodsReceiptsPage')).GoodsReceiptsPage,
    }),
  },
  {
    path: '/logistics',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/logistics/LogisticsHubPage')).LogisticsHubPage,
    }),
  },
  {
    path: '/accounting',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/accounting/AccountingHubPage')).AccountingHubPage,
    }),
  },
  {
    path: '/finance',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/finance/FinanceHubPage')).FinanceHubPage,
    }),
  },
  {
    path: '/finance/reports',
    handle: hub,
    lazy: reportHub,
  },
  {
    path: '/management',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/management/ManagementHubPage')).ManagementHubPage,
    }),
  },
  {
    path: '/management/reports',
    handle: hub,
    lazy: reportHub,
  },
  {
    path: '/human_resources',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/human_resources/HumanResourcesHubPage'))
        .HumanResourcesHubPage,
    }),
  },
  {
    path: '/human_resources/attendance',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/human_resources/attendance/AttendanceHubPage'))
        .AttendanceHubPage,
    }),
  },
  {
    path: '/quality-control',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/quality-control/QualityControlHubPage'))
        .QualityControlHubPage,
    }),
  },
  {
    path: '/projects',
    handle: hub,
    lazy: async () => ({
      Component: (await import('@/pages/projects/ProjectsHubPage')).ProjectsHubPage,
    }),
  },
  {
    path: '/projects/estimates',
    lazy: async () => ({
      Component: (await import('@/pages/projects/estimates/EstimatesPage')).EstimatesPage,
    }),
  },
  {
    path: '/projects/references',
    lazy: async () => ({
      Component: (await import('@/pages/projects/references/ReferencesPage')).ReferencesPage,
    }),
  },
  {
    path: '/projects/project-tracking',
    lazy: async () => ({
      Component: (await import('@/pages/projects/project-tracking/ProjectTrackingPage'))
        .ProjectTrackingPage,
    }),
  },
  {
    path: '/design',
    handle: hub,
    lazy: async () => ({ Component: (await import('@/pages/design/DesignHubPage')).DesignHubPage }),
  },
  // Bilgi İşlem list pages (Phase 3b).
  {
    path: '/it/approvals',
    lazy: async () => ({
      Component: (await import('@/pages/it/approvals/ApprovalsPage')).ApprovalsPage,
    }),
  },
  {
    path: '/it/feedback',
    lazy: async () => ({
      Component: (await import('@/pages/it/feedback/FeedbackPage')).FeedbackPage,
    }),
  },
  {
    path: '/it/groups',
    lazy: async () => ({ Component: (await import('@/pages/it/groups/GroupsPage')).GroupsPage }),
  },
  {
    path: '/it/inventory',
    lazy: async () => ({
      Component: (await import('@/pages/it/inventory/InventoryPage')).InventoryPage,
    }),
  },
  {
    path: '/it/neo',
    lazy: async () => ({ Component: (await import('@/pages/it/neo/NeoUsagePage')).NeoUsagePage }),
  },
  {
    path: '/it/password-resets',
    lazy: async () => ({
      Component: (await import('@/pages/it/password-resets/PasswordResetsPage')).PasswordResetsPage,
    }),
  },
  {
    path: '/it/permissions',
    lazy: async () => ({
      Component: (await import('@/pages/it/permissions/PermissionsPage')).PermissionsPage,
    }),
  },
  {
    path: '/it/job-completion',
    lazy: async () => ({
      Component: (await import('@/pages/it/job-completion/JobCompletionPage')).JobCompletionPage,
    }),
  },
  // Phase 3b: quality control, HR and other list pages.
  {
    path: '/quality-control/cost-lines',
    lazy: async () => ({
      Component: (await import('@/pages/quality-control/cost-lines/CostLinesPage')).CostLinesPage,
    }),
  },
  {
    path: '/quality-control/documents',
    lazy: async () => ({
      Component: (await import('@/pages/quality-control/documents/DocumentsPage')).DocumentsPage,
    }),
  },
  {
    path: '/quality-control/ncrs',
    lazy: async () => ({
      Component: (await import('@/pages/quality-control/ncrs/NcrsPage')).NcrsPage,
    }),
  },
  {
    path: '/quality-control/qc-reviews',
    lazy: async () => ({
      Component: (await import('@/pages/quality-control/qc-reviews/QcReviewsPage')).QcReviewsPage,
    }),
  },
  {
    path: '/human_resources/users',
    lazy: async () => ({
      Component: (await import('@/pages/human_resources/users/UsersPage')).UsersPage,
    }),
  },
  {
    path: '/human_resources/org/positions',
    lazy: async () => ({
      Component: (await import('@/pages/human_resources/org/positions/PositionsPage'))
        .PositionsPage,
    }),
  },
  {
    path: '/human_resources/org',
    lazy: async () => ({
      Component: (await import('@/pages/human_resources/org/OrgChartPage')).OrgChartPage,
    }),
  },
  {
    path: '/human_resources/attendance/pending-overrides',
    lazy: async () => ({
      Component: (
        await import('@/pages/human_resources/attendance/pending-overrides/PendingOverridesPage')
      ).PendingOverridesPage,
    }),
  },
  {
    path: '/human_resources/attendance/shift-rules',
    lazy: async () => ({
      Component: (await import('@/pages/human_resources/attendance/shift-rules/ShiftRulesPage'))
        .ShiftRulesPage,
    }),
  },
  {
    path: '/human_resources/attendance/summary',
    lazy: async () => ({
      Component: (await import('@/pages/human_resources/attendance/summary/AttendanceSummaryPage'))
        .AttendanceSummaryPage,
    }),
  },
  {
    path: '/human_resources/reports/wages',
    lazy: async () => ({
      Component: (await import('@/pages/human_resources/reports/wages/WageReportPage'))
        .WageReportPage,
    }),
  },
  {
    path: '/accounting/subcontracting-statements',
    lazy: async () => ({
      Component: (
        await import('@/pages/accounting/subcontracting-statements/SubcontractingStatementsPage')
      ).SubcontractingStatementsPage,
    }),
  },
  {
    path: '/accounting/stock-value',
    lazy: async () => ({
      Component: (await import('@/pages/accounting/stock-value/StockValuePage')).StockValuePage,
    }),
  },
  {
    path: '/accounting/stock-costs',
    lazy: async () => ({
      Component: (await import('@/pages/accounting/stock-costs/StockCostsPage')).StockCostsPage,
    }),
  },
  {
    path: '/accounting/job-cost-by-period',
    lazy: async () => ({
      Component: (await import('@/pages/accounting/period-cost/PeriodCostPage')).PeriodCostPage,
    }),
  },
  {
    path: '/manufacturing/machining/create-task',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/machining/create-task/CreateTaskPage'))
        .CreateTaskPage,
    }),
  },
  // ---- department task pages (components/department-tasks) ----
  {
    path: '/design/projects',
    lazy: async () => ({
      Component: (await import('@/pages/design/projects/DesignProjectsPage')).DesignProjectsPage,
    }),
  },
  {
    path: '/logistics/projects',
    lazy: async () => ({
      Component: (await import('@/pages/logistics/projects/LogisticsProjectsPage'))
        .LogisticsProjectsPage,
    }),
  },
  {
    path: '/manufacturing/projects',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/projects/ManufacturingProjectsPage'))
        .ManufacturingProjectsPage,
    }),
  },
  {
    path: '/planning/projects',
    lazy: async () => ({
      Component: (await import('@/pages/planning/projects/PlanningProjectsPage'))
        .PlanningProjectsPage,
    }),
  },
  {
    path: '/procurement/projects',
    lazy: async () => ({
      Component: (await import('@/pages/procurement/projects/ProcurementProjectsPage'))
        .ProcurementProjectsPage,
    }),
  },
  {
    path: '/design/revision-requests',
    lazy: async () => ({
      Component: (await import('@/pages/design/revision-requests/RevisionRequestsPage'))
        .RevisionRequestsPage,
    }),
  },
  {
    path: '/logistics/cost-lines',
    lazy: async () => ({
      Component: (await import('@/pages/logistics/cost-lines/ShippingCostLinesPage'))
        .ShippingCostLinesPage,
    }),
  },
  {
    path: '/finance/purchase-orders',
    lazy: async () => ({
      Component: (await import('@/pages/finance/purchase-orders/FinanceOperationsPage'))
        .FinanceOperationsPage,
    }),
  },
  {
    path: '/finance/reports/projects',
    lazy: async () => ({
      Component: (await import('@/pages/finance/reports/projects/ProjectsReportPage'))
        .ProjectsReportPage,
    }),
  },
  // ---- Genel list pages (Phase 3b) ----
  {
    path: '/general/crane-requests/list',
    lazy: async () => ({
      Component: (await import('@/pages/general/crane-requests/list/CraneRequestsListPage'))
        .CraneRequestsListPage,
    }),
  },
  {
    path: '/general/crane-requests/pending',
    lazy: async () => ({
      Component: (await import('@/pages/general/crane-requests/pending/CraneRequestsPendingPage'))
        .CraneRequestsPendingPage,
    }),
  },
  {
    path: '/general/crane-requests/prices',
    lazy: async () => ({
      Component: (await import('@/pages/general/crane-requests/prices/CranePricesPage'))
        .CranePricesPage,
    }),
  },
  {
    path: '/general/fason',
    lazy: async () => ({
      Component: (await import('@/pages/general/fason/FasonPage')).FasonPage,
    }),
  },
  {
    // Depo → Kesim Planı Çıkışı: Lineer Kesim plans handed to the workshop.
    path: '/warehouse/cutting-plans',
    lazy: async () => ({
      Component: (await import('@/pages/warehouse/cutting-plans/CuttingPlanHandOutPage'))
        .CuttingPlanHandOutPage,
    }),
  },
  {
    // The warehouse's view of the fason jobs (Depo → Fason Sevkiyatı).
    path: '/warehouse/fason',
    lazy: async () => ({
      Component: (await import('@/pages/general/fason/FasonPage')).WarehouseFasonPage,
    }),
  },
  {
    // Procurement's view of the fason jobs (Satın Alma → Fason Takibi).
    path: '/procurement/fason',
    lazy: async () => ({
      Component: (await import('@/pages/general/fason/FasonPage')).ProcurementFasonPage,
    }),
  },
  {
    path: '/general/department-requests/list',
    lazy: async () => ({
      Component: (
        await import('@/pages/general/department-requests/list/DepartmentRequestsListPage')
      ).DepartmentRequestsListPage,
    }),
  },
  {
    // Talepler › Bakım Talepleri: the İmalat fault list in its requester mode.
    path: '/general/maintenance-requests',
    lazy: async () => ({
      Component: (await import('@/pages/general/maintenance-requests/MaintenanceRequestsPage'))
        .MaintenanceRequestsPage,
    }),
  },
  {
    path: '/general/department-requests/pending',
    lazy: async () => ({
      Component: (
        await import('@/pages/general/department-requests/pending/PendingDepartmentRequestsPage')
      ).PendingDepartmentRequestsPage,
    }),
  },
  {
    path: '/human_resources/overtime/pending',
    lazy: async () => ({
      Component: (await import('@/pages/general/overtime/pending/OvertimePendingPage'))
        .OvertimePendingPage,
    }),
  },
  {
    path: '/human_resources/overtime/registry',
    lazy: async () => ({
      Component: (await import('@/pages/general/overtime/registry/OvertimeRegistryPage'))
        .OvertimeRegistryPage,
    }),
  },
  {
    path: '/human_resources/overtime/users',
    lazy: async () => ({
      Component: (await import('@/pages/general/overtime/users/OvertimeUsersPage'))
        .OvertimeUsersPage,
    }),
  },
  {
    path: '/human_resources/overtime/welding-report',
    lazy: async () => ({
      Component: (await import('@/pages/general/overtime/welding-report/WeldingReportPage'))
        .WeldingReportPage,
    }),
  },
  {
    path: '/general/vacation/pending',
    lazy: async () => ({
      Component: (await import('@/pages/general/vacation/pending/VacationPendingPage'))
        .VacationPendingPage,
    }),
  },
  {
    path: '/general/vacation/requests',
    lazy: async () => ({
      Component: (await import('@/pages/general/vacation/requests/VacationRequestsPage'))
        .VacationRequestsPage,
    }),
  },
  {
    path: '/warehouse/machines',
    lazy: async () => ({
      Component: (await import('@/pages/general/machines/MachinesPage')).MachinesPage,
    }),
  },
  // Günün Quizi: personal like notifications (ALWAYS_ALLOWED_ROUTES); the API
  // itself admits office-portal users only.
  {
    path: '/quiz',
    lazy: async () => ({ Component: (await import('@/pages/quiz/QuizPage')).QuizPage }),
  },
  {
    path: '/quiz/leaderboard',
    lazy: async () => ({
      Component: (await import('@/pages/quiz/LeaderboardPage')).LeaderboardPage,
    }),
  },
  {
    path: '/quiz/review',
    lazy: async () => ({ Component: (await import('@/pages/quiz/ReviewPage')).ReviewPage }),
  },
  {
    path: '/quiz/manage',
    lazy: async () => ({ Component: (await import('@/pages/quiz/ManagePage')).ManagePage }),
  },
  {
    path: '/general/notifications',
    lazy: async () => ({
      Component: (await import('@/pages/general/notifications/NotificationsPage'))
        .NotificationsPage,
    }),
  },
  // Phase 3b: CNC kesim, lineer kesim (now under Planlama) and talaşlı imalat lists and reports.
  { path: '/planning/cnc-cutting/reports', handle: hub, lazy: reportHub },
  { path: '/manufacturing/machining/reports', handle: hub, lazy: reportHub },
  {
    path: '/planning/cnc-cutting/dashboard',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/cnc-cutting/dashboard/CncDashboardPage'))
        .CncDashboardPage,
    }),
  },
  {
    path: '/planning/linear-cutting/dashboard',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/linear-cutting/dashboard/LinearCuttingDashboardPage')
      ).LinearCuttingDashboardPage,
    }),
  },
  {
    path: '/planning/linear-cutting/cuts',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/linear-cutting/cuts/LinearCuttingCutsPage'))
        .LinearCuttingCutsPage,
    }),
  },
  {
    path: '/planning/linear-cutting/tasks',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/linear-cutting/tasks/LinearCuttingTasksPage'))
        .LinearCuttingTasksPage,
    }),
  },
  {
    path: '/manufacturing/machining/dashboard',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/machining/dashboard/MachiningDashboardPage'))
        .MachiningDashboardPage,
    }),
  },
  {
    path: '/planning/cnc-cutting/cuts',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/cnc-cutting/cuts/CncCutsPage')).CncCutsPage,
    }),
  },
  {
    path: '/planning/cnc-cutting/reports/parts-search',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/cnc-cutting/reports/parts-search/PartsSearchPage')
      ).PartsSearchPage,
    }),
  },
  // Reports merged from one page per department (old URLs forward below).
  {
    path: '/manufacturing/reports/finished-timers',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/reports/finished-timers/FinishedTimersPage'))
        .FinishedTimersPage,
    }),
  },
  {
    path: '/manufacturing/reports/user-report',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/reports/user-report/UserReportPage'))
        .UserReportPage,
    }),
  },
  {
    path: '/manufacturing/reports/job-costs',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/reports/job-costs/JobCostsPage'))
        .JobCostsPage,
    }),
  },
  ...Object.entries(MERGED_REPORT_ROUTES).map(([path, { to, preset }]) =>
    mergedInto(path, to, preset),
  ),
  ...Object.entries({ ...MOVED_ROUTES, ...REPLACED_HUB_ROUTES, ...RETIRED_ROUTES }).map(
    ([path, to]) => movedTo(path, to),
  ),
  // Manufacturing shop-floor lists and reports (Phase 3b).
  {
    path: '/manufacturing/subcontracting/adjustments',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/subcontracting/adjustments/AdjustmentsPage'))
        .AdjustmentsPage,
    }),
  },
  {
    path: '/manufacturing/subcontracting/subcontractors',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/subcontracting/subcontractors/SubcontractorsPage')
      ).SubcontractorsPage,
    }),
  },
  {
    path: '/manufacturing/welding/reports/user-work-hours',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/welding/reports/user-work-hours/UserWorkHoursPage')
      ).UserWorkHoursPage,
    }),
  },
  {
    path: '/manufacturing/welding/teams',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/welding/teams/WeldingTeamsPage'))
        .WeldingTeamsPage,
    }),
  },
  {
    path: '/manufacturing/material-tracking',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/material-tracking/MaterialTrackingPage'))
        .MaterialTrackingPage,
    }),
  },
  {
    // The same page under Depo, so its back arrow and trail stay in Depo.
    path: '/warehouse/pull-requests',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/material-tracking/pull-requests/PullRequestsPage')
      ).PullRequestsPage,
    }),
  },
  {
    path: '/manufacturing/maintenance/dashboard',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/maintenance/dashboard/MaintenanceDashboardPage')
      ).MaintenanceDashboardPage,
    }),
  },
  {
    path: '/manufacturing/maintenance/fault-requests',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/maintenance/fault-requests/FaultRequestsPage')
      ).FaultRequestsPage,
    }),
  },
  {
    path: '/manufacturing/maintenance/stock',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/maintenance/stock/MaintenanceStockPage'))
        .MaintenanceStockPage,
    }),
  },
  {
    path: '/manufacturing/maintenance/reports/faults',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/maintenance/reports/faults/FaultsReportPage'))
        .FaultsReportPage,
    }),
  },
  {
    path: '/manufacturing/maintenance/reports/monthly-metrics',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/maintenance/reports/monthly-metrics/MonthlyMetricsPage')
      ).MonthlyMetricsPage,
    }),
  },
  {
    path: '/manufacturing/maintenance/reports/staff-report',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/maintenance/reports/staff-report/StaffReportPage')
      ).StaffReportPage,
    }),
  },
  // Phase 3b: planning and procurement lists.
  {
    path: '/planning/items',
    lazy: async () => ({
      Component: (await import('@/pages/planning/items/PlanningItemsPage')).PlanningItemsPage,
    }),
  },
  {
    path: '/planning/offer-conversions',
    lazy: async () => ({
      Component: (await import('@/pages/planning/offer-conversions/OfferConversionsPage'))
        .OfferConversionsPage,
    }),
  },
  {
    path: '/planning/job-recipe',
    lazy: async () => ({
      Component: (await import('@/pages/planning/job-recipe/JobRecipePage')).JobRecipePage,
    }),
  },
  {
    path: '/planning/department-requests',
    lazy: async () => ({
      Component: (await import('@/pages/planning/department-requests/DepartmentRequestsPage'))
        .DepartmentRequestsPage,
    }),
  },
  {
    path: '/procurement/critical-items',
    lazy: async () => ({
      Component: (await import('@/pages/procurement/critical-items/CriticalItemsPage'))
        .CriticalItemsPage,
    }),
  },
  {
    path: '/procurement/planning-items',
    lazy: async () => ({
      Component: (await import('@/pages/procurement/planning-items/ProcurementPlanningItemsPage'))
        .ProcurementPlanningItemsPage,
    }),
  },
  {
    path: '/procurement/reports/items',
    lazy: async () => ({
      Component: (await import('@/pages/procurement/reports/items/ItemsReportPage'))
        .ItemsReportPage,
    }),
  },
  {
    path: '/procurement/reports/staff',
    lazy: async () => ({
      Component: (await import('@/pages/procurement/reports/staff/StaffReportPage'))
        .StaffReportPage,
    }),
  },
  {
    path: '/procurement/reports/suppliers',
    lazy: async () => ({
      Component: (await import('@/pages/procurement/reports/suppliers/SuppliersReportPage'))
        .SuppliersReportPage,
    }),
  },
  {
    path: '/procurement/suppliers/list',
    lazy: async () => ({
      Component: (await import('@/pages/procurement/suppliers/list/SuppliersPage')).SuppliersPage,
    }),
  },
  {
    path: '/procurement/suppliers/payment-terms',
    lazy: async () => ({
      Component: (await import('@/pages/procurement/suppliers/payment-terms/PaymentTermsPage'))
        .PaymentTermsPage,
    }),
  },
  // Talaşlı İmalat tasks
  {
    path: '/manufacturing/machining/tasks/list',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/machining/tasks/list/MachiningPartsPage'))
        .MachiningPartsPage,
    }),
  },
  {
    path: '/manufacturing/machining/tasks/create',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/machining/tasks/create/MachiningCreateTasksPage')
      ).MachiningCreateTasksPage,
    }),
  },
  {
    path: '/planning/procurement-lines',
    lazy: async () => ({
      Component: (await import('@/pages/planning/procurement-lines/ProcurementLinesPage'))
        .ProcurementLinesPage,
    }),
  },
  {
    path: '/human_resources/overtime/cost-report',
    lazy: async () => ({
      Component: (await import('@/pages/general/overtime/cost-report/CostReportPage'))
        .CostReportPage,
    }),
  },
  {
    path: '/human_resources/overtime/machining-report',
    lazy: async () => ({
      Component: (await import('@/pages/general/overtime/machining-report/MachiningReportPage'))
        .MachiningReportPage,
    }),
  },
  {
    path: '/manufacturing/machining/reports/daily-efficiency',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/machining/reports/daily-efficiency/DailyEfficiencyPage')
      ).DailyEfficiencyPage,
    }),
  },
  {
    path: '/manufacturing/machining/reports/performance',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/machining/reports/performance/PerformanceReportPage')
      ).PerformanceReportPage,
    }),
  },
  {
    path: '/manufacturing/machining/reports/sum-report',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/machining/reports/sum-report/SumReportPage'))
        .SumReportPage,
    }),
  },
  {
    path: '/human_resources/special-days',
    lazy: async () => ({
      Component: (await import('@/pages/human_resources/special-days/SpecialDaysPreviewPage'))
        .SpecialDaysPreviewPage,
    }),
  },
  {
    path: '/human_resources/vacation',
    lazy: async () => ({
      Component: (await import('@/pages/human_resources/vacation/HrVacationPage')).HrVacationPage,
    }),
  },
  {
    path: '/human_resources/attendance/records',
    lazy: async () => ({
      Component: (await import('@/pages/human_resources/attendance/records/AttendanceRecordsPage'))
        .AttendanceRecordsPage,
    }),
  },
  {
    path: '/procurement/purchase-requests/create',
    lazy: async () => ({
      Component: (
        await import('@/pages/procurement/purchase-requests/create/CreatePurchaseRequestPage')
      ).CreatePurchaseRequestPage,
    }),
  },
  {
    path: '/procurement/purchase-requests/pending',
    lazy: async () => ({
      Component: (await import('@/pages/procurement/purchase-requests/pending/PendingRequestsPage'))
        .PendingRequestsPage,
    }),
  },
  {
    path: '/procurement/purchase-requests/registry',
    lazy: async () => ({
      Component: (await import('@/pages/procurement/purchase-requests/registry/RegistryPage'))
        .RegistryPage,
    }),
  },
  {
    path: '/procurement/payment-lists',
    lazy: async () => ({
      Component: (await import('@/pages/procurement/payment-lists/PaymentListsPage'))
        .PaymentListsPage,
    }),
  },
  {
    path: '/procurement/delivery-differences',
    lazy: async () => ({
      Component: (await import('@/pages/procurement/delivery-differences/DeliveryDifferencesPage'))
        .DeliveryDifferencesPage,
    }),
  },
  {
    path: '/planning/task-templates',
    lazy: async () => ({
      Component: (await import('@/pages/planning/task-templates/TaskTemplatesPage'))
        .TaskTemplatesPage,
    }),
  },
  {
    path: '/planning/project-planning',
    lazy: async () => ({
      Component: (await import('@/pages/planning/project-planning/ProjectPlanningPage'))
        .ProjectPlanningPage,
    }),
  },
  {
    path: '/manufacturing/welding/time-entries',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/welding/time-entries/TimeEntriesPage'))
        .TimeEntriesPage,
    }),
  },
  {
    path: '/manufacturing/welding/timesheets',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/welding/timesheets/TimesheetsPage'))
        .TimesheetsPage,
    }),
  },
  {
    path: '/it/notifications',
    lazy: async () => ({
      Component: (await import('@/pages/it/notifications/NotificationConfigsPage'))
        .NotificationConfigsPage,
    }),
  },
  {
    path: '/manufacturing/subcontracting/labor-pricing',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/subcontracting/labor-pricing/LaborPricingPage')
      ).LaborPricingPage,
    }),
  },
  {
    path: '/manufacturing/subcontracting/overview',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/subcontracting/overview/OverviewPage'))
        .OverviewPage,
    }),
  },
  {
    path: '/manufacturing/subcontracting/statements',
    lazy: async () => ({
      Component: (await import('@/pages/manufacturing/subcontracting/statements/StatementsPage'))
        .StatementsPage,
    }),
  },
  // Attachments, file preview and rich text (discussions)
  {
    path: '/general/discussions',
    lazy: async () => ({
      Component: (await import('@/pages/general/discussions/DiscussionsPage')).DiscussionsPage,
    }),
  },
  // Raporlarım: self-built reports (user menu); ?report=, ?new=1, ?edit= pick the view.
  {
    path: '/general/my-reports',
    lazy: async () => ({
      Component: (await import('@/pages/general/my-reports/MyReportsPage')).MyReportsPage,
    }),
  },
  {
    path: '/isg/issues',
    lazy: async () => ({
      Component: (await import('@/pages/isg/issues/IsgIssuesPage')).IsgIssuesPage,
    }),
  },
  {
    path: '/design/release-approvals',
    lazy: async () => ({
      Component: (await import('@/pages/design/release-approvals/ReleaseApprovalsPage'))
        .ReleaseApprovalsPage,
    }),
  },
  // Capacity planning and machining reports on the React Gantt.
  {
    path: '/planning/cnc-cutting/capacity',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/cnc-cutting/capacity/planning/CncPlanningPage')
      ).CncPlanningPage,
    }),
  },
  {
    path: '/planning/linear-cutting/capacity',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/linear-cutting/capacity/planning/LinearPlanningPage')
      ).LinearPlanningPage,
    }),
  },
  {
    path: '/manufacturing/machining/capacity/planning',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/machining/capacity/planning/MachiningPlanningPage')
      ).MachiningPlanningPage,
    }),
  },
  {
    path: '/manufacturing/machining/reports/history',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/machining/reports/history/MachiningHistoryPage')
      ).MachiningHistoryPage,
    }),
  },
  {
    path: '/manufacturing/machining/reports/production-plan',
    lazy: async () => ({
      Component: (
        await import('@/pages/manufacturing/machining/reports/production-plan/ProductionPlanPage')
      ).ProductionPlanPage,
    }),
  },
  // Management and finance dashboards (charts load with these pages only).
  {
    path: '/management/reports/overview',
    lazy: async () => ({
      Component: (await import('@/pages/management/reports/overview/OverviewReportPage'))
        .OverviewReportPage,
    }),
  },
  {
    path: '/finance/reports/executive-overview',
    lazy: async () => ({
      Component: (await import('@/pages/finance/reports/executive-overview/ExecutiveOverviewPage'))
        .ExecutiveOverviewPage,
    }),
  },
  {
    path: '/management/reports/cash-flow',
    lazy: async () => ({
      Component: (await import('@/pages/management/reports/cash-flow/CashFlowReportPage'))
        .CashFlowReportPage,
    }),
  },
  {
    path: '/management/dashboard',
    lazy: async () => ({
      Component: (await import('@/pages/management/dashboard/ManagementDashboardPage'))
        .ManagementDashboardPage,
    }),
  },
  {
    path: '/management/analytics',
    lazy: async () => ({
      Component: (await import('@/pages/management/analytics/AnalyticsPage')).AnalyticsPage,
    }),
  },
];

const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: '/react-preview',
        lazy: async () => ({ Component: (await import('@/pages/dev/ReactPreview')).ReactPreview }),
      },
      {
        path: '/react-preview/ui',
        lazy: async () => ({ Component: (await import('@/pages/dev/UiPreview')).UiPreview }),
      },
      {
        path: '/react-preview/gantt',
        lazy: async () => ({ Component: (await import('@/pages/dev/GanttPreview')).GanttPreview }),
      },
    ]
  : [];

// Signed-out pages: outside RootLayout, so no session check, rail or band.
// They are listed in migrated-routes.json like the app routes.
export const publicRoutes: RouteObject[] = [
  {
    path: '/login',
    lazy: async () => ({ Component: (await import('@/pages/auth/LoginPage')).LoginPage }),
  },
  {
    path: '/login/reset-password',
    lazy: async () => ({
      Component: (await import('@/pages/auth/ResetPasswordPage')).ResetPasswordPage,
    }),
  },
  {
    // Plan ve Sapmalar on its own: opened by a customer's share link without a
    // session (?share=), or by the office for printing (?job_no=, whose API
    // call signs in through apiFetch as usual).
    path: '/projects/plan-sheet',
    lazy: async () => ({
      Component: (await import('@/pages/projects/plan-sheet/PlanSheetPage')).PlanSheetPage,
    }),
  },
  {
    // A sales offer's manufacturing plan: a customer's share link without a
    // session (?share=), or the office's printable preview (?offer=, signed in
    // through apiFetch).
    path: '/sales/offer-plan',
    lazy: async () => ({
      Component: (await import('@/pages/sales/offer-plan/OfferPlanPage')).OfferPlanPage,
    }),
  },
];

// The pathless top route gives the first load something to show while the
// opened page's lazy chunk loads (React Router warns without one), and catches
// errors: a chunk a deploy removed reloads once, anything else gets our page.
export const routeTree: RouteObject[] = [
  {
    HydrateFallback: RouteLoading,
    ErrorBoundary: RouteError,
    children: [
      ...publicRoutes,
      {
        Component: RootLayout,
        children: [...appRoutes, ...devRoutes, { path: '*', Component: NotFound }],
      },
    ],
  },
];

export const router = createBrowserRouter(routeTree);
