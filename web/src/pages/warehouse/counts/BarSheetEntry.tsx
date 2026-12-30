import {
  ActionIcon,
  Button,
  Group,
  NumberInput,
  Paper,
  Select,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type KeyboardEvent } from 'react';
import {
  countErrorMessage,
  MAX_LINES_PAGE,
  removeStockCountPieceLines,
  setStockCountPieceLines,
  stockCountPieceLinesQueryOptions,
  useCountMutation,
  type CountSheet,
  type PieceCountLine,
  type PieceCountLineInput,
  type StockCount,
} from '@/api/warehouse/counts';
import { locationLabel } from '@/api/warehouse/locations';
import { sizeLabel } from '@/api/warehouse/pieces';
import { BAR_METRES_INPUT, barMetresProblem, metresToMm, mmToMetres } from '@/lib/format';
import { DataTable, FaIcon, notify, type DataTableColumn } from '@/ui';
import { confirmRemoveLine, CountedBy, type CountMode, mono, RecountBadge } from './countShared';
import { useSheetLocationOptions } from './CountSheets';
import {
  codeProblem,
  ExactCodeInput,
  NOT_PIECE_KIND,
  pieceCardText,
  usePieceCode,
} from './ExactCodeInput';

const EMPTY: PieceCountLine[] = [];

interface Draft {
  id: number | null;
  /** The boy card's code, typed in full. */
  cardCode: string;
  /** Metres, as typed ("2,5"). */
  length: string | number;
  quantity: string | number;
  location: string | null;
}

const blank = (sheet: CountSheet): Draft => ({
  id: null,
  cardCode: '',
  length: '',
  quantity: '',
  location: sheet.location ? String(sheet.location) : null,
});

/**
 * One Boy föyü typed in: card, length in metres (sent in mm), how many, rack.
 * Enter adds the row; the card and rack stay for the next length.
 */
