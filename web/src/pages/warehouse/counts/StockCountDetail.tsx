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
  Tabs,
  Text,
  TextInput,
  Tooltip,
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
  stockCountQueryOptions,
  submitStockCount,
  useCountMutation,
  type PrefillInput,
  type StockCount,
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
import { CountLocations } from './CountLocations';
import { CountPieceLines } from './CountPieceLines';
import { CountReview } from './CountReview';
import { countSheetRows, exportCountExcel, type CountSheetRow } from './countSheet';
import { CountSheetReport } from './CountSheetReport';
import { CountSheets, SHEET_PARAM } from './CountSheets';
import {
  canWriteCounts,
  countMode,
  PARTIAL_TEXT,
  scopeText,
  STATUS_COLOR,
  ZERO_UNCOUNTED_TEXT,
} from './countShared';

// Item families (categories) İş Emri's Bakiyelerden Doldur can narrow to: stocked cards and plate / bar.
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

type DetailTab = 'cards' | 'plate' | 'boy' | 'review';
const TAB_PARAM = 'sekme';
const TABS: DetailTab[] = ['cards', 'plate', 'boy', 'review'];

/**
 * One count: header, the Kartlar / Sac / Boy tabs and Kontrol, and the step its
 * status allows. Hammadde counts cards shelf by shelf and plates / bars on
 * printed föyler; İş Emri counts its lines by job.
 */
