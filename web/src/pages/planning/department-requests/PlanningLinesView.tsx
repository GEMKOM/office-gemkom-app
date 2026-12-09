import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button } from '@mantine/core';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  planningItemsQueryOptions,
  type PlanningItem,
  type PlanningItemsParams,
} from '@/api/planning/planningItems';
import { itemCategoriesQueryOptions } from '@/api/procurement/items';
import {
  DELIVERY_FILTER_OPTIONS,
  deliveryFilterParams,
} from '@/pages/planning/items/deliveryState';
import {
  DataTable,
  FaIcon,
  FilterBar,
  fromOrdering,
  notify,
  toOrdering,
  useUrlFilters,
  type DateRange,
  type FilterConfig,
  type FilterOption,
  type RowAction,
} from '@/ui';
import { LINE_DEPARTMENT_OPTIONS, LINE_STATUS_OPTIONS, lineColumns } from './lineColumns';
import { PRIORITY_OPTIONS } from './logic';

// Planlama Talepleri › Kalemler: every planning request line, filterable by
// almost anything (GET /planning/items/?include_procurement=true). Its filters,
// page and sort live in the URL under ln_.

const DEFAULT_ORDERING = '-id';
const NO_RANGE: DateRange = { start: '', end: '' };

export const LINE_URL_DEFAULTS = {
  ln_search: '',
  ln_planning_request_number: '',
  ln_department_request_number: '',
  ln_job_no: '',
  ln_item_code: '',
  ln_item_name: '',
  ln_item_category: [] as string[],
  ln_item_type: '',
  ln_line_status: [] as string[],
  ln_requestor: '',
  ln_created_by: '',
  ln_department: '',
  ln_request_priority: '',
  ln_is_critical: '',
  ln_from_inventory: '',
  ln_purchase_request_number: '',
  ln_po: '',
  ln_supplier: '',
  ln_has_po: '',
  ln_delivery: '',
  ln_needed: NO_RANGE,
  ln_created: NO_RANGE,
  ln_delivered: NO_RANGE,
  ln_ordering: '',
  ln_page: '1',
  ln_page_size: '20',
};

type LineValues = {
  [K in keyof typeof LINE_URL_DEFAULTS]: (typeof LINE_URL_DEFAULTS)[K] extends string
    ? string
    : (typeof LINE_URL_DEFAULTS)[K] extends string[]
      ? string[]
      : DateRange;
};
type FilterKeys = Exclude<keyof LineValues, 'ln_ordering' | 'ln_page' | 'ln_page_size'>;
type FilterState = Pick<LineValues, FilterKeys>;

/** Filters behind "Daha fazla filtre". */
const MORE_FILTER_KEYS: FilterKeys[] = [
  'ln_department_request_number',
  'ln_item_code',
  'ln_item_name',
  'ln_item_type',
  'ln_created_by',
  'ln_request_priority',
  'ln_is_critical',
  'ln_from_inventory',
  'ln_has_po',
  'ln_po',
  'ln_supplier',
  'ln_delivery',
  'ln_created',
  'ln_delivered',
];

function isFilterSet(value: string | string[] | DateRange): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'string') return value !== '';
  return Boolean(value.start || value.end);
}

const YES_NO: FilterOption[] = [
  { value: 'true', label: 'Evet' },
  { value: 'false', label: 'Hayır' },
];

/** A date range as after / before params; one end set means that one day. */
function rangeParams(range: DateRange, after: string, before: string): Record<string, string> {
  const start = range.start || range.end;
  const end = range.end || range.start;
  return start ? { [after]: start, [before]: end } : {};
}

