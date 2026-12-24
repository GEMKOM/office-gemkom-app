import {
  Alert,
  Anchor,
  Button,
  Group,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Tooltip,
} from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';
import {
  BASIS_HELP,
  BASIS_LABELS,
  fetchStockValue,
  KIND_LABELS,
  PLACE_LABELS,
  PROBLEM_LABELS,
  stockValueQueryOptions,
  unitLabel,
  type CostBasis,
  type StockValueReport,
  type StockValueRow,
} from '@/api/warehouse/stockValue';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import {
  DataTable,
  errorMessage,
  FaIcon,
  FilterBar,
  fromOrdering,
  notify,
  PageHeader,
  Panel,
  StatusBadge,
  toOrdering,
  useUrlFilters,
  type DataTableColumn,
  type FilterConfig,
} from '@/ui';
import { UnitCostText } from './UnitCostText';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const URL_DEFAULTS = {
  date: '',
  search: '',
  kind: '',
  place: '',
  basis: '',
  problem: '',
  ordering: '-value_try',
  page: '1',
  page_size: '50',
};
const FILTER_KEYS = ['search', 'kind', 'place', 'basis', 'problem'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

const FILTERS: FilterConfig<FilterKey>[] = [
  { type: 'text', key: 'search', label: 'Arama', placeholder: 'Stok kodu veya adı' },
  {
    type: 'select',
    key: 'kind',
    label: 'Tür',
    placeholder: 'Tümü',
    searchable: false,
    options: options(KIND_LABELS),
  },
  {
    type: 'select',
    key: 'place',
    label: 'Yer',
    placeholder: 'Tümü',
    searchable: false,
    options: options(PLACE_LABELS),
  },
  {
    type: 'select',
    key: 'basis',
    label: 'Maliyet kaynağı',
    placeholder: 'Tümü',
    searchable: false,
    options: options(BASIS_LABELS),
  },
  {
    type: 'select',
    key: 'problem',
    label: 'Kontrol',
    placeholder: 'Tümü',
    searchable: false,
    options: [
      { value: 'any', label: 'Kontrol gerekenlerin hepsi' },
      ...options(PROBLEM_LABELS),
      { value: 'doubtful', label: 'Fiyat şüpheli' },
    ],
  },
];

const tl = (value: string | null) => formatCurrency(value, 'TRY', 0);
const eur = (value: string | null) => formatCurrency(value, 'EUR', 0);
const count = (value: number) => formatNumber(value, 0);
const numberOrBlank = (value: string | null) => (value === null ? '' : Number(value));

const DOUBTFUL_HELP =
  'Kilo fiyatı imkânsız görünüyor: sipariş fiyatı büyük olasılıkla başka bir birim için girilmiş.';

const COLUMNS: DataTableColumn<StockValueRow>[] = [
  {
    key: 'code',
    header: 'Stok Kartı',
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm" fw={600} style={{ fontFamily: 'var(--gk-font-mono)' }}>
          {row.code}
        </Text>
        <Text size="xs" c="dimmed">
          {row.name}
        </Text>
      </Stack>
    ),
    exportHeader: 'Stok Kodu',
  },
  { key: 'name', header: 'Stok Adı', exportOnly: true },
  { key: 'kind', header: 'Tür', sortable: false, accessor: (row) => KIND_LABELS[row.kind] },
  {
    key: 'place',
    header: 'Yer',
    sortable: false,
    accessor: (row) => PLACE_LABELS[row.place] ?? row.place,
  },
  {
    key: 'quantity',
    header: 'Miktar',
    align: 'right',
    render: (row) => (
      <Stack gap={0} align="flex-end">
        <Text size="sm" style={{ whiteSpace: 'nowrap' }}>
          {formatNumber(row.quantity, { maximumFractionDigits: 3 })} {unitLabel(row.unit)}
        </Text>
        {row.pieces !== null ? (
          <Text size="xs" c="dimmed">
            {count(row.pieces)} adet
          </Text>
        ) : null}
      </Stack>
    ),
    exportValue: (row) => Number(row.quantity),
    exportFormat: '#,##0.###',
  },
  { key: 'unit', header: 'Birim', exportOnly: true, exportValue: (row) => unitLabel(row.unit) },
  { key: 'pieces', header: 'Parça', exportOnly: true, exportValue: (row) => row.pieces ?? '' },
  {
    key: 'kg',
    header: 'Ağırlık (kg)',
    exportOnly: true,
    exportValue: (row) => numberOrBlank(row.kg),
  },
  {
    key: 'cost',
    header: 'Birim maliyet',
    align: 'right',
    sortable: false,
    render: (row) => <UnitCostText cost={row.cost} />,
    exportValue: (row) => (row.cost ? Number(row.cost.amount) : ''),
    exportFormat: '#,##0.00####',
  },
  {
    key: 'currency',
    header: 'Para birimi',
    exportOnly: true,
    exportValue: (row) => row.cost?.currency ?? '',
  },
  {
    key: 'cost_unit',
    header: 'Maliyet birimi',
    exportOnly: true,
    exportValue: (row) => (row.cost ? unitLabel(row.cost.unit) : ''),
  },
  {
    key: 'cost_date',
    header: 'Maliyet tarihi',
    exportOnly: true,
    exportValue: (row) => (row.cost ? formatDate(row.cost.date) : ''),
  },
  {
    key: 'basis',
    header: 'Kaynak',
    sortable: false,
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm">{BASIS_LABELS[row.basis]}</Text>
        {row.cost?.detail ? (
          <Text size="xs" c="dimmed">
            {row.cost.detail}
          </Text>
        ) : null}
      </Stack>
    ),
    exportValue: (row) => BASIS_LABELS[row.basis],
  },
  {
    key: 'detail',
    header: 'Kaynak ayrıntısı',
    exportOnly: true,
    exportValue: (row) => [row.cost?.source, row.cost?.detail].filter(Boolean).join(' '),
  },
  {
    key: 'value_try',
    header: 'Değer (TL)',
    align: 'right',
    render: (row) => (row.value_try === null ? '–' : tl(row.value_try)),
    exportValue: (row) => numberOrBlank(row.value_try),
    exportFormat: '#,##0.00 "₺"',
  },
  {
    key: 'value_eur',
    header: 'Değer (€)',
    align: 'right',
    render: (row) => (row.value_eur === null ? '–' : eur(row.value_eur)),
    exportValue: (row) => numberOrBlank(row.value_eur),
    exportFormat: '#,##0.00 "€"',
  },
  {
    key: 'check',
    header: 'Kontrol',
    sortable: false,
    render: (row) => (
      <Group gap={4}>
        {row.problems.map((problem) => (
          <StatusBadge key={problem} color={problem === 'negative' ? 'red' : 'orange'}>
            {PROBLEM_LABELS[problem]}
          </StatusBadge>
        ))}
        {row.doubtful ? (
          <Tooltip label={DOUBTFUL_HELP} multiline w={260}>
            <span>
              <StatusBadge color="yellow">Fiyat şüpheli</StatusBadge>
            </span>
          </Tooltip>
        ) : null}
      </Group>
    ),
    exportValue: (row) =>
      [
        ...row.problems.map((p) => PROBLEM_LABELS[p]),
        ...(row.doubtful ? ['Fiyat şüpheli'] : []),
      ].join(', '),
  },
];

