import {
  Alert,
  Anchor,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Stack,
  Tabs,
  Text,
  Textarea,
  Tooltip,
} from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  approveCountPart,
  countErrorMessage,
  countPartsQueryOptions,
  partReviewQueryOptions,
  rejectCountPart,
  stockCountQueryOptions,
  useCountMutation,
  type BarReviewRow,
  type CardReviewRow,
  type CountPartRow,
  type PartReviewRow,
  type PlateReviewRow,
  type RejectPartInput,
  type ReviewKind,
  type ReviewRow,
  type StockCount,
} from '@/api/warehouse/counts';
import { formatDate, formatDateTime, formatQuantity } from '@/lib/format';
import {
  confirm,
  DataTable,
  FaIcon,
  FormModal,
  notify,
  PageHeader,
  type DataTableColumn,
} from '@/ui';
import { CountCardLines } from './CountCardLines';
import { partOf, PartStatusBadge } from './CountPartBar';
import { CountPieceLines } from './CountPieceLines';
import { barColumns, cardColumns, plateColumns } from './CountReview';
import { type CountMode, mono } from './countShared';
import { BarSheetEntry } from './BarSheetEntry';
import { PlateSheetEntry } from './PlateSheetEntry';

const COUNT_PARAM = 'sayim';
const PART_PARAM = 'bolum';
const STATUS_PARAM = 'durum';
/** Shown to a part's counters when it is opened again with no note typed. */
const KEEP_NOTE = 'Unutulanı ekleyin; girilen miktarlar silinmedi';
const EMPTY_PARTS: CountPartRow[] = [];

const KINDS: { value: ReviewKind; label: string }[] = [
  { value: 'cards', label: 'Kartlar' },
  { value: 'plate', label: 'Sac' },
  { value: 'boy', label: 'Boy' },
];

/** "Burada": what this shelf / föy / box counted of the row (a card's row is its total over every shelf). */
function hereColumn<T extends ReviewRow>(): DataTableColumn<T> {
  const here = (row: T) => (row as unknown as PartReviewRow).here;
  return {
    key: 'here',
    header: 'Burada',
    align: 'right',
    render: (row) =>
      here(row) === null ? (
        '-'
      ) : (
        <Text span size="sm" fw={700}>
          {row.kind === 'cards' ? formatQuantity(here(row)) : String(here(row))}
        </Text>
      ),
  };
}

/**
 * Why it goes back, asked before sending lines (or the whole part) back.
 * `keep`: the part is only opened again for what was forgotten; nothing is emptied.
 */
function RejectModal({
  title,
  keep = false,
  submitting,
  onClose,
  onSubmit,
}: {
  title: string;
  keep?: boolean;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (note: string) => void;
}) {
  const [note, setNote] = useState('');
  return (
    <FormModal
      opened
      onClose={onClose}
      title={title}
      icon={keep ? 'fas fa-lock-open' : 'fas fa-undo'}
      submitLabel={keep ? 'Geri Aç' : 'Geri Gönder'}
      submitIcon={keep ? 'fas fa-lock-open' : 'fas fa-undo'}
      submitting={submitting}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(note);
      }}
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {keep ? (
            <>
              Hiçbir miktar silinmez. Bölüm sayanlara yeniden açılır; unutulanı ekleyip yeniden
              onaya gönderirler. Notunuz onlara gösterilir.
            </>
          ) : (
            <>
              Satırların sayılanı silinir, &quot;Tekrar say&quot; işaretlenir ve bölüm sayanlara
              döner. Notunuz onlara gösterilir.
            </>
          )}
        </Text>
        <Textarea
          label="Not"
          placeholder={
            keep
              ? 'Örn. Alt raftaki kutular eklenmemiş'
              : 'Örn. Civata kutuları eksik sayılmış, arka rafa da bakın'
          }
          rows={3}
          maxLength={255}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
      </Stack>
    </FormModal>
  );
}

/** The part's own lines, to correct, add to or remove from (whoever approves, while it waits). */
function PartLines({
  count,
  partKey,
  mode,
}: {
  count: StockCount;
  partKey: string;
  mode: CountMode;
}) {
  const [kind, rest] = [
    partKey.slice(0, partKey.indexOf(':')),
    partKey.slice(partKey.indexOf(':') + 1),
  ];
  const label = partOf(count, partKey)?.label ?? '';
  if (kind === 'loc') {
    return (
      <CountCardLines
        countId={count.id}
        location={rest === 'none' ? 'none' : Number(rest)}
        locationLabel={label}
        mode={mode}
      />
    );
  }
  if (kind === 'job') {
    return (
      <>
        <CountCardLines countId={count.id} jobNo={rest} jobLabel={label} mode={mode} />
        <CountPieceLines countId={count.id} kind="boy" jobNo={rest} mode={mode} />
      </>
    );
  }
  const sheet = (count.sheets ?? []).find((s) => String(s.id) === rest);
  if (!sheet) return null;
  return sheet.kind === 'plate' ? (
    <PlateSheetEntry count={count} sheet={sheet} mode={mode} />
  ) : (
    <BarSheetEntry count={count} sheet={sheet} mode={mode} />
  );
}

