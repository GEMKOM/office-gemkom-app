import {
  Alert,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useMemo, useState, type ReactNode } from 'react';
import {
  cancelGoodsLoad,
  editFinishedGood,
  fetchAllFinishedGoods,
  finishedGoodsKeys,
  finishedGoodsQueryOptions,
  goodsLoadsQueryOptions,
  shipFinishedGoods,
  unshipFinishedGoods,
  type FinishedGood,
  type FinishedGoodsParams,
  type GoodsLoad,
  type GoodsTotals,
} from '@/api/warehouse/finishedGoods';
import { formatDate, formatDateTime, formatNumber } from '@/lib/format';
import {
  confirm,
  DataTable,
  errorMessage,
  FaIcon,
  FilterBar,
  FormModal,
  fromOrdering,
  notify,
  PageHeader,
  StatusBadge,
  toOrdering,
  useUrlFilters,
  type DataTableColumn,
  type FilterConfig,
} from '@/ui';
import { ListUploadModal } from './ListUploadModal';

const URL_DEFAULTS = {
  tab: 'goods',
  search: '',
  customer: '',
  job_known: '',
  state: '',
  load: '',
  ordering: 'id',
  page: '1',
  page_size: '50',
};
const FILTER_KEYS = ['search', 'customer', 'job_known', 'state'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

const count = (value: number) => formatNumber(value, 0);
const amount = (value: string | null) =>
  value === null ? '–' : formatNumber(value, { maximumFractionDigits: 3 });
/** For the Excel file: a number, or an empty cell where nothing was written. */
const cell = (value: string | null) => (value === null ? '' : Number(value));

const COLUMNS: DataTableColumn<FinishedGood>[] = [
  {
    key: 'customer',
    header: 'Müşteri',
    maxWidth: 220,
    exportValue: (row) => row.customer,
    render: (row) =>
      row.customer || row.section ? (
        <Stack gap={0}>
          <Text size="sm">{row.customer}</Text>
          <Text size="xs" c="dimmed">
            {row.section}
          </Text>
        </Stack>
      ) : (
        '–'
      ),
  },
  { key: 'section', header: 'Ekipman / bölüm', exportOnly: true },
  {
    key: 'job_no',
    header: 'İş no',
    exportValue: (row) => row.job_no,
    render: (row) =>
      row.job_no ? (
        <Stack gap={2} align="flex-start">
          <Text size="sm" fw={600}>
            {row.job_no}
          </Text>
          {row.job_known ? (
            <Text size="xs" c="dimmed">
              {row.job_title}
            </Text>
          ) : (
            <StatusBadge color="grey">Uygulamada yok</StatusBadge>
          )}
        </Stack>
      ) : (
        '–'
      ),
  },
  {
    key: 'job_known',
    header: 'İş uygulamada',
    exportOnly: true,
    exportValue: (row) => (row.job_no ? (row.job_known ? 'Var' : 'Yok') : ''),
  },
  { key: 'description', header: 'Açıklama', maxWidth: 360 },
  {
    key: 'packages',
    header: 'Paket',
    align: 'right',
    sortable: false,
    exportValue: (row) => cell(row.packages),
    render: (row) => amount(row.packages),
  },
  {
    key: 'quantity',
    header: 'Adet',
    align: 'right',
    exportValue: (row) => cell(row.quantity),
    render: (row) => (
      <Text size="sm" fw={600}>
        {amount(row.quantity)}
      </Text>
    ),
  },
  {
    key: 'unit_weight_kg',
    header: 'Birim kg',
    align: 'right',
    sortable: false,
    exportValue: (row) => cell(row.unit_weight_kg),
    render: (row) => amount(row.unit_weight_kg),
  },
  {
    key: 'total_weight_kg',
    header: 'Toplam kg',
    align: 'right',
    exportValue: (row) => cell(row.total_weight_kg),
    render: (row) => amount(row.total_weight_kg),
  },
  {
    key: 'place',
    header: 'Yer',
    maxWidth: 200,
    exportValue: (row) => row.place,
    render: (row) => row.place || '–',
  },
  { key: 'note', header: 'Not', sortable: false, maxWidth: 280 },
  { key: 'source', header: 'Kaynak', sortable: false, maxWidth: 180 },
  {
    key: 'counted_on',
    header: 'Sayım',
    sortable: false,
    exportValue: (row) => formatDate(row.counted_on),
    render: (row) => formatDate(row.counted_on),
  },
  {
    key: 'shipped_on',
    header: 'Durum',
    exportValue: (row) => (row.shipped_on ? `Sevk edildi ${formatDate(row.shipped_on)}` : 'Sahada'),
    render: (row) =>
      row.shipped_on ? (
        <Stack gap={2} align="flex-start">
          <StatusBadge color="blue">{`Sevk edildi · ${formatDate(row.shipped_on)}`}</StatusBadge>
          {row.shipped_note ? (
            <Text size="xs" c="dimmed">
              {row.shipped_note}
            </Text>
          ) : null}
        </Stack>
      ) : (
        <StatusBadge color="green">Sahada</StatusBadge>
      ),
  },
  { key: 'shipped_note', header: 'Sevk notu', exportOnly: true },
];

const LOAD_COLUMNS: DataTableColumn<GoodsLoad>[] = [
  { key: 'id', header: 'No', width: 70, render: (row) => `#${row.id}` },
  { key: 'created_at', header: 'Yüklendi', render: (row) => formatDateTime(row.created_at) },
  { key: 'created_by_name', header: 'Yükleyen' },
  { key: 'counted_on', header: 'Sayım tarihi', render: (row) => formatDate(row.counted_on) },
  { key: 'file_name', header: 'Dosya', maxWidth: 320 },
  { key: 'row_count', header: 'Satır', align: 'right' },
  { key: 'shipped_count', header: 'Sevk edilen', align: 'right' },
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

function totalsText(totals: GoodsTotals) {
  return (
    `${count(totals.rows)} satır · ${amount(totals.pieces)} adet · ${amount(totals.total_weight_kg)} kg` +
    (totals.without_weight ? ` (${count(totals.without_weight)} satırın kg'si boş)` : '')
  );
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: finishedGoodsKeys.all });
    void queryClient.invalidateQueries({ queryKey: finishedGoodsKeys.loads });
  };
}

