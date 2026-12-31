import { Button, Group, Stack, Text } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import {
  consumableQueryOptions,
  consumablesQueryOptions,
  type ConsumableSlip,
} from '@/api/warehouse/consumables';
import { countErrorMessage } from '@/api/warehouse/counts';
import { hasPerm, isAdmin } from '@/auth/authService';
import { formatDateTime, formatQuantity } from '@/lib/format';
import {
  DataTable,
  FaIcon,
  FilterBar,
  notify,
  PageHeader,
  StatusBadge,
  useUrlFilters,
  type DataTableColumn,
  type DateRange,
  type FilterConfig,
} from '@/ui';
import { parseDestination, useDestinations } from './destinations';
import { HandOutModal } from './HandOutModal';
import { SlipDetail } from './SlipDetail';

const PAGE_SIZE = 20;
const NO_DATES: DateRange = { start: '', end: '' };
const URL_DEFAULTS = {
  search: '',
  who: '',
  date: NO_DATES,
  status: '',
  slip: '',
  page: '1',
  page_size: String(PAGE_SIZE),
};
type FilterKeys = 'search' | 'who' | 'date' | 'status';

/** Who may hand out (the backend checks the same: access_warehouse, staff, superuser). */
function canHandOut(): boolean {
  return isAdmin() || hasPerm('access_warehouse');
}

const SHOWN_LINES = 3;

function LinesCell({ slip }: { slip: ConsumableSlip }) {
  const rest = slip.lines.length - SHOWN_LINES;
  return (
    <Stack gap={0}>
      {slip.lines.slice(0, SHOWN_LINES).map((line) => (
        <Text key={line.id} size="sm">
          <strong>
            {formatQuantity(line.quantity)} {line.item_unit}
          </strong>{' '}
          {line.item_name}
          {Number(line.returned_quantity) > 0 ? (
            <Text span size="xs" c="dimmed">
              {' '}
              ({formatQuantity(line.returned_quantity)} {line.item_unit} iade)
            </Text>
          ) : null}
        </Text>
      ))}
      {rest > 0 ? (
        <Text size="xs" c="dimmed">
          +{rest} ürün daha
        </Text>
      ) : null}
    </Stack>
  );
}

const columns: DataTableColumn<ConsumableSlip>[] = [
  {
    key: 'number',
    header: 'No',
    render: (row) => (
      <Text size="sm" fw={600} td={row.status === 'cancelled' ? 'line-through' : undefined}>
        {row.number}
      </Text>
    ),
  },
  {
    key: 'who',
    header: 'Kime',
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm">{row.destination_name}</Text>
        {row.destination_type === 'subcontractor' ? (
          <Text size="xs" c="dimmed">
            Taşeron
          </Text>
        ) : null}
      </Stack>
    ),
  },
  { key: 'lines', header: 'Verilenler', render: (row) => <LinesCell slip={row} /> },
  {
    key: 'status',
    header: 'Durum',
    render: (row) => (
      <Group gap={4} wrap="nowrap">
        <StatusBadge color={row.status === 'posted' ? 'green' : 'grey'}>
          {row.status_label}
        </StatusBadge>
        {row.went_negative && row.status === 'posted' ? (
          <StatusBadge color="red">Eksiye düştü</StatusBadge>
        ) : null}
      </Group>
    ),
  },
  {
    key: 'created_at',
    header: 'Tarih',
    render: (row) => `${formatDateTime(row.created_at)} · ${row.created_by_name ?? ''}`,
  },
];

const EMPTY: ConsumableSlip[] = [];

/** Sarf Çıkışı: consumables handed to a team or a subcontractor without a request. */
export function ConsumablesPage() {
  const { values, apply } = useUrlFilters(URL_DEFAULTS);
  const page = Math.max(1, Number.parseInt(values.page, 10) || 1);
  const pageSize = Math.max(1, Number.parseInt(values.page_size, 10) || PAGE_SIZE);
  const [creating, setCreating] = useState(false);
  const destinations = useDestinations();
  const who = parseDestination(values.who);
  const list = useQuery({
    ...consumablesQueryOptions({
      page,
      page_size: pageSize,
      ...(values.search ? { search: values.search } : {}),
      ...(who ? { [who.type]: String(who.id) } : {}),
      ...(values.date.start ? { date_from: values.date.start } : {}),
      ...(values.date.end || values.date.start
        ? { date_to: values.date.end || values.date.start }
        : {}),
      ...(values.status ? { status: values.status } : {}),
    }),
    placeholderData: keepPreviousData,
  });
  useEffect(() => {
    if (list.isError) notify.error(countErrorMessage(list.error, 'Sarf çıkışları yüklenemedi'));
  }, [list.isError, list.error]);

  const filters = useMemo<FilterConfig<FilterKeys>[]>(
    () => [
      { type: 'text', key: 'search', label: 'Arama', placeholder: 'Ürün adı, kod, no, not…' },
      { type: 'select', key: 'who', label: 'Kime', placeholder: 'Tümü', options: destinations.all },
      { type: 'dateRange', key: 'date', label: 'Tarih' },
      {
        type: 'select',
        key: 'status',
        label: 'Durum',
        placeholder: 'Tümü',
        searchable: false,
        options: [
          { value: 'posted', label: 'Verildi' },
          { value: 'cancelled', label: 'İptal Edildi' },
        ],
      },
    ],
    [destinations.all],
  );

  const rows = list.data?.results ?? EMPTY;
  const openId = Number.parseInt(values.slip, 10);
  const inList = rows.find((r) => r.id === openId);
  // A link to a hand-out that is not on this page of the list.
  const single = useQuery({
    ...consumableQueryOptions(openId),
    enabled: Number.isFinite(openId) && list.isSuccess && !inList,
  });
  const open = inList ?? (single.data?.id === openId ? single.data : null);

  return (
    <>
      <PageHeader
        title="Sarf Çıkışı"
        subtitle="Kaynak teli, taş, eldiven gibi sarf malzemeyi talep beklemeden ekibe veya taşerona verin"
        icon="hand-holding"
        backTo="/warehouse"
        actions={
          canHandOut() ? (
            <Button leftSection={<FaIcon icon="fas fa-plus" />} onClick={() => setCreating(true)}>
              Yeni Sarf Çıkışı
            </Button>
          ) : undefined
        }
      />
      <DataTable
        columnsKey="consumable-slips"
        title="Verilen Sarflar"
        icon="fas fa-hand-holding"
        filters={
          <FilterBar
            inline
            filters={filters}
            values={{
              search: values.search,
              who: values.who,
              date: values.date,
              status: values.status,
            }}
            onApply={(next) => apply({ ...next, page: '1' })}
            onClear={() => apply({ search: '', who: '', date: NO_DATES, status: '', page: '1' })}
          />
        }
        data={rows}
        columns={columns}
        getRowId={(row) => String(row.id)}
        loading={list.isFetching}
        onRowClick={(row) => apply({ slip: String(row.id) })}
        pagination={{
          page,
          pageSize,
          total: list.data?.count ?? 0,
          onPageChange: (next) => apply({ page: String(next) }),
          onPageSizeChange: (size) => apply({ page_size: String(size), page: '1' }),
        }}
        emptyMessage="Sarf çıkışı yok"
      />
      {creating ? <HandOutModal onClose={() => setCreating(false)} /> : null}
      {open ? (
        <SlipDetail
          key={open.id}
          slip={open}
          canWrite={canHandOut()}
          onClose={() => apply({ slip: '' })}
        />
      ) : null}
    </>
  );
}
