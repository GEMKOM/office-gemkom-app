import {
  ActionIcon,
  Badge,
  Button,
  Group,
  Paper,
  ScrollArea,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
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
import {
  pieceCardFromSearch,
  pieceKeys,
  searchPieceCards,
  sizeLabel,
} from '@/api/warehouse/pieces';
import { DataTable, FaIcon, notify, SelectRemote, StatusBadge, type DataTableColumn } from '@/ui';
import {
  emptyPlateSize,
  isBlankPlateSize,
  plateSizeError,
  plateSizeInput,
  plateSizeOf,
  PlateSizeFields,
  type PlateSizeDraft,
} from '../pieces/PlateSizeFields';
import { confirmRemoveLine, CountedBy, type CountMode, mono, RecountBadge } from './countShared';
import { codeRange, useSheetLocationOptions } from './CountSheets';

const EMPTY: PieceCountLine[] = [];

/** The code a line stands for: the reserved one, else the sheet's own. */
const lineCode = (line: PieceCountLine) => line.code || line.piece_code || '';

interface Draft {
  /** The line being corrected; null = a new entry. */
  id: number | null;
  code: string;
  card: string | null;
  /** The picked card's label (a corrected line's card before any search). */
  cardLabel: string | null;
  size: PlateSizeDraft;
  heat: string;
  location: string | null;
}

const blank = (sheet: CountSheet, shape = emptyPlateSize().shape): Draft => ({
  id: null,
  code: '',
  card: null,
  cardLabel: null,
  size: { ...emptyPlateSize(), shape },
  heat: '',
  location: sheet.location ? String(sheet.location) : null,
});

/**
 * One Sac föyü typed in by the office, row by row: the code on the paper (the
 * sheet's own S-code, or the föy's reserved code written on a new sheet), its
 * card, size, şarj no and rack. Enter in any field adds the row and goes back
 * to the code.
 */
export function PlateSheetEntry({
  count,
  sheet,
  mode,
}: {
  count: StockCount;
  sheet: CountSheet;
  mode: CountMode;
}) {
  const [draft, setDraft] = useState<Draft>(() => blank(sheet));
  const codeRef = useRef<HTMLInputElement>(null);
  const locationOptions = useSheetLocationOptions('plate');
  const lines = useQuery(
    stockCountPieceLinesQueryOptions(count.id, {
      kind: 'plate',
      sheet: sheet.id,
      page_size: MAX_LINES_PAGE,
    }),
  );
  const save = useCountMutation((rows: PieceCountLineInput[]) =>
    setStockCountPieceLines(count.id, rows),
  );
  const remove = useCountMutation((ids: number[]) => removeStockCountPieceLines(count.id, ids));
  const rows = lines.data?.results ?? EMPTY;
  const reserved = useMemo(() => new Set(sheet.codes), [sheet.codes]);
  const unused = useMemo(() => {
    const used = new Set(rows.map(lineCode));
    return sheet.codes.filter((c) => !used.has(c));
  }, [rows, sheet.codes]);

  const editing = draft.id !== null;
  const code = draft.code.trim().toUpperCase();
  const isReserved = reserved.has(code);
  const card = draft.card ? pieceCardFromSearch(draft.card) : undefined;

  const submit = async () => {
    if (!editing && !code) {
      notify.warning('Sac kodunu girin');
      codeRef.current?.focus();
      return;
    }
    // A new sheet (a reserved code) needs its card and size; a sheet the system knows
    // keeps its own unless the paper corrects them.
    const needsAll = editing || isReserved;
    if (needsAll && !draft.card) return notify.warning('Stok kartı seçin');
    const sized = needsAll || !isBlankPlateSize(draft.size);
    const wrong = sized ? plateSizeError(draft.size) : null;
    if (wrong) return notify.warning(wrong);
    const row: PieceCountLineInput = {
      ...(editing ? { id: draft.id! } : { code, sheet: sheet.id, counted_quantity: 1 }),
      ...(draft.card ? { item: Number(draft.card) } : {}),
      ...(sized ? plateSizeInput(draft.size) : {}),
      ...(editing || draft.heat.trim() ? { heat_number: draft.heat.trim() } : {}),
      ...(editing || draft.location
        ? { location: draft.location ? Number(draft.location) : null }
        : {}),
    };
    try {
      await save.mutateAsync([row]);
      notify.success(editing ? `${code || 'Satır'} düzeltildi` : `${code} girildi`);
      setDraft((was) => ({ ...blank(sheet, was.size.shape), location: was.location }));
      setTimeout(() => codeRef.current?.focus(), 0);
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

  const edit = (line: PieceCountLine) => {
    setDraft({
      id: line.id,
      code: lineCode(line),
      card: String(line.item),
      cardLabel: `${line.item_code} — ${line.item_name}`,
      size: plateSizeOf(line),
      heat: line.heat_number,
      location: line.location ? String(line.location) : null,
    });
  };

  const columns: DataTableColumn<PieceCountLine>[] = [
    {
      key: 'code',
      header: 'Kod',
      render: (row) => (
        <Group gap={6} wrap="nowrap">
          <span style={mono}>{lineCode(row) || '–'}</span>
          {row.piece === null ? <StatusBadge color="blue">Yeni</StatusBadge> : null}
          {row.recount ? <RecountBadge /> : null}
        </Group>
      ),
    },
    {
      key: 'card',
      header: 'Stok Kartı',
      render: (row) => (
        <Stack gap={0}>
          <Text size="sm" fw={600} style={mono}>
            {row.item_code}
          </Text>
          <Text size="xs" c="dimmed">
            {row.item_name}
          </Text>
        </Stack>
      ),
    },
    { key: 'size', header: 'Ölçü', render: (row) => <span style={mono}>{sizeLabel(row)}</span> },
    { key: 'heat', header: 'Şarj No', render: (row) => row.heat_number || '-' },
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
                    aria-label={`${lineCode(row)} düzelt`}
                    onClick={() => edit(row)}
                  >
                    <FaIcon icon="fas fa-pen" />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label="Satırı kaldır" withArrow>
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    aria-label={`${lineCode(row)} satırını kaldır`}
                    onClick={() =>
                      void confirmRemoveLine(
                        lineCode(row) || row.item_code,
                        row.counted_quantity,
                        () => remove.mutateAsync([row.id]),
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
        Sac föyü {sheet.number} · {locationLabel(sheet)} · {codeRange(sheet)}
      </Text>
      {mode.counting ? (
        <Paper withBorder p="sm">
          <Stack gap="xs">
            <Group gap="sm" align="flex-end" wrap="wrap">
              <TextInput
                ref={codeRef}
                label="Kod"
                description={
                  editing
                    ? 'Düzeltilen satır'
                    : code
                      ? isReserved
                        ? 'Föyün kodu: yeni sac'
                        : 'Mevcut kod: sistemdeki sac'
                      : 'Mevcut kod ya da föydeki kod'
                }
                placeholder="S26-00001"
                w={150}
                disabled={editing}
                style={mono}
                value={draft.code}
                onChange={(e) => {
                  const value = e.currentTarget.value.toUpperCase();
                  setDraft((d) => ({ ...d, code: value }));
                }}
                onKeyDown={onEnter}
              />
              <div style={{ width: 300 }}>
                <SelectRemote
                  label="Stok kartı"
                  description={isReserved || editing ? undefined : 'Boş: sistemdeki kart'}
                  placeholder="Sac kartı ara…"
                  minSearchLength={2}
                  queryKey={pieceKeys.cardSearch}
                  search={(term, signal) => searchPieceCards(term, signal, 'plate')}
                  initialOptions={
                    draft.card && draft.cardLabel
                      ? [{ value: draft.card, label: draft.cardLabel }]
                      : undefined
                  }
                  value={draft.card}
                  onChange={(value, option) =>
                    setDraft((d) => ({ ...d, card: value, cardLabel: option?.label ?? null }))
                  }
                />
              </div>
              <Group gap="sm" align="flex-end" wrap="nowrap" onKeyDown={onEnter}>
                <PlateSizeFields
                  value={draft.size}
                  width={120}
                  onChange={(size) => setDraft((d) => ({ ...d, size }))}
                />
              </Group>
              <TextInput
                label="Şarj no"
                w={130}
                value={draft.heat}
                onChange={(e) => {
                  const heat = e.currentTarget.value;
                  setDraft((d) => ({ ...d, heat }));
                }}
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
              <Group gap="xs">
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
            </Group>
            {card?.missing ? (
              <Text size="xs" c="orange.8">
                Bu kartın parçaları ağırlıksız kalır: {card.missing}
              </Text>
            ) : null}
          </Stack>
        </Paper>
      ) : null}

      <Paper withBorder p="sm">
        <Stack gap={6}>
          <Text size="sm" fw={600}>
            Kullanılmayan kodlar ({unused.length} / {sheet.codes.length})
          </Text>
          {unused.length ? (
            <ScrollArea.Autosize mah={110} type="auto">
              <Group gap={4} aria-label="Kullanılmayan kodlar">
                {unused.map((c) => (
                  <Badge
                    key={c}
                    variant="outline"
                    color="gray"
                    style={{ ...mono, cursor: mode.counting ? 'pointer' : undefined }}
                    onClick={
                      mode.counting && !editing
                        ? () => {
                            setDraft((d) => ({ ...d, code: c }));
                            codeRef.current?.focus();
                          }
                        : undefined
                    }
                  >
                    {c}
                  </Badge>
                ))}
              </Group>
            </ScrollArea.Autosize>
          ) : (
            <Text size="sm" c="dimmed">
              Föyün bütün kodları girildi.
            </Text>
          )}
        </Stack>
      </Paper>

      <DataTable
        columnsKey="stock-count-plate-sheet-lines"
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
