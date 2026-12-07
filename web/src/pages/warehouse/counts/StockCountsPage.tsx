import { Button, MultiSelect, Select, Stack, Text, TextInput, Textarea } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { WAREHOUSE_LABELS, type WarehouseCode } from '@/api/procurement/stock';
import {
  countErrorMessage,
  createStockCount,
  stockCountsQueryOptions,
  useCountMutation,
  type StockCount,
} from '@/api/warehouse/counts';
import {
  locationOptionsQueryOptions,
  type LocationInventory,
  type StockLocation,
} from '@/api/warehouse/locations';
import { formatDate, formatDateTime } from '@/lib/format';
import {
  DataTable,
  FaIcon,
  FilterBar,
  FormModal,
  notify,
  PageHeader,
  StatusBadge,
  useUrlFilters,
  type DataTableColumn,
  type FilterConfig,
} from '@/ui';
import { canWriteCounts, locationsText, STATUS_COLOR, STATUS_OPTIONS } from './countShared';
import { StockCountDetail } from './StockCountDetail';

const PAGE_SIZE = 20;
const URL_DEFAULTS = { status: '', warehouse__code: '', sayim: '', page: '1', page_size: '20' };
type FilterKeys = 'status' | 'warehouse__code';

const WAREHOUSE_OPTIONS = (Object.keys(WAREHOUSE_LABELS) as WarehouseCode[]).map((code) => ({
  value: code,
  label: WAREHOUSE_LABELS[code],
}));

const filterConfig: FilterConfig<FilterKeys>[] = [
  {
    type: 'select',
    key: 'status',
    label: 'Durum',
    placeholder: 'Tümü',
    searchable: false,
    options: STATUS_OPTIONS,
  },
  {
    type: 'select',
    key: 'warehouse__code',
    label: 'Depo',
    placeholder: 'Tümü',
    searchable: false,
    options: WAREHOUSE_OPTIONS,
  },
];

/** "who · when", or '-'. */
const byAt = (name: string | null, at: string | null) =>
  at ? `${name || '-'} · ${formatDateTime(at)}` : '-';

const columns: DataTableColumn<StockCount>[] = [
  {
    key: 'number',
    header: 'Sayım No',
    render: (row) => (
      <Text size="sm" fw={600}>
        {row.number}
      </Text>
    ),
  },
  { key: 'warehouse_name', header: 'Depo' },
  { key: 'locations', header: 'Konumlar', render: (row) => locationsText(row) },
  { key: 'counted_on', header: 'Sayım Tarihi', render: (row) => formatDate(row.counted_on) },
  {
    key: 'status',
    header: 'Durum',
    render: (row) => (
      <StatusBadge color={STATUS_COLOR[row.status] ?? 'grey'}>{row.status_label}</StatusBadge>
    ),
  },
  {
    key: 'cards',
    header: 'Kart (sayılan / toplam)',
    align: 'right',
    render: (row) => `${row.counted_count} / ${row.line_count}`,
  },
  {
    key: 'pieces',
    header: 'Sac / Boy (sayılan / toplam)',
    align: 'right',
    render: (row) => `${row.piece_counted_count} / ${row.piece_line_count}`,
  },
  {
    key: 'recount_count',
    header: 'Tekrar',
    align: 'right',
    render: (row) => (row.recount_count ? row.recount_count : '-'),
  },
  { key: 'created_by_name', header: 'Oluşturan', render: (row) => row.created_by_name || '-' },
  {
    key: 'submitted_at',
    header: 'Kontrole Gönderen',
    render: (row) => byAt(row.submitted_by_name, row.submitted_at),
  },
  {
    key: 'posted_at',
    header: 'İşleyen',
    render: (row) => byAt(row.posted_by_name, row.posted_at),
  },
];

const EMPTY: StockCount[] = [];

/**
 * The shelves a warehouse's stock sits on: Hammadde holds cards and lots,
 * İş Emri only lots carry a location (its card balances have none).
 */
function locationsFor(all: StockLocation[], warehouse: WarehouseCode | null): StockLocation[] {
  const inventories: LocationInventory[] | null = warehouse === 'IS_EMRI' ? ['plate', 'boy'] : null;
  return all.filter(
    (l) => l.is_active && (!inventories || l.inventories.some((i) => inventories.includes(i))),
  );
}

function NewCountModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (count: StockCount) => void;
}) {
  const [warehouse, setWarehouse] = useState<WarehouseCode | null>('HAMMADDE');
  const [countedOn, setCountedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [locationIds, setLocationIds] = useState<string[]>([]);
  const locations = useQuery(locationOptionsQueryOptions('all'));
  const locationOptions = useMemo(
    () =>
      locationsFor(locations.data ?? [], warehouse).map((l) => ({
        value: String(l.id),
        label: l.name ? `${l.code} · ${l.name}` : l.code,
      })),
    [locations.data, warehouse],
  );
  const create = useCountMutation(createStockCount);

  const save = async () => {
    if (!warehouse) return;
    try {
      const count = await create.mutateAsync({
        warehouse_code: warehouse,
        counted_on: countedOn,
        note,
        location_ids: locationIds.map(Number),
      });
      notify.success(`${count.number} oluşturuldu`);
      onCreated(count);
    } catch (error) {
      notify.error(countErrorMessage(error, 'Sayım oluşturulamadı'));
    }
  };

  return (
    <FormModal
      opened
      onClose={onClose}
      title="Yeni Sayım"
      icon="fas fa-clipboard-check"
      submitLabel="Oluştur"
      submitting={create.isPending}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Stack gap="sm">
        <Select
          label="Depo"
          withAsterisk
          allowDeselect={false}
          data={WAREHOUSE_OPTIONS}
          value={warehouse}
          onChange={(value) => {
            setWarehouse(value as WarehouseCode | null);
            // A shelf of the other warehouse's inventories does not carry over.
            const next = new Set(
              locationsFor(locations.data ?? [], value as WarehouseCode | null).map((l) =>
                String(l.id),
              ),
            );
            setLocationIds((ids) => ids.filter((id) => next.has(id)));
          }}
          description="İş Emri sayımında her satır kendi iş numarasıyla sayılır"
        />
        <MultiSelect
          label="Konumlar"
          placeholder={locationIds.length ? undefined : 'Boş: tüm depo'}
          searchable
          clearable
          data={locationOptions}
          value={locationIds}
          onChange={setLocationIds}
          description="Sayılacak raflar; Bakiyelerden Doldur bu konumlardaki stoğu getirir"
        />
        <TextInput
          type="date"
          label="Sayım Tarihi"
          value={countedOn}
          onChange={(e) => setCountedOn(e.currentTarget.value)}
        />
        <Textarea label="Not" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
      </Stack>
    </FormModal>
  );
}

/** Sayım: the stock counts, and one count's lines when one is opened (?sayim=). */
export function StockCountsPage() {
  const { values, apply } = useUrlFilters(URL_DEFAULTS);
  const page = Math.max(1, Number.parseInt(values.page, 10) || 1);
  const pageSize = Math.max(1, Number.parseInt(values.page_size, 10) || PAGE_SIZE);
  const [creating, setCreating] = useState(false);
  const list = useQuery({
    ...stockCountsQueryOptions({
      page,
      page_size: pageSize,
      ...(values.status ? { status: values.status } : {}),
      ...(values.warehouse__code ? { warehouse__code: values.warehouse__code } : {}),
    }),
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    if (list.isError) notify.error(countErrorMessage(list.error, 'Sayımlar yüklenemedi'));
  }, [list.isError, list.error]);

  const openId = Number.parseInt(values.sayim, 10);
  if (openId > 0) {
    return <StockCountDetail key={openId} countId={openId} />;
  }

  return (
    <>
      <PageHeader
        title="Sayım"
        subtitle="Kartlar ve sac / boy lotları kör sayılır, onaylanınca farklar stoğa düzeltme olarak yansır"
        icon="clipboard-check"
        backTo="/warehouse"
        actions={
          canWriteCounts() ? (
            <Button leftSection={<FaIcon icon="fas fa-plus" />} onClick={() => setCreating(true)}>
              Yeni Sayım
            </Button>
          ) : undefined
        }
      />
      <DataTable
        columnsKey="stock-counts"
        title="Sayımlar"
        icon="fas fa-clipboard-check"
        filters={
          <FilterBar
            inline
            filters={filterConfig}
            values={{ status: values.status, warehouse__code: values.warehouse__code }}
            onApply={(next) => apply({ ...next, page: '1' })}
            onClear={() => apply({ status: '', warehouse__code: '', page: '1' })}
          />
        }
        data={list.data?.results ?? EMPTY}
        columns={columns}
        getRowId={(row) => String(row.id)}
        loading={list.isFetching}
        onRowClick={(row) => apply({ sayim: String(row.id) })}
        pagination={{
          page,
          pageSize,
          total: list.data?.count ?? 0,
          onPageChange: (next) => apply({ page: String(next) }),
          onPageSizeChange: (size) => apply({ page_size: String(size), page: '1' }),
        }}
        emptyMessage="Henüz sayım yok"
      />
      {creating ? (
        <NewCountModal
          onClose={() => setCreating(false)}
          onCreated={(count) => {
            setCreating(false);
            apply({ sayim: String(count.id) });
          }}
        />
      ) : null}
    </>
  );
}
