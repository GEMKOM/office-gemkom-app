import {
  Alert,
  Badge,
  Button,
  Group,
  Paper,
  Progress,
  Stack,
  Tabs,
  Text,
  Tooltip,
} from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  cancelStockCount,
  countErrorMessage,
  fetchAllCountLines,
  postStockCount,
  stockCountQueryOptions,
  submitStockCount,
  useCountMutation,
  type StockCount,
} from '@/api/warehouse/counts';
import { formatDate, formatDateTime, formatNumber } from '@/lib/format';
import {
  confirm,
  FaIcon,
  notify,
  PageHeader,
  PaperPrintCopy,
  StatusBadge,
  usePaperPrint,
} from '@/ui';
import { CountCardLines } from './CountCardLines';
import { CountHistory } from './CountHistory';
import { CountJobs } from './CountJobs';
import { CountLocations } from './CountLocations';
import { CountPieceLines } from './CountPieceLines';
import { CountReview } from './CountReview';
import { countSheetRows, exportCountExcel, type CountSheetRow } from './countSheet';
import { CountSheetReport } from './CountSheetReport';
import { CountSheets, SHEET_PARAM } from './CountSheets';
import { PostPlatesModal } from './PostPlatesModal';
import {
  countMode,
  PARTIAL_TEXT,
  scopeText,
  STATUS_COLOR,
  TRIAL_TEXT,
  ZERO_UNCOUNTED_TEXT,
} from './countShared';

