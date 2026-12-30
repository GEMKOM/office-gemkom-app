import {
  ActionIcon,
  Button,
  Group,
  NumberInput,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { cardLabel, itemKeys, lookupCountCard } from '@/api/procurement/items';
import {
  countErrorMessage,
  fetchCountCardLine,
  jobParam,
  removeStockCountLines,
  setStockCountLines,
  stockCountLinesQueryOptions,
  useCountMutation,
  type StockCountLine,
} from '@/api/warehouse/counts';
import { formatDateTime, formatQuantity, toNumber } from '@/lib/format';
import { confirm, DataTable, FaIcon, notify, type DataTableColumn } from '@/ui';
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
import { codeProblem, ExactCodeInput, useExactCode } from './ExactCodeInput';

const PAGE_SIZE = 50;
const EMPTY: StockCountLine[] = [];

const COUNT_CODE_KEY = [...itemKeys.all, 'countCode'] as const;
/** A card that exists but is not counted on this tab. */
const NOT_COUNTED_HERE =
  'Bu kod burada sayılmaz: sac ve boy kartları Sac / Boy sekmelerinde sayılır, hizmet kartları sayılmaz';

/** The code read off the material, typed in full: exactly that card or none. */
function useCountCode() {
  const [text, setText] = useState('');
  const code = useExactCode(text, COUNT_CODE_KEY, lookupCountCard);
  return { text, setText, code, card: code.card };
}

const countedText = (line: StockCountLine) =>
  line.counted_quantity === null ? '' : String(toNumber(line.counted_quantity));

/** Two amounts added, to the three decimals a count keeps (no 0.1 + 0.2 tails). */
export function addQuantities(a: string | number, b: string | number): string {
  return String(Math.round(((toNumber(a) ?? 0) + (toNumber(b) ?? 0)) * 1000) / 1000);
}

/**
 * A found card that already has an amount on this shelf (in this box): saving
 * the new amount would replace the one entered before, so the counter is shown
 * both and adds on top or gives up. Changing an amount is done in its row.
 */
function confirmAddOnTop(
  code: string,
  place: string,
  line: StockCountLine,
  found: string,
  total: string,
): Promise<boolean> {
  const who = [line.counted_by_name, line.counted_at ? formatDateTime(line.counted_at) : null]
    .filter(Boolean)
    .join(', ');
  return confirm({
    title: 'Bu kod zaten girilmiş',
    icon: 'fas fa-layer-group',
    message: `${code} ${place} daha önce girilmiş. Şimdi girdiğiniz miktar öncekinin üstüne eklensin mi?`,
    description:
      'Bu miktarı az önce siz girdiyseniz ya da önceki miktarı değiştirmek istiyorsanız Vazgeç deyin; miktar listedeki satırında düzeltilir.',
    details: (
      <Stack gap={2}>
        <Text size="sm">
          Önce girilen: <b>{formatQuantity(line.counted_quantity)}</b>
          {who ? ` (${who})` : ''}
        </Text>
        <Text size="sm">
          Şimdi girilen: <b>{formatQuantity(found)}</b>
        </Text>
        <Text size="sm">
          Toplam: <b>{formatQuantity(total)}</b>
        </Text>
      </Stack>
    ),
    confirmLabel: `Üstüne ekle (toplam ${formatQuantity(total)})`,
    cancelLabel: 'Vazgeç',
  });
}

/**
 * A shelf's (or job box's) counter: the stock code found there, typed in full
 * (Enter goes on to the quantity), and how many, added on Ekle or Enter (back
 * to the code for the next card). Blind: no system quantity anywhere.
 */
function FoundEntryPanel({
  title,
  submitting,
  onAdd,
}: {
  title: string;
  submitting: boolean;
  onAdd: (item: number, code: string, counted: string) => Promise<boolean>;
}) {
  const { text, setText, code, card } = useCountCode();
  const [quantity, setQuantity] = useState<string | number>('');
  const codeRef = useRef<HTMLInputElement>(null);
  const quantityRef = useRef<HTMLInputElement>(null);
  // Enter pressed before the code was checked: go on once it is found.
  const enterPending = useRef(false);
  useEffect(() => {
    if (enterPending.current && card) {
      enterPending.current = false;
      quantityRef.current?.focus();
    }
  }, [card]);
  // One add at a time: a second Enter while the first is being checked or
  // saved would enter the same amount twice.
  const adding = useRef(false);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (adding.current) return;
    if (!card) return notify.warning(codeProblem(code, NOT_COUNTED_HERE) ?? 'Stok kodunu girin');
    if (quantity === '' || !(Number(quantity) >= 0)) return notify.warning('Sayılan miktarı girin');
    adding.current = true;
    setBusy(true);
    try {
      if (await onAdd(card.id, card.code, String(quantity))) {
        setText('');
        setQuantity('');
        codeRef.current?.focus();
      }
    } finally {
      adding.current = false;
      setBusy(false);
    }
  };
  return (
    <Paper withBorder p="sm">
      <Text size="sm" fw={600} mb={6}>
        {title}
      </Text>
      <SimpleGrid cols={{ base: 1, md: 3 }} spacing="sm">
        <ExactCodeInput
          label="Stok kodu"
          inputRef={codeRef}
          text={text}
          onTextChange={(value) => {
            setText(value);
            enterPending.current = false;
          }}
          code={code}
          describe={cardLabel}
          excludedMessage={NOT_COUNTED_HERE}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (card) quantityRef.current?.focus();
            else if (code.term && code.status === null) enterPending.current = true;
          }}
        />
        <NumberInput
          ref={quantityRef}
          label="Sayılan"
          min={0}
          decimalScale={3}
          hideControls
          value={quantity}
          onChange={setQuantity}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void add();
            }
          }}
        />
        <Group gap="xs" align="flex-end">
          <Button
            leftSection={<FaIcon icon="fas fa-plus" />}
            disabled={!card}
            loading={submitting || busy}
            onClick={() => void add()}
          >
            Ekle
          </Button>
        </Group>
      </SimpleGrid>
    </Paper>
  );
}

