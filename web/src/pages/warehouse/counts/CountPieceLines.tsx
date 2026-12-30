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
import { useState } from 'react';
import {
  countErrorMessage,
  jobParam,
  removeStockCountPieceLines,
  setStockCountPieceLines,
  stockCountPieceLinesQueryOptions,
  useCountMutation,
  type PieceCountLine,
  type PieceCountLineInput,
} from '@/api/warehouse/counts';
import { missingWeightText, sizeLabel } from '@/api/warehouse/pieces';
import {
  BAR_METRES_INPUT,
  barMetresProblem,
  formatNumber,
  formatQuantity,
  metresToMm,
} from '@/lib/format';
import { DataTable, FaIcon, notify, StatusBadge, type DataTableColumn } from '@/ui';
import {
  emptyPlateSize,
  plateSizeError,
  plateSizeInput,
  PlateSizeFields,
  type PlateSizeDraft,
} from '../pieces/PlateSizeFields';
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
import {
  codeProblem,
  ExactCodeInput,
  NOT_PIECE_KIND,
  pieceCardText,
  usePieceCode,
} from './ExactCodeInput';

const PAGE_SIZE = 50;
const EMPTY: PieceCountLine[] = [];

/** Lots the system did not know: card, size (a plate's with its shape), count (and job in İş Emri). */
function AddLotPanel({
  kind,
  perJob,
  jobNo,
  submitting,
  onAdd,
}: {
  /** The tab: its card search finds only Sac or only Boy cards. */
  kind: 'plate' | 'boy';
  perJob: boolean;
  /** A job box's panel: the job is that box's, not typed. */
  jobNo?: string;
  submitting: boolean;
  onAdd: (line: PieceCountLineInput, code: string) => Promise<boolean>;
}) {
  // The card's code, typed in full: exactly that card of this kind, or none.
  const [codeText, setCodeText] = useState('');
  const code = usePieceCode(codeText, kind);
  // A plate's shape and size in mm.
  const [plateSize, setPlateSize] = useState<PlateSizeDraft>(emptyPlateSize);
  // A bar's length in metres (bars read in metres, never mm; sent in mm).
  const [length, setLength] = useState<string | number>('');
  const [quantity, setQuantity] = useState<string | number>('');
  const fixedJob = jobNo;
  const [typedJob, setTypedJob] = useState('');
  const [heat, setHeat] = useState('');
  const card = code.card;
  // The tab's kind: only its cards can be found.
  const bar = kind === 'boy';

  const add = async () => {
    if (!card)
      return notify.warning(codeProblem(code, NOT_PIECE_KIND[kind]) ?? 'Stok kodunu girin');
    const lengthMm = metresToMm(length);
    if (bar && !(Number(lengthMm) > 0)) return notify.warning('Boy (m) girin');
    const wrong = bar ? barMetresProblem(length, card.name) : plateSizeError(plateSize);
    if (wrong) return notify.warning(wrong);
    const ok = await onAdd(
      {
        item: card.id,
        ...(bar ? { width_mm: null, length_mm: String(lengthMm) } : plateSizeInput(plateSize)),
        ...(fixedJob !== undefined
          ? { job_no: fixedJob }
          : perJob
            ? { job_no: typedJob.trim() }
            : {}),
        counted_quantity: quantity === '' ? null : Number(quantity),
        heat_number: heat,
      },
      card.code,
    );
    if (ok) {
      // The next sheet counted is often of the same shape.
      setPlateSize((was) => ({ ...emptyPlateSize(), shape: was.shape }));
      setLength('');
      setQuantity('');
      setHeat('');
    }
  };

  return (
    <Paper withBorder p="sm">
      <Text size="sm" fw={600} mb={6}>
        {kind === 'plate'
          ? 'Sistemde olmayan sac ekle'
          : fixedJob !== undefined
            ? 'Kutuda bulunan, listede olmayan boy'
            : 'Sistemde olmayan boy ekle'}
      </Text>
      <SimpleGrid cols={{ base: 1, sm: 3, md: 5 }} spacing="sm">
        <ExactCodeInput
          label="Stok kodu"
          text={codeText}
          onTextChange={setCodeText}
          code={code}
          describe={pieceCardText}
          excludedMessage={NOT_PIECE_KIND[kind]}
        />
        {bar ? (
          <NumberInput
            label="Boy (m)"
            {...BAR_METRES_INPUT}
            error={barMetresProblem(length, card?.name)}
            value={length}
            onChange={setLength}
          />
        ) : (
          <PlateSizeFields value={plateSize} onChange={setPlateSize} />
        )}
        <NumberInput
          label="Adet"
          min={0}
          allowDecimal={false}
          value={quantity}
          onChange={setQuantity}
        />
        {perJob && fixedJob === undefined ? (
          <TextInput
            label="İş No"
            placeholder="Boş: atanmamış"
            value={typedJob}
            onChange={(e) => setTypedJob(e.currentTarget.value)}
          />
        ) : null}
        <TextInput label="Döküm no" value={heat} onChange={(e) => setHeat(e.currentTarget.value)} />
        <Group align="flex-end">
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
      {card?.missing ? (
        <Text size="xs" c="orange.8" mt={4}>
          Bu kartın parçaları ağırlıksız kalır: {card.missing}
        </Text>
      ) : null}
    </Paper>
  );
}

