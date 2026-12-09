# Tables in the web app

Where the app has tables, and how each user can fit them to their liking:
choose, hide, reorder and resize columns. Taken from the code on 2026-12-09
(`web/src/pages`).

## How column choices work

Almost every list is the shared `DataTable` (`web/src/ui/DataTable`).

**Every** `DataTable` lets the user drag the right edge of a column header to
make the column wider or narrower. Double-clicking that edge gives the column
back its own width. A narrowed column ends longer text in "…" and shows it in
full on hover. Columns can't go below 40 px or above 2000 px.

With a `columnsKey`, the table also gets the **Sütunlar** menu, and everything
is saved per user:

```tsx
<DataTable columnsKey="sales-offers" … />
```

- The menu lists the columns in the table's order. A checkbox shows or hides
  each one; the grip drags it to a new place, and the ▲/▼ buttons move it with
  the keyboard. **Varsayılana dön** resets order, visibility and widths to the
  page's default.
- The layout (order, on/off choices, widths) is saved for the signed-in user on
  the backend (`GET /users/me/table-preferences/`, `PUT`/`DELETE
  /users/me/table-preferences/<columnsKey>/`), so it follows them to any
  computer. A copy in the browser (`gk.tableLayouts.<userId>`) lets the table
  open in their layout before the request returns.
- Columns added to a page later appear at their default place and width;
  columns removed from a page are ignored. A column with `hideBelow` still
  hides on narrow screens unless the user turned it on or off themselves.
- The old browser-only choices (`gk.tableColumns.<key>`, visibility only) are
  still read, and move to the backend the first time the user changes the
  layout.
- Excel export is unchanged: all exportable columns in the page's order.
- Without a `columnsKey`, resizing still works but is forgotten when the page
  closes, and the menu only appears when a column has `hideBelow`
  (show/hide only).

**Choosing a key:** lowercase, unique across the app, `area-table`
(`sales-offers`, `warehouse-transfers`). Never rename a key once shipped, or
users lose their layout. Two tables on one page need two keys; a shared
component used by several pages takes a key per use (see
`reports-shared/UserDetailModal.tsx`).

## Not covered

- The dev UI preview (`dev/UiPreview.tsx`) and the one-column machine picker
  of the capacity pages (`capacity-shared/MachineList.tsx`) have no key on
  purpose. They still resize.
- Plain Mantine `<Table>`s (_plain Mantine table_ below) are mostly small
  tables and editing grids inside modals (e.g. the draft list, merge and offer
  dialogs on Satın Alma Talebi Oluştur). They have none of this; moving one to
  `DataTable` is a separate change per table.

## Inventory

**246 DataTables** and **81 plain Mantine tables** across the pages. **237** DataTables have a `columnsKey` (saved per user); the rest can still be resized, but nothing is remembered once the page closes.

Kind: _page_ is a page's own list, _tab_ a tab, panel or detail view, _modal_ a dialog. Line numbers are where the `<DataTable` starts. _computed_ keys are built from a prop (one key per module or view).

