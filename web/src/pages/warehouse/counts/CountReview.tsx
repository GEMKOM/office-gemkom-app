import {
  Alert,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Stack,
  Tabs,
  Text,
  TextInput,
} from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import {
  countErrorMessage,
  fetchAllReviewRows,
  recountStockCount,
  stockCountReviewQueryOptions,
  useCountMutation,
  type BarReviewRow,
  type CardReviewRow,
  type PlateReviewRow,
  type RecountInput,
  type ReviewKind,
  type ReviewPlace,
  type ReviewRow,
  type ReviewStatusFilter,
  type StockCount,
} from '@/api/warehouse/counts';
import { shapeLabel, sizeLabel } from '@/api/warehouse/pieces';
import { formatQuantity } from '@/lib/format';
import { confirm, DataTable, FaIcon, notify, type DataTableColumn } from '@/ui';
import { CHANGE_LABELS, exportReviewExcel } from './countSheet';
import {
  type CountMode,
  Diff,
  mono,
  OverLimitBadge,
  PARTIAL_TEXT,
  RecountBadge,
  ReviewStatusBadge,
  ZERO_UNCOUNTED_TEXT,
} from './countShared';
import { TrialOutcome } from './TrialOutcome';

const PAGE_SIZE = 50;
const EMPTY: ReviewRow[] = [];

const KINDS: { value: ReviewKind; label: string; icon: string }[] = [
  { value: 'cards', label: 'Kartlar', icon: 'fas fa-cubes' },
  { value: 'plate', label: 'Sac', icon: 'fas fa-layer-group' },
  { value: 'boy', label: 'Boy', icon: 'fas fa-ruler-horizontal' },
];

/**
 * What Tekrar Saydır sends for the picked rows: counted rows by their lines,
 * stock nobody counted as cards / sheets / bar groups to count.
 */
export function recountPayload(rows: ReviewRow[]): RecountInput {
  const out: Required<RecountInput> = {
    line_ids: [],
    piece_line_ids: [],
    missing_cards: [],
    missing_pieces: [],
    missing_bars: [],
  };
  for (const row of rows) {
    if (row.line_ids.length) {
      (row.kind === 'cards' ? out.line_ids : out.piece_line_ids).push(...row.line_ids);
    } else if (row.kind === 'cards') {
      out.missing_cards.push({ item: row.item, job_no: row.job_no });
    } else if (row.kind === 'plate') {
      if (row.piece !== null) out.missing_pieces.push(row.piece);
    } else {
      out.missing_bars.push({ item: row.item, length_mm: row.length_mm, job_no: row.job_no });
    }
  }
  // Only the lists that have something.
  return Object.fromEntries(Object.entries(out).filter(([, list]) => list.length)) as RecountInput;
}

/** "R-01: 6 · Ayşe" per shelf, one under the other. */
function Places({ places }: { places: ReviewPlace[] }) {
  if (!places.length) return <>–</>;
  return (
    <Stack gap={0}>
      {places.map((p, i) => (
        <Text key={i} size="xs">
          <span style={mono}>{p.code ?? 'Konumsuz'}</span>
          {p.quantity !== null ? `: ${formatQuantity(p.quantity)}` : ''}
          {p.counted_by ? (
            <Text span size="xs" c="dimmed">
              {' '}
              · {p.counted_by}
            </Text>
          ) : null}
        </Text>
      ))}
    </Stack>
  );
}

function Card({ code, name, job }: { code: string; name: string; job?: string }) {
  return (
    <Stack gap={0}>
      <Text size="sm" fw={600} style={mono}>
        {code}
      </Text>
      <Text size="xs" c="dimmed">
        {name}
        {job ? ` · İş ${job}` : ''}
      </Text>
    </Stack>
  );
}

function StatusCell({ row }: { row: ReviewRow }) {
  return (
    <Stack gap={2}>
      <Group gap={4} wrap="nowrap">
        <ReviewStatusBadge status={row.status} />
        {row.recount ? <RecountBadge /> : null}
      </Group>
      {row.status === 'missing' && row.held > 0 ? (
        <Text size="xs" c="dimmed">
          {row.held} adet kesime / talebe ayrılmış, sıfırlanmaz
        </Text>
      ) : null}
    </Stack>
  );
}

