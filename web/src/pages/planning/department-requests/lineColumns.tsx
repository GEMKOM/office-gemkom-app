import { Text } from '@mantine/core';
import { DEPARTMENT_OPTIONS } from '@/api/general/departmentRequests';
import { DEPARTMENT_CODES } from '@/api/human_resources/organization';
import type { PlanningItem, PlanningLineStatus } from '@/api/planning/planningItems';
import { formatDate } from '@/lib/format';
import { procurementItemColumns } from '@/pages/procurement/planning-items/columns';
import { ValueBadge } from '@/pages/planning/items/cells';
import { planningItemColumns } from '@/pages/planning/items/columns';
import { StatusBadge, type DataTableColumn, type FilterOption, type StatusFamily } from '@/ui';

// Planlama Talepleri › Kalemler: one row per planning request line, with where
// it stands (Durum, from planning.line_status), who asked, and purchasing.

/** planning.line_status, in the order the backend checks them. */
export const LINE_STATUS_OPTIONS: (FilterOption & { value: PlanningLineStatus })[] = [
  { value: 'stock_check', label: 'Stok Kontrolünde' },
  { value: 'erp', label: 'ERP Girişi Bekliyor' },
  { value: 'question', label: 'Planlama Yanıtı Bekliyor' },
  { value: 'revising', label: 'Kesim Planı Revize Ediliyor' },
  { value: 'to_buy', label: 'Satın Alma Bekliyor' },
  { value: 'in_pr', label: 'Satın Alma Talebinde' },
  { value: 'ordered', label: 'Sipariş Verildi' },
  { value: 'partially_received', label: 'Kısmi Teslim' },
  { value: 'received', label: 'Teslim Alındı' },
  { value: 'from_stock', label: 'Stoktan Karşılandı' },
  { value: 'cancelled', label: 'İptal' },
];

const LINE_STATUS_COLORS: Record<PlanningLineStatus, StatusFamily> = {
  stock_check: 'yellow',
  erp: 'yellow',
  question: 'orange',
  revising: 'orange',
  to_buy: 'orange',
  in_pr: 'purple',
  ordered: 'blue',
  partially_received: 'blue',
  received: 'green',
  from_stock: 'green',
  cancelled: 'red',
};

const LINE_STATUS_TITLES: Record<PlanningLineStatus, string> = {
  stock_check: 'Talep ambarın stok kontrolünü bekliyor',
  erp: 'Talep ERP kodu bekliyor',
  question: 'Satın alma planlamaya soru sordu; planlama yanıtlayana kadar satın alınamaz',
  revising: 'Planlama kesim planını revize ediyor; revizyon bitene kadar satın alınamaz',
  to_buy: 'Satın alınacak; henüz bir satın alma talebinde değil',
  in_pr: 'Aktif bir satın alma talebinde; sipariş henüz verilmedi',
  ordered: 'Sipariş verildi, teslim bekleniyor',
  partially_received: 'Bir kısmı teslim alındı, kalanı bekleniyor',
  received: 'Tamamı teslim alındı',
  from_stock: 'Satın alınacak bir şey yok: stoktan karşılandı',
  cancelled: 'Planlama talebi iptal edildi',
};

export function LineStatusBadge({
  row,
}: {
  row: Pick<PlanningItem, 'line_status' | 'line_status_label'>;
}) {
  const status = row.line_status;
  if (!status) return <>-</>;
  return (
    <span title={LINE_STATUS_TITLES[status]}>
      <StatusBadge color={LINE_STATUS_COLORS[status] ?? 'grey'}>
        {row.line_status_label || LINE_STATUS_OPTIONS.find((o) => o.value === status)?.label}
      </StatusBadge>
    </span>
  );
}

/**
 * The line's department is the department request's (DepartmentRequest
 * departments) or the creator's position (position department codes).
 */