### Accounting (`pages/accounting`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| İş Emirleri | [period-cost/PeriodCostPage.tsx:257](../src/pages/accounting/period-cost/PeriodCostPage.tsx#L257) | page | `period-cost` |
| _plain Mantine table ×1_ | [period-cost/ReconcileModal.tsx](../src/pages/accounting/period-cost/ReconcileModal.tsx) | modal | not DataTable |
| Sonuç | [subcontracting-statements/SubcontractingStatementsPage.tsx:171](../src/pages/accounting/subcontracting-statements/SubcontractingStatementsPage.tsx#L171) | page | `accounting-subcontracting-statements` |

### Design (`pages/design`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| İnceleme Bekleyen Yayınlar | [release-approvals/ReleaseApprovalsPage.tsx:466](../src/pages/design/release-approvals/ReleaseApprovalsPage.tsx#L466) | page | `release-approvals-pending` |
| Tamamlanan İncelemeler | [release-approvals/ReleaseApprovalsPage.tsx:480](../src/pages/design/release-approvals/ReleaseApprovalsPage.tsx#L480) | page | `release-approvals-completed` |
| Bekleyen Revizyon Talepleri | [revision-requests/RevisionRequestsPage.tsx:187](../src/pages/design/revision-requests/RevisionRequestsPage.tsx#L187) | page | `revision-requests` |

### Dev (UI preview) (`pages/dev`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| Siparişler (sunucu modu) | [UiPreview.tsx:331](../src/pages/dev/UiPreview.tsx#L331) | page | - |
| ${formatNumber(ALL_ORDERS.length)} satır, sanal liste | [UiPreview.tsx:459](../src/pages/dev/UiPreview.tsx#L459) | page | - |
| İstemci sayfalama + footer | [UiPreview.tsx:484](../src/pages/dev/UiPreview.tsx#L484) | page | - |
| İlk yükleme (iskelet) | [UiPreview.tsx:503](../src/pages/dev/UiPreview.tsx#L503) | page | - |
| Boş | [UiPreview.tsx:504](../src/pages/dev/UiPreview.tsx#L504) | page | - |
| Satır içi düzenleme ('hata' yazınca kayıt başarısız olur) | [UiPreview.tsx:536](../src/pages/dev/UiPreview.tsx#L536) | page | - |
| Müşteriye göre gruplu | [UiPreview.tsx:562](../src/pages/dev/UiPreview.tsx#L562) | page | - |
| Sürükleyerek sırala (veya tutamaçta Boşluk + oklar) | [UiPreview.tsx:592](../src/pages/dev/UiPreview.tsx#L592) | page | - |

### Finance (`pages/finance`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| Ödeme Planı | [purchase-orders/po/PurchaseOrderDetailModal.tsx:170](../src/pages/finance/purchase-orders/po/PurchaseOrderDetailModal.tsx#L170) | modal | `purchase-order-detail-schedules` |
| Sipariş Kalemleri | [purchase-orders/po/PurchaseOrderDetailModal.tsx:181](../src/pages/finance/purchase-orders/po/PurchaseOrderDetailModal.tsx#L181) | modal | `purchase-order-detail-lines` |
| Ek Giderler | [purchase-orders/tabs/AdhocCostsTab.tsx:181](../src/pages/finance/purchase-orders/tabs/AdhocCostsTab.tsx#L181) | tab | `finance-adhoc-costs` |
| DBS Tedarikçileri | [purchase-orders/tabs/DbsTab.tsx:114](../src/pages/finance/purchase-orders/tabs/DbsTab.tsx#L114) | tab | `finance-dbs` |
| _plain Mantine table ×1_ | [purchase-orders/tabs/DbsTab.tsx](../src/pages/finance/purchase-orders/tabs/DbsTab.tsx) | tab | not DataTable |
| Aylık Giderler | [purchase-orders/tabs/ExpensesTab.tsx:177](../src/pages/finance/purchase-orders/tabs/ExpensesTab.tsx#L177) | tab | `finance-expenses` |
| Krediler | [purchase-orders/tabs/LoansTab.tsx:188](../src/pages/finance/purchase-orders/tabs/LoansTab.tsx#L188) | tab | `finance-loans` |
| _plain Mantine table ×1_ | [purchase-orders/tabs/LoansTab.tsx](../src/pages/finance/purchase-orders/tabs/LoansTab.tsx) | tab | not DataTable |
| Satın Alma Siparişleri | [purchase-orders/tabs/PurchaseOrdersTab.tsx:330](../src/pages/finance/purchase-orders/tabs/PurchaseOrdersTab.tsx#L330) | tab | `finance-purchase-orders` |
| Beklenen Tahsilatlar | [purchase-orders/tabs/ReceiptsTab.tsx:422](../src/pages/finance/purchase-orders/tabs/ReceiptsTab.tsx#L422) | tab | `finance-receipts` |
| Vergi Kayıtları | [purchase-orders/tabs/TaxesTab.tsx:183](../src/pages/finance/purchase-orders/tabs/TaxesTab.tsx#L183) | tab | `finance-taxes` |
| Aylık Detaylar | [reports/executive-overview/ExecutiveOverviewPage.tsx:324](../src/pages/finance/reports/executive-overview/ExecutiveOverviewPage.tsx#L324) | page | `executive-overview-monthly` |
| Proje Raporu | [reports/projects/ProjectsReportPage.tsx:118](../src/pages/finance/reports/projects/ProjectsReportPage.tsx#L118) | page | `finance-projects-report` |

### General (`pages/general`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| Vinç Talepleri | [crane-requests/list/CraneRequestsListPage.tsx:348](../src/pages/general/crane-requests/list/CraneRequestsListPage.tsx#L348) | page | `crane-requests` |
| Onay Bekleyen Vinç Talepleri | [crane-requests/pending/CraneRequestsPendingPage.tsx:216](../src/pages/general/crane-requests/pending/CraneRequestsPendingPage.tsx#L216) | page | `crane-requests-pending` |
| Onayladığım Vinç Talepleri | [crane-requests/pending/CraneRequestsPendingPage.tsx:230](../src/pages/general/crane-requests/pending/CraneRequestsPendingPage.tsx#L230) | page | `crane-requests-approved` |
| Fiyat Listesi | [crane-requests/prices/CranePricesPage.tsx:224](../src/pages/general/crane-requests/prices/CranePricesPage.tsx#L224) | page | `crane-prices` |
| _plain Mantine table ×1_ | [crane-requests/prices/CranePricesPage.tsx](../src/pages/general/crane-requests/prices/CranePricesPage.tsx) | page | not DataTable |
| Departman Talepleri | [department-requests/list/DepartmentRequestsListPage.tsx:294](../src/pages/general/department-requests/list/DepartmentRequestsListPage.tsx#L294) | page | `department-requests` |
| Onay Bekleyen ${words.title} | [department-requests/pending/PendingDepartmentRequestsPage.tsx:215](../src/pages/general/department-requests/pending/PendingDepartmentRequestsPage.tsx#L215) | page | computed |
| Onaylanan ${words.title} | [department-requests/pending/PendingDepartmentRequestsPage.tsx:231](../src/pages/general/department-requests/pending/PendingDepartmentRequestsPage.tsx#L231) | page | computed |
| _plain Mantine table ×1_ | [department-requests/shared.tsx](../src/pages/general/department-requests/shared.tsx) | page | not DataTable |
| _(no title)_ | [fason/FasonPage.tsx:301](../src/pages/general/fason/FasonPage.tsx#L301) | page | computed |
| _plain Mantine table ×3_ | [fason/FasonPage.tsx](../src/pages/general/fason/FasonPage.tsx) | page | not DataTable |
| Atölyeye Verilecek | [fason/FasonWorkshopTabs.tsx:214](../src/pages/general/fason/FasonWorkshopTabs.tsx#L214) | page | `fason-workshop-to-give` |
| Atölyeye Verilen | [fason/FasonWorkshopTabs.tsx:373](../src/pages/general/fason/FasonWorkshopTabs.tsx#L373) | page | `fason-workshop-given` |
| Makine Listesi | [machines/MachinesPage.tsx:326](../src/pages/general/machines/MachinesPage.tsx#L326) | page | `machines` |
| İş Emri Numarasına Göre Dağılım | [overtime/cost-report/CostReportPage.tsx:380](../src/pages/general/overtime/cost-report/CostReportPage.tsx#L380) | page | `overtime-cost-by-job` |
| Ücret Katsayısına Göre Dağılım | [overtime/cost-report/CostReportPage.tsx:555](../src/pages/general/overtime/cost-report/CostReportPage.tsx#L555) | page | `overtime-cost-by-rate` |
| _(no title)_ | [overtime/cost-report/CostReportPage.tsx:575](../src/pages/general/overtime/cost-report/CostReportPage.tsx#L575) | page | `overtime-cost-breakdown` |
| Mesai Talepleri | [overtime/cost-report/CostReportPage.tsx:592](../src/pages/general/overtime/cost-report/CostReportPage.tsx#L592) | page | `overtime-cost-requests` |
| _plain Mantine table ×1_ | [overtime/cost-report/parts.tsx](../src/pages/general/overtime/cost-report/parts.tsx) | page | not DataTable |
| Dönem Özeti | [overtime/machining-report/MachiningReportPage.tsx:430](../src/pages/general/overtime/machining-report/MachiningReportPage.tsx#L430) | page | `overtime-machining-summary` |
| Operatör Bazında | [overtime/machining-report/MachiningReportPage.tsx:443](../src/pages/general/overtime/machining-report/MachiningReportPage.tsx#L443) | page | `overtime-machining-operators` |
| Mesai / Operasyon Çalışma Raporu | [overtime/machining-report/MachiningReportPage.tsx:457](../src/pages/general/overtime/machining-report/MachiningReportPage.tsx#L457) | page | `overtime-machining-report` |
| _plain Mantine table ×1_ | [overtime/machining-report/MachiningReportPage.tsx](../src/pages/general/overtime/machining-report/MachiningReportPage.tsx) | page | not DataTable |
| Onay Bekleyen Mesai Talepleri | [overtime/pending/OvertimePendingPage.tsx:116](../src/pages/general/overtime/pending/OvertimePendingPage.tsx#L116) | page | `overtime-pending` |
| Onayladığım Mesai Talepleri | [overtime/pending/OvertimePendingPage.tsx:136](../src/pages/general/overtime/pending/OvertimePendingPage.tsx#L136) | page | `overtime-decided` |
| Mesai Talepleri | [overtime/registry/OvertimeRegistryPage.tsx:296](../src/pages/general/overtime/registry/OvertimeRegistryPage.tsx#L296) | page | `overtime-registry` |
| _plain Mantine table ×2_ | [overtime/shared/OvertimeDetailModal.tsx](../src/pages/general/overtime/shared/OvertimeDetailModal.tsx) | modal | not DataTable |
| Mesai Kullanıcıları | [overtime/users/OvertimeUsersPage.tsx:184](../src/pages/general/overtime/users/OvertimeUsersPage.tsx#L184) | page | `overtime-users` |
| _plain Mantine table ×1_ | [overtime/welding-report/FlagRowsModal.tsx](../src/pages/general/overtime/welding-report/FlagRowsModal.tsx) | modal | not DataTable |
| Dönem Özeti | [overtime/welding-report/WeldingReportPage.tsx:523](../src/pages/general/overtime/welding-report/WeldingReportPage.tsx#L523) | page | `overtime-welding-summary` |
| Sapma Dağılımı | [overtime/welding-report/WeldingReportPage.tsx:536](../src/pages/general/overtime/welding-report/WeldingReportPage.tsx#L536) | page | `overtime-welding-flags` |
| Mesai / Kaynak Zaman Karşılaştırması | [overtime/welding-report/WeldingReportPage.tsx:559](../src/pages/general/overtime/welding-report/WeldingReportPage.tsx#L559) | page | `overtime-welding-report` |
| _plain Mantine table ×1_ | [overtime/welding-report/WeldingReportPage.tsx](../src/pages/general/overtime/welding-report/WeldingReportPage.tsx) | page | not DataTable |
| Onayımı Bekleyen Talepler | [vacation/pending/VacationPendingPage.tsx:233](../src/pages/general/vacation/pending/VacationPendingPage.tsx#L233) | page | `vacation-pending` |
| Karar Verdiğim Talepler | [vacation/pending/VacationPendingPage.tsx:247](../src/pages/general/vacation/pending/VacationPendingPage.tsx#L247) | page | `vacation-decided` |
| İzin Talepleri | [vacation/requests/VacationRequestsPage.tsx:315](../src/pages/general/vacation/requests/VacationRequestsPage.tsx#L315) | page | `vacation-requests` |
| _plain Mantine table ×1_ | [vacation/requests/VacationRequestsPage.tsx](../src/pages/general/vacation/requests/VacationRequestsPage.tsx) | page | not DataTable |

### Human resources (`pages/human_resources`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| Bekleyen Talepler | [attendance/pending-overrides/PendingOverridesPage.tsx:223](../src/pages/human_resources/attendance/pending-overrides/PendingOverridesPage.tsx#L223) | page | `attendance-pending-overrides` |
| PDKS Kayıtları | [attendance/records/AttendanceRecordsPage.tsx:343](../src/pages/human_resources/attendance/records/AttendanceRecordsPage.tsx#L343) | page | `attendance-records` |
| Vardiya Kuralları | [attendance/shift-rules/ShiftRulesPage.tsx:277](../src/pages/human_resources/attendance/shift-rules/ShiftRulesPage.tsx#L277) | page | `attendance-shift-rules` |
| Kullanıcı Bazlı Özet | [attendance/summary/AttendanceSummaryPage.tsx:186](../src/pages/human_resources/attendance/summary/AttendanceSummaryPage.tsx#L186) | page | `attendance-summary` |
| Pozisyon Listesi | [org/positions/PositionsPage.tsx:215](../src/pages/human_resources/org/positions/PositionsPage.tsx#L215) | page | `hr-positions` |
| _(no title)_ | [users/UsersPage.tsx:286](../src/pages/human_resources/users/UsersPage.tsx#L286) | page | `hr-users` |
| _plain Mantine table ×1_ | [users/tabs/AttendanceTab.tsx](../src/pages/human_resources/users/tabs/AttendanceTab.tsx) | tab | not DataTable |
| _plain Mantine table ×1_ | [users/tabs/LeaveIntervalsModal.tsx](../src/pages/human_resources/users/tabs/LeaveIntervalsModal.tsx) | modal | not DataTable |
| İzin Talepleri | [users/tabs/LeaveTab.tsx:137](../src/pages/human_resources/users/tabs/LeaveTab.tsx#L137) | tab | `hr-user-leave-requests` |
| _plain Mantine table ×2_ | [users/tabs/PermissionsTab.tsx](../src/pages/human_resources/users/tabs/PermissionsTab.tsx) | tab | not DataTable |
| _plain Mantine table ×1_ | [users/tabs/WagesTab.tsx](../src/pages/human_resources/users/tabs/WagesTab.tsx) | tab | not DataTable |
| İzin Bakiyeleri | [vacation/HrVacationPage.tsx:454](../src/pages/human_resources/vacation/HrVacationPage.tsx#L454) | page | `hr-vacation-balances` |
| Onay Kutusu | [vacation/HrVacationPage.tsx:496](../src/pages/human_resources/vacation/HrVacationPage.tsx#L496) | page | `hr-vacation-inbox` |
| Onaylanmış İzinler | [vacation/HrVacationPage.tsx:510](../src/pages/human_resources/vacation/HrVacationPage.tsx#L510) | page | `hr-vacation-approved` |
| _plain Mantine table ×1_ | [vacation/VacationModals.tsx](../src/pages/human_resources/vacation/VacationModals.tsx) | modal | not DataTable |

### OHS (İSG) (`pages/isg`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| İSG Bildirimleri | [issues/IsgIssuesPage.tsx:355](../src/pages/isg/issues/IsgIssuesPage.tsx#L355) | page | `isg-issues` |

### IT (`pages/it`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| Konu Türleri | [approvals/ApprovalsPage.tsx:136](../src/pages/it/approvals/ApprovalsPage.tsx#L136) | page | `it-approval-subject-types` |
| Onay Politikaları | [approvals/ApprovalsPage.tsx:236](../src/pages/it/approvals/ApprovalsPage.tsx#L236) | page | `it-approval-policies` |
| Bildirimler | [feedback/FeedbackPage.tsx:208](../src/pages/it/feedback/FeedbackPage.tsx#L208) | page | `it-feedback` |
| Organizasyon Grupları | [groups/GroupsPage.tsx:201](../src/pages/it/groups/GroupsPage.tsx#L201) | page | `it-groups` |
| IT Cihaz Listesi | [inventory/InventoryPage.tsx:190](../src/pages/it/inventory/InventoryPage.tsx#L190) | page | `it-inventory` |
| Haftalık Kullanım | [neo/NeoUsagePage.tsx:408](../src/pages/it/neo/NeoUsagePage.tsx#L408) | page | `neo-weekly` |
| Sorular Nereden Geliyor | [neo/NeoUsagePage.tsx:420](../src/pages/it/neo/NeoUsagePage.tsx#L420) | page | `neo-sources` |
| Olumsuz Oy Nedenleri | [neo/NeoUsagePage.tsx:437](../src/pages/it/neo/NeoUsagePage.tsx#L437) | page | `neo-downvote-reasons` |
| Günlük Özetler | [neo/NeoUsagePage.tsx:451](../src/pages/it/neo/NeoUsagePage.tsx#L451) | page | `neo-daily-summaries` |
| Kullanıcı Bazında | [neo/NeoUsagePage.tsx:483](../src/pages/it/neo/NeoUsagePage.tsx#L483) | page | `neo-users` |
| Konu Dağılımı | [neo/NeoUsagePage.tsx:495](../src/pages/it/neo/NeoUsagePage.tsx#L495) | page | `neo-tools` |
| En Çok Sorulan İşler | [neo/NeoUsagePage.tsx:507](../src/pages/it/neo/NeoUsagePage.tsx#L507) | page | `neo-jobs` |
| Soru Kayıtları | [neo/NeoUsagePage.tsx:520](../src/pages/it/neo/NeoUsagePage.tsx#L520) | page | `neo-questions` |
| Bildirim Yapılandırmaları | [notifications/NotificationConfigsPage.tsx:262](../src/pages/it/notifications/NotificationConfigsPage.tsx#L262) | page | `it-notification-configs` |
| Talepler | [password-resets/PasswordResetsPage.tsx:112](../src/pages/it/password-resets/PasswordResetsPage.tsx#L112) | page | `it-password-resets` |
| Yetkiler | [permissions/PermissionsListTab.tsx:158](../src/pages/it/permissions/PermissionsListTab.tsx#L158) | tab | `it-permissions` |
| Pozisyon Listesi | [permissions/PositionsTab.tsx:97](../src/pages/it/permissions/PositionsTab.tsx#L97) | tab | `it-permission-positions` |
| Kullanıcılar | [permissions/UsersTab.tsx:89](../src/pages/it/permissions/UsersTab.tsx#L89) | tab | `it-permission-users` |

### Logistics (`pages/logistics`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| Sevkiyat Maliyeti Girilmemiş İş Emirleri | [cost-lines/ShippingCostLinesPage.tsx:212](../src/pages/logistics/cost-lines/ShippingCostLinesPage.tsx#L212) | page | `shipping-cost-pending` |
| Sevkiyat Maliyeti Girilmiş İş Emirleri | [cost-lines/ShippingCostLinesPage.tsx:247](../src/pages/logistics/cost-lines/ShippingCostLinesPage.tsx#L247) | page | `shipping-cost-entered` |
| _plain Mantine table ×1_ | [cost-lines/ShippingLinesModal.tsx](../src/pages/logistics/cost-lines/ShippingLinesModal.tsx) | modal | not DataTable |

### Management (`pages/management`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| Maliyet Tablosu | [analytics/AnalyticsPage.tsx:399](../src/pages/management/analytics/AnalyticsPage.tsx#L399) | page | `analytics-cost-table` |
| Kayıtlar | [analytics/modals.tsx:383](../src/pages/management/analytics/modals.tsx#L383) | modal | `analytics-machining-entries` |
| _(no title)_ | [analytics/modals.tsx:530](../src/pages/management/analytics/modals.tsx#L530) | modal | `analytics-welding-detail-rows` |
| Kayıtlar | [analytics/modals.tsx:544](../src/pages/management/analytics/modals.tsx#L544) | modal | `analytics-welding-entries` |
| İş Satırları | [analytics/modals.tsx:679](../src/pages/management/analytics/modals.tsx#L679) | modal | `analytics-subcontracting-lines` |
| Düzeltmeler | [analytics/modals.tsx:729](../src/pages/management/analytics/modals.tsx#L729) | modal | `analytics-subcontracting-adjustments` |
| _plain Mantine table ×1_ | [reports/cash-flow/CashFlowDrilldown.tsx](../src/pages/management/reports/cash-flow/CashFlowDrilldown.tsx) | page | not DataTable |
| Aylık Nakit Akış Özeti | [reports/cash-flow/CashFlowReportPage.tsx:362](../src/pages/management/reports/cash-flow/CashFlowReportPage.tsx#L362) | page | `cash-flow-monthly` |
| DBS Limit Kullanımı | [reports/cash-flow/CashFlowReportPage.tsx:404](../src/pages/management/reports/cash-flow/CashFlowReportPage.tsx#L404) | page | `cash-flow-dbs` |

### Manufacturing (`pages/manufacturing`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| _(no title)_ | [capacity-shared/MachineList.tsx:55](../src/pages/manufacturing/capacity-shared/MachineList.tsx#L55) | page | - |
| _(no title)_ | [cnc-cutting/capacity/planning/CncPlanningPage.tsx:197](../src/pages/manufacturing/cnc-cutting/capacity/planning/CncPlanningPage.tsx#L197) | page | `cnc-planning-task-parts` |
| Planlanmış Görevler | [cnc-cutting/capacity/planning/CncPlanningPage.tsx:573](../src/pages/manufacturing/cnc-cutting/capacity/planning/CncPlanningPage.tsx#L573) | page | `cnc-planning-planned` |
| Planlanmamış Görevler | [cnc-cutting/capacity/planning/CncPlanningPage.tsx:591](../src/pages/manufacturing/cnc-cutting/capacity/planning/CncPlanningPage.tsx#L591) | page | `cnc-planning-unplanned` |
| Kesim Listesi | [cnc-cutting/cuts/CncCutsPage.tsx:449](../src/pages/manufacturing/cnc-cutting/cuts/CncCutsPage.tsx#L449) | page | `cnc-cuts` |
| Parça Listesi | [cnc-cutting/cuts/CutDetailsModal.tsx:155](../src/pages/manufacturing/cnc-cutting/cuts/CutDetailsModal.tsx#L155) | modal | `cnc-cut-details-parts` |
| Parçalar | [cnc-cutting/cuts/FinishCutModal.tsx:513](../src/pages/manufacturing/cnc-cutting/cuts/FinishCutModal.tsx#L513) | modal | `cnc-finish-cut-parts` |
| Parçalar | [cnc-cutting/cuts/PartsManager.tsx:295](../src/pages/manufacturing/cnc-cutting/cuts/PartsManager.tsx#L295) | page | `cnc-cut-parts` |
| _plain Mantine table ×1_ | [cnc-cutting/cuts/PartsManager.tsx](../src/pages/manufacturing/cnc-cutting/cuts/PartsManager.tsx) | page | not DataTable |
| Siparişteki ve gelen saclar | [cnc-cutting/cuts/PlateSource.tsx:707](../src/pages/manufacturing/cnc-cutting/cuts/PlateSource.tsx#L707) | page | `cnc-plate-source-ordered` |
| Boş saclar | [cnc-cutting/cuts/PlateSource.tsx:992](../src/pages/manufacturing/cnc-cutting/cuts/PlateSource.tsx#L992) | page | `cnc-plate-source-pieces` |
| _(no title)_ | [cnc-cutting/dashboard/CncDashboardPage.tsx:116](../src/pages/manufacturing/cnc-cutting/dashboard/CncDashboardPage.tsx#L116) | page | `cnc-dashboard-task-parts` |
| Aktif Zamanlayıcılar | [cnc-cutting/dashboard/CncDashboardPage.tsx:272](../src/pages/manufacturing/cnc-cutting/dashboard/CncDashboardPage.tsx#L272) | page | `cnc-dashboard-timers` |
| Makine Durumları | [cnc-cutting/dashboard/CncDashboardPage.tsx:287](../src/pages/manufacturing/cnc-cutting/dashboard/CncDashboardPage.tsx#L287) | page | `cnc-dashboard-machines` |
| CNC Parça Arama Sonuçları | [cnc-cutting/reports/parts-search/PartsSearchPage.tsx:257](../src/pages/manufacturing/cnc-cutting/reports/parts-search/PartsSearchPage.tsx#L257) | page | `cnc-parts-search` |
| _(no title)_ | [linear-cutting/capacity/planning/LinearPlanningPage.tsx:120](../src/pages/manufacturing/linear-cutting/capacity/planning/LinearPlanningPage.tsx#L120) | page | `linear-planning-task-layout` |
| Planlanmış Görevler | [linear-cutting/capacity/planning/LinearPlanningPage.tsx:371](../src/pages/manufacturing/linear-cutting/capacity/planning/LinearPlanningPage.tsx#L371) | page | `linear-planning-planned` |
| Planlanmamış Görevler | [linear-cutting/capacity/planning/LinearPlanningPage.tsx:386](../src/pages/manufacturing/linear-cutting/capacity/planning/LinearPlanningPage.tsx#L386) | page | `linear-planning-unplanned` |
| _plain Mantine table ×1_ | [linear-cutting/cuts/CutsModals.tsx](../src/pages/manufacturing/linear-cutting/cuts/CutsModals.tsx) | modal | not DataTable |
| _plain Mantine table ×1_ | [linear-cutting/cuts/PartsTable.tsx](../src/pages/manufacturing/linear-cutting/cuts/PartsTable.tsx) | page | not DataTable |
| Aktif Zamanlayıcılar | [linear-cutting/dashboard/LinearCuttingDashboardPage.tsx:135](../src/pages/manufacturing/linear-cutting/dashboard/LinearCuttingDashboardPage.tsx#L135) | page | `linear-dashboard-timers` |
| Makine Durumları | [linear-cutting/dashboard/LinearCuttingDashboardPage.tsx:150](../src/pages/manufacturing/linear-cutting/dashboard/LinearCuttingDashboardPage.tsx#L150) | page | `linear-dashboard-machines` |
| _plain Mantine table ×1_ | [linear-cutting/shared/BarDiagram.tsx](../src/pages/manufacturing/linear-cutting/shared/BarDiagram.tsx) | page | not DataTable |
| Görev Listesi | [linear-cutting/tasks/LinearCuttingTasksPage.tsx:193](../src/pages/manufacturing/linear-cutting/tasks/LinearCuttingTasksPage.tsx#L193) | page | `linear-cutting-tasks` |
| _(no title)_ | [linear-cutting/tasks/TaskModals.tsx:73](../src/pages/manufacturing/linear-cutting/tasks/TaskModals.tsx#L73) | modal | `linear-cutting-task-cuts` |
| Planlanmış Operasyonlar | [machining/capacity/planning/MachiningPlanningPage.tsx:627](../src/pages/manufacturing/machining/capacity/planning/MachiningPlanningPage.tsx#L627) | page | `machining-planning-planned` |
| _(no title)_ | [machining/create-task/CreateTaskPage.tsx:362](../src/pages/manufacturing/machining/create-task/CreateTaskPage.tsx#L362) | page | `machining-create-task-drafts` |
| Oluşturduğum Görevler | [machining/create-task/CreateTaskPage.tsx:374](../src/pages/manufacturing/machining/create-task/CreateTaskPage.tsx#L374) | page | `machining-create-task-mine` |
| _plain Mantine table ×1_ | [machining/create-task/CreateTaskPage.tsx](../src/pages/manufacturing/machining/create-task/CreateTaskPage.tsx) | page | not DataTable |
| Aktif Zamanlayıcılar | [machining/dashboard/MachiningDashboardPage.tsx:377](../src/pages/manufacturing/machining/dashboard/MachiningDashboardPage.tsx#L377) | page | `machining-dashboard-timers` |
| Makine Durumları | [machining/dashboard/MachiningDashboardPage.tsx:400](../src/pages/manufacturing/machining/dashboard/MachiningDashboardPage.tsx#L400) | page | `machining-dashboard-machines` |
| Maliyet Analizi Raporu | [machining/reports/cost-analysis/CostAnalysisPage.tsx:220](../src/pages/manufacturing/machining/reports/cost-analysis/CostAnalysisPage.tsx#L220) | page | `machining-cost-analysis` |
| Kullanıcı Detayları | [machining/reports/cost-analysis/JobUsersModal.tsx:191](../src/pages/manufacturing/machining/reports/cost-analysis/JobUsersModal.tsx#L191) | modal | `machining-cost-analysis-users` |
| Günlük Verimlilik Raporu | [machining/reports/daily-efficiency/DailyEfficiencyPage.tsx:233](../src/pages/manufacturing/machining/reports/daily-efficiency/DailyEfficiencyPage.tsx#L233) | page | `machining-daily-efficiency` |
| Kullanıcı Performans Raporu | [machining/reports/performance/PerformanceReportPage.tsx:276](../src/pages/manufacturing/machining/reports/performance/PerformanceReportPage.tsx#L276) | page | `machining-performance` |
| Makine Üretim Planı | [machining/reports/production-plan/ProductionPlanPage.tsx:321](../src/pages/manufacturing/machining/reports/production-plan/ProductionPlanPage.tsx#L321) | page | `machining-production-plan` |
| Toplam Raporu | [machining/reports/sum-report/SumReportPage.tsx:291](../src/pages/manufacturing/machining/reports/sum-report/SumReportPage.tsx#L291) | page | `machining-sum-report` |
| _(no title)_ | [machining/tasks/create/MachiningCreateTasksPage.tsx:773](../src/pages/manufacturing/machining/tasks/create/MachiningCreateTasksPage.tsx#L773) | page | `machining-bulk-create-drafts` |
| Oluşturduğum Görevler | [machining/tasks/create/MachiningCreateTasksPage.tsx:793](../src/pages/manufacturing/machining/tasks/create/MachiningCreateTasksPage.tsx#L793) | page | `machining-create-tasks-mine` |
| _plain Mantine table ×1_ | [machining/tasks/create/MachiningCreateTasksPage.tsx](../src/pages/manufacturing/machining/tasks/create/MachiningCreateTasksPage.tsx) | page | not DataTable |
| _(no title)_ | [machining/tasks/list/CreatePartModal.tsx:422](../src/pages/manufacturing/machining/tasks/list/CreatePartModal.tsx#L422) | modal | `machining-new-part-operations` |
| Parça Listesi | [machining/tasks/list/MachiningPartsPage.tsx:454](../src/pages/manufacturing/machining/tasks/list/MachiningPartsPage.tsx#L454) | page | `machining-parts` |
| _(no title)_ | [machining/tasks/list/PartDetailsModal.tsx:714](../src/pages/manufacturing/machining/tasks/list/PartDetailsModal.tsx#L714) | modal | `machining-part-operations` |
| _plain Mantine table ×1_ | [machining/tasks/list/PartDetailsModal.tsx](../src/pages/manufacturing/machining/tasks/list/PartDetailsModal.tsx) | modal | not DataTable |
| _plain Mantine table ×1_ | [machining/tasks/list/PartModals.tsx](../src/pages/manufacturing/machining/tasks/list/PartModals.tsx) | modal | not DataTable |
| _plain Mantine table ×1_ | [machining/tasks/list/allocations.tsx](../src/pages/manufacturing/machining/tasks/list/allocations.tsx) | page | not DataTable |
| Aktif Arıza Zamanlayıcıları | [maintenance/dashboard/MaintenanceDashboardPage.tsx:156](../src/pages/manufacturing/maintenance/dashboard/MaintenanceDashboardPage.tsx#L156) | page | `maintenance-dashboard-timers` |
| Bugün Çözülen Arızalar | [maintenance/dashboard/MaintenanceDashboardPage.tsx:170](../src/pages/manufacturing/maintenance/dashboard/MaintenanceDashboardPage.tsx#L170) | page | `maintenance-dashboard-resolved` |
| Arıza Talepleri | [maintenance/fault-requests/FaultRequestsPage.tsx:274](../src/pages/manufacturing/maintenance/fault-requests/FaultRequestsPage.tsx#L274) | page | `maintenance-fault-requests` |
| Arızalar Özeti | [maintenance/reports/faults/FaultsReportPage.tsx:183](../src/pages/manufacturing/maintenance/reports/faults/FaultsReportPage.tsx#L183) | page | `maintenance-faults-report` |
| Aylık Arıza Detayları | [maintenance/reports/monthly-metrics/MonthlyMetricsPage.tsx:241](../src/pages/manufacturing/maintenance/reports/monthly-metrics/MonthlyMetricsPage.tsx#L241) | page | `maintenance-monthly-metrics` |
| _(no title)_ | [maintenance/reports/staff-report/StaffDetailModal.tsx:197](../src/pages/manufacturing/maintenance/reports/staff-report/StaffDetailModal.tsx#L197) | modal | `maintenance-staff-faults` |
| _(no title)_ | [maintenance/reports/staff-report/StaffDetailModal.tsx:206](../src/pages/manufacturing/maintenance/reports/staff-report/StaffDetailModal.tsx#L206) | modal | `maintenance-staff-timers` |
| Personel Özeti | [maintenance/reports/staff-report/StaffReportPage.tsx:210](../src/pages/manufacturing/maintenance/reports/staff-report/StaffReportPage.tsx#L210) | page | `maintenance-staff-report` |
| İş Emri Stoğu | [material-tracking/jobPanels.tsx:100](../src/pages/manufacturing/material-tracking/jobPanels.tsx#L100) | page | `material-tracking-job-stock` |
| Bu İşin Çıkış Talepleri | [material-tracking/jobPanels.tsx:177](../src/pages/manufacturing/material-tracking/jobPanels.tsx#L177) | page | `material-tracking-job-pulls` |
| Henüz Gelmeyen Planlama Kalemleri | [material-tracking/jobPanels.tsx:272](../src/pages/manufacturing/material-tracking/jobPanels.tsx#L272) | page | `material-tracking-job-undelivered` |
| Talepler | [material-tracking/pull-requests/PullRequestsPage.tsx:268](../src/pages/manufacturing/material-tracking/pull-requests/PullRequestsPage.tsx#L268) | page | `material-pull-requests` |
| _plain Mantine table ×1_ | [material-tracking/pullRequestShared.tsx](../src/pages/manufacturing/material-tracking/pullRequestShared.tsx) | page | not DataTable |
| İş Maliyeti Raporu | [reports/combined-job-costs/CombinedJobCostsPage.tsx:120](../src/pages/manufacturing/reports/combined-job-costs/CombinedJobCostsPage.tsx#L120) | page | `combined-job-costs` |
| Kayıtlar (Tarihe Göre Sıralı) | [reports/combined-job-costs/DepartmentEntriesModal.tsx:51](../src/pages/manufacturing/reports/combined-job-costs/DepartmentEntriesModal.tsx#L51) | modal | `combined-job-costs-entries` |
| Zamanlayıcı Listesi | [reports-shared/FinishedTimersReport.tsx:363](../src/pages/manufacturing/reports-shared/FinishedTimersReport.tsx#L363) | page | computed |
| _(no title)_ | [reports-shared/UserDetailModal.tsx:74](../src/pages/manufacturing/reports-shared/UserDetailModal.tsx#L74) | modal | computed |
| _(no title)_ | [reports-shared/UserReport.tsx:149](../src/pages/manufacturing/reports-shared/UserReport.tsx#L149) | page | computed |
| Ek Ödemeler | [subcontracting/adjustments/AdjustmentsPage.tsx:180](../src/pages/manufacturing/subcontracting/adjustments/AdjustmentsPage.tsx#L180) | page | `subcontracting-additions` |
| Kesintiler | [subcontracting/adjustments/AdjustmentsPage.tsx:194](../src/pages/manufacturing/subcontracting/adjustments/AdjustmentsPage.tsx#L194) | page | `subcontracting-deductions` |
| Alt Kalemler | [subcontracting/labor-pricing/LaborPricingPage.tsx:511](../src/pages/manufacturing/subcontracting/labor-pricing/LaborPricingPage.tsx#L511) | page | `subcontracting-labor-pricing` |
| _(no title)_ | [subcontracting/overview/OverviewPage.tsx:446](../src/pages/manufacturing/subcontracting/overview/OverviewPage.tsx#L446) | page | `subcontracting-overview` |
| _plain Mantine table ×3_ | [subcontracting/statements/StatementDetailModal.tsx](../src/pages/manufacturing/subcontracting/statements/StatementDetailModal.tsx) | modal | not DataTable |
| Hakediş Listesi | [subcontracting/statements/StatementsPage.tsx:290](../src/pages/manufacturing/subcontracting/statements/StatementsPage.tsx#L290) | page | `subcontracting-statements` |
| Taşeron Listesi | [subcontracting/subcontractors/SubcontractorsPage.tsx:187](../src/pages/manufacturing/subcontracting/subcontractors/SubcontractorsPage.tsx#L187) | page | `subcontractors` |
| Maliyet Analizi Raporu | [welding/reports/cost-analysis/CostAnalysisPage.tsx:168](../src/pages/manufacturing/welding/reports/cost-analysis/CostAnalysisPage.tsx#L168) | page | `welding-cost-analysis` |
| Kullanıcı Detayları | [welding/reports/cost-analysis/UserDetailsModal.tsx:61](../src/pages/manufacturing/welding/reports/cost-analysis/UserDetailsModal.tsx#L61) | modal | `welding-cost-analysis-users` |
| Çalışan Çalışma Saatleri | [welding/reports/user-work-hours/UserWorkHoursPage.tsx:119](../src/pages/manufacturing/welding/reports/user-work-hours/UserWorkHoursPage.tsx#L119) | page | `welding-user-work-hours` |
| Ekip Listesi | [welding/teams/WeldingTeamsPage.tsx:226](../src/pages/manufacturing/welding/teams/WeldingTeamsPage.tsx#L226) | page | `welding-teams` |
| _(no title)_ | [welding/time-entries/BulkCreateModal.tsx:409](../src/pages/manufacturing/welding/time-entries/BulkCreateModal.tsx#L409) | modal | `welding-bulk-time-entries` |
| _plain Mantine table ×2_ | [welding/time-entries/BulkCreateModal.tsx](../src/pages/manufacturing/welding/time-entries/BulkCreateModal.tsx) | modal | not DataTable |
| Zaman Kayıtları | [welding/time-entries/TimeEntriesPage.tsx:309](../src/pages/manufacturing/welding/time-entries/TimeEntriesPage.tsx#L309) | page | `welding-time-entries` |
| _(no title)_ | [welding/timesheets/TimesheetsPage.tsx:421](../src/pages/manufacturing/welding/timesheets/TimesheetsPage.tsx#L421) | page | `welding-timesheets` |

### Planning (`pages/planning`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| _plain Mantine table ×1_ | [department-requests/DepartmentRequestDetailModal.tsx](../src/pages/planning/department-requests/DepartmentRequestDetailModal.tsx) | modal | not DataTable |
| Aktarılacak Departman Talepleri | [department-requests/DepartmentRequestsPage.tsx:743](../src/pages/planning/department-requests/DepartmentRequestsPage.tsx#L743) | page | `planning-department-requests` |
| ERP Girişi Bekleyen Planlama Talepleri | [department-requests/DepartmentRequestsPage.tsx:783](../src/pages/planning/department-requests/DepartmentRequestsPage.tsx#L783) | page | `planning-requests-pending-erp` |
| Planlama Talepleri | [department-requests/DepartmentRequestsPage.tsx:836](../src/pages/planning/department-requests/DepartmentRequestsPage.tsx#L836) | page | `planning-requests` |
| Planlama Taslakları | [department-requests/DepartmentRequestsPage.tsx:885](../src/pages/planning/department-requests/DepartmentRequestsPage.tsx#L885) | page | `planning-request-drafts` |
| _plain Mantine table ×1_ | [department-requests/ExcelImportModal.tsx](../src/pages/planning/department-requests/ExcelImportModal.tsx) | modal | not DataTable |
| Planlama Talebi Kalemleri | [department-requests/PlanningLinesView.tsx:326](../src/pages/planning/department-requests/PlanningLinesView.tsx#L326) | page | `planning-request-lines` |
| _plain Mantine table ×1_ | [department-requests/PlanningRequestDetailModal.tsx](../src/pages/planning/department-requests/PlanningRequestDetailModal.tsx) | modal | not DataTable |
| Stok Kartları | [inventory/cards/InventoryCardsPage.tsx:324](../src/pages/planning/inventory/cards/InventoryCardsPage.tsx#L324) | page | `inventory-cards` |
| _(no title)_ | [inventory/cards/ItemRequestsModal.tsx:71](../src/pages/planning/inventory/cards/ItemRequestsModal.tsx#L71) | modal | computed |
| _(no title)_ | [inventory/cards/ItemStockModal.tsx:111](../src/pages/planning/inventory/cards/ItemStockModal.tsx#L111) | modal | `inventory-card-balances` |
| _(no title)_ | [inventory/cards/ItemStockModal.tsx:127](../src/pages/planning/inventory/cards/ItemStockModal.tsx#L127) | modal | `inventory-card-movements` |
| Ekipman Listesi | [inventory/equipment/EquipmentPage.tsx:224](../src/pages/planning/inventory/equipment/EquipmentPage.tsx#L224) | page | `equipment` |
| Kalemler | [items/PlanningItemsPage.tsx:289](../src/pages/planning/items/PlanningItemsPage.tsx#L289) | page | `planning-items` |
| Malzemeler | [job-recipe/JobRecipePage.tsx:487](../src/pages/planning/job-recipe/JobRecipePage.tsx#L487) | page | `planning-job-recipe-lines` |
| CNC Kesimler | [job-recipe/JobRecipePage.tsx:515](../src/pages/planning/job-recipe/JobRecipePage.tsx#L515) | page | `planning-job-recipe-cuts` |
| Profil Kesimleri | [job-recipe/JobRecipePage.tsx:528](../src/pages/planning/job-recipe/JobRecipePage.tsx#L528) | page | `planning-job-recipe-linear` |
| Fason İşleri | [job-recipe/JobRecipePage.tsx:540](../src/pages/planning/job-recipe/JobRecipePage.tsx#L540) | page | `planning-job-recipe-fason` |
| _plain Mantine table ×2_ | [job-recipe/RecipeLineDetail.tsx](../src/pages/planning/job-recipe/RecipeLineDetail.tsx) | page | not DataTable |
| _(no title)_ | [procurement-lines/CutBreakdownModal.tsx:104](../src/pages/planning/procurement-lines/CutBreakdownModal.tsx#L104) | modal | `procurement-lines-cut-breakdown` |
| _(no title)_ | [procurement-lines/ProcurementLinesModal.tsx:374](../src/pages/planning/procurement-lines/ProcurementLinesModal.tsx#L374) | modal | `procurement-lines-edit` |
| Satın Alma Bekleyen İş Emirleri | [procurement-lines/ProcurementLinesPage.tsx:301](../src/pages/planning/procurement-lines/ProcurementLinesPage.tsx#L301) | page | `procurement-lines-pending` |
| Malzeme Maliyeti Girilmiş İş Emirleri | [procurement-lines/ProcurementLinesPage.tsx:336](../src/pages/planning/procurement-lines/ProcurementLinesPage.tsx#L336) | page | `procurement-lines-entered` |
| Şablon Görevleri | [task-templates/ManageItemsModal.tsx:347](../src/pages/planning/task-templates/ManageItemsModal.tsx#L347) | modal | `task-template-items` |
| _plain Mantine table ×1_ | [task-templates/ManageItemsModal.tsx](../src/pages/planning/task-templates/ManageItemsModal.tsx) | modal | not DataTable |
| Görev Şablonları | [task-templates/TaskTemplatesPage.tsx:222](../src/pages/planning/task-templates/TaskTemplatesPage.tsx#L222) | page | `task-templates` |

### Procurement (`pages/procurement`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| _(no title)_ | [critical-items/CriticalItemsPage.tsx:234](../src/pages/procurement/critical-items/CriticalItemsPage.tsx#L234) | page | `critical-items` |
| _(no title)_ | [payment-lists/DetailView.tsx:678](../src/pages/procurement/payment-lists/DetailView.tsx#L678) | page | `payment-list-lines` |
| Ödeme Listeleri | [payment-lists/ListsView.tsx:288](../src/pages/procurement/payment-lists/ListsView.tsx#L288) | page | `payment-lists` |
| _(no title)_ | [payment-lists/PoolPicker.tsx:90](../src/pages/procurement/payment-lists/PoolPicker.tsx#L90) | page | `payment-pool-picker` |
| Ödeme Havuzu | [payment-lists/PoolView.tsx:147](../src/pages/procurement/payment-lists/PoolView.tsx#L147) | page | `payment-pool` |
| Kalemler | [planning-items/ProcurementPlanningItemsPage.tsx:149](../src/pages/procurement/planning-items/ProcurementPlanningItemsPage.tsx#L149) | page | `procurement-planning-items` |
| _plain Mantine table ×1_ | [purchase-requests/create/dialogs/DraftDialogs.tsx](../src/pages/procurement/purchase-requests/create/dialogs/DraftDialogs.tsx) | modal | not DataTable |
| _plain Mantine table ×1_ | [purchase-requests/create/dialogs/MergeModal.tsx](../src/pages/procurement/purchase-requests/create/dialogs/MergeModal.tsx) | modal | not DataTable |
| _plain Mantine table ×1_ | [purchase-requests/create/dialogs/OfferModal.tsx](../src/pages/procurement/purchase-requests/create/dialogs/OfferModal.tsx) | modal | not DataTable |
| _plain Mantine table ×1_ | [purchase-requests/create/dialogs/PlanningLineDialogs.tsx](../src/pages/procurement/purchase-requests/create/dialogs/PlanningLineDialogs.tsx) | modal | not DataTable |
| Planlama Talebi Kalemleri | [purchase-requests/create/lines/TalepLinesTable.tsx:148](../src/pages/procurement/purchase-requests/create/lines/TalepLinesTable.tsx#L148) | page | `procurement-talep-lines` |
| Malzeme Listesi | [purchase-requests/create/panel/TalepFullView.tsx:98](../src/pages/procurement/purchase-requests/create/panel/TalepFullView.tsx#L98) | tab | `procurement-talep-items` |
| _(no title)_ | [purchase-requests/pending/PendingRequestsPage.tsx:333](../src/pages/procurement/purchase-requests/pending/PendingRequestsPage.tsx#L333) | page | computed |
| Tüm Satın Alma Talepleri | [purchase-requests/registry/RegistryPage.tsx:351](../src/pages/procurement/purchase-requests/registry/RegistryPage.tsx#L351) | page | `procurement-purchase-request-registry` |
| Ürün Raporu | [reports/items/ItemsReportPage.tsx:127](../src/pages/procurement/reports/items/ItemsReportPage.tsx#L127) | page | `procurement-items-report` |
| Personel Raporu | [reports/staff/StaffReportPage.tsx:155](../src/pages/procurement/reports/staff/StaffReportPage.tsx#L155) | page | `procurement-staff-report` |
| Tedarikçi Raporu | [reports/suppliers/SuppliersReportPage.tsx:248](../src/pages/procurement/reports/suppliers/SuppliersReportPage.tsx#L248) | page | `procurement-suppliers-report` |
| _plain Mantine table ×1_ | [suppliers/list/SupplierPurchaseHistoryModal.tsx](../src/pages/procurement/suppliers/list/SupplierPurchaseHistoryModal.tsx) | modal | not DataTable |
| _plain Mantine table ×2_ | [suppliers/list/SupplierRatingsModal.tsx](../src/pages/procurement/suppliers/list/SupplierRatingsModal.tsx) | modal | not DataTable |
| Tüm Tedarikçiler | [suppliers/list/SuppliersPage.tsx:308](../src/pages/procurement/suppliers/list/SuppliersPage.tsx#L308) | page | `suppliers` |
| Tüm Ödeme Koşulları | [suppliers/payment-terms/PaymentTermsPage.tsx:204](../src/pages/procurement/suppliers/payment-terms/PaymentTermsPage.tsx#L204) | page | `payment-terms` |

### Projects (`pages/projects`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| _(no title)_ | [estimate-report/WeldTable.tsx:76](../src/pages/projects/estimate-report/WeldTable.tsx#L76) | page | `estimate-report-welds` |
| _(no title)_ | [estimates/EstimatesPage.tsx:254](../src/pages/projects/estimates/EstimatesPage.tsx#L254) | page | `estimates` |
| İş Emri Listesi | [project-tracking/ProjectTrackingPage.tsx:846](../src/pages/projects/project-tracking/ProjectTrackingPage.tsx#L846) | page | `project-tracking` |
| _plain Mantine table ×1_ | [project-tracking/detail/CreatePhasesForm.tsx](../src/pages/projects/project-tracking/detail/CreatePhasesForm.tsx) | tab | not DataTable |
| _(no title)_ | [project-tracking/detail/DesignTab.tsx:209](../src/pages/projects/project-tracking/detail/DesignTab.tsx#L209) | tab | `project-tracking-design-releases` |
| _(no title)_ | [project-tracking/detail/GenelTab.tsx:230](../src/pages/projects/project-tracking/detail/GenelTab.tsx#L230) | tab | `project-tracking-children` |
| _(no title)_ | [project-tracking/detail/GenelTab.tsx:346](../src/pages/projects/project-tracking/detail/GenelTab.tsx#L346) | tab | `project-tracking-phases` |
| _plain Mantine table ×1_ | [project-tracking/detail/GenelTab.tsx](../src/pages/projects/project-tracking/detail/GenelTab.tsx) | tab | not DataTable |
| _plain Mantine table ×1_ | [project-tracking/detail/PriceTiersTab.tsx](../src/pages/projects/project-tracking/detail/PriceTiersTab.tsx) | tab | not DataTable |
| Uygunsuzluk Raporları | [project-tracking/detail/QualityTab.tsx:94](../src/pages/projects/project-tracking/detail/QualityTab.tsx#L94) | tab | `project-tracking-ncrs` |
| Departman Görevleri | [project-tracking/detail/TasksTab.tsx:228](../src/pages/projects/project-tracking/detail/TasksTab.tsx#L228) | tab | `project-tracking-tasks` |
| _plain Mantine table ×1_ | [project-tracking/task-planner/TaskPlannerModal.tsx](../src/pages/projects/project-tracking/task-planner/TaskPlannerModal.tsx) | modal | not DataTable |
| _(no title)_ | [references/CalibrationTab.tsx:506](../src/pages/projects/references/CalibrationTab.tsx#L506) | tab | `references-calibration` |
| _(no title)_ | [references/CostHistoryTab.tsx:425](../src/pages/projects/references/CostHistoryTab.tsx#L425) | tab | `references-cost-history` |
| _(no title)_ | [references/WeldListModal.tsx:412](../src/pages/projects/references/WeldListModal.tsx#L412) | modal | `references-weld-joints` |

### Quality control (`pages/quality-control`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| KK Maliyeti Girilmemiş İş Emirleri | [cost-lines/CostLinesPage.tsx:177](../src/pages/quality-control/cost-lines/CostLinesPage.tsx#L177) | page | `qc-cost-pending` |
| KK Maliyeti Girilmiş İş Emirleri | [cost-lines/CostLinesPage.tsx:212](../src/pages/quality-control/cost-lines/CostLinesPage.tsx#L212) | page | `qc-cost-entered` |
| Kalite Evrakları | [documents/DocumentsPage.tsx:229](../src/pages/quality-control/documents/DocumentsPage.tsx#L229) | page | `qc-documents` |
| Uygunsuzluk Raporları | [ncrs/NcrsPage.tsx:410](../src/pages/quality-control/ncrs/NcrsPage.tsx#L410) | page | `ncrs` |
| KK İncelemeleri | [qc-reviews/QcReviewsPage.tsx:232](../src/pages/quality-control/qc-reviews/QcReviewsPage.tsx#L232) | page | `qc-reviews` |
| _plain Mantine table ×1_ | [qc-reviews/ReviewDetailModal.tsx](../src/pages/quality-control/qc-reviews/ReviewDetailModal.tsx) | modal | not DataTable |

### Sales (`pages/sales`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| Maliyet Tablosu | [cost-table/CostTablePage.tsx:274](../src/pages/sales/cost-table/CostTablePage.tsx#L274) | page | `sales-cost-table` |
| _(no title)_ | [cost-table/FasonDetailsModal.tsx:193](../src/pages/sales/cost-table/FasonDetailsModal.tsx#L193) | modal | `cost-table-fason-lines` |
| Kayıtlar (Tarihe Göre Sıralı) | [cost-table/modals.tsx:273](../src/pages/sales/cost-table/modals.tsx#L273) | modal | `sales-cost-machining-entries` |
| Kayıtlar (Tarihe Göre Sıralı) | [cost-table/modals.tsx:377](../src/pages/sales/cost-table/modals.tsx#L377) | modal | `sales-cost-welding-entries` |
| Malzeme Satırları | [cost-table/modals.tsx:477](../src/pages/sales/cost-table/modals.tsx#L477) | modal | `sales-cost-material-lines` |
| Taşeron Atamaları | [cost-table/modals.tsx:610](../src/pages/sales/cost-table/modals.tsx#L610) | modal | `sales-cost-subcontracting` |
| Müşteri Listesi | [customers/CustomersPage.tsx:260](../src/pages/sales/customers/CustomersPage.tsx#L260) | page | `customers` |
| Teklifler | [offers/OffersPage.tsx:415](../src/pages/sales/offers/OffersPage.tsx#L415) | page | `sales-offers` |
| _plain Mantine table ×1_ | [offers/dialogs/DecisionModals.tsx](../src/pages/sales/offers/dialogs/DecisionModals.tsx) | modal | not DataTable |
| _plain Mantine table ×1_ | [offers/dialogs/NodeHistoryModal.tsx](../src/pages/sales/offers/dialogs/NodeHistoryModal.tsx) | modal | not DataTable |
| _plain Mantine table ×2_ | [offers/dialogs/PasteModals.tsx](../src/pages/sales/offers/dialogs/PasteModals.tsx) | modal | not DataTable |
| Onay Geçmişi | [offers/tabs/ApprovalTab.tsx:304](../src/pages/sales/offers/tabs/ApprovalTab.tsx#L304) | tab | `sales-offer-approvals` |
| _plain Mantine table ×1_ | [offers/tabs/ApprovalTab.tsx](../src/pages/sales/offers/tabs/ApprovalTab.tsx) | tab | not DataTable |
| Departman Görüşleri | [offers/tabs/ConsultationsTab.tsx:170](../src/pages/sales/offers/tabs/ConsultationsTab.tsx#L170) | tab | `sales-offer-consultations` |
| _plain Mantine table ×2_ | [offers/tabs/PricingTab.tsx](../src/pages/sales/offers/tabs/PricingTab.tsx) | tab | not DataTable |

### Shared (`pages/shared`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| Görev Listesi | [department-tasks/DepartmentTasksPage.tsx:625](../src/pages/shared/department-tasks/DepartmentTasksPage.tsx#L625) | page | `department-tasks` |
| _plain Mantine table ×1_ | [department-tasks/dialogs/OtherDialogs.tsx](../src/pages/shared/department-tasks/dialogs/OtherDialogs.tsx) | modal | not DataTable |
| _plain Mantine table ×2_ | [department-tasks/tabs/AssignmentTabs.tsx](../src/pages/shared/department-tasks/tabs/AssignmentTabs.tsx) | tab | not DataTable |
| _plain Mantine table ×3_ | [department-tasks/tabs/QualityTabs.tsx](../src/pages/shared/department-tasks/tabs/QualityTabs.tsx) | tab | not DataTable |

### Warehouse (`pages/warehouse`)

| Table | File | Kind | columnsKey |
|---|---|---|---|
| Sonuçlar | [accounting-export/AccountingExportPage.tsx:136](../src/pages/warehouse/accounting-export/AccountingExportPage.tsx#L136) | page | `warehouse-accounting-export` |
| Föy ${sheet.number} satırları (${rows.length}) | [counts/BarSheetEntry.tsx:286](../src/pages/warehouse/counts/BarSheetEntry.tsx#L286) | page | `stock-count-bar-sheet-lines` |
| Sistemle karşılaştırma | [counts/CountApprovalsPage.tsx:258](../src/pages/warehouse/counts/CountApprovalsPage.tsx#L258) | page | computed |
| _(no title)_ | [counts/CountApprovalsPage.tsx:456](../src/pages/warehouse/counts/CountApprovalsPage.tsx#L456) | page | `count-approval-parts` |
| _(no title)_ | [counts/CountCardLines.tsx:411](../src/pages/warehouse/counts/CountCardLines.tsx#L411) | page | computed |
| _plain Mantine table ×1_ | [counts/CountJobs.tsx](../src/pages/warehouse/counts/CountJobs.tsx) | page | not DataTable |
| _plain Mantine table ×1_ | [counts/CountLocations.tsx](../src/pages/warehouse/counts/CountLocations.tsx) | page | not DataTable |
| _(no title)_ | [counts/CountPieceLines.tsx:416](../src/pages/warehouse/counts/CountPieceLines.tsx#L416) | page | computed |
| Kontrol · ${KINDS.find((k) => k.value === kind)!.label} | [counts/CountReview.tsx:402](../src/pages/warehouse/counts/CountReview.tsx#L402) | page | computed |
| _(no title)_ | [counts/CountSheets.tsx:374](../src/pages/warehouse/counts/CountSheets.tsx#L374) | page | computed |
| Föy ${sheet.number} satırları (${rows.length}) | [counts/PlateSheetEntry.tsx:378](../src/pages/warehouse/counts/PlateSheetEntry.tsx#L378) | page | `stock-count-plate-sheet-lines` |
| Sayımlar | [counts/StockCountsPage.tsx:234](../src/pages/warehouse/counts/StockCountsPage.tsx#L234) | page | `stock-counts` |
| Stok Kartları | [inventories/InventoryPages.tsx:705](../src/pages/warehouse/inventories/InventoryPages.tsx#L705) | page | computed |
| Sac ve Boy Lotları | [inventories/InventoryPages.tsx:730](../src/pages/warehouse/inventories/InventoryPages.tsx#L730) | page | computed |
| İşler | [inventories/InventoryPages.tsx:986](../src/pages/warehouse/inventories/InventoryPages.tsx#L986) | page | `inventory-jobs` |
| _plain Mantine table ×1_ | [inventories/InventoryPages.tsx](../src/pages/warehouse/inventories/InventoryPages.tsx) | page | not DataTable |
| Konumlar | [locations/LocationsPage.tsx:314](../src/pages/warehouse/locations/LocationsPage.tsx#L314) | page | `warehouse-locations` |
| Mikro ile karşılaştırma | [mikro-comparison/MikroComparisonPage.tsx:138](../src/pages/warehouse/mikro-comparison/MikroComparisonPage.tsx#L138) | page | `mikro-comparison` |
| _(no title)_ | [pieces/PiecesPage.tsx:1668](../src/pages/warehouse/pieces/PiecesPage.tsx#L1668) | page | computed |
| Kartlar | [pieces/PiecesPage.tsx:1720](../src/pages/warehouse/pieces/PiecesPage.tsx#L1720) | page | computed |
| _plain Mantine table ×1_ | [pieces/PiecesPage.tsx](../src/pages/warehouse/pieces/PiecesPage.tsx) | page | not DataTable |
| _plain Mantine table ×1_ | [pieces/SheetCodes.tsx](../src/pages/warehouse/pieces/SheetCodes.tsx) | page | not DataTable |
| Kullanılan Saclar | [pieces/UsedPlatesView.tsx:238](../src/pages/warehouse/pieces/UsedPlatesView.tsx#L238) | page | `warehouse-used-plates` |
| Fişler | [production/ProductionSlipsPage.tsx:618](../src/pages/warehouse/production/ProductionSlipsPage.tsx#L618) | page | `production-slips` |
| _plain Mantine table ×2_ | [production/ProductionSlipsPage.tsx](../src/pages/warehouse/production/ProductionSlipsPage.tsx) | page | not DataTable |
| Bekleyen Siparişler | [receipts/GoodsReceiptsPage.tsx:928](../src/pages/warehouse/receipts/GoodsReceiptsPage.tsx#L928) | page | computed |
| Mal Kabuller | [receipts/GoodsReceiptsPage.tsx:1091](../src/pages/warehouse/receipts/GoodsReceiptsPage.tsx#L1091) | page | `goods-receipts` |
| _plain Mantine table ×2_ | [receipts/GoodsReceiptsPage.tsx](../src/pages/warehouse/receipts/GoodsReceiptsPage.tsx) | page | not DataTable |
| Depo Kontrolü | [stock-check/StockCheckPage.tsx:169](../src/pages/warehouse/stock-check/StockCheckPage.tsx#L169) | page | `stock-check` |
| _plain Mantine table ×1_ | [stock-check/StockCheckPage.tsx](../src/pages/warehouse/stock-check/StockCheckPage.tsx) | page | not DataTable |
| Transferler | [transfers/TransfersPage.tsx:560](../src/pages/warehouse/transfers/TransfersPage.tsx#L560) | page | `transfers` |
| _plain Mantine table ×2_ | [transfers/TransfersPage.tsx](../src/pages/warehouse/transfers/TransfersPage.tsx) | page | not DataTable |
| Parçalar ve Düşülecek Ağırlık | [weight-reduction/WeightReductionPage.tsx:223](../src/pages/warehouse/weight-reduction/WeightReductionPage.tsx#L223) | page | `weight-reduction-parts` |
| _(no title)_ | [weight-reduction/WeightReductionPage.tsx:321](../src/pages/warehouse/weight-reduction/WeightReductionPage.tsx#L321) | page | `weight-reduction` |