/** A value of the föy, red and bold when it corrects the system's. */
function Changed({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <Text span size="sm" fw={on ? 700 : undefined} c={on ? 'red.8' : undefined}>
      {children}
    </Text>
  );
}

export function cardColumns(perJob: boolean): DataTableColumn<CardReviewRow>[] {
  return [
    {
      key: 'card',
      header: 'Stok Kartı',
      render: (row) => (
        <Card
          code={row.item_code}
          name={row.item_name}
          job={perJob ? row.job_no || 'atanmamış' : undefined}
        />
      ),
    },
    { key: 'item_unit', header: 'Birim' },
    {
      key: 'counted',
      header: 'Sayılan',
      align: 'right',
      render: (row) => (row.counted === null ? '-' : formatQuantity(row.counted)),
    },
    { key: 'places', header: 'Raflar', render: (row) => <Places places={row.locations} /> },
    {
      key: 'system',
      header: 'Sistem',
      align: 'right',
      render: (row) => formatQuantity(row.system),
    },
    {
      key: 'difference',
      header: 'Fark',
      align: 'right',
      render: (row) => (
        <Group gap={6} wrap="nowrap" justify="flex-end">
          {row.over_limit ? <OverLimitBadge /> : null}
          <Diff value={row.difference} />
        </Group>
      ),
    },
    { key: 'status', header: 'Durum', render: (row) => <StatusCell row={row} /> },
  ];
}

export const plateColumns: DataTableColumn<PlateReviewRow>[] = [
  {
    key: 'code',
    header: 'Kod',
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm" fw={600} style={mono}>
          {row.code ?? '–'}
        </Text>
        {row.sheet_number ? (
          <Text size="xs" c="dimmed">
            Föy {row.sheet_number}
          </Text>
        ) : null}
      </Stack>
    ),
  },
  {
    key: 'counted_side',
    header: 'Sayılan (kart / ölçü / konum)',
    render: (row) =>
      row.counted === null && row.status === 'missing' ? (
        <Text size="sm" c="dimmed">
          bulunmadı
        </Text>
      ) : (
        <Stack gap={0}>
          <Changed on={row.changes.includes('card')}>
            <span style={mono}>{row.item_code}</span>
          </Changed>
          <Changed on={row.changes.includes('size')}>
            {shapeLabel(row.shape)} · {sizeLabel(row)}
          </Changed>
          <Changed on={row.changes.includes('location')}>{row.location_code ?? 'Konumsuz'}</Changed>
        </Stack>
      ),
  },
  {
    key: 'system_side',
    header: 'Sistem (kart / ölçü / konum)',
    render: (row) =>
      row.piece === null ? (
        <Text size="sm" c="dimmed">
          sistemde yok
        </Text>
      ) : (
        <Stack gap={0}>
          <Text size="sm" style={mono}>
            {row.system_item_code ?? '–'}
          </Text>
          <Text size="sm">
            {row.system_length_mm
              ? sizeLabel({ width_mm: row.system_width_mm, length_mm: row.system_length_mm })
              : '–'}
          </Text>
          <Text size="sm">{row.system_location_code ?? 'Konumsuz'}</Text>
        </Stack>
      ),
  },
  {
    key: 'changes',
    header: 'Düzeltilecek',
    render: (row) => row.changes.map((c) => CHANGE_LABELS[c]).join(', ') || '–',
  },
  {
    key: 'quantity',
    header: 'Adet (sayılan / sistem)',
    align: 'right',
    render: (row) => `${row.counted ?? '-'} / ${row.system ?? '-'}`,
  },
  { key: 'status', header: 'Durum', render: (row) => <StatusCell row={row} /> },
];

export function barColumns(perJob: boolean): DataTableColumn<BarReviewRow>[] {
  return [
    {
      key: 'card',
      header: 'Stok Kartı',
      render: (row) => (
        <Card
          code={row.item_code}
          name={row.item_name}
          job={perJob ? row.job_no || 'atanmamış' : undefined}
        />
      ),
    },
    {
      key: 'length',
      header: 'Boy',
      render: (row) => (
        <span style={mono}>{sizeLabel({ width_mm: null, length_mm: row.length_mm })}</span>
      ),
    },
    {
      key: 'counted',
      header: 'Sayılan',
      align: 'right',
      render: (row) => (row.counted === null ? '-' : String(row.counted)),
    },
    { key: 'places', header: 'Raflar', render: (row) => <Places places={row.locations} /> },
    {
      key: 'system',
      header: 'Sistem',
      align: 'right',
      render: (row) => (row.system === null ? '-' : String(row.system)),
    },
    {
      key: 'difference',
      header: 'Fark',
      align: 'right',
      render: (row) => (
        <Group gap={6} wrap="nowrap" justify="flex-end">
          {row.over_limit ? <OverLimitBadge /> : null}
          <Diff value={row.difference} />
        </Group>
      ),
    },
    { key: 'status', header: 'Durum', render: (row) => <StatusCell row={row} /> },
  ];
}

