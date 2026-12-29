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
  TextInput,
  Tooltip,
} from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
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
  compareValues,
  confirm,
  DataTable,
  FaIcon,
  FormModal,
  fromOrdering,
  notify,
  PageHeader,
  toOrdering,
  type DataTableColumn,
  type SortDir,
} from '@/ui';
import { fold } from '@/ui/FilterBar/SuggestField';
import { CountCardLines } from './CountCardLines';
import { partOf, PartStatusBadge } from './CountPartBar';
import { CountPieceLines } from './CountPieceLines';
import { barColumns, cardColumns, plateColumns } from './CountReview';
import { type CountMode, mono, REVIEW_STATUS_LABELS } from './countShared';
import { BarSheetEntry } from './BarSheetEntry';
import { PlateSheetEntry } from './PlateSheetEntry';

const COUNT_PARAM = 'sayim';
const PART_PARAM = 'bolum';
const STATUS_PARAM = 'durum';
const SEARCH_PARAM = 'ara';
const SORT_PARAM = 'sira';
/** Shown to a part's counters when it is opened again with no note typed. */
const KEEP_NOTE = 'Unutulanı ekleyin; girilen miktarlar silinmedi';
const EMPTY_PARTS: CountPartRow[] = [];

const KINDS: { value: ReviewKind; label: string }[] = [
  { value: 'cards', label: 'Kartlar' },
  { value: 'plate', label: 'Sac' },
  { value: 'boy', label: 'Boy' },
];

/** Case, accents and the dotted / dotless i are ignored: "i12" finds the shelf "I12". */
const foldText = (text: string) => fold(text).replaceAll('ı', 'i');

/** Whether every word typed is somewhere in the texts. */
function matchesSearch(term: string, texts: (string | number | null | undefined)[]) {
  const words = foldText(term).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = texts.map((text) => foldText(String(text ?? ''))).join('\n');
  return words.every((word) => hay.includes(word));
}

const amount = (value: string | number | null | undefined) =>
  value === null || value === undefined || value === '' ? null : Number(value);
const time = (iso: string | null) => (iso ? Date.parse(iso) : null);

/** What each column of the list sorts by. */
const PART_SORT: Record<string, (row: CountPartRow) => unknown> = {
  count_number: (row) => row.count_number,
  warehouse_name: (row) => row.warehouse_name,
  label: (row) => row.label,
  lines: (row) => row.card_lines + row.piece_lines,
  submitted: (row) => row.submitted_by_name,
  submitted_at: (row) => time(row.submitted_at),
  decided: (row) => row.decided_by_name,
  decided_at: (row) => time(row.decided_at),
  status: (row) => row.status_label,
};

/**
 * What each column of "Sistemle karşılaştırma" sorts by. Fark sorts by how
 * far off the row is, whichever way: the rows to look at end up together.
 */