/**
 * İş Emri's Boy tab: the bar lot lines of one count by job, or of one job box
 * (`jobNo`). (Hammadde types its plates and bars in from the printed föyler.)
 */
export function CountPieceLines({
  countId,
  kind,
  jobNo,
  mode,
}: {
  countId: number;
  /** Sac (plate) or Boy (boy): each is its own tab. */
  kind: 'plate' | 'boy';
  /** İş Emri: one job box's lines ('' = the unassigned stock). */
  jobNo?: string;
  mode: CountMode;
}) {
  const byJob = jobNo !== undefined;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [filters, setFilters] = useState<LineFilters>(NO_FILTERS);
  const lines = useQuery({
    ...stockCountPieceLinesQueryOptions(countId, {
      page,
      page_size: pageSize,
      kind,
      ...(byJob ? { job_no: jobParam(jobNo) } : {}),
      ...filterParams(filters, mode),
    }),
    placeholderData: keepPreviousData,
  });
  const setLines = useCountMutation((rows: PieceCountLineInput[]) =>
    setStockCountPieceLines(countId, rows),
  );
  const remove = useCountMutation((ids: number[]) => removeStockCountPieceLines(countId, ids));

  const saveCounted = async (line: PieceCountLine, value: string | null) => {
    try {
      await setLines.mutateAsync([
        { id: line.id, counted_quantity: value === null ? null : Number(value) },
      ]);
    } catch (error) {
      notify.error(countErrorMessage(error, 'Sayılan adet kaydedilemedi'));
    }
  };

  const addLot = async (line: PieceCountLineInput, code: string) => {
    try {
      await setLines.mutateAsync([line]);
      notify.success(`${code} sayıma eklendi`);
      return true;
    } catch (error) {
      notify.error(countErrorMessage(error, 'Satır eklenemedi'));
      return false;
    }
  };

  const lineLabel = (row: PieceCountLine) => `${row.item_code} ${sizeLabel(row)}`;

  const columns: DataTableColumn<PieceCountLine>[] = [
    ...(mode.perJob
      ? []
      : [
          {
            key: 'location_code',
            header: 'Konum',
            render: (row: PieceCountLine) => <span style={mono}>{row.location_code || '–'}</span>,
          } satisfies DataTableColumn<PieceCountLine>,
        ]),
    {
      key: 'card',
      header: 'Stok Kartı',
      render: (row) => (
        <Stack gap={0}>
          <Group gap={6} wrap="nowrap">
            <Text size="sm" fw={600} style={mono}>
              {row.item_code}
            </Text>
            {row.recount && !mode.showsSystem ? <RecountBadge /> : null}
          </Group>
          <Text size="xs" c="dimmed">
            {row.item_name}
          </Text>
        </Stack>
      ),
    },
    // Bars have no codes, and a job box counts a length as a whole.
    ...(kind === 'boy' && byJob
      ? []
      : [
          {
            key: 'piece_code',
            header: 'Parça Kodu',
            render: (row: PieceCountLine) =>
              row.piece === null ? (
                <StatusBadge color="blue">Yeni</StatusBadge>
              ) : (
                <span style={mono}>{row.piece_code || '–'}</span>
              ),
          } satisfies DataTableColumn<PieceCountLine>,
        ]),
    {
      key: 'size',
      header: 'Ölçü',
      render: (row) => <span style={mono}>{sizeLabel(row)}</span>,
    },
    ...(mode.perJob && !byJob
      ? [
          {
            key: 'job_no',
            header: 'İş No',
            render: (row: PieceCountLine) =>
              row.job_no || (
                <Text span size="sm" c="dimmed">
                  atanmamış
                </Text>
              ),
          } satisfies DataTableColumn<PieceCountLine>,
        ]
      : []),
    ...(mode.showsSystem
      ? [
          {
            key: 'system_quantity',
            header: 'Sistem',
            align: 'right',
            render: (row: PieceCountLine) => formatQuantity(row.system_quantity),
          } satisfies DataTableColumn<PieceCountLine>,
        ]
      : []),
    {
      key: 'counted_quantity',
      header: 'Sayılan',
      align: 'right',
      render: (row) =>
        mode.counting ? (
          <CountedInput
            key={`${row.id}:${row.counted_quantity ?? ''}`}
            integer
            initial={row.counted_quantity === null ? '' : String(row.counted_quantity)}
            label={`Sayılan ${lineLabel(row)}`}
            onSave={(value) => saveCounted(row, value)}
          />
        ) : row.counted_quantity === null ? (
          '-'
        ) : (
          String(row.counted_quantity)
        ),
    },
    ...(mode.showsSystem
      ? [
          {
            key: 'difference',
            header: 'Fark',
            align: 'right',
            render: (row: PieceCountLine) => (
              <Group gap={6} wrap="nowrap" justify="flex-end">
                {row.over_limit ? <OverLimitBadge /> : null}
                <Diff value={row.difference} />
              </Group>
            ),
          } satisfies DataTableColumn<PieceCountLine>,
        ]
      : []),
    ...(mode.posted
      ? [
          {
            key: 'result',
            header: 'Sonuç',
            render: (row: PieceCountLine) => <ResultBadge difference={row.difference} />,
          } satisfies DataTableColumn<PieceCountLine>,
        ]
      : []),
    {
      key: 'kg',
      header: 'Ağırlık',
      align: 'right',
      render: (row) =>
        row.unit_kg === null ? (
          <Tooltip label={missingWeightText(row.kind)} withArrow>
            <span>
              <StatusBadge color="orange">Ağırlık yok</StatusBadge>
            </span>
          </Tooltip>
        ) : row.counted_kg !== null ? (
          `${formatNumber(row.counted_kg, 2)} kg`
        ) : (
          '-'
        ),
    },
    { key: 'heat', header: 'Döküm No', render: (row) => row.heat_number || '-' },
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
            render: (row: PieceCountLine) => (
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
          } satisfies DataTableColumn<PieceCountLine>,
        ]
      : []),
  ];

  return (
    <Stack gap="md">
      {mode.counting ? (
        <AddLotPanel
          kind={kind}
          perJob={mode.perJob}
          jobNo={jobNo}
          submitting={setLines.isPending}
          onAdd={addLot}
        />
      ) : null}
      <DataTable
        columnsKey={byJob ? 'stock-count-job-piece-lines' : 'stock-count-piece-lines'}
        title={kind === 'plate' ? 'Sac' : 'Boy'}
        icon={kind === 'plate' ? 'fas fa-layer-group' : 'fas fa-ruler-horizontal'}
        filters={
          <LineFilterBar
            mode={mode}
            value={filters}
            placeholder="Kod, ad, parça kodu, döküm no…"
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
            ? 'Bu kutuda boy satırı yok'
            : mode.counting
              ? 'Satır yok: İş Kutuları sekmesinden bir kutu açın ya da boy ekleyin'
              : 'Bu sayımda sac / boy satırı yok'
        }
      />
    </Stack>
  );
}