/** Who did what so far: created, handed in, posted. */
function CountTrail({ count }: { count: StockCount }) {
  const steps = [
    { label: 'Oluşturan', name: count.created_by_name, at: count.created_at },
    { label: 'Sacları işleyen', name: count.plates_posted_by_name, at: count.plates_posted_at },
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

type DetailTab = 'jobs' | 'cards' | 'plate' | 'boy' | 'review' | 'history';
const TAB_PARAM = 'sekme';
// Hammadde: Kartlar / Sac / Boy. İş Emri: İş Kutuları, then all its lines (no plates there).
const HAMMADDE_TABS: DetailTab[] = ['cards', 'plate', 'boy', 'review', 'history'];
const JOB_TABS: DetailTab[] = ['jobs', 'cards', 'boy', 'review', 'history'];

/**
 * One count: header, its tabs and Kontrol, and the step its status allows.
 * Hammadde counts cards shelf by shelf and plates / bars on printed föyler;
 * İş Emri counts job box by job box, each on its own föy.
 */
export function StockCountDetail({ countId }: StockCountDetailProps) {
  const count = useQuery(stockCountQueryOptions(countId));
  const [searchParams, setSearchParams] = useSearchParams();
  const [sheet, setSheet] = useState<CountSheetRow[] | null>(null);
  const [loadingLines, setLoadingLines] = useState<'print' | 'excel' | null>(null);
  const [postingPlates, setPostingPlates] = useState(false);

  const submit = useCountMutation(() => submitStockCount(countId));
  const post = useCountMutation(() => postStockCount(countId), { movesStock: true });
  const cancel = useCountMutation(() => cancelStockCount(countId));

  const c = count.data;
  const mode = countMode(c);
  const { printing, print } = usePaperPrint(c ? `Sayim-Foyu-${c.number}` : 'Sayim-Foyu');
  // A cancelled count is not reopened: whoever approves only (the backend checks the same).
  const open = c?.status === 'draft' || c?.status === 'review';
  const canCancel = Boolean(c?.can_approve) && open;
  // Sacları İşle: the plates booked ahead of the rest, by whoever approves. Offered
  // only by a backend that can (it sends plates_posted_at, null until done).
  const platesPosted = Boolean(c?.plates_posted_at);
  const canPostPlates =
    Boolean(c?.can_approve) && open && !c?.trial && !mode.perJob && c?.plates_posted_at === null;
  // Booked plates are closed: no entry, no new Sac föyü.
  const plateMode = platesPosted ? { ...mode, counting: false, managing: false } : mode;

  // The tab is kept in the address (?sekme=), so a computer stays on Sac or Boy.
  const asked = searchParams.get(TAB_PARAM) as DetailTab | null;
  const sheetId = Number.parseInt(searchParams.get(SHEET_PARAM) ?? '', 10);
  const sheetKind = c?.sheets?.find((s) => s.id === sheetId)?.kind;
  const fallback: DetailTab =
    c?.status === 'review' && c.shows_system
      ? 'review'
      : mode.perJob
        ? 'jobs'
        : sheetKind === 'plate' || sheetKind === 'boy'
          ? sheetKind
          : 'cards';
  const tabs = mode.perJob ? JOB_TABS : HAMMADDE_TABS;
  const tab: DetailTab =
    asked &&
    tabs.includes(asked) &&
    (asked !== 'review' || c?.shows_system) &&
    (asked !== 'history' || c?.shows_history)
      ? asked
      : fallback;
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

  const doSubmit = async () => {
    if (!c) return;
    const ok = await confirm({
      title: 'Kontrole Gönder',
      icon: 'fas fa-paper-plane',
      message: `${c.number} son kontrole alınacak: bütün raflar, föyler ve kutular onaylanmış olmalı. Kontrolde toplamlar${c.zero_uncounted ? ' ve kimsenin saymadığı stok' : ''} görülür; onaylayan ${c.trial ? 'dener' : 'işler'} ya da tekrar saydırır. Devam edilsin mi?`,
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

  /** A trial's İşle: booked and undone by the server, the outcome shown on Kontrol. */
  const doTry = async (c: StockCount) => {
    const ok = await confirm({
      title: 'İşlemeyi Dene',
      icon: 'fas fa-vial',
      message: `${c.number}: işleme, bugünkü ${c.warehouse_name} stoğu üzerinde baştan sona denenecek ve hemen geri alınacak; stok değişmez. Birkaç dakika sürebilir ve bu sırada aynı kartlarda yapılan depo işlemleri bekler, bu yüzden mesai dışında deneyin. Devam edilsin mi?`,
      confirmLabel: 'Evet, Dene',
      cancelLabel: 'Vazgeç',
    });
    if (!ok) return;
    try {
      const { trial_result: result } = await post.mutateAsync(undefined);
      if (result?.ok) notify.success(`${c.number} denendi, stok değişmedi`);
      else notify.error(result?.error || 'Sayım denenemedi');
    } catch (error) {
      notify.error(countErrorMessage(error, 'Sayım denenemedi'));
    }
  };

  const doPost = async () => {
    if (!c) return;
    if (c.trial) return doTry(c);
    const over = c.over_limit_count ?? 0;
    const ok = await confirm({
      title: 'Sayımı İşle',
      icon: 'fas fa-check-double',
      message: `${c.number}: ${platesPosted ? 'her kartın ve boy grubunun' : 'her kartın, sacın ve boy grubunun'} farkı (sayılan − sayıldığı andaki sistem) ${c.warehouse_name} stoğuna düzeltme olarak işlenecek.${platesPosted ? ' Saclar daha önce işlendi, bir daha işlenmez.' : ''}${over ? ` ${over} satır sınır üstü.` : ''} ${c.zero_uncounted ? ZERO_UNCOUNTED_TEXT : PARTIAL_TEXT} İşlenen sayım değiştirilemez. Devam edilsin mi?`,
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
      message: platesPosted
        ? `${c.number} iptal edilecek. Saclar daha önce işlendi: stoğa girenler ve 0'a çekilenler olduğu gibi kalır; başka stok değişmez. Devam edilsin mi?`
        : `${c.number} iptal edilecek; stok değişmez. Devam edilsin mi?`,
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
  const sheetCount = (kind: 'plate' | 'boy' | 'job') =>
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
              {canPostPlates ? (
                <Tooltip
                  label="Sayımın yalnız saclarını stoğa işler; rafların ve boyların sayımı açık kalır. Önce ne olacağını gösterir."
                  withArrow
                  multiline
                  w={300}
                >
                  <Button
                    variant="default"
                    leftSection={<FaIcon icon="fas fa-layer-group" />}
                    onClick={() => setPostingPlates(true)}
                  >
                    Sacları İşle
                  </Button>
                </Tooltip>
              ) : null}
              {mode.managing || (c.status === 'draft' && c.can_approve) ? (
                <Tooltip
                  label="Her raf, föy ve kutu ayrı ayrı onaylandıktan sonra sayım son kontrole alınır"
                  withArrow
                  multiline
                  w={300}
                >
                  <Button
                    leftSection={<FaIcon icon="fas fa-paper-plane" />}
                    loading={submit.isPending}
                    onClick={() => void doSubmit()}
                  >
                    Kontrole Gönder
                  </Button>
                </Tooltip>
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
        {c?.trial ? (
          <Alert
            color="orange"
            variant="filled"
            title="DENEME SAYIMI"
            icon={<FaIcon icon="fas fa-vial" />}
          >
            {TRIAL_TEXT} Gerçek sayımı buradan yapmayın; föylerdeki kodları sacların üzerine
            yazmayın.
          </Alert>
        ) : null}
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
                  {platesPosted ? (
                    <Badge variant="outline" color="green">
                      Saclar işlendi
                    </Badge>
                  ) : null}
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
              ? " (İş Kutuları'nda Tekrar sütunu dolu kutularda)"
              : " (raflarda, Konumsuz'da ve föylerde)"}
            .
          </Alert>
        ) : null}

        {c ? (
          <Tabs value={tab} onChange={setTab} keepMounted={false}>
            <Tabs.List mb="md">
              {mode.perJob ? (
                <Tabs.Tab value="jobs" leftSection={<FaIcon icon="fas fa-box-open" />}>
                  İş Kutuları ({sheetCount('job')} föy)
                </Tabs.Tab>
              ) : null}
              <Tabs.Tab value="cards" leftSection={<FaIcon icon="fas fa-cubes" />}>
                Kartlar ({c.counted_count}/{c.line_count})
              </Tabs.Tab>
              {mode.perJob ? null : (
                <Tabs.Tab value="plate" leftSection={<FaIcon icon="fas fa-layer-group" />}>
                  Sac ({sheetCount('plate')} föy)
                </Tabs.Tab>
              )}
              <Tabs.Tab value="boy" leftSection={<FaIcon icon="fas fa-ruler-horizontal" />}>
                {mode.perJob ? 'Boy' : `Boy (${sheetCount('boy')} föy)`}
              </Tabs.Tab>
              {c.shows_system ? (
                <Tabs.Tab value="review" leftSection={<FaIcon icon="fas fa-balance-scale" />}>
                  Kontrol
                </Tabs.Tab>
              ) : null}
              {c.shows_history ? (
                <Tabs.Tab value="history" leftSection={<FaIcon icon="fas fa-history" />}>
                  Geçmiş
                </Tabs.Tab>
              ) : null}
            </Tabs.List>
            {mode.perJob ? (
              <Tabs.Panel value="jobs">
                <CountJobs count={c} mode={mode} />
              </Tabs.Panel>
            ) : null}
            <Tabs.Panel value="cards">
              {mode.perJob ? (
                <CountCardLines countId={countId} mode={mode} />
              ) : (
                <CountLocations count={c} mode={mode} />
              )}
            </Tabs.Panel>
            {mode.perJob ? null : (
              <Tabs.Panel value="plate">
                <Stack gap="md">
                  {platesPosted && open ? (
                    <Alert color="green" icon={<FaIcon icon="fas fa-check-double" />}>
                      Bu sayımın sacları {formatDateTime(c.plates_posted_at)} tarihinde stoğa
                      işlendi ({c.plates_posted_by_name || '-'}). Sac satırı eklenmez ve
                      değiştirilmez; sonradan bulunan sac Sac Stoğu&apos;ndan yeni kodla eklenir.
                    </Alert>
                  ) : null}
                  <CountSheets count={c} kind="plate" mode={plateMode} />
                </Stack>
              </Tabs.Panel>
            )}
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
            {c.shows_history ? (
              <Tabs.Panel value="history">
                <CountHistory countId={countId} perJob={mode.perJob} />
              </Tabs.Panel>
            ) : null}
          </Tabs>
        ) : null}
      </Stack>

      {postingPlates && c ? (
        <PostPlatesModal count={c} onClose={() => setPostingPlates(false)} />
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
