import { Alert, Button, Modal, SegmentedControl, Stack, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  cancelCountLoad,
  countLoadQueryOptions,
  countLoadsQueryOptions,
  jobPartsKeys,
  jobPartsQueryOptions,
  STATE_COLORS,
  STATE_LABELS,
  type CountLoad,
  type CountLoadLine,
  type JobPart,
} from '@/api/warehouse/jobParts';
import { formatDate, formatDateTime, formatNumber } from '@/lib/format';
import {
  confirm,
  DataTable,
  errorMessage,
  FaIcon,
  FilterBar,
  fromOrdering,
  ModalBody,
  ModalHeader,
  modalClassNames,
  notify,
  PageHeader,
  StatusBadge,
  toOrdering,
  useUrlFilters,
  type DataTableColumn,
  type FilterConfig,
} from '@/ui';
import { CountUploadModal } from './CountUploadModal';

const URL_DEFAULTS = {
  tab: 'parts',
  search: '',
  state: '',
  unlinked: '',
  ordering: 'job_no',
  page: '1',
  page_size: '50',
};
const FILTER_KEYS = ['search', 'state', 'unlinked'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

const FILTERS: FilterConfig<FilterKey>[] = [
  {
    type: 'text',
    key: 'search',
    label: 'Arama',
    placeholder: 'İş no, parça / resim no, yer, tedarikçi',
  },
  {
    type: 'select',
    key: 'state',
    label: 'Durum',
    placeholder: 'Tümü',
    searchable: false,
    options: Object.entries(STATE_LABELS).map(([value, label]) => ({ value, label })),
  },
  {
    type: 'select',
    key: 'unlinked',
    label: 'Sipariş',
    placeholder: 'Tümü',
    searchable: false,
    options: [{ value: '1', label: 'Siparişiyle eşleşmemiş' }],
  },
];

const count = (value: number) => formatNumber(value, 0);
const amount = (value: string | null) =>
  value === null ? '–' : formatNumber(value, { maximumFractionDigits: 3 });

const COLUMNS: DataTableColumn<JobPart>[] = [
  {
    key: 'job_no',
    header: 'İş',
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm" fw={600}>
          {row.job_no}
        </Text>
        <Text size="xs" c="dimmed">
          {row.job_title}
        </Text>
      </Stack>
    ),
  },
  { key: 'kind', header: 'Tür', sortable: false, accessor: (row) => row.kind || '–' },
  {
    key: 'description',
    header: 'Parça / resim no',
    maxWidth: 360,
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm">{row.description || '–'}</Text>
        {row.specifications ? (
          <Text size="xs" c="dimmed">
            {row.specifications}
          </Text>
        ) : null}
      </Stack>
    ),
  },
  {
    key: 'suppliers',
    header: 'Tedarikçi',
    sortable: false,
    maxWidth: 220,
    render: (row) =>
      row.ref === null ? (
        <StatusBadge color="orange">Siparişiyle eşleşmemiş</StatusBadge>
      ) : (
        row.suppliers.join(', ') || '–'
      ),
  },
  {
    key: 'received_quantity',
    header: 'Teslim alınan',
    align: 'right',
    sortable: false,
    render: (row) => amount(row.received_quantity),
  },
  {
    key: 'quantity',
    header: 'Eldeki adet',
    align: 'right',
    render: (row) => (
      <Text size="sm" fw={600}>
        {amount(row.quantity)}
      </Text>
    ),
  },
  {
    key: 'state',
    header: 'Durum',
    sortable: false,
    render: (row) => (
      <StatusBadge color={STATE_COLORS[row.state]}>{STATE_LABELS[row.state]}</StatusBadge>
    ),
  },
  { key: 'place', header: 'Yer', maxWidth: 200, accessor: (row) => row.place || '–' },
  { key: 'note', header: 'Not', sortable: false, maxWidth: 240 },
  {
    key: 'counted_on',
    header: 'Sayım',
    sortable: false,
    render: (row) => (row.counted_on ? formatDate(row.counted_on) : '–'),
  },
];

const LOAD_COLUMNS: DataTableColumn<CountLoad>[] = [
  { key: 'created_at', header: 'Yüklendi', render: (row) => formatDateTime(row.created_at) },
  { key: 'created_by_name', header: 'Yükleyen' },
  { key: 'counted_on', header: 'Sayım tarihi', render: (row) => formatDate(row.counted_on) },
  { key: 'file_name', header: 'Dosya', maxWidth: 320 },
  { key: 'line_count', header: 'Satır', align: 'right' },
  { key: 'note', header: 'Not', maxWidth: 320 },
  {
    key: 'state',
    header: 'Durum',
    render: (row) =>
      row.cancelled_at ? (
        <StatusBadge color="grey">
          {`Geri alındı · ${row.cancelled_by_name ?? ''} ${formatDate(row.cancelled_at)}`}
        </StatusBadge>
      ) : (
        <StatusBadge color="green">Kullanımda</StatusBadge>
      ),
  },
];

