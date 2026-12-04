import {
  ActionIcon,
  Button,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { cardFromSearch, itemKeys, searchStockCards } from '@/api/procurement/items';
import {
  countErrorMessage,
  removeStockCountLines,
  setStockCountLines,
  stockCountLinesQueryOptions,
  useCountMutation,
  type StockCountLine,
} from '@/api/warehouse/counts';
import { formatQuantity, toNumber } from '@/lib/format';
import { DataTable, FaIcon, notify, SelectRemote, type DataTableColumn } from '@/ui';
import {
  confirmRemoveLine,
  CountedBy,
  CountedInput,
  type CountMode,
  Diff,
  filterParams,
  LineFilterBar,
  type LineFilters,
  mono,
  NO_FILTERS,
  OverLimitBadge,
  RecountBadge,
  ResultBadge,
} from './countShared';

const PAGE_SIZE = 50;
const EMPTY: StockCountLine[] = [];

const countedText = (line: StockCountLine) =>
  line.counted_quantity === null ? '' : String(toNumber(line.counted_quantity));

/** "Kart ekle": a stock card the prefill did not bring (and its job in İş Emri). */
function AddCardPanel({
  perJob,
  submitting,
  onAdd,
}: {
  perJob: boolean;
  submitting: boolean;
  onAdd: (item: number, code: string, jobNo: string) => Promise<boolean>;
}) {
  const [code, setCode] = useState<string | null>(null);
  const [jobNo, setJobNo] = useState('');
  const add = async () => {
    const card = code ? cardFromSearch(code) : undefined;
    if (!card) return;
    if (await onAdd(card.id, card.code, jobNo.trim())) setCode(null);
  };
  return (
    <Paper withBorder p="sm">
      <SimpleGrid cols={{ base: 1, md: perJob ? 3 : 2 }} spacing="sm">
        <SelectRemote
          label="Kart ekle"
          placeholder="Kod veya ad ile ara…"
          minSearchLength={2}
          queryKey={itemKeys.search}
          search={searchStockCards}
          value={code}
          onChange={setCode}
        />
        {perJob ? (
          <TextInput
            label="İş No"
            placeholder="Boş: atanmamış"
            value={jobNo}
            onChange={(e) => setJobNo(e.currentTarget.value)}
          />
        ) : null}
        <Group gap="xs" align="flex-end">
          <Button
            variant="default"
            leftSection={<FaIcon icon="fas fa-plus" />}
            disabled={!code}
            loading={submitting}
            onClick={() => void add()}
          >
            Ekle
          </Button>
        </Group>
      </SimpleGrid>
    </Paper>
  );
}

/** Stok Kartları tab: the card lines of one count. */
export function CountCardLines({
  countId,
  family,
  mode,
  selectedIds,
  onSelect,
}: {
  countId: number;
  /** One family's lines (that family's computer); none = every family. */
  family?: string;
  mode: CountMode;
  /** Review: the lines picked for a recount. */
  selectedIds: string[];
  onSelect: (ids: string[]) => void;
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [filters, setFilters] = useState<LineFilters>(NO_FILTERS);
  const lines = useQuery({
    ...stockCountLinesQueryOptions(countId, {
      page,
      page_size: pageSize,
      ...(family ? { family } : {}),
      ...filterParams(filters, mode),
    }),
    placeholderData: keepPreviousData,
  });
  const setLines = useCountMutation((rows: Parameters<typeof setStockCountLines>[1]) =>
    setStockCountLines(countId, rows),
  );
  const remove = useCountMutation((ids: number[]) => removeStockCountLines(countId, ids));

  const saveCounted = async (line: StockCountLine, value: string | null) => {
    try {
      await setLines.mutateAsync([
        { item: line.item, job_no: line.job_no, counted_quantity: value },
      ]);
    } catch (error) {
      notify.error(countErrorMessage(error, 'Sayılan miktar kaydedilemedi'));
    }
  };

  const addCard = async (item: number, code: string, jobNo: string) => {
    try {
      await setLines.mutateAsync([{ item, ...(mode.perJob ? { job_no: jobNo } : {}) }]);
      notify.success(`${code} sayıma eklendi`);
      setFilters({ ...NO_FILTERS, search: code });
      setPage(1);
      return true;
    } catch (error) {
      notify.error(countErrorMessage(error, 'Kart eklenemedi'));
      return false;
    }
  };

  const lineLabel = (row: StockCountLine) =>
    `${row.item_code}${row.job_no ? ` ${row.job_no}` : ''}`;

  const columns: DataTableColumn<StockCountLine>[] = [
    {
      key: 'location_code',
      header: 'Konum',
      render: (row) => <span style={mono}>{row.location_code || '–'}</span>,
    },
    {
      key: 'item_code',
      header: 'Kod',
      render: (row) => (
        <Group gap={6} wrap="nowrap">
          <span style={mono}>{row.item_code}</span>
          {row.recount && !mode.showsSystem ? <RecountBadge /> : null}
        </Group>
      ),
    },
    { key: 'item_name', header: 'Ürün Adı' },
    ...(mode.perJob
      ? [
          {
            key: 'job_no',
            header: 'İş No',
            render: (row: StockCountLine) =>
              row.job_no || (
                <Text span size="sm" c="dimmed">
                  atanmamış
                </Text>
              ),
          } satisfies DataTableColumn<StockCountLine>,
        ]
      : []),
    { key: 'item_unit', header: 'Birim' },
    ...(mode.showsSystem
      ? [
          {
            key: 'system_quantity',
            header: 'Sistem',
            align: 'right',
            render: (row: StockCountLine) => formatQuantity(row.system_quantity),
          } satisfies DataTableColumn<StockCountLine>,
        ]
      : []),
    {
      key: 'counted_quantity',
      header: 'Sayılan',
      align: 'right',
      render: (row) =>
        mode.counting ? (
          <CountedInput
            key={`${row.id}:${countedText(row)}`}
            initial={countedText(row)}
            label={`Sayılan ${lineLabel(row)}`}
            onSave={(value) => saveCounted(row, value)}
          />
        ) : row.counted_quantity === null ? (
          '-'
        ) : (
          formatQuantity(row.counted_quantity)
        ),
    },
    ...(mode.showsSystem
      ? [
          {
            key: 'difference',
            header: 'Fark',
            align: 'right',
            render: (row: StockCountLine) => (
              <Group gap={6} wrap="nowrap" justify="flex-end">
                {row.over_limit ? <OverLimitBadge /> : null}
                <Diff value={row.difference} />
              </Group>
            ),
          } satisfies DataTableColumn<StockCountLine>,
        ]
      : []),
    ...(mode.posted
      ? [
          {
            key: 'result',
            header: 'Sonuç',
            render: (row: StockCountLine) => <ResultBadge difference={row.difference} />,
          } satisfies DataTableColumn<StockCountLine>,
        ]
      : []),
    {
      key: 'counted_by_name',
      header: 'Sayan',
      render: (row) => <CountedBy name={row.counted_by_name} at={row.counted_at} />,
    },
    ...(mode.counting
      ? [
          {
            key: 'remove',
            header: '',
            render: (row: StockCountLine) => (
              <Tooltip label="Satırı kaldır" withArrow>
                <ActionIcon
                  variant="subtle"
                  color="red"
                  aria-label={`${lineLabel(row)} satırını kaldır`}
                  onClick={() =>
                    void confirmRemoveLine(lineLabel(row), row.counted_quantity, () =>
                      remove.mutateAsync([row.id]),
                    )
                  }
                >
                  <FaIcon icon="fas fa-times" />
                </ActionIcon>
              </Tooltip>
            ),
          } satisfies DataTableColumn<StockCountLine>,
        ]
      : []),
  ];

  return (
    <Stack gap="md">
      {mode.counting ? (
        <AddCardPanel perJob={mode.perJob} submitting={setLines.isPending} onAdd={addCard} />
      ) : null}
      <DataTable
        columnsKey="stock-count-lines"
        title="Stok Kartları"
        icon="fas fa-list"
        filters={
          <LineFilterBar
            mode={mode}
            value={filters}
            placeholder="Kod, ad veya iş no ara…"
            onChange={(next) => {
              setFilters(next);
              setPage(1);
            }}
          />
        }
        data={lines.data?.results ?? EMPTY}
        columns={columns}
        getRowId={(row) => String(row.id)}
        loading={lines.isFetching}
        selection={mode.reviewing ? { selectedIds, onChange: onSelect } : undefined}
        pagination={{
          page,
          pageSize,
          total: lines.data?.count ?? 0,
          onPageChange: setPage,
          onPageSizeChange: setPageSize,
        }}
        emptyMessage={
          mode.counting
            ? 'Satır yok: kart ekleyin ya da bakiyelerden doldurun'
            : 'Bu sayımda kart satırı yok'
        }
      />
    </Stack>
  );
}