/**
 * One part waiting for approval: counted against the system, its lines to
 * correct, and Onayla / Geri Gönder.
 */
function PartDetail({ countId, partKey }: { countId: number; partKey: string }) {
  const count = useQuery(stockCountQueryOptions(countId));
  const c = count.data;
  const canApprove = Boolean(c?.can_approve);
  const review = useQuery({ ...partReviewQueryOptions(countId, partKey), enabled: canApprove });
  const [kind, setKind] = useState<ReviewKind | null>(null);
  const [selected, setSelected] = useState<Map<string, PartReviewRow>>(() => new Map());
  const [rejecting, setRejecting] = useState<'all' | 'selected' | 'keep' | null>(null);
  const approve = useCountMutation(() => approveCountPart(countId, partKey));
  const reject = useCountMutation((data: RejectPartInput) => rejectCountPart(countId, data));

  if (!c) return null;
  const part = partOf(c, partKey);
  if (!part) {
    return (
      <Alert color="gray" icon={<FaIcon icon="fas fa-info-circle" />}>
        Bu bölüm onaya gönderilmemiş ya da sayanlara geri dönmüş.
      </Alert>
    );
  }
  const waiting = part.status === 'review' && c.status === 'draft';
  const rows = review.data;
  const kinds = KINDS.filter((k) => (rows?.[k.value].length ?? 0) > 0);
  const shownKind = kind && kinds.some((k) => k.value === kind) ? kind : kinds[0]?.value;
  const editMode: CountMode = {
    counting: waiting && canApprove,
    // Föyler are the warehouse's, on the count's own page.
    managing: false,
    reviewing: false,
    showsSystem: false,
    posted: false,
    perJob: c.warehouse_code === 'IS_EMRI',
  };

  const doApprove = async () => {
    const ok = await confirm({
      title: 'Onayla',
      icon: 'fas fa-check',
      message: `${part.label} onaylanacak ve kilitlenecek. Stok, sayımın tamamı işlendiğinde değişir. Devam edilsin mi?`,
      confirmLabel: 'Evet, Onayla',
      cancelLabel: 'Vazgeç',
    });
    if (!ok) return;
    try {
      await approve.mutateAsync(undefined);
      notify.success(`${part.label} onaylandı`);
    } catch (error) {
      notify.error(countErrorMessage(error, 'Onaylanamadı'));
    }
  };

  const doReject = async (note: string) => {
    const keep = rejecting === 'keep';
    const picked = rejecting === 'selected' ? [...selected.values()] : [];
    const line_ids = picked.filter((r) => r.kind === 'cards').flatMap((r) => r.here_line_ids);
    const piece_line_ids = picked.filter((r) => r.kind !== 'cards').flatMap((r) => r.here_line_ids);
    if (keep) {
      // Asked again just before sending: a backend that does not know the flag would
      // empty every line, and what this page read earlier may be about another release.
      const fresh = await count.refetch();
      if (fresh.isError || fresh.data?.reopens_parts !== true) {
        notify.error(
          'Bölüm açılmadı: sunucu miktarları silmeden geri açamıyor. Sayfayı yenileyin.',
        );
        setRejecting(null);
        return;
      }
    }
    try {
      await reject.mutateAsync({
        key: partKey,
        ...(keep ? { keep_amounts: true as const } : {}),
        ...(line_ids.length ? { line_ids } : {}),
        ...(piece_line_ids.length ? { piece_line_ids } : {}),
        // Its counters see the note: with none they would not know why it is open again.
        note: note.trim() || (keep ? KEEP_NOTE : ''),
      });
      notify.success(
        keep
          ? `${part.label} sayanlarına geri açıldı; miktarlar duruyor`
          : picked.length
            ? `${picked.length} satır ${part.label} sayanlarına geri gönderildi`
            : `${part.label} sayanlarına geri gönderildi`,
      );
      setRejecting(null);
      setSelected(new Map());
    } catch (error) {
      notify.error(countErrorMessage(error, 'Geri gönderilemedi'));
    }
  };

  const changeSelection = (ids: string[]) => {
    const picked = new Set(ids);
    setSelected((prev) => {
      const next = new Map(prev);
      for (const row of rows?.[shownKind ?? 'cards'] ?? []) {
        if (picked.has(row.key)) next.set(row.key, row);
        else next.delete(row.key);
      }
      return next;
    });
  };

  const perJob = editMode.perJob;
  const table = <T extends ReviewRow>(columnsKey: string, columns: DataTableColumn<T>[]) => (
    <DataTable<T>
      columnsKey={columnsKey}
      columns={[columns[0]!, hereColumn<T>(), ...columns.slice(1)]}
      data={(rows?.[shownKind ?? 'cards'] ?? []) as unknown as T[]}
      getRowId={(row) => row.key}
      loading={review.isFetching}
      selection={
        canApprove && part.status !== 'counting'
          ? { selectedIds: [...selected.keys()], onChange: changeSelection }
          : undefined
      }
      title="Sistemle karşılaştırma"
      icon="fas fa-balance-scale"
      emptyMessage="Satır yok"
    />
  );

  return (
    <Stack gap="md">
      <Paper withBorder p="sm">
        <Group justify="space-between" align="flex-start">
          <Stack gap={2}>
            <Group gap="xs">
              <Text fw={700}>{part.label}</Text>
              <PartStatusBadge status={part.status} />
            </Group>
            <Text size="sm" c="dimmed">
              <Anchor component={Link} to={`/warehouse/counts?sayim=${c.id}`} size="sm">
                {c.number}
              </Anchor>{' '}
              · {c.warehouse_name} · {formatDate(c.counted_on)} · {part.submitted_by_name || '-'}{' '}
              gönderdi {formatDateTime(part.submitted_at)}
              {part.status === 'approved'
                ? ` · ${part.decided_by_name || '-'} onayladı ${formatDateTime(part.decided_at)}`
                : ''}
            </Text>
          </Stack>
          {canApprove && part.status !== 'counting' && c.status === 'draft' ? (
            <Group gap="xs">
              <Button
                variant="default"
                leftSection={<FaIcon icon="fas fa-undo" />}
                disabled={!selected.size}
                onClick={() => setRejecting('selected')}
              >
                {selected.size
                  ? `Seçilenleri Geri Gönder (${selected.size})`
                  : 'Seçilenleri Geri Gönder'}
              </Button>
              <Button
                variant="default"
                color="red"
                leftSection={<FaIcon icon="fas fa-reply-all" />}
                onClick={() => setRejecting('all')}
              >
                Tümünü Geri Gönder
              </Button>
              {/* Only where the backend keeps the amounts: an older one would empty them all. */}
              {c.reopens_parts === true ? (
                <Tooltip
                  label="Hiçbir miktar silinmez: sayanlar unuttuklarını ekleyip yeniden gönderir"
                  withArrow
                >
                  <Button
                    variant="default"
                    leftSection={<FaIcon icon="fas fa-lock-open" />}
                    onClick={() => setRejecting('keep')}
                  >
                    Eklemek için Geri Aç
                  </Button>
                </Tooltip>
              ) : null}
              {waiting ? (
                <Button
                  leftSection={<FaIcon icon="fas fa-check" />}
                  loading={approve.isPending}
                  onClick={() => void doApprove()}
                >
                  Onayla
                </Button>
              ) : null}
            </Group>
          ) : null}
        </Group>
      </Paper>

      {!canApprove ? (
        <Alert color="blue" icon={<FaIcon icon="fas fa-lock" />}>
          Sistem miktarlarını görmek ve onaylamak için &quot;Sayım onayı&quot; yetkisi gerekir.
        </Alert>
      ) : (
        <>
          <Text size="sm" c="dimmed">
            Bir kartın satırı bütün raflardaki toplamıdır: &quot;Burada&quot; bu bölümün saydığı,
            &quot;Sayılan&quot; tüm rafların toplamı (başka raf daha sayılmadıysa boş kalır). Geri
            göndermek istediğiniz satırları seçin.
          </Text>
          {kinds.length > 1 ? (
            <Tabs
              value={shownKind ?? null}
              onChange={(v) => setKind(v as ReviewKind)}
              variant="pills"
            >
              <Tabs.List>
                {kinds.map((k) => (
                  <Tabs.Tab key={k.value} value={k.value}>
                    {k.label} ({rows?.[k.value].length ?? 0})
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </Tabs>
          ) : null}
          {shownKind === 'plate'
            ? table<PlateReviewRow>('count-part-review-plate', plateColumns)
            : shownKind === 'boy'
              ? table<BarReviewRow>('count-part-review-boy', barColumns(perJob))
              : table<CardReviewRow>('count-part-review-cards', cardColumns(perJob))}
        </>
      )}

      {waiting && canApprove ? (
        <Stack gap="xs">
          <Text fw={600}>Satırları düzelt</Text>
          <Text size="sm" c="dimmed">
            Sayılanı düzeltin, bölümde bulunan bir kartı ekleyin ya da yanlış satırı kaldırın; sonra
            onaylayın.
          </Text>
          <PartLines count={c} partKey={partKey} mode={editMode} />
        </Stack>
      ) : null}

      {rejecting ? (
        <RejectModal
          title={
            rejecting === 'keep'
              ? `${part.label} · eklemek için geri aç`
              : rejecting === 'selected'
                ? `${selected.size} satırı geri gönder · ${part.label}`
                : `${part.label} · tümünü geri gönder`
          }
          keep={rejecting === 'keep'}
          submitting={reject.isPending}
          onClose={() => setRejecting(null)}
          onSubmit={(note) => void doReject(note)}
        />
      ) : null}
    </Stack>
  );
}

/**
 * Sayım Onayları: the shelves, föyler and job boxes sent to approval (each on
 * its own), across the open counts. Whoever approves opens one, sees it against
 * the system, corrects it and approves it or sends lines back.
 */
export function CountApprovalsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const status = searchParams.get(STATUS_PARAM) === 'approved' ? 'approved' : 'review';
  const parts = useQuery(countPartsQueryOptions(status));
  const countId = Number.parseInt(searchParams.get(COUNT_PARAM) ?? '', 10);
  const partKey = searchParams.get(PART_PARAM);
  const set = (changes: Record<string, string | null>) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(changes)) {
          if (v === null) next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );
  const isChosen = (row: CountPartRow) => row.count === countId && row.key === partKey;

  const columns: DataTableColumn<CountPartRow>[] = [
    {
      key: 'count_number',
      header: 'Sayım',
      render: (row) => <span style={mono}>{row.count_number}</span>,
    },
    { key: 'warehouse_name', header: 'Depo' },
    { key: 'label', header: 'Bölüm', render: (row) => <Text fw={600}>{row.label}</Text> },
    {
      key: 'lines',
      header: 'Satır',
      align: 'right',
      render: (row) => row.card_lines + row.piece_lines,
    },
    {
      key: 'submitted',
      header: 'Gönderen',
      render: (row) => `${row.submitted_by_name || '-'} · ${formatDateTime(row.submitted_at)}`,
    },
    ...(status === 'approved'
      ? [
          {
            key: 'decided',
            header: 'Onaylayan',
            render: (row: CountPartRow) =>
              `${row.decided_by_name || '-'} · ${formatDateTime(row.decided_at)}`,
          } satisfies DataTableColumn<CountPartRow>,
        ]
      : []),
    { key: 'status', header: 'Durum', render: (row) => <PartStatusBadge status={row.status} /> },
  ];

  return (
    <>
      <PageHeader
        title="Sayım Onayları"
        subtitle="Her raf, föy ve iş kutusu sayımı bitince ayrı ayrı onaya gelir; onaylanan kilitlenir, stok sayımın tamamı işlenince değişir"
        icon="user-check"
        backTo="/warehouse/counts"
      />
      <Stack gap="md">
        <DataTable
          columnsKey="count-approval-parts"
          title={status === 'review' ? 'Onay bekleyenler' : 'Onaylananlar'}
          icon="fas fa-user-check"
          filters={
            <SegmentedControl
              size="xs"
              aria-label="Onay durumu"
              data={[
                { value: 'review', label: 'Onayda' },
                { value: 'approved', label: 'Onaylandı' },
              ]}
              value={status}
              onChange={(value) =>
                set({ [STATUS_PARAM]: value === 'approved' ? 'approved' : null })
              }
            />
          }
          data={parts.data ?? EMPTY_PARTS}
          columns={columns}
          getRowId={(row) => `${row.count}:${row.key}`}
          loading={parts.isFetching}
          onRowClick={(row) =>
            isChosen(row)
              ? set({ [COUNT_PARAM]: null, [PART_PARAM]: null })
              : set({ [COUNT_PARAM]: String(row.count), [PART_PARAM]: row.key })
          }
          rowStyle={(row) =>
            isChosen(row) ? { background: 'var(--mantine-color-red-light)' } : undefined
          }
          extraData={`${countId}:${partKey}`}
          emptyMessage={
            status === 'review' ? 'Onay bekleyen raf, föy ya da kutu yok' : 'Onaylanan bölüm yok'
          }
        />
        {Number.isFinite(countId) && partKey ? (
          <PartDetail key={`${countId}:${partKey}`} countId={countId} partKey={partKey} />
        ) : null}
      </Stack>
    </>
  );
}
