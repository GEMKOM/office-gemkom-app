import type { QueryParams } from '@/api/client';
import type { DateRange } from '@/ui';

// Talep Oluştur's line filters: what the URL keeps and what /planning/items/
// is asked for. Family, requester, department, request / ready dates,
// quantity and status come from the line filters PR (Departman Talepleri);
// the assignee from the procurement assignee PR.

export const LINE_FILTER_DEFAULTS = {
  status: 'open',
  assignee: '',
  planning_request_number: '',
  item_code: '',
  item_name: '',
  family: [] as string[],
  job_no: '',
  created_by: '',
  department: '',
  needed: { start: '', end: '' } as DateRange,
  created: { start: '', end: '' } as DateRange,
  ready: { start: '', end: '' } as DateRange,
  priority: '',
  critical: false,
  qty_min: '',
  qty_max: '',
};

export type LineFilters = {
  [K in keyof typeof LINE_FILTER_DEFAULTS]: (typeof LINE_FILTER_DEFAULTS)[K] extends DateRange
    ? DateRange
    : (typeof LINE_FILTER_DEFAULTS)[K] extends readonly string[]
      ? string[]
      : (typeof LINE_FILTER_DEFAULTS)[K] extends boolean
        ? boolean
        : string;
};

/** Durum: which lines the list shows. */
export const STATUS_OPTIONS = [
  { value: 'open', label: 'Talep bekleyen' },
  { value: 'not_started', label: 'Hiç talep açılmamış' },
  { value: 'partial', label: 'Kısmen talepte' },
  { value: 'in_pr', label: 'Tamamı talepte' },
  { value: 'all', label: 'Tümü' },
];

export const PRIORITY_LABELS: Record<string, string> = {
  normal: 'Normal',
  urgent: 'Acil',
  critical: 'Kritik',
};

function range(params: QueryParams, value: DateRange, after: string, before: string) {
  // One day picked fills both ends.
  const start = value.start || value.end;
  const end = value.end || value.start;
  if (start) params[after] = start;
  if (end) params[before] = end;
}

/** The request params of the filters. */
export function lineParams(filters: LineFilters): QueryParams {
  const params: QueryParams = {};
  switch (filters.status) {
    case 'not_started':
      params.available_for_procurement = true;
      params.conversion = 'none';
      break;
    case 'partial':
      params.available_for_procurement = true;
      params.conversion = 'partial';
      break;
    case 'in_pr':
      params.needs_purchase = true;
      params.conversion = 'full';
      break;
    case 'all':
      params.needs_purchase = true;
      break;
    default:
      params.available_for_procurement = true;
  }
  if (filters.assignee) params.procurement_assignee = filters.assignee;
  for (const key of ['planning_request_number', 'item_code', 'item_name', 'job_no', 'created_by', 'department'] as const) {
    const value = filters[key].trim();
    if (value) params[key] = value;
  }
  if (filters.family.length) params.item_category = filters.family.join(',');
  range(params, filters.needed, 'needed_date_after', 'needed_date_before');
  range(params, filters.created, 'request_created_after', 'request_created_before');
  range(params, filters.ready, 'ready_after', 'ready_before');
  if (filters.priority) params.request_priority = filters.priority;
  if (filters.critical) params.is_critical = true;
  const min = filters.qty_min.trim().replace(',', '.');
  const max = filters.qty_max.trim().replace(',', '.');
  if (min && Number.isFinite(Number(min))) params.quantity_to_purchase_min = min;
  if (max && Number.isFinite(Number(max))) params.quantity_to_purchase_max = max;
  return params;
}
