import { SegmentedControl } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { DEPARTMENT_CODES } from '@/api/human_resources/organization';
import { itemCategoriesQueryOptions } from '@/api/procurement/items';
import { talepLinesQueryOptions, type TalepLine } from '@/api/procurement/talepLines';
import { useUsers } from '@/api/reference/users';
import { DataTable, FilterBar, notify, useUrlFilters, type FilterConfig, type SortDir } from '@/ui';
import { PlanningItemFilesModal, PlanningRequestModal } from '../dialogs/PlanningLineDialogs';
import { exportLineColumns, lineColumns } from './lineColumns';
import { LINE_FILTER_DEFAULTS, lineParams, PRIORITY_LABELS, STATUS_OPTIONS, type LineFilters } from './linesFilters';
import { maxQty } from './lineQuantities';
import { useAssignLines, useProcurementTeam } from './TalepLineActions';

// Talep Oluştur's main table: one row per planning line waiting for
// procurement. Ticking a row puts the line on the talep being prepared
// (the panel on the right); unticking takes it off.

const QUICK_ASSIGNEE = [
  { value: '', label: 'Tümü' },
  { value: 'me', label: 'Bana atanan' },
  { value: 'none', label: 'Atanmamış' },
];

export interface TalepLinesTableProps {
  /** Planning line ids on the talep (ticked rows). */
  talepIds: readonly number[];
  /** The ticked ids changed; `rows` holds every row the table has shown, by id. */
  onTalepChange: (ids: number[], rows: ReadonlyMap<number, TalepLine>) => void;
}