function Loads({
  onShowRows,
  toolbar,
}: {
  onShowRows: (load: GoodsLoad) => void;
  toolbar: ReactNode;
}) {
  const refresh = useRefresh();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const query = useQuery(goodsLoadsQueryOptions(page, pageSize));
  const canManage = query.data?.can_manage ?? false;

  const undo = async (load: GoodsLoad) => {
    const ok = await confirm({
      title: 'Yüklemeyi Geri Al',
      message: `${count(load.row_count)} satırlık yükleme geri alınsın mı?`,
      description:
        'Bu yüklemenin bütün satırları Mamul listesinden çıkar. Satırlara sonradan yazılan yer ve notlar da listeyle birlikte çıkar.',
      confirmLabel: 'Geri Al',
      danger: true,
    });
    if (!ok) return;
    try {
      await cancelGoodsLoad(load.id);
      notify.success('Yükleme geri alındı');
      refresh();
    } catch (error) {
      notify.error(errorMessage(error));
    }
  };

  return (
    <DataTable
      title="Yüklenen listeler"
      icon="fas fa-history"
      toolbar={toolbar}
      data={query.data?.results ?? []}
      columns={LOAD_COLUMNS}
      getRowId={(row) => String(row.id)}
      loading={query.isFetching}
      sortable={false}
      emptyMessage={query.error ? errorMessage(query.error) : 'Henüz liste yüklenmedi'}
      pagination={{
        page,
        pageSize,
        total: query.data?.count ?? 0,
        onPageChange: setPage,
        onPageSizeChange: setPageSize,
      }}
      rowActions={(row) => [
        {
          key: 'rows',
          label: 'Satırları Gör',
          icon: 'fas fa-eye',
          hidden: row.cancelled_at !== null,
          onClick: () => onShowRows(row),
        },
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

/** Yer, not and iş no of one row. Amounts and the description stay as counted. */
function EditModal({ good, onClose }: { good: FinishedGood; onClose: () => void }) {
  const refresh = useRefresh();
  const [place, setPlace] = useState(good.place);
  const [note, setNote] = useState(good.note);
  const [jobNo, setJobNo] = useState(good.job_no);
  const changes = {
    ...(place.trim() !== good.place ? { place: place.trim() } : {}),
    ...(note.trim() !== good.note ? { note: note.trim() } : {}),
    ...(jobNo.trim() !== good.job_no ? { job_no: jobNo.trim() } : {}),
  };
  const save = useMutation({
    mutationFn: () => editFinishedGood(good.id, changes),
    onSuccess: () => {
      notify.success('Satır güncellendi');
      refresh();
      onClose();
    },
  });
  return (
    <FormModal
      opened
      onClose={onClose}
      title="Satırı Düzenle"
      subtitle={good.description}
      icon="fas fa-pen"
      size="md"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
      submitting={save.isPending}
      submitDisabled={Object.keys(changes).length === 0}
      error={save.error}
    >
      <Stack gap="sm">
        <TextInput
          label="Yer"
          maxLength={100}
          value={place}
          onChange={(event) => setPlace(event.currentTarget.value)}
        />
        <TextInput
          label="Not"
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.currentTarget.value)}
        />
        <TextInput
          label="İş no"
          description="Uygulamada olmayan eski bir iş no da yazılabilir. Büyük harfle ve nokta yerine tireyle saklanır."
          maxLength={50}
          value={jobNo}
          onChange={(event) => setJobNo(event.currentTarget.value)}
        />
      </Stack>
    </FormModal>
  );
}

/** Sevk Edildi: the chosen rows left the yard on a day. */
function ShipModal({
  goods,
  onClose,
  onDone,
}: {
  goods: FinishedGood[];
  onClose: () => void;
  onDone: () => void;
}) {
  const refresh = useRefresh();
  const today = dayjs().format('YYYY-MM-DD');
  // A row cannot have left before the day it was counted in the yard.
  const earliest = goods.reduce((max, good) => (good.counted_on > max ? good.counted_on : max), '');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const totals = useMemo(
    () => ({
      pieces: goods.reduce((sum, good) => sum + Number(good.quantity), 0),
      kg: goods.reduce((sum, good) => sum + Number(good.total_weight_kg ?? 0), 0),
      unweighed: goods.filter((good) => good.total_weight_kg === null).length,
    }),
    [goods],
  );
  const save = useMutation({
    mutationFn: () =>
      shipFinishedGoods({ ids: goods.map((good) => good.id), shipped_on: date, note: note.trim() }),
    onSuccess: (done) => {
      notify.success(`${count(done.changed)} satır "Sevk edildi" işaretlendi`);
      refresh();
      onDone();
    },
  });
  return (
    <FormModal
      opened
      onClose={onClose}
      title="Sevk Edildi"
      subtitle={`${count(goods.length)} satır · ${formatNumber(totals.pieces, { maximumFractionDigits: 3 })} adet · ${formatNumber(totals.kg, { maximumFractionDigits: 3 })} kg${totals.unweighed ? ` (${count(totals.unweighed)} satırın kg'si boş)` : ''}`}
      icon="fas fa-truck"
      size="md"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
      submitting={save.isPending}
      submitLabel="Sevk Edildi İşaretle"
      submitIcon="fas fa-truck"
      error={save.error}
    >
      <Stack gap="sm">
        <Text size="sm">
          Seçilen satırlar bütün olarak sahadan çıkmış sayılır ve Sahada listesinden düşer. Bu
          yalnızca bir işarettir: sevk belgesi oluşmaz, stok ya da iş emri değişmez. İşaret sonradan
          kaldırılabilir.
        </Text>
        {totals.unweighed ? (
          <Text size="sm" c="orange.8">
            {`${count(totals.unweighed)} satırın kg'si boş. Birlikte tartılan satırlarda ağırlık grubun ilk satırındadır (Not sütununa bakın); grubu bütün olarak seçin.`}
          </Text>
        ) : null}
        <DateInput
          label="Sevk tarihi"
          valueFormat="DD.MM.YYYY"
          value={date}
          minDate={earliest || undefined}
          maxDate={today}
          onChange={(next) => next && setDate(next)}
        />
        <TextInput
          label="Not (isteğe bağlı)"
          placeholder="İrsaliye no, araç, alıcı"
          maxLength={255}
          value={note}
          onChange={(event) => setNote(event.currentTarget.value)}
        />
      </Stack>
    </FormModal>
  );
}

/**
 * Mamul: the finished goods standing in the yard, as loaded from the count
 * list. A list people can search, total and mark as shipped; it is not stock
 * and holds no value.
 */
export function FinishedGoodsPage() {
  const { values, apply } = useUrlFilters(URL_DEFAULTS);
  const refresh = useRefresh();
  const page = Math.max(1, Number(values.page) || 1);
  const pageSize = Number(values.page_size) || 50;
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState<FinishedGood | null>(null);
  const [shipping, setShipping] = useState<FinishedGood[] | null>(null);
  // Ticked rows by id: a tick survives a change of page.
  const [selected, setSelected] = useState<ReadonlyMap<string, FinishedGood>>(new Map());

  const filters: FinishedGoodsParams = {
    search: values.search,
    customer: values.customer,
    job_known: values.job_known,
    state: values.state,
    load: values.load,
    ordering: values.ordering,
  };
  const query = useQuery(finishedGoodsQueryOptions({ ...filters, page, page_size: pageSize }));
  const data = query.data;
  const yard = data?.yard;
  const canManage = data?.can_manage ?? false;
  const sort = fromOrdering(values.ordering);
  const view = values.tab === 'loads' ? 'loads' : 'goods';
  const filtered = FILTER_KEYS.some((key) => values[key] !== '') || values.load !== '';

  const filterConfig = useMemo<FilterConfig<FilterKey>[]>(
    () => [
      {
        type: 'text',
        key: 'search',
        label: 'Arama',
        placeholder: 'Müşteri, ekipman, iş no, açıklama, yer, not',
      },
      {
        type: 'select',
        key: 'customer',
        label: 'Müşteri',
        placeholder: 'Tümü',
        options: (data?.customers ?? []).map((name) => ({ value: name, label: name })),
      },
      {
        type: 'select',
        key: 'job_known',
        label: 'İş no',
        placeholder: 'Tümü',
        searchable: false,
        options: [
          { value: '1', label: 'Uygulamada var' },
          { value: '0', label: 'Uygulamada yok ya da yazılmamış' },
        ],
      },
      {
        type: 'select',
        key: 'state',
        label: 'Durum',
        placeholder: 'Sahada',
        searchable: false,
        options: [
          { value: 'shipped', label: 'Sevk edildi' },
          { value: 'all', label: 'Hepsi (sevk edilenlerle)' },
        ],
      },
    ],
    [data?.customers],
  );

  // A new set of rows: ticks on rows no longer listed would act unseen.
  const show = (next: Partial<typeof URL_DEFAULTS>) => {
    setSelected(new Map());
    apply({ ...next, page: '1' });
  };
  const changeSelection = (ids: string[]) => {
    const onPage = new Map((data?.results ?? []).map((row) => [String(row.id), row]));
    const next = new Map<string, FinishedGood>();
    for (const id of ids) {
      const row = onPage.get(id) ?? selected.get(id);
      if (row) next.set(id, row);
    }
    setSelected(next);
  };
  const chosen = [...selected.values()];
  const inYard = chosen.filter((good) => good.shipped_on === null);
  const gone = chosen.filter((good) => good.shipped_on !== null);

  const unship = async (goods: FinishedGood[]) => {
    const ok = await confirm({
      title: 'İşareti Kaldır',
      message: `${count(goods.length)} satırın "Sevk edildi" işareti kaldırılsın mı?`,
      description: 'Satırlar yeniden Sahada listesine girer.',
      confirmLabel: 'İşareti Kaldır',
    });
    if (!ok) return;
    try {
      const done = await unshipFinishedGoods(goods.map((good) => good.id));
      notify.success(`${count(done.changed)} satır yeniden sahada`);
      setSelected(new Map());
      refresh();
    } catch (error) {
      notify.error(errorMessage(error));
    }
  };

  // In each table's header: under the page band a row of tabs would be covered.
  const views = (
    <SegmentedControl
      size="xs"
      aria-label="Görünüm"
      value={view}
      onChange={(next) => show({ tab: next })}
      data={[
        { value: 'goods', label: 'Mamuller' },
        { value: 'loads', label: 'Yüklemeler' },
      ]}
    />
  );
  const figure = (value: string | undefined) => (value === undefined ? '–' : value);

  return (
    <>
      <PageHeader
        title="Mamul"
        subtitle="Sahada duran bitmiş ürünler: müşteri, iş no, adet, ağırlık, yer. Liste sayımdan yüklenir; stok ve değer tutmaz."
        icon="dolly-flatbed"
        stats={[
          { id: 'rows', label: 'Sahada Satır', value: figure(yard && count(yard.rows)) },
          { id: 'pieces', label: 'Adet', value: figure(yard && amount(yard.pieces)) },
          {
            id: 'weight',
            label: 'Toplam kg',
            value: figure(yard && amount(yard.total_weight_kg)),
          },
          {
            id: 'without_weight',
            label: 'Kg Boş Satır',
            value: figure(yard && count(yard.without_weight)),
          },
        ]}
        actions={
          canManage ? (
            <Button
              leftSection={<FaIcon icon="fas fa-file-upload" />}
              onClick={() => setUploading(true)}
            >
              Liste Yükle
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
        <Loads
          toolbar={views}
          onShowRows={(load) =>
            show({
              tab: 'goods',
              load: String(load.id),
              state: 'all',
              search: '',
              customer: '',
              job_known: '',
            })
          }
        />
      ) : (
        <Stack gap="xs">
          {values.load ? (
            <Paper withBorder radius="md" px="md" py="xs">
              <Group justify="space-between" gap="sm">
                <Text size="sm">Yalnızca #{values.load} numaralı yüklemenin satırları.</Text>
                <Button size="xs" variant="default" onClick={() => show({ load: '', state: '' })}>
                  Bütün listeyi göster
                </Button>
              </Group>
            </Paper>
          ) : null}
          <DataTable
            columnsKey="finished-goods"
            filters={
              <FilterBar
                inline
                filters={filterConfig}
                values={{
                  search: values.search,
                  customer: values.customer,
                  job_known: values.job_known,
                  state: values.state,
                }}
                onApply={(next) => show(next)}
                onClear={() => show({ search: '', customer: '', job_known: '', state: '' })}
              />
            }
            toolbar={
              <Group gap="xs" wrap="nowrap">
                {canManage && chosen.length ? (
                  <>
                    <Button
                      size="xs"
                      leftSection={<FaIcon icon="fas fa-truck" />}
                      disabled={inYard.length === 0 || gone.length > 0}
                      onClick={() => setShipping(inYard)}
                    >
                      {`Sevk Edildi (${count(chosen.length)})`}
                    </Button>
                    <Button
                      size="xs"
                      variant="default"
                      leftSection={<FaIcon icon="fas fa-undo" />}
                      disabled={gone.length === 0 || inYard.length > 0}
                      onClick={() => void unship(gone)}
                    >
                      {`İşareti Kaldır (${count(chosen.length)})`}
                    </Button>
                  </>
                ) : null}
                {views}
              </Group>
            }
            data={data?.results ?? []}
            columns={COLUMNS}
            getRowId={(row) => String(row.id)}
            loading={query.isFetching}
            sortable
            sort={{
              ...sort,
              onSortChange: (sortBy, sortDir) =>
                apply({ ordering: toOrdering(sortBy, sortDir), page: '1' }),
            }}
            selection={
              canManage
                ? { selectedIds: [...selected.keys()], onChange: changeSelection }
                : undefined
            }
            rowActions={
              canManage
                ? (row) => [
                    {
                      key: 'edit',
                      label: 'Yer / Not / İş no',
                      icon: 'fas fa-pen',
                      onClick: () => setEditing(row),
                    },
                    {
                      key: 'ship',
                      label: 'Sevk Edildi',
                      icon: 'fas fa-truck',
                      hidden: row.shipped_on !== null,
                      onClick: () => setShipping([row]),
                    },
                    {
                      key: 'unship',
                      label: 'İşareti Kaldır',
                      icon: 'fas fa-undo',
                      hidden: row.shipped_on === null,
                      onClick: () => void unship([row]),
                    },
                  ]
                : undefined
            }
            pagination={{
              page,
              pageSize,
              total: data?.count ?? 0,
              onPageChange: (next) => apply({ page: String(next) }),
              onPageSizeChange: (next) => apply({ page_size: String(next), page: '1' }),
            }}
            exportable={{
              fileName: 'mamul-listesi',
              sheetName: 'Mamul',
              rows: () => fetchAllFinishedGoods(filters),
            }}
            emptyMessage={
              filtered
                ? 'Bu filtrelerle satır yok'
                : 'Sahada kayıtlı mamul yok. Liste yüklenince satırlar burada görünür.'
            }
          />
          {/* Under the table: above it, the line would sit on the page band. */}
          {data?.summary && filtered ? (
            <Text size="sm" fw={600}>
              Bu filtreyle: {totalsText(data.summary)}
            </Text>
          ) : null}
        </Stack>
      )}
      {uploading ? <ListUploadModal onClose={() => setUploading(false)} /> : null}
      {editing ? <EditModal good={editing} onClose={() => setEditing(null)} /> : null}
      {shipping ? (
        <ShipModal
          goods={shipping}
          onClose={() => setShipping(null)}
          onDone={() => {
            setShipping(null);
            setSelected(new Map());
          }}
        />
      ) : null}
    </>
  );
}