/** The request params of the line filters. */
export function lineFilterParams(values: FilterState): PlanningItemsParams {
  return {
    search: values.ln_search.trim(),
    planning_request_number: values.ln_planning_request_number.trim(),
    department_request_number: values.ln_department_request_number.trim(),
    job_no: values.ln_job_no.trim(),
    item_code: values.ln_item_code.trim(),
    item_name: values.ln_item_name.trim(),
    item_category: values.ln_item_category.join(','),
    item_type: values.ln_item_type,
    line_status: values.ln_line_status.join(','),
    requestor: values.ln_requestor,
    created_by: values.ln_created_by,
    department: values.ln_department,
    request_priority: values.ln_request_priority,
    is_critical: values.ln_is_critical,
    from_inventory: values.ln_from_inventory,
    purchase_request_number: values.ln_purchase_request_number.trim(),
    po: values.ln_po.trim().replace(/^#/, ''),
    supplier: values.ln_supplier.trim(),
    has_po: values.ln_has_po,
    ...deliveryFilterParams(values.ln_delivery),
    ...rangeParams(values.ln_needed, 'needed_date_after', 'needed_date_before'),
    ...rangeParams(values.ln_created, 'request_created_after', 'request_created_before'),
    ...rangeParams(values.ln_delivered, 'delivered_after', 'delivered_before'),
    include_procurement: true,
  };
}

function positiveInt(value: string, fallback: number): number {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const EMPTY_ROWS: PlanningItem[] = [];

export function PlanningLinesView({
  requestorOptions,
  createdByOptions,
  onOpenRequest,
  toolbar,
}: {
  /** Talep Eden: every user (department requests come from everywhere). */
  requestorOptions: FilterOption[];
  /** Oluşturan: the planlama team. */
  createdByOptions: FilterOption[];
  onOpenRequest: (planningRequestId: number) => void;
  /** The Talepler / Kalemler switch. */
  toolbar?: ReactNode;
}) {
  const { values, apply } = useUrlFilters(LINE_URL_DEFAULTS);
  const categories = useQuery(itemCategoriesQueryOptions());
  const categoryOptions = useMemo(
    () => (categories.data ?? []).map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` })),
    [categories.data],
  );

  const filterConfig = useMemo<FilterConfig<FilterKeys>[]>(
    () => [
      { type: 'text', key: 'ln_search', label: 'Arama', placeholder: 'Ürün kodu veya adı...' },
      { type: 'multiselect', key: 'ln_line_status', label: 'Durum', options: LINE_STATUS_OPTIONS },
      {
        type: 'text',
        key: 'ln_planning_request_number',
        label: 'Planlama Talebi',
        placeholder: 'Talep numarası...',
      },
      {
        type: 'text',
        key: 'ln_department_request_number',
        label: 'Departman Talebi',
        placeholder: 'DR-2026-...',
      },
      {
        type: 'text',
        key: 'ln_job_no',
        label: 'İş No',
        placeholder: 'İş numarası...',
        suggestions: 'jobOrders',
      },
      { type: 'text', key: 'ln_item_code', label: 'Ürün Kodu', placeholder: 'Ürün kodu...' },
      { type: 'text', key: 'ln_item_name', label: 'Ürün Adı', placeholder: 'Ürün adı...' },
      {
        type: 'multiselect',
        key: 'ln_item_category',
        label: 'Aile',
        options: categoryOptions,
        searchable: true,
      },
      {
        type: 'select',
        key: 'ln_item_type',
        label: 'Kalem Tipi',
        options: [
          { value: 'stock', label: 'Stok' },
          { value: 'expenditure', label: 'Masraf' },
          { value: 'subcontracting', label: 'Alt Yüklenici' },
        ],
      },
      { type: 'select', key: 'ln_requestor', label: 'Talep Eden', options: requestorOptions },
      { type: 'select', key: 'ln_created_by', label: 'Oluşturan', options: createdByOptions },
      {
        type: 'select',
        key: 'ln_department',
        label: 'Departman',
        options: LINE_DEPARTMENT_OPTIONS,
      },
      { type: 'select', key: 'ln_request_priority', label: 'Öncelik', options: PRIORITY_OPTIONS },
      { type: 'select', key: 'ln_is_critical', label: 'Kritik', options: YES_NO },
      {
        type: 'select',
        key: 'ln_from_inventory',
        label: 'Stoktan',
        options: [
          { value: 'true', label: 'Stoktan karşılanan var' },
          { value: 'false', label: 'Stoktan karşılanan yok' },
        ],
      },
      {
        type: 'text',
        key: 'ln_purchase_request_number',
        label: 'Satın Alma Talebi',
        placeholder: 'Talep numarası...',
      },
      {
        type: 'select',
        key: 'ln_has_po',
        label: 'Sipariş',
        options: [
          { value: 'true', label: 'Sipariş verildi' },
          { value: 'false', label: 'Sipariş yok' },
        ],
      },
      {
        type: 'text',
        key: 'ln_po',
        label: 'Sipariş No',
        placeholder: 'Sipariş no...',
        inputType: 'number',
      },
      { type: 'text', key: 'ln_supplier', label: 'Tedarikçi', placeholder: 'Tedarikçi adı...' },
      { type: 'select', key: 'ln_delivery', label: 'Teslim', options: DELIVERY_FILTER_OPTIONS },
      { type: 'dateRange', key: 'ln_needed', label: 'İhtiyaç Tarihi' },
      { type: 'dateRange', key: 'ln_created', label: 'Talep Tarihi' },
      { type: 'dateRange', key: 'ln_delivered', label: 'Teslim Tarihi' },
    ],
    [categoryOptions, requestorOptions, createdByOptions],
  );

  const filters = useMemo(
    () => Object.fromEntries(filterConfig.map((f) => [f.key, values[f.key]])) as FilterState,
    [filterConfig, values],
  );
  const emptyFilters = useMemo(
    () =>
      Object.fromEntries(filterConfig.map((f) => [f.key, LINE_URL_DEFAULTS[f.key]])) as FilterState,
    [filterConfig],
  );

  // The everyday filters show; the rest wait behind "Daha fazla filtre"
  // (and show by themselves while one of them is set).
  const [moreOpen, setMoreOpen] = useState(false);
  const moreSet = MORE_FILTER_KEYS.filter((key) => isFilterSet(filters[key])).length;
  const showMore = moreOpen || moreSet > 0;
  const shownConfig = useMemo(
    () => (showMore ? filterConfig : filterConfig.filter((f) => !MORE_FILTER_KEYS.includes(f.key))),
    [filterConfig, showMore],
  );
  const moreToggle =
    moreSet > 0 ? null : (
      <Button
        variant="subtle"
        size="compact-sm"
        onClick={() => setMoreOpen((open) => !open)}
        leftSection={<FaIcon icon={moreOpen ? 'fas fa-minus' : 'fas fa-plus'} />}
      >
        {moreOpen ? 'Daha az filtre' : `Daha fazla filtre (${MORE_FILTER_KEYS.length})`}
      </Button>
    );

  const page = positiveInt(values.ln_page, 1);
  const pageSize = positiveInt(values.ln_page_size, 20);
  const ordering = values.ln_ordering || DEFAULT_ORDERING;
  const sort = fromOrdering(ordering);

  const list = useQuery({
    ...planningItemsQueryOptions({
      ...lineFilterParams(filters),
      ordering,
      page,
      page_size: pageSize,
    }),
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    if (list.isError) notify.error(list.error, { fallback: 'Kalemler yüklenirken hata oluştu' });
  }, [list.isError, list.error, list.errorUpdatedAt]);

  const rowActions = (row: PlanningItem): RowAction<PlanningItem>[] => [
    {
      key: 'open',
      label: 'Talebi Aç',
      icon: 'fas fa-eye',
      color: 'primary',
      onClick: () => {
        if (row.planning_request) onOpenRequest(row.planning_request);
      },
      hidden: !row.planning_request,
    },
  ];

  return (
    <DataTable
      columnsKey="planning-request-lines"
      title="Planlama Talebi Kalemleri"
      icon="fas fa-list-ul"
      filters={
        <FilterBar
          inline
          filters={shownConfig}
          values={filters}
          extra={moreToggle}
          onApply={(next) => apply({ ...next, ln_page: '1' })}
          onClear={() => apply({ ...emptyFilters, ln_page: '1' })}
        />
      }
      toolbar={toolbar}
      data={list.data?.results ?? EMPTY_ROWS}
      columns={lineColumns}
      getRowId={(row) => String(row.id)}
      loading={list.isFetching}
      sort={{
        sortBy: sort.sortBy,
        sortDir: sort.sortDir,
        onSortChange: (sortBy, sortDir) =>
          apply({ ln_ordering: toOrdering(sortBy, sortDir) ?? '', ln_page: '1' }),
      }}
      pagination={{
        page,
        pageSize,
        total: list.data?.count ?? 0,
        onPageChange: (next) => apply({ ln_page: String(next) }),
        onPageSizeChange: (size) => apply({ ln_page_size: String(size), ln_page: '1' }),
      }}
      rowActions={rowActions}
      exportable={{
        fileName: `planlama_talebi_kalemleri_${new Date().toISOString().slice(0, 10)}`,
      }}
      emptyMessage="Kalem bulunamadı."
      onRefresh={() => void list.refetch()}
    />
  );
}