const before = (line: CountLoadLine) =>
  line.created_part
    ? 'Kayıt yoktu'
    : line.quantity_before === null
      ? STATE_LABELS.not_counted
      : amount(line.quantity_before);

const LINE_COLUMNS: DataTableColumn<CountLoadLine>[] = [
  { key: 'job_no', header: 'İş' },
  { key: 'description', header: 'Parça / resim no', maxWidth: 360 },
  {
    key: 'expected',
    header: 'Beklenen',
    align: 'right',
    accessor: (row) => (row.expected === null ? '' : Number(row.expected)),
    render: (row) => amount(row.expected),
  },
  { key: 'before', header: 'Önceki kayıt', accessor: before },
  {
    key: 'quantity',
    header: 'Sayılan',
    align: 'right',
    accessor: (row) => (row.quantity === null ? '' : Number(row.quantity)),
    render: (row) => amount(row.quantity),
  },
  {
    key: 'state',
    header: 'Durum',
    accessor: (row) => STATE_LABELS[row.state],
    render: (row) => (
      <StatusBadge color={STATE_COLORS[row.state]}>{STATE_LABELS[row.state]}</StatusBadge>
    ),
  },
  { key: 'place', header: 'Yer' },
  { key: 'note', header: 'Not', maxWidth: 240 },
  { key: 'sheet', header: 'Sayfa', exportOnly: true },
  { key: 'row', header: 'Satır', exportOnly: true },
];

function LoadModal({ load, onClose }: { load: CountLoad; onClose: () => void }) {
  const { data, isPending, error } = useQuery(countLoadQueryOptions(load.id));
  return (
    <Modal
      opened
      onClose={onClose}
      size="min(1100px, 95vw)"
      withCloseButton={false}
      classNames={modalClassNames}
    >
      <ModalHeader
        title={load.file_name || 'Sayım yüklemesi'}
        subtitle={`${formatDateTime(load.created_at)} · ${load.created_by_name ?? ''}`}
        icon="fas fa-clipboard-list"
      />
      <ModalBody>
        <DataTable
          data={data?.lines ?? []}
          columns={LINE_COLUMNS}
          getRowId={(row) => String(row.id)}
          loading={isPending}
          sortable
          emptyMessage={error ? errorMessage(error) : 'Satır yok'}
          pagination={{ pageSize: 50 }}
          exportable={{ fileName: `parca-sayimi-${load.id}`, sheetName: 'Sayım' }}
        />
      </ModalBody>
    </Modal>
  );
}

function Loads({ onOpen, toolbar }: { onOpen: (load: CountLoad) => void; toolbar: ReactNode }) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const query = useQuery(countLoadsQueryOptions(page, pageSize));
  const canManage = query.data?.can_manage ?? false;

  const undo = async (load: CountLoad) => {
    const ok = await confirm({
      title: 'Yüklemeyi Geri Al',
      message: `${formatNumber(load.line_count ?? 0, 0)} satırlık yükleme geri alınsın mı?`,
      description:
        'Bu yüklemenin her parçası yüklemeden önceki kaydına döner; yüklemeyle açılan parçalar listeden çıkar.',
      confirmLabel: 'Geri Al',
      danger: true,
    });
    if (!ok) return;
    try {
      await cancelCountLoad(load.id);
      notify.success('Yükleme geri alındı');
      void queryClient.invalidateQueries({ queryKey: jobPartsKeys.all });
      void queryClient.invalidateQueries({ queryKey: jobPartsKeys.loads });
    } catch (error) {
      notify.error(errorMessage(error));
    }
  };

  return (
    <DataTable
      title="Yüklenen sayım listeleri"
      icon="fas fa-history"
      toolbar={toolbar}
      data={query.data?.results ?? []}
      columns={LOAD_COLUMNS}
      getRowId={(row) => String(row.id)}
      loading={query.isFetching}
      sortable={false}
      emptyMessage={query.error ? errorMessage(query.error) : 'Henüz sayım listesi yüklenmedi'}
      onRowClick={onOpen}
      pagination={{
        page,
        pageSize,
        total: query.data?.count ?? 0,
        onPageChange: setPage,
        onPageSizeChange: setPageSize,
      }}
      rowActions={(row) => [
        { key: 'open', label: 'Satırları Gör', icon: 'fas fa-eye', onClick: () => onOpen(row) },
        {
          key: 'undo',
          label: 'Geri Al',
          icon: 'fas fa-undo',
          color: 'red',
          hidden: !canManage || row.cancelled_at !== null,
          onClick: () => void undo(row),
        },
      ]}
    />
  );
}