export function TalepLinesTable({ talepIds, onTalepChange }: TalepLinesTableProps) {
  const filters = useUrlFilters(LINE_FILTER_DEFAULTS);
  const values = filters.values as LineFilters;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState<{ sortBy: string | null; sortDir: SortDir }>({ sortBy: 'needed_date', sortDir: 'asc' });
  const [filesOf, setFilesOf] = useState<{ id: number; name: string } | null>(null);
  const [requestOf, setRequestOf] = useState<number | null>(null);

  const params = {
    ...lineParams(values),
    page,
    page_size: pageSize,
    ...(sort.sortBy ? { ordering: `${sort.sortDir === 'desc' ? '-' : ''}${sort.sortBy}` } : {}),
  };
  const list = useQuery(talepLinesQueryOptions(params));
  useEffect(() => {
    if (list.isError) notify.error(`Planlama talebi kalemleri yüklenirken hata oluştu: ${(list.error as Error).message}`);
  }, [list.isError, list.error]);

  // Every row seen, so lines ticked on another page can still be read.
  const [seen] = useState(() => new Map<number, TalepLine>());
  const rows = useMemo(() => {
    const results = list.data?.results ?? [];
    for (const row of results) seen.set(row.id, row);
    return results;
  }, [list.data, seen]);

  // Not on the procurement team (403): no assigning.
  const assignees = useProcurementTeam();
  const assign = useAssignLines();
  const categories = useQuery(itemCategoriesQueryOptions());
  const users = useUsers();

  const filterConfig = useMemo<FilterConfig<Extract<keyof LineFilters, string>>[]>(
    () => [
      { key: 'status', type: 'select', label: 'Durum', options: STATUS_OPTIONS },
      {
        key: 'assignee',
        type: 'select',
        label: 'Sorumlu',
        placeholder: 'Tümü',
        options: [
          { value: 'me', label: 'Bana atananlar' },
          { value: 'none', label: 'Atanmamış' },
          ...(assignees ?? []).map((u) => ({ value: String(u.id), label: u.full_name })),
        ],
      },
      {
        key: 'planning_request_number',
        type: 'text',
        label: 'Planlama Talebi No',
        placeholder: 'Planlama talebi no ara... (örn: PLR-2025-0001)',
      },
      { key: 'item_code', type: 'text', label: 'Malzeme Kodu', placeholder: 'Malzeme kodu ara...' },
      { key: 'item_name', type: 'text', label: 'Malzeme Adı', placeholder: 'Malzeme adı ara...' },
      {
        key: 'family',
        type: 'multiselect',
        label: 'Aile',
        options: (categories.data ?? []).map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` })),
      },
      { key: 'job_no', type: 'text', label: 'İş No', placeholder: 'İş numarası ara...', suggestions: 'jobOrders' },
      {
        key: 'created_by',
        type: 'select',
        label: 'Talep Eden',
        options: (users.data ?? []).map((u) => ({
          value: String(u.id),
          label: u.full_name || [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username,
        })),
      },
      {
        key: 'department',
        type: 'select',
        label: 'Birim',
        options: DEPARTMENT_CODES.map((d) => ({ value: d.value, label: d.label })),
      },
      { key: 'needed', type: 'dateRange', label: 'İhtiyaç Tarihi' },
      { key: 'created', type: 'dateRange', label: 'Talep Tarihi' },
      { key: 'ready', type: 'dateRange', label: 'Satın Almaya Hazır' },
      {
        key: 'priority',
        type: 'select',
        label: 'Öncelik',
        options: Object.entries(PRIORITY_LABELS).map(([value, label]) => ({ value, label })),
      },
      { key: 'critical', type: 'checkbox', label: 'Sadece kritik' },
      { key: 'qty_min', type: 'text', inputType: 'number', label: 'Miktar ≥', placeholder: 'En az' },
      { key: 'qty_max', type: 'text', inputType: 'number', label: 'Miktar ≤', placeholder: 'En çok' },
    ],
    [assignees, categories.data, users.data],
  );

  const columns = useMemo(
    () =>
      lineColumns({
        onRequest: setRequestOf,
        onFiles: (row) => setFilesOf({ id: row.id, name: row.item_name || '' }),
        assignees,
        onAssign: (row, assignee) => void assign([row.id], assignee),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [assignees],
  );

  const selectedIds = useMemo(() => talepIds.map(String), [talepIds]);

  // Critical lines carry a red edge (ticked rows have the table's own tint).
  const rowStyle = (row: TalepLine): CSSProperties | undefined =>
    row.is_critical ? { boxShadow: 'inset 3px 0 0 var(--gk-danger)' } : undefined;

  const quick = QUICK_ASSIGNEE.some((o) => o.value === values.assignee) ? values.assignee : null;

  return (
    <>
      <DataTable
        columnsKey="procurement-talep-lines"
        title="Planlama Talebi Kalemleri"
        icon="fas fa-clipboard-list"
        filters={
          <FilterBar
            inline
            filters={filterConfig}
            values={values}
            onApply={(next) => {
              filters.apply(next);
              setPage(1);
            }}
            onClear={() => {
              filters.reset();
              setPage(1);
            }}
            extra={
              assignees ? (
                <SegmentedControl
                  size="xs"
                  aria-label="Sorumlu"
                  data={QUICK_ASSIGNEE}
                  value={quick ?? ''}
                  onChange={(assignee) => {
                    filters.apply({ assignee });
                    setPage(1);
                  }}
                />
              ) : null
            }
          />
        }
        data={rows}
        columns={columns}
        extraData={assignees}
        getRowId={(row) => String(row.id)}
        loading={list.isFetching}
        selection={{
          selectedIds,
          onChange: (ids) => onTalepChange(ids.map(Number), seen),
          isRowSelectable: (row) => maxQty(row) > 0 && row.is_available_for_purchase !== false,
        }}
        striped
        sortable
        sort={{
          sortBy: sort.sortBy,
          sortDir: sort.sortDir,
          onSortChange: (sortBy, sortDir) => {
            setSort({ sortBy, sortDir });
            setPage(1);
          },
        }}
        pagination={{
          page,
          pageSize,
          total: list.data?.count ?? 0,
          onPageChange: setPage,
          onPageSizeChange: (size) => {
            setPageSize(size);
            setPage(1);
          },
        }}
        rowStyle={rowStyle}
        // The page on screen (the server sends one page), with the columns the user has.
        exportable={{
          fileName: `planlama_talebi_kalemleri_sayfa_${page}_${dayjs().format('YYYY-MM-DD')}`,
          sheetName: 'Kalemler',
          columns: exportLineColumns,
        }}
        emptyMessage="Bu filtrelere uyan planlama talebi kalemi yok."
      />
      {filesOf ? <PlanningItemFilesModal {...filesOf} onClose={() => setFilesOf(null)} /> : null}
      {requestOf !== null ? <PlanningRequestModal id={requestOf} onClose={() => setRequestOf(null)} /> : null}
    </>
  );
}
