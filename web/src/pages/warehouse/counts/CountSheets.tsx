import {
  ActionIcon,
  Button,
  Group,
  NumberInput,
  Select,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  countErrorMessage,
  createCountSheet,
  removeCountSheet,
  sheetKey,
  useCountMutation,
  type CountSheet,
  type CountSheetInput,
  type StockCount,
} from '@/api/warehouse/counts';
import { locationLabel, locationOptionsQueryOptions } from '@/api/warehouse/locations';
import { formatDateTime } from '@/lib/format';
import {
  confirm,
  DataTable,
  FaIcon,
  FormModal,
  notify,
  PaperPrintCopy,
  usePaperPrint,
  type DataTableColumn,
} from '@/ui';
import { BarSheetEntry } from './BarSheetEntry';
import { type CountMode, mono } from './countShared';
import { PlateSheetEntry } from './PlateSheetEntry';
import { BarSheetReport, PlateSheetReport } from './SheetPrint';
import { CountPartBar, partMode, partStatus, PartStatusBadge } from './CountPartBar';

type SheetKind = 'plate' | 'boy';

/** The address key of the föy being typed in: ?foy=<id>. */
export const SHEET_PARAM = 'foy';

const MAX_CODES = 500;
const DEFAULT_BAR_ROWS = 25;

const KIND_TEXT: Record<SheetKind, { title: string; one: string }> = {
  plate: { title: 'Sac Föyleri', one: 'Sac föyü' },
  boy: { title: 'Boy Föyleri', one: 'Boy föyü' },
};

/** Active locations for plates / bars, as Select options. */
export function useSheetLocationOptions(kind: SheetKind) {
  const locations = useQuery(locationOptionsQueryOptions(kind));
  return useMemo(
    () =>
      (locations.data ?? [])
        .filter((l) => l.is_active && l.inventories.includes(kind))
        .map((l) => ({ value: String(l.id), label: l.name ? `${l.code} · ${l.name}` : l.code })),
    [locations.data, kind],
  );
}

/** "S27-00001 – S27-00050", or '–'. */
export function codeRange(sheet: Pick<CountSheet, 'codes'>): string {
  if (!sheet.codes.length) return '–';
  const first = sheet.codes[0]!;
  const last = sheet.codes[sheet.codes.length - 1]!;
  return first === last ? first : `${first} – ${last}`;
}

/** The count date's year and the next (a count at the turn of the year opens S27 codes). */
function codeYears(count: StockCount): number[] {
  const year = Number.parseInt(count.counted_on.slice(0, 4), 10) || new Date().getFullYear();
  return [year, year + 1];
}

function NewSheetModal({
  count,
  kind,
  submitting,
  onClose,
  onSubmit,
}: {
  count: StockCount;
  kind: SheetKind;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (data: CountSheetInput) => void;
}) {
  const years = codeYears(count);
  const [codeCount, setCodeCount] = useState<string | number>(50);
  const [year, setYear] = useState<string>(String(years[0]));
  const [rows, setRows] = useState<string | number>(DEFAULT_BAR_ROWS);
  const [location, setLocation] = useState<string | null>(null);
  const locationOptions = useSheetLocationOptions(kind);
  const plate = kind === 'plate';

  return (
    <FormModal
      opened
      onClose={onClose}
      title={plate ? 'Yeni Sac Föyü' : 'Yeni Boy Föyü'}
      icon={plate ? 'fas fa-layer-group' : 'fas fa-ruler-horizontal'}
      submitLabel="Föyü Aç"
      submitting={submitting}
      onSubmit={(event) => {
        event.preventDefault();
        if (plate) {
          const n = Number(codeCount);
          if (!Number.isInteger(n) || n < 1 || n > MAX_CODES) {
            notify.warning(`Adet 1 ile ${MAX_CODES} arasında olmalı`);
            return;
          }
          onSubmit({
            kind,
            code_count: n,
            code_year: Number(year),
            ...(location ? { location: Number(location) } : {}),
          });
        } else {
          const n = Number(rows);
          onSubmit({
            kind,
            rows: Number.isInteger(n) && n > 0 ? n : DEFAULT_BAR_ROWS,
            ...(location ? { location: Number(location) } : {}),
          });
        }
      }}
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {plate
            ? 'Föy, satır sayısı kadar sac kodu ayırır ve her satıra bir kod basar. Kodu olmayan saca föydeki kod yazılır; kodu olan sacın kodu "Mevcut kod" sütununa yazılır.'
            : 'Föy boş satırlarla basılır: her satıra malzeme, boy (m), adet ve raf yazılır.'}
        </Text>
        {plate ? (
          <>
            <NumberInput
              label="Adet"
              description={`Ayrılacak sac kodu (1–${MAX_CODES})`}
              withAsterisk
              min={1}
              max={MAX_CODES}
              allowDecimal={false}
              value={codeCount}
              onChange={setCodeCount}
            />
            <Select
              label="Kod yılı"
              description="Yeni yıl sayımında sonraki yılın kodları (ör. S27) seçilebilir"
              allowDeselect={false}
              data={years.map((y) => ({
                value: String(y),
                label: `${y} (S${String(y).slice(2)}-…)`,
              }))}
              value={year}
              onChange={(value) => setYear(value ?? String(years[0]))}
            />
          </>
        ) : (
          <NumberInput
            label="Satır sayısı"
            min={1}
            max={200}
            allowDecimal={false}
            value={rows}
            onChange={setRows}
          />
        )}
        <Select
          label={plate ? 'Sac konumu' : 'Boy konumu'}
          description="Föyün rafı; girişte satırların varsayılan konumu"
          placeholder="Seçilmedi"
          searchable
          clearable
          data={locationOptions}
          value={location}
          onChange={setLocation}
        />
      </Stack>
    </FormModal>
  );
}