function Totals({
  summary,
  onPick,
}: {
  summary: StockValueReport['summary'];
  onPick: (filter: { kind?: string; place?: string; basis?: string }) => void;
}) {
  const { groups, bases, total } = summary;
  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} mb="md">
      {/* Wrapped: a panel right after a panel gets the gap of stacked ones. */}
      <div>
        <Panel title="Türe ve yere göre" icon="fas fa-layer-group">
          <Table.ScrollContainer minWidth={420}>
            <Table verticalSpacing={6}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Stok</Table.Th>
                  <Table.Th ta="right">Kart</Table.Th>
                  <Table.Th ta="right">Değeri yok</Table.Th>
                  <Table.Th ta="right">TL</Table.Th>
                  <Table.Th ta="right">€</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {groups.map((g) => (
                  <Table.Tr key={`${g.kind}-${g.place}`}>
                    <Table.Td>
                      <Anchor
                        component="button"
                        type="button"
                        size="sm"
                        onClick={() => onPick({ kind: g.kind, place: g.place })}
                      >
                        {KIND_LABELS[g.kind]} · {PLACE_LABELS[g.place] ?? g.place}
                      </Anchor>
                    </Table.Td>
                    <Table.Td ta="right">{count(g.cards)}</Table.Td>
                    <Table.Td ta="right">{count(g.unvalued_cards)}</Table.Td>
                    <Table.Td ta="right">{tl(g.value_try)}</Table.Td>
                    <Table.Td ta="right">{eur(g.value_eur)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
              <Table.Tfoot>
                <Table.Tr>
                  <Table.Th>Toplam</Table.Th>
                  <Table.Th ta="right">{count(total.cards)}</Table.Th>
                  <Table.Th ta="right">{count(total.unvalued_cards)}</Table.Th>
                  <Table.Th ta="right">{tl(total.value_try)}</Table.Th>
                  <Table.Th ta="right">{eur(total.value_eur)}</Table.Th>
                </Table.Tr>
              </Table.Tfoot>
            </Table>
          </Table.ScrollContainer>
        </Panel>
      </div>
      <div>
        <Panel title="Maliyetin kaynağına göre" icon="fas fa-tags">
          <Table.ScrollContainer minWidth={420}>
            <Table verticalSpacing={6}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Kaynak</Table.Th>
                  <Table.Th ta="right">Kart</Table.Th>
                  <Table.Th ta="right">TL</Table.Th>
                  <Table.Th ta="right">€</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {bases.map((b) => (
                  <Table.Tr key={b.basis}>
                    <Table.Td>
                      <Anchor
                        component="button"
                        type="button"
                        size="sm"
                        onClick={() => onPick({ basis: b.basis })}
                      >
                        {BASIS_LABELS[b.basis]}
                      </Anchor>
                      <Text size="xs" c="dimmed">
                        {BASIS_HELP[b.basis as CostBasis]}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right">{count(b.cards)}</Table.Td>
                    <Table.Td ta="right">{b.basis === 'none' ? '–' : tl(b.value_try)}</Table.Td>
                    <Table.Td ta="right">{b.basis === 'none' ? '–' : eur(b.value_eur)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Panel>
      </div>
    </SimpleGrid>
  );
}

/** Stok Değer Raporu: what stock was there at the end of a day, and what it was worth. */
export function StockValuePage() {
  const { values, apply } = useUrlFilters(URL_DEFAULTS);
  const today = dayjs().format('YYYY-MM-DD');
  const date = DAY.test(values.date) && values.date <= today ? values.date : today;
  const page = Math.max(1, Number(values.page) || 1);
  const pageSize = Number(values.page_size) || 50;
  const [exporting, setExporting] = useState(false);

  const filters = useMemo(
    () => ({
      date,
      search: values.search,
      kind: values.kind,
      place: values.place,
      basis: values.basis,
      problem: values.problem,
      ordering: values.ordering,
    }),
    [date, values],
  );
  const query = useQuery(stockValueQueryOptions({ ...filters, page, page_size: pageSize }));
  const report = query.data;
  // An answer without a summary (an older backend) still shows the page.
  const summary = report?.summary as StockValueReport['summary'] | undefined;
  const total = summary?.total;
  const filtered = FILTER_KEYS.some((key) => values[key] !== '');
  const sort = fromOrdering(values.ordering);

  const pick = (next: Partial<Record<FilterKey, string>>) =>
    apply({ search: '', kind: '', place: '', basis: '', problem: '', ...next, page: '1' });

  const exportExcel = async () => {
    setExporting(true);
    try {
      const [all, { exportToExcel }] = await Promise.all([
        fetchStockValue({ ...filters, page_size: 'all' }),
        import('@/ui/DataTable/exportExcel'),
      ]);
      await exportToExcel(all.results, COLUMNS, {
        fileName: `stok-degeri-${date}`,
        sheetName: `Stok ${formatDate(date)}`,
      });
    } catch (error) {
      notify.error(errorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const beforeFirst = report?.first_date && report.first_date > date ? report.first_date : null;
  return (
    <>
      <PageHeader
        title="Stok Değer Raporu"
        subtitle={`${formatDate(date)} gün sonunda eldeki stok ve değeri (KDV hariç)`}
        icon="balance-scale"
        backTo="/accounting/"
        stats={[
          { id: 'try', label: 'Toplam Değer', value: total ? tl(total.value_try) : '–' },
          { id: 'eur', label: 'Euro Karşılığı', value: total ? eur(total.value_eur) : '–' },
          {
            id: 'unvalued',
            label: 'Değeri Hesaplanamayan',
            value: total ? count(total.unvalued_cards) : '–',
          },
        ]}
        actions={
          <DateInput
            aria-label="Rapor tarihi"
            valueFormat="DD.MM.YYYY"
            w={150}
            value={date}
            maxDate={today}
            leftSection={<FaIcon icon="fas fa-calendar-day" />}
            onChange={(next) => next && apply({ date: next === today ? '' : next, page: '1' })}
          />
        }
      />
      {query.error ? (
        <Alert color="red" mb="md" icon={<FaIcon icon="fas fa-exclamation-circle" />}>
          {errorMessage(query.error)}
        </Alert>
      ) : null}
      {beforeFirst ? (
        <Alert color="yellow" mb="md" icon={<FaIcon icon="fas fa-info-circle" />}>
          Uygulamadaki stok hareketleri {formatDate(beforeFirst)} tarihinde başlıyor; daha eski bir
          gün için stok hesaplanamaz.
        </Alert>
      ) : null}
      {total && total.unvalued_cards > 0 ? (
        <Alert color="yellow" mb="md" icon={<FaIcon icon="fas fa-exclamation-triangle" />}>
          {count(total.unvalued_cards)} satırın değeri hesaplanamadı ve toplama girmedi; gerçek
          değer daha yüksek.{' '}
          <Anchor
            component="button"
            type="button"
            size="sm"
            onClick={() => pick({ basis: 'none' })}
          >
            Maliyeti olmayanları göster
          </Anchor>
        </Alert>
      ) : null}
      {summary ? <Totals summary={summary} onPick={pick} /> : null}
      <DataTable
        columnsKey="stock-value"
        filters={
          <FilterBar
            inline
            filters={FILTERS}
            values={{
              search: values.search,
              kind: values.kind,
              place: values.place,
              basis: values.basis,
              problem: values.problem,
            }}
            onApply={(next) => apply({ ...next, page: '1' })}
            onClear={() => pick({})}
          />
        }
        toolbar={
          <Button
            size="xs"
            variant="default"
            loading={exporting}
            disabled={!report}
            leftSection={<FaIcon icon="fas fa-file-excel" />}
            onClick={() => void exportExcel()}
          >
            Excel
          </Button>
        }
        data={report?.results ?? []}
        columns={COLUMNS}
        getRowId={(row) => row.key}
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
          total: report?.count ?? 0,
          onPageChange: (next) => apply({ page: String(next) }),
          onPageSizeChange: (next) => apply({ page_size: String(next), page: '1' }),
        }}
        emptyMessage="Bu tarihte stok yok"
        footer={
          report?.filtered && filtered
            ? ({ columns }) => (
                <Table.Tr>
                  <Table.Td colSpan={columns.length}>
                    <Text size="sm" fw={600}>
                      Filtrelenen {count(report.filtered.cards)} satır:{' '}
                      {tl(report.filtered.value_try)} · {eur(report.filtered.value_eur)}
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )
            : undefined
        }
      />
    </>
  );
}