export function BarSheetEntry({
  count,
  sheet,
  mode,
}: {
  count: StockCount;
  sheet: CountSheet;
  mode: CountMode;
}) {
  const [draft, setDraft] = useState<Draft>(() => blank(sheet));
  const lengthRef = useRef<HTMLInputElement>(null);
  const locationOptions = useSheetLocationOptions('boy');
  const lines = useQuery(
    stockCountPieceLinesQueryOptions(count.id, {
      kind: 'boy',
      sheet: sheet.id,
      page_size: MAX_LINES_PAGE,
    }),
  );
  const save = useCountMutation((rows: PieceCountLineInput[]) =>
    setStockCountPieceLines(count.id, rows),
  );
  const remove = useCountMutation((ids: number[]) => removeStockCountPieceLines(count.id, ids));
  const rows = lines.data?.results ?? EMPTY;
  const editing = draft.id !== null;
  const cardCode = usePieceCode(draft.cardCode, 'boy');
  const card = cardCode.card;

  const submit = async () => {
    if (!card) {
      return notify.warning(codeProblem(cardCode, NOT_PIECE_KIND.boy) ?? 'Stok kodunu girin');
    }
    const lengthMm = metresToMm(draft.length);
    if (!(Number(lengthMm) > 0)) return notify.warning('Boy (m) girin');
    const tooLong = barMetresProblem(draft.length, card.name);
    if (tooLong) return notify.warning(tooLong);
    const quantity = Number(draft.quantity);
    if (draft.quantity === '' || !Number.isInteger(quantity) || quantity < 0) {
      return notify.warning('Adet girin');
    }
    const row: PieceCountLineInput = {
      ...(editing ? { id: draft.id! } : { sheet: sheet.id }),
      item: card.id,
      length_mm: String(lengthMm),
      counted_quantity: quantity,
      location: draft.location ? Number(draft.location) : null,
    };
    try {
      await save.mutateAsync([row]);
      const label = card.code;
      notify.success(
        editing
          ? `${label} düzeltildi`
          : `${label} ${sizeLabel({ width_mm: null, length_mm: String(lengthMm) })} girildi`,
      );
      setDraft((was) => (editing ? blank(sheet) : { ...was, id: null, length: '', quantity: '' }));
      setTimeout(() => lengthRef.current?.focus(), 0);
    } catch (error) {
      notify.error(countErrorMessage(error, 'Satır kaydedilemedi'));
    }
  };

  const onEnter = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void submit();
    }
  };

  const edit = (line: PieceCountLine) =>
    setDraft({
      id: line.id,
      cardCode: line.item_code,
      length: mmToMetres(line.length_mm),
      quantity: line.counted_quantity ?? '',
      location: line.location ? String(line.location) : null,
    });

  const lineLabel = (row: PieceCountLine) => `${row.item_code} ${sizeLabel(row)}`;

  const columns: DataTableColumn<PieceCountLine>[] = [
    {
      key: 'card',
      header: 'Stok Kartı',
      render: (row) => (
        <Stack gap={0}>
          <Group gap={6} wrap="nowrap">
            <Text size="sm" fw={600} style={mono}>
              {row.item_code}
            </Text>
            {row.recount ? <RecountBadge /> : null}
          </Group>
          <Text size="xs" c="dimmed">
            {row.item_name}
          </Text>
        </Stack>
      ),
    },
    { key: 'length', header: 'Boy', render: (row) => <span style={mono}>{sizeLabel(row)}</span> },
    {
      key: 'counted_quantity',
      header: 'Adet',
      align: 'right',
      render: (row) => (row.counted_quantity === null ? '-' : String(row.counted_quantity)),
    },
    { key: 'location', header: 'Konum', render: (row) => row.location_code || '–' },
    {
      key: 'counted_by_name',
      header: 'Giren',
      render: (row) => <CountedBy name={row.counted_by_name} at={row.counted_at} />,
    },
    ...(mode.counting
      ? [
          {
            key: 'actions',
            header: '',
            render: (row: PieceCountLine) => (
              <Group gap={2} wrap="nowrap" justify="flex-end">
                <Tooltip label="Düzelt" withArrow>
                  <ActionIcon
                    variant="subtle"
                    aria-label={`${lineLabel(row)} düzelt`}
                    onClick={() => edit(row)}
                  >
                    <FaIcon icon="fas fa-pen" />
                  </ActionIcon>
                </Tooltip>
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
              </Group>
            ),
          } satisfies DataTableColumn<PieceCountLine>,
        ]
      : []),
  ];

  return (
    <Stack gap="md">
      <Text fw={600}>
        Boy föyü {sheet.number} · {locationLabel(sheet)}
      </Text>
      {mode.counting ? (
        <Paper withBorder p="sm">
          <Stack gap="xs">
            <Group gap="sm" align="flex-end" wrap="wrap">
              <div style={{ width: 320 }}>
                <ExactCodeInput
                  label="Stok kodu"
                  text={draft.cardCode}
                  onTextChange={(text) => setDraft((d) => ({ ...d, cardCode: text }))}
                  code={cardCode}
                  describe={pieceCardText}
                  excludedMessage={NOT_PIECE_KIND.boy}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    // On to the length once the code is a whole boy code.
                    if (card) lengthRef.current?.focus();
                  }}
                />
              </div>
              <NumberInput
                ref={lengthRef}
                label="Boy (m)"
                w={110}
                {...BAR_METRES_INPUT}
                error={Boolean(barMetresProblem(draft.length, card?.name))}
                value={draft.length}
                onChange={(length) => setDraft((d) => ({ ...d, length }))}
                onKeyDown={onEnter}
              />
              <NumberInput
                label="Adet"
                w={90}
                min={0}
                allowDecimal={false}
                hideControls
                value={draft.quantity}
                onChange={(quantity) => setDraft((d) => ({ ...d, quantity }))}
                onKeyDown={onEnter}
              />
              <Select
                label="Konum"
                placeholder="Yok"
                searchable
                clearable
                w={170}
                data={locationOptions}
                value={draft.location}
                onChange={(location) => setDraft((d) => ({ ...d, location }))}
              />
              <Button
                leftSection={<FaIcon icon={editing ? 'fas fa-check' : 'fas fa-plus'} />}
                loading={save.isPending}
                onClick={() => void submit()}
              >
                {editing ? 'Kaydet' : 'Ekle'}
              </Button>
              {editing ? (
                <Button variant="default" onClick={() => setDraft(blank(sheet))}>
                  Vazgeç
                </Button>
              ) : null}
            </Group>
            {card?.missing ? (
              <Text size="xs" c="orange.8">
                Bu kartın parçaları ağırlıksız kalır: {card.missing}
              </Text>
            ) : null}
          </Stack>
        </Paper>
      ) : null}

      <DataTable
        columnsKey="stock-count-bar-sheet-lines"
        title={`Föy ${sheet.number} satırları (${rows.length})`}
        icon="fas fa-list"
        data={rows}
        columns={columns}
        getRowId={(row) => String(row.id)}
        loading={lines.isFetching}
        rowStyle={(row) =>
          row.id === draft.id ? { background: 'var(--mantine-color-yellow-light)' } : undefined
        }
        extraData={draft.id}
        emptyMessage="Bu föyden henüz satır girilmedi"
      />
    </Stack>
  );
}
