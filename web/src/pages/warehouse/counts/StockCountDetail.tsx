import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  MultiSelect,
  Paper,
  Progress,
  Select,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
} from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { itemCategoriesQueryOptions } from '@/api/procurement/items';
import {
  cancelStockCount,
  countErrorMessage,
  fetchAllCountLines,
  postStockCount,
  prefillStockCount,
  recountStockCount,
  stockCountQueryOptions,
  submitStockCount,
  useCountMutation,
  type PrefillInput,
  type StockCount,
  type StockCountFamily,
} from '@/api/warehouse/counts';
import { locationOptionsQueryOptions } from '@/api/warehouse/locations';
import { formatDate, formatDateTime, formatNumber } from '@/lib/format';
import {
  confirm,
  FaIcon,
  FormModal,
  notify,
  PageHeader,
  PaperPrintCopy,
  StatusBadge,
  usePaperPrint,
} from '@/ui';
import { CountCardLines } from './CountCardLines';
import { CountPieceLines } from './CountPieceLines';
import { countSheetRows, exportCountExcel, type CountSheetRow } from './countSheet';
import { CountSheetReport } from './CountSheetReport';
import { canWriteCounts, countMode, locationsText, STATUS_COLOR } from './countShared';

// Families whose cards are counted: stocked cards (normal / review) and plate / bar.
const COUNTED_CLASSES = new Set(['normal', 'review', 'plate', 'boy']);

function PrefillModal({
  count,
  onClose,
  onSubmit,
  submitting,
}: {
  count: StockCount;
  onClose: () => void;
  onSubmit: (data: PrefillInput) => void;
  submitting: boolean;
}) {
  const perJob = count.warehouse_code === 'IS_EMRI';
  const categories = useQuery(itemCategoriesQueryOptions());
  const locations = useQuery(locationOptionsQueryOptions('all'));
  const [locationIds, setLocationIds] = useState<string[]>(() =>
    count.locations.map((l) => String(l.id)),
  );
  const [category, setCategory] = useState<string | null>(null);
  const [prefix, setPrefix] = useState('');
  const [jobNo, setJobNo] = useState('');
  const [cards, setCards] = useState(true);
  const [pieces, setPieces] = useState(true);
  const categoryOptions = useMemo(
    () =>
      (categories.data ?? [])
        .filter((c) => COUNTED_CLASSES.has(String(c.material_class)))
        .map((c) => ({ value: c.code, label: `${c.code} — ${c.name}` })),
    [categories.data],
  );
  const locationOptions = useMemo(() => {
    const options = (locations.data ?? [])
      .filter((l) => l.is_active)
      .map((l) => ({ value: String(l.id), label: l.name ? `${l.code} · ${l.name}` : l.code }));
    // The count's own locations stay pickable even before the list loads.
    for (const l of count.locations) {
      if (!options.some((o) => o.value === String(l.id))) {
        options.push({ value: String(l.id), label: l.name ? `${l.code} · ${l.name}` : l.code });
      }
    }
    return options;
  }, [locations.data, count.locations]);

  return (
    <FormModal
      opened
      onClose={onClose}
      title="Bakiyelerden Doldur"
      icon="fas fa-fill-drip"
      submitLabel="Doldur"
      submitting={submitting}
      onSubmit={(event) => {
        event.preventDefault();
        if (!cards && !pieces) {
          notify.warning('Stok kartları ya da Sac / Boy seçin');
          return;
        }
        onSubmit({
          location_ids: locationIds.map(Number),
          ...(category ? { category_code: category } : {}),
          ...(prefix.trim() ? { code_prefix: prefix.trim() } : {}),
          ...(perJob && jobNo.trim() ? { job_no: jobNo.trim() } : {}),
          cards,
          pieces,
        });
      }}
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          Seçilen konumlarda bakiyesi olan her kart ve her sac / boy lotu için sayılan miktarı boş
          bir satır eklenir. Sayımda olan satırlar yerinde kalır.
        </Text>
        <MultiSelect
          label="Konumlar"
          placeholder={locationIds.length ? undefined : 'Boş: tüm depo'}
          searchable
          clearable
          data={locationOptions}
          value={locationIds}
          onChange={setLocationIds}
        />
        <Select
          label="Aile"
          placeholder="Tümü"
          searchable
          clearable
          limit={50}
          data={categoryOptions}
          value={category}
          onChange={setCategory}
        />
        <TextInput
          label="Kod öneki"
          placeholder="Örn. 0018 0012"
          value={prefix}
          onChange={(e) => setPrefix(e.currentTarget.value)}
        />
        {perJob ? (
          <TextInput
            label="İş No"
            placeholder="Boş: tüm işler"
            value={jobNo}
            onChange={(e) => setJobNo(e.currentTarget.value)}
          />
        ) : null}
        <Group gap="lg">
          <Checkbox
            label="Stok kartları"
            checked={cards}
            onChange={(e) => setCards(e.currentTarget.checked)}
          />
          <Checkbox
            label="Sac / Boy"
            checked={pieces}
            onChange={(e) => setPieces(e.currentTarget.checked)}
          />
        </Group>
      </Stack>
    </FormModal>
  );
}