const REVIEW_SORT: Record<string, (row: PartReviewRow) => unknown> = {
  card: (row) => row.item_code,
  code: (row) => (row.kind === 'plate' ? row.code : null),
  item_unit: (row) => (row.kind === 'cards' ? row.item_unit : null),
  here: (row) => amount(row.here),
  length: (row) => (row.kind === 'boy' ? amount(row.length_mm) : null),
  counted: (row) => amount(row.counted),
  system: (row) => amount(row.system),
  quantity: (row) => amount(row.counted),
  difference: (row) => {
    const value = row.kind === 'plate' ? null : amount(row.difference);
    return value === null ? null : Math.abs(value);
  },
  status: (row) => REVIEW_STATUS_LABELS[row.status] ?? row.status,
};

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
  const [lineSearch, setLineSearch] = useState('');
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
  const kindRows = rows?.[shownKind ?? 'cards'] ?? [];
  // A ticked row that the search hides stays ticked: the button counts every ticked row.
  const shownRows = lineSearch.trim()
    ? kindRows.filter((row) =>
        matchesSearch(lineSearch, [
          row.item_code,
          row.item_name,
          row.kind === 'plate' ? row.code : row.job_no,
        ]),
      )
    : kindRows;
  const table = <T extends ReviewRow>(columnsKey: string, columns: DataTableColumn<T>[]) => (
    <DataTable<T>
      // Each kind has its own columns: a sort on one is not carried to the next.
      key={columnsKey}
      columnsKey={columnsKey}
      columns={[columns[0]!, hereColumn<T>(), ...columns.slice(1)].map((column) => {
        const value = REVIEW_SORT[column.key];
        return value
          ? {
              ...column,
              sortable: true,
              accessor: (row: T) => value(row as unknown as PartReviewRow),
            }
          : column;
      })}
      data={shownRows as unknown as T[]}
      getRowId={(row) => row.key}
      loading={review.isFetching}
      toolbar={
        <TextInput
          size="xs"
          w={220}
          aria-label="Satırlarda ara"
          placeholder="Kod veya ad ara…"
          leftSection={<FaIcon icon="fas fa-search" />}
          value={lineSearch}
          onChange={(e) => setLineSearch(e.currentTarget.value)}
        />
      }
      selection={
        canApprove && part.status !== 'counting'
          ? { selectedIds: [...selected.keys()], onChange: changeSelection }
          : undefined
      }
      title="Sistemle karşılaştırma"
      icon="fas fa-balance-scale"
      emptyMessage={lineSearch.trim() ? 'Aramaya uyan satır yok' : 'Satır yok'}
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

/** The list in the order of a sorted column; unsorted, as the server sent it (oldest first). */
function sortParts(rows: CountPartRow[], sortBy: string | null, sortDir: SortDir) {
  const value = sortBy ? PART_SORT[sortBy] : undefined;
  if (!value) return rows;
  const way = sortDir === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => way * compareValues(value(a), value(b)));
}

