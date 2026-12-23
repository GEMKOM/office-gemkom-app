import { Button, Checkbox, Select, Stack, Text, TextInput, Textarea } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { WAREHOUSE_LABELS, type WarehouseCode } from '@/api/procurement/stock';
import {
  countErrorMessage,
  createStockCount,
  stockCountsQueryOptions,
  useCountMutation,
  type StockCount,
} from '@/api/warehouse/counts';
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
import {
  canWriteCounts,
  PARTIAL_TEXT,
  scopeText,
  STATUS_COLOR,
  STATUS_OPTIONS,
  TRIAL_TEXT,
  ZERO_UNCOUNTED_TEXT,
} from './countShared';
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
  { key: 'zero_uncounted', header: 'Kapsam', render: (row) => scopeText(row) },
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
  const [zeroUncounted, setZeroUncounted] = useState(true);
  const [trial, setTrial] = useState(false);
  const create = useCountMutation(createStockCount);

  const save = async () => {
    if (!warehouse) return;
    try {
      const count = await create.mutateAsync({
        warehouse_code: warehouse,
        counted_on: countedOn,
        note,
        zero_uncounted: zeroUncounted,
        trial,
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
          onChange={(value) => setWarehouse(value as WarehouseCode | null)}
          description={
            warehouse === 'IS_EMRI'
              ? 'İş Emri sayımında her satır kendi iş numarasıyla sayılır'
              : 'Kartlar raf raf, saclar Sac föyüyle, boylar Boy föyüyle sayılır'
          }
        />
        <Checkbox
          label="Tam sayım"
          description={zeroUncounted ? ZERO_UNCOUNTED_TEXT : PARTIAL_TEXT}
          checked={zeroUncounted}
          onChange={(e) => setZeroUncounted(e.currentTarget.checked)}
        />
        <Checkbox
          label="Deneme sayımı"
          description={
            trial
              ? `${TRIAL_TEXT} Sonradan gerçek sayıma çevrilemez.`
              : 'Yalnız denemek için işaretleyin; gerçek sayımda boş bırakın'
          }
          checked={trial}
          onChange={(e) => setTrial(e.currentTarget.checked)}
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
        subtitle="Kartlar raf raf, saclar ve boylar föyle kör sayılır; onaylanınca farklar stoğa düzeltme olarak yansır"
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