/** Who did what so far: created, handed in, posted. */
/**
 * One warehouse is counted family by family, each at its own computer: pick the
 * family here (kept in the address, so a computer can stay on its family) and
 * see how far every family has got.
 */
const KIND_LABEL = { cards: 'Stok kartı', plate: 'Sac', boy: 'Boy' } as const;

function FamilyPicker({
  count,
  family,
  onChange,
  canAdd,
  adding,
  onAdd,
}: {
  count: StockCount;
  family: string;
  onChange: (code: string) => void;
  /** Sayımda, with warehouse rights: a family not on the count yet can be added. */
  canAdd: boolean;
  adding: string | null;
  onAdd: (f: StockCountFamily) => void;
}) {
  const families = count.families ?? [];
  if (!families.length) return null;
  const label = (f: StockCountFamily) => `${f.code} ${f.name}`.trim() || 'Ailesiz';
  const chosen = families.find((f) => f.code === family);
  return (
    <Paper withBorder p="sm">
      <Stack gap="xs">
        <Group gap="sm" align="flex-end">
          <Select
            label="Aile"
            description="Her bilgisayar kendi ailesini sayar; kontrole gönderme tüm depo için tek adımdır."
            placeholder="Tüm aileler"
            data={families.map((f) => ({
              value: f.code,
              label: f.lines
                ? `${label(f)} · ${f.counted}/${f.lines}`
                : `${label(f)} · sayıma eklenmedi`,
            }))}
            value={family || null}
            onChange={(value) => onChange(value ?? '')}
            clearable
            searchable
            w={420}
          />
        </Group>
        {chosen && !chosen.lines && canAdd ? (
          <Alert color="blue" icon={<FaIcon icon="fas fa-plus-circle" />}>
            <Group justify="space-between" gap="sm">
              <Text size="sm">
                {label(chosen)} henüz bu sayımda değil ({chosen.stock_rows} stok satırı).
              </Text>
              <Button
                size="xs"
                leftSection={<FaIcon icon="fas fa-plus" />}
                loading={adding === chosen.code}
                onClick={() => onAdd(chosen)}
              >
                Bu aileyi sayıma ekle
              </Button>
            </Group>
          </Alert>
        ) : null}
        <Table withTableBorder verticalSpacing={4} fz="sm" aria-label="Aile ilerlemesi">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Aile</Table.Th>
              <Table.Th>Tür</Table.Th>
              <Table.Th ta="right">Sayılan</Table.Th>
              <Table.Th w="40%">İlerleme</Table.Th>
              <Table.Th ta="right">Tekrar</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {families.map((f) => {
              const done = f.lines > 0 && f.counted === f.lines;
              return (
                <Table.Tr
                  key={f.code}
                  onClick={() => onChange(f.code === family ? '' : f.code)}
                  style={{ cursor: 'pointer' }}
                  bg={f.code === family ? 'var(--mantine-color-red-light)' : undefined}
                >
                  <Table.Td>{label(f)}</Table.Td>
                  <Table.Td>{KIND_LABEL[f.kind] ?? f.kind}</Table.Td>
                  <Table.Td ta="right">
                    {f.lines ? (
                      `${f.counted} / ${f.lines}`
                    ) : (
                      <Text span size="sm" c="dimmed">
                        eklenmedi
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>
                    {f.lines ? (
                      <Progress
                        value={(f.counted / f.lines) * 100}
                        color={done ? 'green' : undefined}
                        aria-label={`${label(f)} ilerlemesi`}
                      />
                    ) : canAdd ? (
                      <Button
                        size="compact-xs"
                        variant="light"
                        leftSection={<FaIcon icon="fas fa-plus" />}
                        loading={adding === f.code}
                        onClick={(event) => {
                          event.stopPropagation();
                          onAdd(f);
                        }}
                      >
                        Ekle ({f.stock_rows})
                      </Button>
                    ) : null}
                  </Table.Td>
                  <Table.Td ta="right">{f.recount || '–'}</Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </Stack>
    </Paper>
  );
}

/** The tab of a family's lines ('cards' when none is chosen). */
function familyKind(count: StockCount, family: string): string {
  return count.families?.find((f) => f.code === family)?.kind ?? 'cards';
}

/** " (counted/lines)" of a tab, from the families on the count. */
function kindProgress(count: StockCount, kind: StockCountFamily['kind']): string {
  const rows = (count.families ?? []).filter((f) => f.kind === kind && f.lines);
  if (!rows.length) return '';
  const lines = rows.reduce((n, f) => n + f.lines, 0);
  const counted = rows.reduce((n, f) => n + f.counted, 0);
  return ` (${counted}/${lines})`;
}

function CountTrail({ count }: { count: StockCount }) {
  const steps = [
    { label: 'Oluşturan', name: count.created_by_name, at: count.created_at },
    { label: 'Kontrole gönderen', name: count.submitted_by_name, at: count.submitted_at },
    { label: 'İşleyen', name: count.posted_by_name, at: count.posted_at },
  ].filter((s) => s.at);
  return (
    <Group gap="lg">
      {steps.map((s) => (
        <Text key={s.label} size="sm" c="dimmed">
          {s.label}: <b>{s.name || '-'}</b> · {formatDateTime(s.at)}
        </Text>
      ))}
    </Group>
  );
}

export interface StockCountDetailProps {
  countId: number;
}

/** One count: header, the Stok Kartları and Sac / Boy tabs, and the step its status allows. */
export function StockCountDetail({ countId }: StockCountDetailProps) {
  const count = useQuery(stockCountQueryOptions(countId));
  // null until a tab is clicked: then the chosen family's kind decides (a link with ?aile=0100 opens Sac).
  const [tab, setTab] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const family = searchParams.get('aile') ?? '';
  const setFamily = (code: string) => {
    // The tab follows the family: a Sac family opens Sac, a Boy family Boy.
    const kind = count.data?.families?.find((f) => f.code === code)?.kind;
    if (kind) setTab(kind === 'cards' ? 'cards' : kind);
    setFamilyParam(code);
  };
  const setFamilyParam = (code: string) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (code) next.set('aile', code);
        else next.delete('aile');
        return next;
      },
      { replace: true },
    );
  const [prefilling, setPrefilling] = useState(false);
  const [selectedCards, setSelectedCards] = useState<string[]>([]);
  const [selectedPlates, setSelectedPlates] = useState<string[]>([]);
  const [selectedBars, setSelectedBars] = useState<string[]>([]);
  const selectedPieces = [...selectedPlates, ...selectedBars];
  const [addingFamily, setAddingFamily] = useState<string | null>(null);
  const [sheet, setSheet] = useState<CountSheetRow[] | null>(null);
  const [loadingLines, setLoadingLines] = useState<'print' | 'excel' | null>(null);

  const prefill = useCountMutation((data: PrefillInput) => prefillStockCount(countId, data));
  const submit = useCountMutation(() => submitStockCount(countId));
  const recount = useCountMutation((data: { line_ids: number[]; piece_line_ids: number[] }) =>
    recountStockCount(countId, data),
  );
  const post = useCountMutation(() => postStockCount(countId), { movesStock: true });
  const cancel = useCountMutation(() => cancelStockCount(countId));

  const c = count.data;
  const mode = countMode(c);
  const { printing, print } = usePaperPrint(c ? `Sayim-Foyu-${c.number}` : 'Sayim-Foyu');
  const selectedCount = selectedCards.length + selectedPieces.length;
  const canCancel =
    (c?.status === 'draft' && canWriteCounts()) || (c?.status === 'review' && c.can_approve);

  const loadRows = async (onlyFamily?: string) => {
    const { cards, pieces } = await fetchAllCountLines(countId, undefined, onlyFamily || undefined);
    return countSheetRows(cards, pieces);
  };
  const familyInfo = c?.families?.find((f) => f.code === family) ?? null;

  const doPrint = async () => {
    setLoadingLines('print');
    try {
      // The sheet of the chosen family (that family's computer), else every family.
      setSheet(await loadRows(family));
      print();
    } catch (error) {
      notify.error(countErrorMessage(error, 'Sayım föyü hazırlanamadı'));
    } finally {
      setLoadingLines(null);
    }
  };

  const doExcel = async () => {
    if (!c) return;
    setLoadingLines('excel');
    try {
      await exportCountExcel(c, await loadRows());
    } catch (error) {
      console.error('Count export error:', error);
      notify.error(countErrorMessage(error, 'Excel dosyası oluşturulamadı'));
    } finally {
      setLoadingLines(null);
    }
  };

  const doPrefill = async (data: PrefillInput) => {
    try {
      const { added } = await prefill.mutateAsync(data);
      notify.success(`${added.cards} kart, ${added.pieces} sac / boy satırı eklendi`);
      setPrefilling(false);
    } catch (error) {
      notify.error(countErrorMessage(error, 'Doldurulamadı'));
    }
  };

  const addFamily = async (f: StockCountFamily) => {
    setAddingFamily(f.code);
    try {
      const { added } = await prefill.mutateAsync({ category_code: f.code });
      notify.success(
        `${f.code} ${f.name}: ${added.cards + added.pieces} satır sayıma eklendi`.trim(),
      );
      setTab(f.kind);
      setFamilyParam(f.code);
    } catch (error) {
      notify.error(countErrorMessage(error, 'Aile sayıma eklenemedi'));
    } finally {
      setAddingFamily(null);
    }
  };

  const doSubmit = async () => {
    if (!c) return;
    const open = (c.families ?? []).filter((f) => f.counted < f.lines);
    if (open.length) {
      notify.warning(
        `Tüm aileler sayılmadan kontrole gönderilemez. Bekleyen: ${open
          .map((f) => `${f.code} ${f.name} (${f.lines - f.counted})`.trim())
          .join(', ')}`,
      );
      return;
    }
    const ok = await confirm({
      title: 'Kontrole Gönder',
      icon: 'fas fa-paper-plane',
      message: `${c.number} (tüm depo, bütün aileler) onaya gönderilecek; gönderdikten sonra sayılan miktarlar değiştirilemez (onaylayan tekrar saydırmadıkça). Devam edilsin mi?`,
      confirmLabel: 'Evet, Gönder',
      cancelLabel: 'Vazgeç',
    });
    if (!ok) return;
    try {
      await submit.mutateAsync(undefined);
      notify.success(`${c.number} kontrole gönderildi`);
    } catch (error) {
      notify.error(countErrorMessage(error, 'Sayım kontrole gönderilemedi'));
    }
  };

  const doRecount = async () => {
    if (!c || !selectedCount) return;
    const ok = await confirm({
      title: 'Tekrar Saydır',
      icon: 'fas fa-redo',
      message: `${selectedCount} satır boşaltılıp tekrar sayıma gönderilecek; sayım "Sayımda" durumuna döner. Devam edilsin mi?`,
      confirmLabel: 'Evet, Tekrar Saydır',
      cancelLabel: 'Vazgeç',
    });
    if (!ok) return;
    try {
      await recount.mutateAsync({
        line_ids: selectedCards.map(Number),
        piece_line_ids: selectedPieces.map(Number),
      });
      notify.success(`${selectedCount} satır tekrar sayıma gönderildi`);
      setSelectedCards([]);
      setSelectedPlates([]);
      setSelectedBars([]);
    } catch (error) {
      notify.error(countErrorMessage(error, 'Tekrar sayım istenemedi'));
    }
  };

  const doPost = async () => {
    if (!c) return;
    const over = c.over_limit_count ?? 0;
    const ok = await confirm({
      title: 'Sayımı İşle',
      icon: 'fas fa-check-double',
      message: `${c.number}: her satırın farkı (sayılan − sayıldığı andaki sistem) ${c.warehouse_name} stoğuna düzeltme olarak işlenecek.${over ? ` ${over} satır limit üstü.` : ''} İşlenen sayım değiştirilemez. Devam edilsin mi?`,
      confirmLabel: 'Evet, İşle',
      cancelLabel: 'Vazgeç',
    });
    if (!ok) return;
    try {
      await post.mutateAsync(undefined);
      notify.success(`${c.number} işlendi`);
    } catch (error) {
      notify.error(countErrorMessage(error, 'Sayım işlenemedi'));
    }
  };

  const doCancel = async () => {
    if (!c) return;
    const ok = await confirm({
      title: 'Sayımı İptal Et',
      icon: 'fas fa-ban',
      message: `${c.number} iptal edilecek; stok değişmez. Devam edilsin mi?`,
      confirmLabel: 'Evet, İptal Et',
      cancelLabel: 'Vazgeç',
      danger: true,
    });
    if (!ok) return;
    try {
      await cancel.mutateAsync(undefined);
      notify.success(`${c.number} iptal edildi`);
    } catch (error) {
      notify.error(countErrorMessage(error, 'Sayım iptal edilemedi'));
    }
  };

  const total = c ? c.line_count + c.piece_line_count : 0;
  const counted = c ? c.counted_count + c.piece_counted_count : 0;
  const progress = total ? Math.round((counted / total) * 100) : 0;

  return (
    <>
      <PageHeader
        title={c ? `Sayım ${c.number}` : 'Sayım'}
        subtitle={
          c
            ? `${c.warehouse_name} · ${locationsText(c)} · ${formatDate(c.counted_on)}${c.note ? ` · ${c.note}` : ''}`
            : undefined
        }
        icon="clipboard-check"
        backTo="/warehouse/counts"
        actions={
          c ? (
            <Group gap="xs">
              <Button
                variant="default"
                leftSection={<FaIcon icon="fas fa-print" />}
                loading={loadingLines === 'print'}
                onClick={() => void doPrint()}
              >
                Sayım Föyü
              </Button>
              <Button
                variant="default"
                leftSection={<FaIcon icon="fas fa-file-excel" />}
                loading={loadingLines === 'excel'}
                onClick={() => void doExcel()}
              >
                Excel
              </Button>
              {canCancel ? (
                <Button
                  variant="default"
                  leftSection={<FaIcon icon="fas fa-ban" />}
                  onClick={() => void doCancel()}
                >
                  İptal
                </Button>
              ) : null}
              {mode.counting ? (
                <Button
                  leftSection={<FaIcon icon="fas fa-paper-plane" />}
                  loading={submit.isPending}
                  onClick={() => void doSubmit()}
                >
                  Kontrole Gönder
                </Button>
              ) : null}
              {mode.reviewing ? (
                <>
                  <Button
                    variant="default"
                    leftSection={<FaIcon icon="fas fa-redo" />}
                    disabled={!selectedCount}
                    loading={recount.isPending}
                    onClick={() => void doRecount()}
                  >
                    {selectedCount ? `Tekrar Saydır (${selectedCount})` : 'Tekrar Saydır'}
                  </Button>
                  <Button
                    leftSection={<FaIcon icon="fas fa-check-double" />}
                    loading={post.isPending}
                    onClick={() => void doPost()}
                  >
                    İşle
                  </Button>
                </>
              ) : null}
            </Group>
          ) : undefined
        }
        stats={
          c
            ? [
                {
                  id: 'count-cards',
                  label: 'Kart (sayılan / toplam)',
                  value: `${c.counted_count} / ${c.line_count}`,
                },
                {
                  id: 'count-pieces',
                  label: 'Sac / Boy (sayılan / toplam)',
                  value: `${c.piece_counted_count} / ${c.piece_line_count}`,
                },
                ...(c.recount_count
                  ? [
                      {
                        id: 'count-recount',
                        label: 'Tekrar sayılacak',
                        value: String(c.recount_count),
                      },
                    ]
                  : []),
                ...(c.difference_count !== null
                  ? [{ id: 'count-diff', label: 'Farklı', value: String(c.difference_count) }]
                  : []),
                ...(c.over_limit_count !== null
                  ? [{ id: 'count-over', label: 'Limit üstü', value: String(c.over_limit_count) }]
                  : []),
                ...(c.piece_totals && c.piece_totals.pieces
                  ? [
                      {
                        id: 'count-kg',
                        label: c.piece_totals.pieces_without_weight
                          ? `Ağırlık (${c.piece_totals.pieces_without_weight} parça hariç)`
                          : 'Ağırlık',
                        value: `${formatNumber(c.piece_totals.kg, 2)} kg`,
                      },
                    ]
                  : []),
              ]
            : undefined
        }
      />

      <Stack gap="md">
        {c ? (
          <Paper withBorder p="sm">
            <Stack gap="xs">
              <Group gap="sm" justify="space-between">
                <Group gap="xs">
                  <StatusBadge color={STATUS_COLOR[c.status] ?? 'grey'}>
                    {c.status_label}
                  </StatusBadge>
                  {c.locations.length ? (
                    c.locations.map((l) => (
                      <Badge key={l.id} variant="outline" color="gray" title={l.name}>
                        {l.code}
                      </Badge>
                    ))
                  ) : (
                    <Text size="sm" c="dimmed">
                      Tüm depo
                    </Text>
                  )}
                </Group>
                <CountTrail count={c} />
              </Group>
              <Group gap="sm" wrap="nowrap">
                <Progress value={progress} flex={1} aria-label="Sayım ilerlemesi" />
                <Text size="sm" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                  {counted} / {total} satır sayıldı (%{progress})
                </Text>
              </Group>
            </Stack>
          </Paper>
        ) : null}

        {c?.status === 'review' && !c.can_approve ? (
          <Alert color="blue" icon={<FaIcon icon="fas fa-hourglass-half" />}>
            Kontrolde, onay bekliyor. Sayımı onaylayan kişi farkları inceleyip işleyecek ya da
            satırları tekrar saydıracak.
          </Alert>
        ) : null}
        {mode.counting && c?.recount_count ? (
          <Alert color="grape" icon={<FaIcon icon="fas fa-redo" />}>
            {c.recount_count} satır tekrar sayılacak: "Tekrar sayılacak" süzgeciyle bulun.
          </Alert>
        ) : null}
        {mode.reviewing ? (
          <Text size="sm" c="dimmed">
            Tekrar saydırmak istediğiniz satırları seçin ya da sayımı işleyin. Limit üstü: fark
            %10&apos;u aşıyor, ya da sistemde olmayan bulundu / olan bulunamadı.
          </Text>
        ) : null}

        {mode.counting ? (
          <Group>
            <Button
              variant="default"
              leftSection={<FaIcon icon="fas fa-fill-drip" />}
              onClick={() => setPrefilling(true)}
            >
              Bakiyelerden Doldur
            </Button>
          </Group>
        ) : null}

        {c ? (
          <FamilyPicker
            count={c}
            family={family}
            onChange={setFamily}
            canAdd={mode.counting}
            adding={addingFamily}
            onAdd={(f) => void addFamily(f)}
          />
        ) : null}

        {c ? (
          <Tabs value={tab ?? familyKind(c, family)} onChange={setTab}>
            <Tabs.List mb="md">
              <Tabs.Tab value="cards" leftSection={<FaIcon icon="fas fa-cubes" />}>
                Stok Kartları ({c.counted_count}/{c.line_count})
              </Tabs.Tab>
              <Tabs.Tab value="plate" leftSection={<FaIcon icon="fas fa-layer-group" />}>
                Sac{kindProgress(c, 'plate')}
              </Tabs.Tab>
              <Tabs.Tab value="boy" leftSection={<FaIcon icon="fas fa-ruler-horizontal" />}>
                Boy{kindProgress(c, 'boy')}
              </Tabs.Tab>
            </Tabs.List>
            <Tabs.Panel value="cards">
              <CountCardLines
                key={`cards-${family}`}
                countId={countId}
                family={family || undefined}
                mode={mode}
                selectedIds={selectedCards}
                onSelect={setSelectedCards}
              />
            </Tabs.Panel>
            <Tabs.Panel value="plate">
              <CountPieceLines
                key={`plate-${family}`}
                kind="plate"
                countId={countId}
                family={family || undefined}
                mode={mode}
                selectedIds={selectedPlates}
                onSelect={setSelectedPlates}
              />
            </Tabs.Panel>
            <Tabs.Panel value="boy">
              <CountPieceLines
                key={`boy-${family}`}
                kind="boy"
                countId={countId}
                family={family || undefined}
                mode={mode}
                selectedIds={selectedBars}
                onSelect={setSelectedBars}
              />
            </Tabs.Panel>
          </Tabs>
        ) : null}
      </Stack>

      {prefilling && c ? (
        <PrefillModal
          count={c}
          submitting={prefill.isPending}
          onClose={() => setPrefilling(false)}
          onSubmit={(data) => void doPrefill(data)}
        />
      ) : null}
      {printing && c && sheet ? (
        <PaperPrintCopy>
          <div data-testid="count-sheet">
            <CountSheetReport count={c} rows={sheet} family={familyInfo} printedAt={new Date()} />
          </div>
        </PaperPrintCopy>
      ) : null}
    </>
  );
}