/**
 * Sayım Onayları: the shelves, föyler and job boxes sent to approval (each on
 * its own), across the open counts. Whoever approves searches or sorts the
 * list and opens one: it then takes the list's place, so what is checked is at
 * the top of the page, and Önceki / Sonraki step through the list as it was
 * searched and sorted.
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
  // Typed here and copied to the address, so a refresh keeps the search.
  const [search, setSearch] = useState(() => searchParams.get(SEARCH_PARAM) ?? '');
  const { sortBy, sortDir } = fromOrdering(searchParams.get(SORT_PARAM));
  const all = parts.data ?? EMPTY_PARTS;
  const rows = useMemo(
    () =>
      sortParts(
        all.filter((row) =>
          matchesSearch(search, [
            row.count_number,
            row.warehouse_name,
            row.label,
            row.submitted_by_name,
            row.decided_by_name,
          ]),
        ),
        sortBy,
        sortDir,
      ),
    [all, search, sortBy, sortDir],
  );

  const chosenId = Number.isFinite(countId) && partKey ? `${countId}:${partKey}` : null;
  const rowId = (row: CountPartRow) => `${row.count}:${row.key}`;
  const index = chosenId ? rows.findIndex((row) => rowId(row) === chosenId) : -1;
  // Where the open part was in the list: once it is approved it leaves the
  // list, and Sonraki must still lead to the part that came after it.
  const [seen, setSeen] = useState<{ id: string; index: number } | null>(null);
  if (chosenId && index >= 0 && (seen?.id !== chosenId || seen.index !== index)) {
    setSeen({ id: chosenId, index });
  }
  const at = index >= 0 ? index : seen && seen.id === chosenId ? seen.index : -1;
  const previous = at > 0 ? rows[Math.min(at, rows.length) - 1] : undefined;
  const next = index >= 0 ? rows[index + 1] : at >= 0 ? rows[at] : undefined;
  const open = (row: CountPartRow) =>
    set({ [COUNT_PARAM]: String(row.count), [PART_PARAM]: row.key });

  // The opened part starts at the top, wherever in a long list it was clicked.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (chosenId) top.current?.scrollIntoView?.({ block: 'start' });
  }, [chosenId]);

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
    { key: 'submitted', header: 'Gönderen', render: (row) => row.submitted_by_name || '-' },
    {
      key: 'submitted_at',
      header: 'Gönderilme',
      render: (row) => formatDateTime(row.submitted_at),
    },
    ...(status === 'approved'
      ? ([
          { key: 'decided', header: 'Onaylayan', render: (row) => row.decided_by_name || '-' },
          {
            key: 'decided_at',
            header: 'Onaylanma',
            render: (row) => formatDateTime(row.decided_at),
          },
        ] satisfies DataTableColumn<CountPartRow>[])
      : []),
    { key: 'status', header: 'Durum', render: (row) => <PartStatusBadge status={row.status} /> },
  ];
  const listed = status === 'review' ? 'onay bekleyen' : 'onaylanan';

  return (
    <>
      <PageHeader
        title="Sayım Onayları"
        subtitle="Her raf, föy ve iş kutusu sayımı bitince ayrı ayrı onaya gelir; onaylanan kilitlenir, stok sayımın tamamı işlenince değişir"
        icon="user-check"
        backTo="/warehouse/counts"
      />
      {chosenId && partKey ? (
        <Stack gap="md">
          <Paper withBorder p="xs" ref={top} style={{ scrollMarginTop: 72 }}>
            <Group justify="space-between">
              <Button
                variant="default"
                leftSection={<FaIcon icon="fas fa-arrow-left" />}
                onClick={() => set({ [COUNT_PARAM]: null, [PART_PARAM]: null })}
              >
                Listeye dön
              </Button>
              <Group gap="xs">
                <Text size="sm" c="dimmed">
                  {index >= 0 ? `${index + 1} / ${rows.length}` : rows.length} {listed}
                  {search.trim() ? ` · arama: ${search.trim()}` : ''}
                </Text>
                <Button
                  variant="default"
                  leftSection={<FaIcon icon="fas fa-chevron-left" />}
                  disabled={!previous}
                  onClick={() => previous && open(previous)}
                >
                  Önceki
                </Button>
                <Button
                  variant="default"
                  rightSection={<FaIcon icon="fas fa-chevron-right" />}
                  disabled={!next}
                  onClick={() => next && open(next)}
                >
                  Sonraki
                </Button>
              </Group>
            </Group>
          </Paper>
          <PartDetail key={chosenId} countId={countId} partKey={partKey} />
        </Stack>
      ) : (
        <DataTable
          columnsKey="count-approval-parts"
          title={status === 'review' ? 'Onay bekleyenler' : 'Onaylananlar'}
          icon="fas fa-user-check"
          filters={
            <Group gap="sm">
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
              <TextInput
                size="xs"
                w={260}
                maw="100%"
                aria-label="Onaylarda ara"
                placeholder="Bölüm, sayım, depo veya kişi ara…"
                leftSection={<FaIcon icon="fas fa-search" />}
                value={search}
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  setSearch(value);
                  set({ [SEARCH_PARAM]: value.trim() || null });
                }}
              />
              <Text size="xs" c="dimmed">
                {search.trim() ? `${rows.length} / ${all.length}` : all.length} {listed}
              </Text>
            </Group>
          }
          data={rows}
          columns={columns}
          sortable
          sort={{
            sortBy,
            sortDir,
            onSortChange: (by, dir) => set({ [SORT_PARAM]: toOrdering(by, dir) ?? null }),
          }}
          getRowId={rowId}
          loading={parts.isFetching}
          onRowClick={open}
          emptyMessage={
            search.trim() && all.length
              ? 'Aramaya uyan bölüm yok'
              : status === 'review'
                ? 'Onay bekleyen raf, föy ya da kutu yok'
                : 'Onaylanan bölüm yok'
          }
        />
      )}
    </>
  );
}