/**
 * Sac / Boy (Hammadde): the printed föyler of the count. Open one, print it,
 * and type it in when it comes back from the floor.
 */
export function CountSheets({
  count,
  kind,
  mode,
}: {
  count: StockCount;
  kind: SheetKind;
  mode: CountMode;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [printSheet, setPrintSheet] = useState<CountSheet | null>(null);
  const { printing, print } = usePaperPrint(
    printSheet ? `${KIND_TEXT[kind].one}-${count.number}-${printSheet.number}` : undefined,
  );
  const create = useCountMutation((data: CountSheetInput) => createCountSheet(count.id, data));
  const remove = useCountMutation((sheetId: number) => removeCountSheet(count.id, sheetId));
  const sheets = useMemo(
    () => (count.sheets ?? []).filter((s) => s.kind === kind),
    [count.sheets, kind],
  );
  const chosenId = Number.parseInt(searchParams.get(SHEET_PARAM) ?? '', 10);
  const chosen = sheets.find((s) => s.id === chosenId) ?? null;
  const choose = (id: number | null) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set(SHEET_PARAM, String(id));
        else next.delete(SHEET_PARAM);
        return next;
      },
      { replace: true },
    );

  const doCreate = async (data: CountSheetInput) => {
    try {
      const updated = await create.mutateAsync(data);
      const made = (updated.sheets ?? []).filter((s) => s.kind === kind).at(-1);
      setCreating(false);
      if (made) {
        notify.success(
          kind === 'plate'
            ? `Sac föyü ${made.number} açıldı: ${codeRange(made)}`
            : `Boy föyü ${made.number} açıldı`,
        );
        choose(made.id);
      }
    } catch (error) {
      notify.error(countErrorMessage(error, 'Föy açılamadı'));
    }
  };

  const doRemove = async (sheet: CountSheet) => {
    const ok = await confirm({
      title: 'Föyü Sil',
      icon: 'fas fa-trash',
      message:
        kind === 'plate'
          ? `Sac föyü ${sheet.number} silinecek; ayrılan kodlar (${codeRange(sheet)}) kullanılmadan kalır. Devam edilsin mi?`
          : `Boy föyü ${sheet.number} silinecek. Devam edilsin mi?`,
      confirmLabel: 'Evet, Sil',
      cancelLabel: 'Vazgeç',
      danger: true,
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(sheet.id);
      notify.success(`Föy ${sheet.number} silindi`);
      if (chosen?.id === sheet.id) choose(null);
    } catch (error) {
      notify.error(countErrorMessage(error, 'Föy silinemedi'));
    }
  };

  const doPrint = (sheet: CountSheet) => {
    setPrintSheet(sheet);
    print();
  };

  const columns: DataTableColumn<CountSheet>[] = [
    {
      key: 'number',
      header: 'Föy No',
      render: (row) => (
        <Text size="sm" fw={600} style={mono}>
          {row.number}
        </Text>
      ),
    },
    { key: 'location', header: 'Konum', render: (row) => locationLabel(row) },
    ...(kind === 'plate'
      ? [
          {
            key: 'codes',
            header: 'Kod Aralığı',
            render: (row: CountSheet) => <span style={mono}>{codeRange(row)}</span>,
          } satisfies DataTableColumn<CountSheet>,
          {
            key: 'used',
            header: 'Kullanılan',
            align: 'right',
            render: (row: CountSheet) => `${row.used_codes} / ${row.codes.length}`,
          } satisfies DataTableColumn<CountSheet>,
        ]
      : [
          {
            key: 'rows',
            header: 'Basılan Satır',
            align: 'right',
            render: (row: CountSheet) => row.rows,
          } satisfies DataTableColumn<CountSheet>,
        ]),
    { key: 'line_count', header: 'Girilen Satır', align: 'right' },
    {
      key: 'part',
      header: 'Onay',
      render: (row) =>
        row.line_count ? <PartStatusBadge status={partStatus(count, sheetKey(row.id))} /> : null,
    },
    {
      key: 'created_by_name',
      header: 'Oluşturan',
      render: (row) => `${row.created_by_name || '-'} · ${formatDateTime(row.created_at)}`,
    },
    {
      key: 'actions',
      header: '',
      render: (row) => {
        const used = row.line_count > 0 || row.used_codes > 0;
        return (
          <Group gap={4} wrap="nowrap" justify="flex-end">
            <Button
              size="compact-xs"
              variant="default"
              leftSection={<FaIcon icon="fas fa-print" />}
              aria-label={`Föy ${row.number} yazdır`}
              onClick={(event) => {
                event.stopPropagation();
                doPrint(row);
              }}
            >
              Yazdır
            </Button>
            <Button
              size="compact-xs"
              variant={chosen?.id === row.id ? 'filled' : 'light'}
              leftSection={<FaIcon icon="fas fa-keyboard" />}
              aria-label={`Föy ${row.number} gir`}
              onClick={(event) => {
                event.stopPropagation();
                choose(chosen?.id === row.id ? null : row.id);
              }}
            >
              {mode.counting ? 'Gir' : 'Satırlar'}
            </Button>
            {mode.counting ? (
              <Tooltip label={used ? 'Föyden satır girilmiş; silinemez' : 'Föyü sil'} withArrow>
                <span>
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    disabled={used}
                    aria-label={`Föy ${row.number} sil`}
                    onClick={(event) => {
                      event.stopPropagation();
                      void doRemove(row);
                    }}
                  >
                    <FaIcon icon="fas fa-trash" />
                  </ActionIcon>
                </span>
              </Tooltip>
            ) : null}
          </Group>
        );
      },
    },
  ];

  return (
    <Stack gap="md">
      <DataTable
        columnsKey={kind === 'plate' ? 'stock-count-plate-sheets' : 'stock-count-bar-sheets'}
        title={KIND_TEXT[kind].title}
        icon={kind === 'plate' ? 'fas fa-layer-group' : 'fas fa-ruler-horizontal'}
        toolbar={
          mode.counting ? (
            <Button
              size="xs"
              leftSection={<FaIcon icon="fas fa-plus" />}
              onClick={() => setCreating(true)}
            >
              {kind === 'plate' ? 'Yeni Sac Föyü' : 'Yeni Boy Föyü'}
            </Button>
          ) : undefined
        }
        data={sheets}
        columns={columns}
        getRowId={(row) => String(row.id)}
        onRowClick={(row) => choose(chosen?.id === row.id ? null : row.id)}
        rowStyle={(row) =>
          row.id === chosen?.id ? { background: 'var(--mantine-color-red-light)' } : undefined
        }
        extraData={chosen?.id}
        emptyMessage={
          mode.counting
            ? `Henüz föy yok: "${kind === 'plate' ? 'Yeni Sac Föyü' : 'Yeni Boy Föyü'}" ile açıp yazdırın`
            : 'Bu sayımda föy yok'
        }
      />

      {chosen ? (
        <>
          <CountPartBar
            count={count}
            partKey={sheetKey(chosen.id)}
            label={`${KIND_TEXT[kind].one} ${chosen.number}`}
            lines={chosen.line_count}
            counted={chosen.counted_count}
            mode={mode}
          />
          {kind === 'plate' ? (
            <PlateSheetEntry
              key={chosen.id}
              count={count}
              sheet={chosen}
              mode={partMode(mode, partStatus(count, sheetKey(chosen.id)))}
            />
          ) : (
            <BarSheetEntry
              key={chosen.id}
              count={count}
              sheet={chosen}
              mode={partMode(mode, partStatus(count, sheetKey(chosen.id)))}
            />
          )}
        </>
      ) : null}

      {creating ? (
        <NewSheetModal
          count={count}
          kind={kind}
          submitting={create.isPending}
          onClose={() => setCreating(false)}
          onSubmit={(data) => void doCreate(data)}
        />
      ) : null}
      {printing && printSheet ? (
        <PaperPrintCopy>
          <div data-testid="count-sheet-print">
            {kind === 'plate' ? (
              <PlateSheetReport count={count} sheet={printSheet} printedAt={new Date()} />
            ) : (
              <BarSheetReport count={count} sheet={printSheet} printedAt={new Date()} />
            )}
          </div>
        </PaperPrintCopy>
      ) : null}
    </Stack>
  );
}