/** "Kart ekle" (İş Emri): a stock card the prefill did not bring, and its job. */
function AddCardPanel({
  perJob,
  submitting,
  onAdd,
}: {
  perJob: boolean;
  submitting: boolean;
  onAdd: (item: number, code: string, jobNo: string) => Promise<boolean>;
}) {
  const { text, setText, code, card } = useCountCode();
  const [jobNo, setJobNo] = useState('');
  const add = async () => {
    if (!card) return notify.warning(codeProblem(code, NOT_COUNTED_HERE) ?? 'Stok kodunu girin');
    if (await onAdd(card.id, card.code, jobNo.trim())) setText('');
  };
  return (
    <Paper withBorder p="sm">
      <SimpleGrid cols={{ base: 1, md: perJob ? 3 : 2 }} spacing="sm">
        <ExactCodeInput
          label="Kart ekle"
          text={text}
          onTextChange={setText}
          code={code}
          describe={cardLabel}
          excludedMessage={NOT_COUNTED_HERE}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (card) void add();
          }}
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
            disabled={!card}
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

/**
 * The card lines of one count: of one shelf (Hammadde, `location`), of one job
 * box (İş Emri, `jobNo`), or all of them by job (İş Emri).
 */
export function CountCardLines({
  countId,
  location,
  locationLabel,
  jobNo,
  jobLabel,
  mode,
}: {
  countId: number;
  /** Hammadde: one shelf's lines (its counter adds what is there); 'none' = the lines on no shelf. */
  location?: number | 'none';
  /** The shelf's name, for the entry panel. */
  locationLabel?: string;
  /** İş Emri: one job box's lines ('' = the unassigned stock); its counter adds what is in the box. */
  jobNo?: string;
  /** The box's name, for the entry panel. */
  jobLabel?: string;
  mode: CountMode;
}) {
  const byShelf = location !== undefined;
  const byJob = jobNo !== undefined;
  // On a shelf the system side is the card's whole balance, not the shelf's: see Kontrol.
  const view: CountMode = byShelf ? { ...mode, showsSystem: false } : mode;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [filters, setFilters] = useState<LineFilters>(NO_FILTERS);
  const lines = useQuery({
    ...stockCountLinesQueryOptions(countId, {
      page,
      page_size: pageSize,
      ...(byShelf ? { location } : {}),
      ...(byJob ? { job_no: jobParam(jobNo) } : {}),
      ...filterParams(filters, view),
    }),
    placeholderData: keepPreviousData,
  });
  const setLines = useCountMutation((rows: Parameters<typeof setStockCountLines>[1]) =>
    setStockCountLines(countId, rows),
  );
  const remove = useCountMutation((ids: number[]) => removeStockCountLines(countId, ids));

  const saveCounted = async (line: StockCountLine, value: string | null) => {
    try {
      // The line is (item, job, shelf): its shelf goes along, or another line would be made.
      await setLines.mutateAsync([
        { item: line.item, job_no: line.job_no, location: line.location, counted_quantity: value },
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

  /**
   * A card found on the shelf / in the box. The line is (card, job, shelf), so a
   * second amount for the same card there would replace the first: the server
   * is asked first, and an amount already there is only ever added to, after
   * the counter said so.
   */
  const addFound = async (
    item: number,
    code: string,
    counted: string,
    where: { location: number } | { jobNo: string },
    place: string,
  ) => {
    let checked = false;
    try {
      const existing = await fetchCountCardLine(countId, { item, code, ...where });
      checked = true;
      let total = counted;
      if (existing && existing.counted_quantity !== null) {
        // The list may be older than this line: after Vazgeç its row is the place to look.
        void lines.refetch();
        total = addQuantities(existing.counted_quantity, counted);
        if (!(await confirmAddOnTop(code, place, existing, counted, total))) return false;
        // Read again: the total is only right for the amount that was shown.
        checked = false;
        const now = await fetchCountCardLine(countId, { item, code, ...where });
        checked = true;
        if (now?.counted_quantity !== existing.counted_quantity) {
          notify.warning(`${code} satırı az önce değişti. Listeyi kontrol edip yeniden deneyin`);
          void lines.refetch();
          return false;
        }
      }
      await setLines.mutateAsync([
        {
          item,
          ...('location' in where ? { location: where.location } : { job_no: where.jobNo }),
          counted_quantity: total,
        },
      ]);
      notify.success(
        total === counted
          ? `${code} eklendi`
          : `${code}: üstüne eklendi, toplam ${formatQuantity(total)}`,
      );
      return true;
    } catch (error) {
      // A failed check says so itself: the server's own words alone ("HTTP 500")
      // would not tell the counter that nothing was saved.
      notify.error(
        checked
          ? countErrorMessage(error, 'Kart eklenemedi')
          : `Satır kontrol edilemedi, kart eklenmedi: ${countErrorMessage(error, 'bağlantı hatası')}`,
      );
      return false;
    }
  };

  const addOnShelf = async (item: number, code: string, counted: string) => {
    if (typeof location !== 'number') return false;
    return addFound(item, code, counted, { location }, `${locationLabel ?? ''} rafında`.trim());
  };

  const addInBox = async (item: number, code: string, counted: string) => {
    if (jobNo === undefined) return false;
    return addFound(item, code, counted, { jobNo }, `${jobLabel ?? ''} kutusunda`.trim());
  };

  const lineLabel = (row: StockCountLine) =>
    `${row.item_code}${row.job_no ? ` ${row.job_no}` : ''}`;

  const columns: DataTableColumn<StockCountLine>[] = [
    ...(byShelf || mode.perJob
      ? []
      : [
          {
            key: 'location_code',
            header: 'Konum',
            render: (row: StockCountLine) => <span style={mono}>{row.location_code || '–'}</span>,
          } satisfies DataTableColumn<StockCountLine>,
        ]),
    {
      key: 'item_code',
      header: 'Kod',
      render: (row) => (
        <Group gap={6} wrap="nowrap">
          <span style={mono}>{row.item_code}</span>
          {row.recount && !view.showsSystem ? <RecountBadge /> : null}
        </Group>
      ),
    },
    { key: 'item_name', header: 'Ürün Adı' },
    ...(mode.perJob && !byJob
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
    ...(view.showsSystem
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
    ...(view.showsSystem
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
    ...(mode.posted && view.showsSystem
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
      {mode.counting && typeof location === 'number' ? (
        <FoundEntryPanel
          title={`${locationLabel ?? ''} rafında bulunanlar`}
          submitting={setLines.isPending}
          onAdd={addOnShelf}
        />
      ) : null}
      {mode.counting && byJob ? (
        <FoundEntryPanel
          title={`${jobLabel ?? ''} kutusunda bulunan, listede olmayan kart`}
          submitting={setLines.isPending}
          onAdd={addInBox}
        />
      ) : null}
      {mode.counting && !byShelf && !byJob ? (
        <AddCardPanel perJob={mode.perJob} submitting={setLines.isPending} onAdd={addCard} />
      ) : null}
      <DataTable
        columnsKey={
          byShelf
            ? 'stock-count-shelf-lines'
            : byJob
              ? 'stock-count-job-lines'
              : 'stock-count-lines'
        }
        title={byShelf ? `${locationLabel ?? ''} satırları` : 'Stok Kartları'}
        icon="fas fa-list"
        filters={
          <LineFilterBar
            mode={view}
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
        pagination={{
          page,
          pageSize,
          total: lines.data?.count ?? 0,
          onPageChange: setPage,
          onPageSizeChange: setPageSize,
        }}
        emptyMessage={
          byJob
            ? 'Bu kutuda kart satırı yok'
            : byShelf
              ? mode.counting && location !== 'none'
                ? 'Bu rafta henüz satır yok: bulduğunuz stok kodlarını ekleyin'
                : 'Satır yok'
              : mode.counting
                ? 'Satır yok: İş Kutuları sekmesinden bir kutu açın ya da kart ekleyin'
                : 'Bu sayımda kart satırı yok'
        }
      />
    </Stack>
  );
}