/**
 * İş Emri Parçaları: the made-to-order parts each job has on hand. The cards
 * these parts are ordered under (lazer kesim, malzemeli imalat …) hold no
 * stock, so the part is kept here, on its job and its request line.
 */
export function JobPartsPage() {
  const { values, apply } = useUrlFilters(URL_DEFAULTS);
  const page = Math.max(1, Number(values.page) || 1);
  const pageSize = Number(values.page_size) || 50;
  const [uploading, setUploading] = useState(false);
  const [open, setOpen] = useState<CountLoad | null>(null);
  const query = useQuery(
    jobPartsQueryOptions({
      search: values.search,
      state: values.state,
      unlinked: values.unlinked,
      ordering: values.ordering,
      page,
      page_size: pageSize,
    }),
  );
  const summary = query.data?.summary;
  const canManage = query.data?.can_manage ?? false;
  const sort = fromOrdering(values.ordering);
  const figure = (value: number | undefined) => (value === undefined ? '–' : count(value));
  const pick = (next: Partial<Record<FilterKey, string>>) =>
    apply({ search: '', state: '', unlinked: '', ...next, tab: 'parts', page: '1' });
  const view = values.tab === 'loads' ? 'loads' : 'parts';
  // In each table's header: under the page band a row of tabs would be covered.
  const views = (
    <SegmentedControl
      size="xs"
      aria-label="Görünüm"
      value={view}
      onChange={(next) => apply({ tab: next })}
      data={[
        { value: 'parts', label: 'Parçalar' },
        { value: 'loads', label: 'Yüklemeler' },
      ]}
    />
  );

  return (
    <>
      <PageHeader
        title="İş Emri Parçaları"
        subtitle="Lazer kesim, sac kesimi, malzemeli imalat ve döküm parçaları: hangi işte, kaç adet, nerede"
        icon="puzzle-piece"
        stats={[
          { id: 'on_hand', label: 'Eldeki Parça', value: figure(summary?.on_hand) },
          { id: 'jobs', label: 'İş Emri', value: figure(summary?.jobs) },
          { id: 'not_counted', label: 'Sayılmayan Parça', value: figure(summary?.not_counted) },
          { id: 'unlinked', label: 'Siparişiyle Eşleşmemiş', value: figure(summary?.unlinked) },
        ]}
        actions={
          canManage ? (
            <Button
              leftSection={<FaIcon icon="fas fa-file-upload" />}
              onClick={() => setUploading(true)}
            >
              Sayım Listesi Yükle
            </Button>
          ) : null
        }
      />
      {query.error ? (
        <Alert color="red" mb="md" icon={<FaIcon icon="fas fa-exclamation-circle" />}>
          {errorMessage(query.error)}
        </Alert>
      ) : null}
      {view === 'loads' ? (
        <Loads onOpen={setOpen} toolbar={views} />
      ) : (
        <DataTable
          columnsKey="job-parts"
          filters={
            <FilterBar
              inline
              filters={FILTERS}
              values={{ search: values.search, state: values.state, unlinked: values.unlinked }}
              onApply={(next) => apply({ ...next, page: '1' })}
              onClear={() => pick({})}
            />
          }
          toolbar={views}
          data={query.data?.results ?? []}
          columns={COLUMNS}
          getRowId={(row) => String(row.id)}
          loading={query.isFetching}
          sortable
          sort={{
            ...sort,
            onSortChange: (sortBy, sortDir) =>
              apply({ ordering: toOrdering(sortBy, sortDir), page: '1' }),
          }}
          pagination={{
            page,
            pageSize,
            total: query.data?.count ?? 0,
            onPageChange: (next) => apply({ page: String(next) }),
            onPageSizeChange: (next) => apply({ page_size: String(next), page: '1' }),
          }}
          emptyMessage={
            FILTER_KEYS.some((key) => values[key] !== '')
              ? 'Bu filtrelerle parça yok'
              : 'Henüz parça kaydı yok. Sayım listesi yüklenince parçalar burada görünür.'
          }
        />
      )}
      {uploading ? <CountUploadModal onClose={() => setUploading(false)} /> : null}
      {open ? <LoadModal load={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