/**
 * Kontrol: what was counted against the system, one row per card, plate sheet
 * and bar group, with the stock nobody counted. The approver picks rows to
 * count again, or posts.
 */
export function CountReview({
  count,
  mode,
  posting,
  onPost,
}: {
  count: StockCount;
  mode: CountMode;
  posting: boolean;
  onPost: () => void;
}) {
  const [kind, setKind] = useState<ReviewKind>('cards');
  const [status, setStatus] = useState<ReviewStatusFilter>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<Map<string, ReviewRow>>(() => new Map());
  const [exporting, setExporting] = useState(false);
  const review = useQuery({
    ...stockCountReviewQueryOptions(count.id, { kind, status, search, page, page_size: pageSize }),
    placeholderData: keepPreviousData,
  });
  useEffect(() => {
    if (review.isError) {
      notify.error(countErrorMessage(review.error, 'Kontrol satırları yüklenemedi'));
    }
  }, [review.isError, review.error]);
  const recount = useCountMutation((data: RecountInput) => recountStockCount(count.id, data));
  const rows = review.data?.results ?? EMPTY;
  // A page of another kind may still show while the new one loads.
  const pageRows = rows.filter((r) => r.kind === kind);
  const summary = count.review?.[kind];

  const changeSelection = (ids: string[]) => {
    const picked = new Set(ids);
    setSelected((prev) => {
      const next = new Map(prev);
      for (const row of pageRows) {
        if (picked.has(row.key)) next.set(row.key, row);
        else next.delete(row.key);
      }
      return next;
    });
  };

  // Plates booked ahead of the rest (Sacları İşle) are not sent back to count,
  // nor are those ticked before they were booked.
  const platesPosted = Boolean(count.plates_posted_at);
  const picked = [...selected.values()].filter((r) => !(platesPosted && r.kind === 'plate'));

  const doRecount = async () => {
    if (!picked.length) return;
    const ok = await confirm({
      title: 'Tekrar Saydır',
      icon: 'fas fa-redo',
      message: `${picked.length} satır tekrar sayıma gönderilecek (sayılmayanlar sayılacak satır olarak eklenir); sayım "Sayımda" durumuna döner. Devam edilsin mi?`,
      confirmLabel: 'Evet, Tekrar Saydır',
      cancelLabel: 'Vazgeç',
    });
    if (!ok) return;
    try {
      await recount.mutateAsync(recountPayload(picked));
      notify.success(`${picked.length} satır tekrar sayıma gönderildi`);
      setSelected(new Map());
    } catch (error) {
      notify.error(countErrorMessage(error, 'Tekrar sayım istenemedi'));
    }
  };

  const doExcel = async () => {
    setExporting(true);
    try {
      await exportReviewExcel(
        count,
        kind,
        await fetchAllReviewRows(count.id, { kind, status, search }),
      );
    } catch (error) {
      console.error('Count review export error:', error);
      notify.error(countErrorMessage(error, 'Excel dosyası oluşturulamadı'));
    } finally {
      setExporting(false);
    }
  };

  const filterOptions: { value: ReviewStatusFilter; label: string }[] = [
    { value: '', label: `Hepsi${summary ? ` (${summary.rows})` : ''}` },
    { value: 'differs', label: `Farklı${summary ? ` (${summary.differs})` : ''}` },
    { value: 'missing', label: `Sayılmadı${summary ? ` (${summary.missing})` : ''}` },
    ...(kind === 'plate'
      ? []
      : [
          {
            value: 'over_limit' as const,
            label: `Sınır üstü${summary ? ` (${summary.over_limit})` : ''}`,
          },
        ]),
    { value: 'new', label: `Yeni${summary ? ` (${summary.new})` : ''}` },
  ];

  const perJob = mode.perJob;
  const table = <T extends ReviewRow>(columnsKey: string, columns: DataTableColumn<T>[]) => (
    <DataTable<T>
      columnsKey={columnsKey}
      columns={columns}
      data={pageRows as T[]}
      getRowId={(row) => row.key}
      loading={review.isFetching}
      selection={
        mode.reviewing && !(kind === 'plate' && platesPosted)
          ? { selectedIds: [...selected.keys()], onChange: changeSelection }
          : undefined
      }
      pagination={{
        page,
        pageSize,
        total: review.data?.count ?? 0,
        onPageChange: setPage,
        onPageSizeChange: setPageSize,
      }}
      // A failed request must not read as "nothing differs": İşle is decided on this table.
      emptyMessage={
        review.isError
          ? 'Satırlar yüklenemedi, satır olmadığı anlamına gelmez. Sayfayı yenileyip tekrar deneyin.'
          : status
            ? 'Bu süzgece uyan satır yok'
            : 'Satır yok'
      }
      title={`Kontrol · ${KINDS.find((k) => k.value === kind)!.label}`}
      icon="fas fa-balance-scale"
      toolbar={
        <Button
          size="xs"
          variant="default"
          leftSection={<FaIcon icon="fas fa-file-excel" />}
          loading={exporting}
          onClick={() => void doExcel()}
        >
          Excel
        </Button>
      }
      filters={
        <Group gap="sm">
          <TextInput
            placeholder="Kod, ad, sac kodu…"
            aria-label="Kontrolde ara"
            w={220}
            value={search}
            onChange={(e) => {
              setSearch(e.currentTarget.value);
              setPage(1);
            }}
          />
          <SegmentedControl
            size="xs"
            aria-label="Durum süzgeci"
            data={filterOptions}
            value={status}
            onChange={(value) => {
              setStatus(value as ReviewStatusFilter);
              setPage(1);
            }}
          />
        </Group>
      }
    />
  );

  return (
    <Stack gap="md">
      {mode.reviewing ? (
        <Paper withBorder p="sm">
          <Stack gap="xs">
            <Alert
              color={count.zero_uncounted ? 'orange' : 'blue'}
              icon={<FaIcon icon="fas fa-info-circle" />}
            >
              {count.zero_uncounted ? ZERO_UNCOUNTED_TEXT : PARTIAL_TEXT}
            </Alert>
            <Group justify="space-between" gap="sm">
              <Text size="sm" c="dimmed">
                Tekrar saydırmak istediğiniz satırları seçin (sekmeler arasında seçim korunur) ya da
                sayımı işleyin. Sınır üstü: fark %10&apos;u aşıyor, ya da sistemde olmayan bulundu /
                olan bulunamadı.
              </Text>
              <Group gap="xs">
                <Button
                  variant="default"
                  leftSection={<FaIcon icon="fas fa-redo" />}
                  disabled={!picked.length}
                  loading={recount.isPending}
                  onClick={() => void doRecount()}
                >
                  {picked.length ? `Tekrar Saydır (${picked.length})` : 'Tekrar Saydır'}
                </Button>
                <Button
                  leftSection={
                    <FaIcon icon={count.trial ? 'fas fa-vial' : 'fas fa-check-double'} />
                  }
                  loading={posting}
                  onClick={onPost}
                >
                  {count.trial ? 'İşlemeyi Dene' : 'İşle'}
                </Button>
              </Group>
            </Group>
            {count.trial_result ? <TrialOutcome result={count.trial_result} /> : null}
          </Stack>
        </Paper>
      ) : null}

      <Tabs
        variant="pills"
        value={kind}
        onChange={(value) => {
          setKind((value as ReviewKind) ?? 'cards');
          setStatus('');
          setPage(1);
        }}
      >
        <Tabs.List>
          {KINDS.map((k) => {
            const s = count.review?.[k.value];
            return (
              <Tabs.Tab key={k.value} value={k.value} leftSection={<FaIcon icon={k.icon} />}>
                {k.label}
                {s ? ` (${s.differs} farklı / ${s.rows})` : ''}
              </Tabs.Tab>
            );
          })}
        </Tabs.List>
      </Tabs>

      {kind === 'cards'
        ? table('stock-count-review-cards', cardColumns(perJob))
        : kind === 'plate'
          ? table('stock-count-review-plate', plateColumns)
          : table('stock-count-review-boy', barColumns(perJob))}
    </Stack>
  );
}