export function StockCountDetail({ countId }: StockCountDetailProps) {
  const count = useQuery(stockCountQueryOptions(countId));
  const [searchParams, setSearchParams] = useSearchParams();
  const [prefilling, setPrefilling] = useState(false);
  const [sheet, setSheet] = useState<CountSheetRow[] | null>(null);
  const [loadingLines, setLoadingLines] = useState<'print' | 'excel' | null>(null);

  const prefill = useCountMutation((data: PrefillInput) => prefillStockCount(countId, data));
  const submit = useCountMutation(() => submitStockCount(countId));
  const post = useCountMutation(() => postStockCount(countId), { movesStock: true });
  const cancel = useCountMutation(() => cancelStockCount(countId));

  const c = count.data;
  const mode = countMode(c);
  const { printing, print } = usePaperPrint(c ? `Sayim-Foyu-${c.number}` : 'Sayim-Foyu');
  const canCancel =
    (c?.status === 'draft' && canWriteCounts()) || (c?.status === 'review' && c.can_approve);

  // The tab is kept in the address (?sekme=), so a computer stays on Sac or Boy.
  const asked = searchParams.get(TAB_PARAM) as DetailTab | null;
  const sheetId = Number.parseInt(searchParams.get(SHEET_PARAM) ?? '', 10);
  const sheetKind = c?.sheets?.find((s) => s.id === sheetId)?.kind;
  const fallback: DetailTab =
    c?.status === 'review' && c.shows_system
      ? 'review'
      : sheetKind === 'plate' || sheetKind === 'boy'
        ? sheetKind
        : 'cards';
  const tab: DetailTab =
    asked && TABS.includes(asked) && (asked !== 'review' || c?.shows_system) ? asked : fallback;
  const setTab = (value: string | null) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(TAB_PARAM, value);
        else next.delete(TAB_PARAM);
        return next;
      },
      { replace: true },
    );

  const loadRows = async () => {
    const { cards, pieces } = await fetchAllCountLines(countId);
    return countSheetRows(cards, pieces);
  };

  const doPrint = async () => {
    setLoadingLines('print');
    try {
      setSheet(await loadRows());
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

  const doSubmit = async () => {
    if (!c) return;
    const ok = await confirm({
      title: 'Kontrole Gönder',
      icon: 'fas fa-paper-plane',
      message: `${c.number} (bütün raflar ve föyler) onaya gönderilecek; gönderdikten sonra sayılan miktarlar değiştirilemez (onaylayan tekrar saydırmadıkça). Devam edilsin mi?`,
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

  const doPost = async () => {
    if (!c) return;
    const over = c.over_limit_count ?? 0;
    const ok = await confirm({
      title: 'Sayımı İşle',
      icon: 'fas fa-check-double',
      message: `${c.number}: her kartın, sacın ve boy grubunun farkı (sayılan − sayıldığı andaki sistem) ${c.warehouse_name} stoğuna düzeltme olarak işlenecek.${over ? ` ${over} satır sınır üstü.` : ''} ${c.zero_uncounted ? ZERO_UNCOUNTED_TEXT : PARTIAL_TEXT} İşlenen sayım değiştirilemez. Devam edilsin mi?`,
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
  const sheetCount = (kind: 'plate' | 'boy') =>
    (c?.sheets ?? []).filter((s) => s.kind === kind).length;

  return (
    <>
      <PageHeader
        title={c ? `Sayım ${c.number}` : 'Sayım'}
        subtitle={
          c
            ? `${c.warehouse_name} · ${scopeText(c)} · ${formatDate(c.counted_on)}${c.note ? ` · ${c.note}` : ''}`
            : undefined
        }
        icon="clipboard-check"
        backTo="/warehouse/counts"
        actions={
          c ? (
            <Group gap="xs">
              {mode.perJob ? (
                <Button
                  variant="default"
                  leftSection={<FaIcon icon="fas fa-print" />}
                  loading={loadingLines === 'print'}
                  onClick={() => void doPrint()}
                >
                  Sayım Föyü
                </Button>
              ) : null}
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
                  ? [{ id: 'count-over', label: 'Sınır üstü', value: String(c.over_limit_count) }]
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
                  <Tooltip
                    label={c.zero_uncounted ? ZERO_UNCOUNTED_TEXT : PARTIAL_TEXT}
                    withArrow
                    multiline
                    w={320}
                  >
                    <Badge variant="outline" color={c.zero_uncounted ? 'orange' : 'gray'}>
                      {scopeText(c)}
                    </Badge>
                  </Tooltip>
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
            {c.recount_count} satır tekrar sayılacak: "Tekrar say" işaretli satırlar
            {mode.perJob
              ? ' ("Tekrar sayılacak" süzgeciyle bulun)'
              : " (raflarda, Konumsuz'da ve föylerde)"}
            .
          </Alert>
        ) : null}

        {mode.counting && mode.perJob ? (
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
          <Tabs value={tab} onChange={setTab} keepMounted={false}>
            <Tabs.List mb="md">
              <Tabs.Tab value="cards" leftSection={<FaIcon icon="fas fa-cubes" />}>
                Kartlar ({c.counted_count}/{c.line_count})
              </Tabs.Tab>
              <Tabs.Tab value="plate" leftSection={<FaIcon icon="fas fa-layer-group" />}>
                {mode.perJob ? 'Sac' : `Sac (${sheetCount('plate')} föy)`}
              </Tabs.Tab>
              <Tabs.Tab value="boy" leftSection={<FaIcon icon="fas fa-ruler-horizontal" />}>
                {mode.perJob ? 'Boy' : `Boy (${sheetCount('boy')} föy)`}
              </Tabs.Tab>
              {c.shows_system ? (
                <Tabs.Tab value="review" leftSection={<FaIcon icon="fas fa-balance-scale" />}>
                  Kontrol
                </Tabs.Tab>
              ) : null}
            </Tabs.List>
            <Tabs.Panel value="cards">
              {mode.perJob ? (
                <CountCardLines countId={countId} mode={mode} />
              ) : (
                <CountLocations count={c} mode={mode} />
              )}
            </Tabs.Panel>
            <Tabs.Panel value="plate">
              {mode.perJob ? (
                <CountPieceLines kind="plate" countId={countId} mode={mode} />
              ) : (
                <CountSheets count={c} kind="plate" mode={mode} />
              )}
            </Tabs.Panel>
            <Tabs.Panel value="boy">
              {mode.perJob ? (
                <CountPieceLines kind="boy" countId={countId} mode={mode} />
              ) : (
                <CountSheets count={c} kind="boy" mode={mode} />
              )}
            </Tabs.Panel>
            {c.shows_system ? (
              <Tabs.Panel value="review">
                <CountReview
                  count={c}
                  mode={mode}
                  posting={post.isPending}
                  onPost={() => void doPost()}
                />
              </Tabs.Panel>
            ) : null}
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
            <CountSheetReport count={c} rows={sheet} printedAt={new Date()} />
          </div>
        </PaperPrintCopy>
      ) : null}
    </>
  );
}