export const LINE_DEPARTMENT_OPTIONS: FilterOption[] = [
  ...DEPARTMENT_CODES.map(({ value, label }) => ({ value, label })),
  ...DEPARTMENT_OPTIONS.filter((d) => !DEPARTMENT_CODES.some((c) => c.value === d.value)).map(
    ({ value, label }) => ({ value, label }),
  ),
].sort((a, b) => a.label.localeCompare(b.label, 'tr'));

export function lineDepartmentLabel(code: string | null | undefined): string {
  if (!code) return '-';
  return LINE_DEPARTMENT_OPTIONS.find((o) => o.value === code)?.label ?? code;
}

function byKey<T>(columns: DataTableColumn<T>[], key: string): DataTableColumn<T> {
  const column = columns.find((c) => c.key === key);
  if (!column) throw new Error(`column ${key} is missing`);
  return column;
}
const planning = (key: string) => byKey(planningItemColumns, key);
const procurement = (key: string) => byKey(procurementItemColumns, key);

const person = (name: string | null | undefined) =>
  name ? (
    <Text size="sm" span>
      {name}
    </Text>
  ) : (
    '-'
  );

// Module scope so DataTable rows stay memoized. Sortable = the backend's
// ordering_fields / aliases (planning.views.PlanningRequestItemViewSet).
export const lineColumns: DataTableColumn<PlanningItem>[] = [
  { ...planning('planning_request_number'), header: 'Planlama Talebi', sortable: true },
  {
    key: 'department_request_number',
    header: 'Departman Talebi',
    hideBelow: 1500,
    render: (row) =>
      row.department_request_number ? (
        <ValueBadge value={row.department_request_number} color="grey" />
      ) : (
        '-'
      ),
    exportValue: (row) => row.department_request_number ?? '',
  },
  planning('job_no'),
  planning('item_code'),
  planning('item_name'),
  {
    key: 'item_category',
    header: 'Aile',
    hideBelow: 1600,
    maxWidth: 'clamp(90px, 9vw, 200px)',
    cellTitle: (row) =>
      [row.item_category_code, row.item_category_name].filter(Boolean).join(' · ') || null,
    render: (row) =>
      row.item_category_code ? (
        <>
          <Text span size="sm" fw={600}>
            {row.item_category_code}
          </Text>{' '}
          <Text span size="sm" c="dimmed">
            {row.item_category_name}
          </Text>
        </>
      ) : (
        '-'
      ),
    exportValue: (row) =>
      [row.item_category_code, row.item_category_name].filter(Boolean).join(' '),
  },
  planning('quantity'),
  { ...planning('quantity_from_inventory'), hideBelow: undefined },
  planning('quantity_to_purchase'),
  planning('item_unit'),
  {
    key: 'line_status',
    header: 'Durum',
    render: (row) => <LineStatusBadge row={row} />,
    exportValue: (row) => row.line_status_label ?? '',
  },
  {
    key: 'requestor_name',
    header: 'Talep Eden',
    hideBelow: 1500,
    render: (row) => person(row.requestor_name),
    exportValue: (row) => row.requestor_name ?? '',
  },
  {
    key: 'created_by_name',
    header: 'Oluşturan',
    hideBelow: 1700,
    render: (row) => person(row.created_by_name),
    exportValue: (row) => row.created_by_name ?? '',
  },
  {
    key: 'department',
    header: 'Departman',
    hideBelow: 1600,
    render: (row) => lineDepartmentLabel(row.department),
    exportValue: (row) => lineDepartmentLabel(row.department),
  },
  { ...procurement('request_priority'), hideBelow: 1700 },
  procurement('needed_date'),
  {
    key: 'request_created_at',
    header: 'Talep Tarihi',
    sortable: true,
    hideBelow: 1500,
    render: (row) => (row.request_created_at ? formatDate(row.request_created_at) : '-'),
    exportValue: (row) => row.request_created_at ?? '',
  },
  procurement('pr_number'),
  procurement('po_id'),
  { ...procurement('po_supplier_name'), hideBelow: 1500 },
  { ...procurement('po_expected_delivery'), hideBelow: 1600 },
  { ...procurement('delivered_quantity'), hideBelow: 1600 },
];
