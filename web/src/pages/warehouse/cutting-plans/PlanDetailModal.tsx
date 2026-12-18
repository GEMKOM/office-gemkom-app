import { Anchor, Badge, Button, Checkbox, FileInput, Group, Stack, Text, Textarea } from '@mantine/core';
import { useLocalStorage } from '@mantine/hooks';
import { useMemo, useState } from 'react';
import {
  handOutCuttingPlan,
  planningRequestHref,
  reviewCuttingPlan,
  type PlanReadinessItem,
  type PlanRemnantClaim,
  type PlanReview,
  type PlanReviewDecision,
  type PlanRow,
} from '@/api/manufacturing/cuttingPlans';
import { formatDateTime } from '@/lib/format';
import {
  confirm,
  DataTable,
  DetailModal,
  FaIcon,
  FormModal,
  notify,
  type DataTableColumn,
  type DetailSection,
} from '@/ui';
import { barsText, cutText, piecesText } from './planCells';

// One cutting plan on Kesim Planı Çıkışı: the bars per length in one line
// each, the check list of every bar (from stock / bought, where to pick it,
// where a bought one stands in purchasing), to tick on screen or export for
// counting by hand (the ones outside too), the warehouse's decisions, and the
// step the plan is at: Depo onayı (approve / reject) or İmalata Ver. (The
// separate Boylar table went, 2026-12-18: the check list says it all.)

/** One row of the check list: a held lot, or bars still to buy. */
export interface CheckRow {
  id: string;
  item_code: string;
  item_name: string;
  length: string;
  count: number;
  source: string;
  warehouse: string;
  location: string;
  heat_number: string;
  piece_id: number | null;
  /** "14 × 180 mm": the parts cut from this length's bars. */
  pieces: string;
  /** "Kesilecek 1,4 m · 4,195 m fire depoya döner" ('' for bars not in hand). */
  use: string;
}

/** "Satın alınacak · Sipariş Verildi": where the bars still to come stand in
 * purchasing (with their counts when they stand in more than one place). */
export function purchaseSource(item: PlanReadinessItem): string {
  const open = (item.purchase ?? []).filter((p) => p.status !== 'received' && p.bars > 0);
  if (!open.length) return 'Satın alınacak';
  const states = open.map((p) => (open.length > 1 ? `${p.label} ${p.bars}` : p.label)).join(', ');
  return `Satın alınacak · ${states}`;
}

/** "0080 0060 … · 6 m: 12 boy — 8 stoktan, 4 satın alınacak (1 geldi)". */
export function lengthTotals(items: readonly PlanReadinessItem[]): string[] {
  return items.map((i) => {
    const parts: string[] = [];
    const stock = i.from_stock ?? 0;
    if (stock) {
      const gone = stock - (i.from_stock_ready ?? 0);
      parts.push(`${stock} stoktan${gone > 0 ? ` (${gone} bulunamadı)` : ''}`);
    }
    const buy = i.to_buy ?? 0;
    if (buy) {
      const came = i.to_buy_received ?? 0;
      parts.push(`${buy} satın alınacak${came ? ` (${came} geldi)` : ''}`);
    }
    return `${i.item_code} · ${i.length_label}: ${barsText(i.needed)}${parts.length ? ` — ${parts.join(', ')}` : ''}`;
  });
}

export function checkRows(
  items: readonly PlanReadinessItem[],
  claims: readonly PlanRemnantClaim[] = [],
): CheckRow[] {
  const rows: CheckRow[] = [];
  // Bars from another plan's remnant not in hand yet: not "bulunamadı", but awaited.
  const awaited = new Map<string, PlanRemnantClaim[]>();
  for (const c of claims) {
    if (c.status === 'held') continue;
    awaited.set(c.item_code, [...(awaited.get(c.item_code) ?? []), c]);
  }
  for (const i of items) {
    const base = {
      item_code: i.item_code,
      item_name: i.item_name,
      length: i.length_label,
      pieces: piecesText(i.pieces),
    };
    for (const l of i.lots ?? []) {
      rows.push({
        ...base,
        id: `${i.item_id}-${i.length_mm}-${l.piece_id}-${l.source}`,
        count: l.count,
        source: l.source === 'bought' ? 'Satın alındı' : 'Stoktan',
        warehouse: l.warehouse,
        location: l.location || 'konumsuz',
        heat_number: l.heat_number || '',
        piece_id: l.piece_id,
        use: cutText(l.cut_mm, l.remnants_mm),
      });
    }
    // Bars not in hand yet: stock bars no longer found, bought bars not received.
    let missingStock = (i.from_stock ?? 0) - (i.from_stock_ready ?? 0);
    for (const c of awaited.get(i.item_code) ?? []) {
      if (missingStock <= 0) break;
      missingStock -= 1;
      rows.push({
        ...base,
        id: `${i.item_id}-${i.length_mm}-claim-${c.source_session}-${c.bar_index}`,
        count: 1,
        source:
          c.status === 'broken'
            ? `${c.source_session} artığı: ${c.reason}`
            : `${c.source_session} artığı (kesimden sonra gelir)`,
        warehouse: '',
        location: '',
        heat_number: '',
        piece_id: null,
        use: '',
      });
    }
    if (missingStock > 0) {
      rows.push({
        ...base,
        id: `${i.item_id}-${i.length_mm}-stock-missing`,
        count: missingStock,
        source: 'Stoktan (bulunamadı)',
        warehouse: '',
        location: '',
        heat_number: '',
        piece_id: null,
        use: '',
      });
    }
    const toCome = (i.to_buy ?? 0) - (i.to_buy_received ?? 0);
    if (toCome > 0) {
      rows.push({
        ...base,
        id: `${i.item_id}-${i.length_mm}-buy`,
        count: toCome,
        source: purchaseSource(i),
        warehouse: '',
        location: '',
        heat_number: '',
        piece_id: null,
        use: '',
      });
    }
  }
  return rows;
}

const CHECK_COLUMNS: DataTableColumn<CheckRow>[] = [
  { key: 'item_code', header: 'Malzeme Kodu' },
  { key: 'item_name', header: 'Malzeme' },
  { key: 'length', header: 'Boy' },
  { key: 'pieces', header: 'Parçalar', render: (r) => r.pieces || '-' },
  { key: 'count', header: 'Adet', exportValue: (r) => r.count },
  { key: 'source', header: 'Kaynak' },
  { key: 'warehouse', header: 'Depo', render: (r) => r.warehouse || '-' },
  { key: 'location', header: 'Yer', render: (r) => r.location || '-' },
  { key: 'heat_number', header: 'Döküm No', render: (r) => r.heat_number || '-' },
  { key: 'piece_id', header: 'Parça No', render: (r) => (r.piece_id ? `#${r.piece_id}` : '-') },
  { key: 'use', header: 'Kesim / Fire', render: (r) => r.use || '-' },
];

/**
 * The check list's columns. Kontrol is ticked on screen as the bars are found
 * (kept in this browser per plan) and exported as ✓ (user request, 2026-12-17:
 * there was only an empty column to tick on the printed list).
 */
function checkColumns(
  checked: ReadonlySet<string>,
  toggle: (id: string) => void,
): DataTableColumn<CheckRow>[] {
  return [
    {
      key: 'checked',
      header: 'Kontrol',
      render: (r) => (
        <Checkbox
          aria-label={`${r.item_code} ${r.length} ${r.source} kontrol edildi`}
          checked={checked.has(r.id)}
          onChange={() => toggle(r.id)}
          onClick={(e) => e.stopPropagation()}
        />
      ),
      exportValue: (r) => (checked.has(r.id) ? '✓' : ''),
    },
    ...CHECK_COLUMNS,
  ];
}

function Reviews({ reviews }: { reviews: readonly PlanReview[] }) {
  return (
    <Stack gap="xs">
      {reviews.map((r) => (
        <div key={r.id}>
          <Group gap={6}>
            <Badge color={r.decision === 'approved' ? 'teal' : 'red'} variant="light" tt="none">
              {r.decision_label}
            </Badge>
            <Text size="xs" c="dimmed">
              {`${r.decided_by || '-'} · ${formatDateTime(r.decided_at)}`}
            </Text>
          </Group>
          {r.note ? (
            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
              {r.note}
            </Text>
          ) : null}
          {r.files.length ? (
            <Group gap="xs">
              {r.files.map((f) =>
                f.url ? (
                  <Anchor key={f.id} href={f.url} target="_blank" rel="noopener noreferrer" size="xs">
                    <FaIcon icon="fas fa-paperclip" /> {f.name}
                  </Anchor>
                ) : (
                  <Text key={f.id} size="xs">
                    {f.name}
                  </Text>
                ),
              )}
            </Group>
          ) : null}
        </div>
      ))}
    </Stack>
  );
}

/** Onayla / Reddet: a note (needed to reject) and any files. */
function ReviewModal({
  row,
  decision,
  onClose,
  onDone,
}: {
  row: PlanRow;
  decision: PlanReviewDecision;
  onClose: () => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const approve = decision === 'approved';
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await reviewCuttingPlan(row.key, decision, note.trim(), files);
      notify.success(
        approve
          ? `${row.key} onaylandı; planlama talebi satın almaya geçti.`
          : `${row.key} reddedildi; plan notla planlamaya döndü.`,
      );
      onDone();
    } catch (e) {
      setError(e);
    } finally {
      setSaving(false);
    }
  };
  return (
    <FormModal
      opened
      onClose={onClose}
      title={approve ? 'Kesim Planını Onayla' : 'Kesim Planını Reddet'}
      subtitle={`${row.key} · ${row.title}`}
      icon={approve ? 'fas fa-check' : 'fas fa-times'}
      size="md"
      onSubmit={() => void save()}
      submitting={saving}
      error={error}
      submitLabel={approve ? 'Onayla' : 'Reddet'}
      submitIcon={approve ? 'fas fa-check' : 'fas fa-times'}
      submitDisabled={!approve && !note.trim()}
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {approve
            ? 'Planın boyları kontrol edildi. Onaylayınca planlama talebi satın almaya geçer (her şey stoktansa talep tamamlanır).'
            : 'Planın onayı geri alınır, ayrılan stok boyları serbest kalır ve plan bu notla planlamaya döner. Planlama düzeltip yeniden onaylar.'}
        </Text>
        <Textarea
          label={approve ? 'Not (isteğe bağlı)' : 'Neden'}
          placeholder={approve ? 'Örn. dışarıdaki borular sayıldı.' : 'Örn. 2 m boy rafta yok, dışarıda da bulunamadı.'}
          rows={3}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
          required={!approve}
          data-autofocus
        />
        <FileInput
          label="Dosya"
          placeholder="Fotoğraf ya da kontrol listesi ekleyin"
          multiple
          clearable
          value={files}
          onChange={setFiles}
          leftSection={<FaIcon icon="fas fa-paperclip" />}
        />
      </Stack>
    </FormModal>
  );
}

export type PlanStage = 'review' | 'waiting' | 'done';

export function PlanDetailModal({
  row,
  stage,
  onClose,
  onChanged,
}: {
  row: PlanRow;
  stage: PlanStage;
  onClose: () => void;
  /** The plan moved on (approved, rejected or handed out): refresh the lists. */
  onChanged: () => void;
}) {
  const [deciding, setDeciding] = useState<PlanReviewDecision | null>(null);
  const [busy, setBusy] = useState(false);
  const readiness = row.readiness;
  const items = readiness?.items ?? [];
  const checks = checkRows(items, readiness?.claims ?? []);
  const reviews = row.reviews ?? [];
  const [checkedIds, setCheckedIds] = useLocalStorage<string[]>({
    key: `cutting-plan-check:${row.key}`,
    defaultValue: [],
  });
  const columns = useMemo(() => {
    const checked = new Set(checkedIds);
    return checkColumns(checked, (id) =>
      setCheckedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])),
    );
  }, [checkedIds, setCheckedIds]);
  const checkedCount = checks.filter((c) => checkedIds.includes(c.id)).length;

  const handOut = async () => {
    const ok = await confirm({
      title: 'Kesim Planını İmalata Ver',
      message:
        `${row.key} planının ${readiness?.bars ?? ''} boyu stoktan düşülecek; kullanılabilir fireler ` +
        'Kesim Fireleri sekmesinde teslim alınmayı bekleyecek. Bu işlem geri alınamaz.',
      confirmLabel: 'Evet, İmalata Ver',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await handOutCuttingPlan(row.key);
      notify.success(`${row.key} imalata verildi.`);
      onChanged();
      onClose();
    } catch (e) {
      notify.error(e, { fallback: 'Çıkış yapılamadı.' });
    } finally {
      setBusy(false);
    }
  };

  const sections: DetailSection[] = [
    {
      title: 'Plan',
      icon: 'fas fa-info-circle',
      fields: [
        { label: 'İşler', value: row.jobs.join(', '), span: 4 },
        {
          label: 'Planlama Talebi',
          span: 4,
          render: row.planning_request_number ? (
            <Anchor
              href={planningRequestHref(row.planning_request_number)}
              target="_blank"
              rel="noopener noreferrer"
              size="sm"
            >
              {row.planning_request_number}
            </Anchor>
          ) : (
            <Text size="sm" c="dimmed">
              {row.warehouse_review === 'pending'
                ? 'Onayladığınızda açılır; satın alınacak boylar talebe girer'
                : 'Satın alma yok, hepsi stoktan'}
            </Text>
          ),
        },
        { label: 'Onaylayan (planlama)', value: row.confirmed_by, span: 4 },
        { label: 'Onay tarihi', value: row.confirmed_at, type: 'datetime', span: 4 },
        {
          label: 'Çıkış',
          value: row.handed_out_at,
          type: 'datetime',
          span: 4,
          hidden: !row.handed_out_at,
        },
        { label: 'Veren', value: row.handed_out_by, span: 4, hidden: !row.handed_out_at },
      ],
    },
    {
      title: 'Kontrol Listesi',
      icon: 'fas fa-clipboard-check',
      hidden: checks.length === 0,
      content: (
        <Stack gap={6}>
          <Stack gap={0}>
            {lengthTotals(items).map((line) => (
              <Text key={line} size="sm" fw={500}>
                {line}
              </Text>
            ))}
          </Stack>
          <Text size="xs" c="dimmed">
            Bulduğunuz boyları Kontrol sütununda işaretleyin ({checkedCount}/{checks.length}). Yerinde
            saymak için Excel&apos;e de aktarabilirsiniz (dışarıdaki borular dahil).
          </Text>
          <DataTable
            data={checks}
            columns={columns}
            getRowId={(r) => r.id}
            exportable={{ fileName: `${row.key}_kontrol_listesi`, sheetName: row.key }}
            striped
          />
        </Stack>
      ),
    },
    {
      title: 'Depo Kararları',
      icon: 'fas fa-gavel',
      hidden: reviews.length === 0,
      content: <Reviews reviews={reviews} />,
    },
  ];

  return (
    <>
      <DetailModal
        opened
        onClose={onClose}
        title={`${row.key} · ${row.title}`}
        subtitle={row.warehouse_review_label || undefined}
        icon="fas fa-ruler-horizontal"
        size={1100}
        sections={sections}
        footerActions={
          stage === 'review' ? (
            <>
              <Button
                color="red"
                variant="light"
                leftSection={<FaIcon icon="fas fa-times" />}
                onClick={() => setDeciding('rejected')}
              >
                Reddet
              </Button>
              <Button
                color="green"
                leftSection={<FaIcon icon="fas fa-check" />}
                onClick={() => setDeciding('approved')}
              >
                Onayla
              </Button>
            </>
          ) : stage === 'waiting' ? (
            <Button
              color="green"
              leftSection={<FaIcon icon="fas fa-dolly" />}
              disabled={!readiness?.ready}
              loading={busy}
              onClick={() => void handOut()}
            >
              İmalata Ver
            </Button>
          ) : null
        }
      />
      {deciding ? (
        <ReviewModal
          row={row}
          decision={deciding}
          onClose={() => setDeciding(null)}
          onDone={() => {
            setDeciding(null);
            onChanged();
            onClose();
          }}
        />
      ) : null}
    </>
  );
}

/** "Hazır", "N boy bekleniyor", ...: where the plan stands, for the table. */
export function planState(row: PlanRow) {
  const items = row.readiness?.items ?? [];
  const waitingBought = items.reduce((n, i) => n + (i.to_buy ?? 0) - (i.to_buy_received ?? 0), 0);
  const missingStock = items.reduce((n, i) => n + (i.from_stock ?? 0) - (i.from_stock_ready ?? 0), 0);
  const fromStock = items.reduce((n, i) => n + (i.from_stock ?? 0), 0);
  const toBuy = items.reduce((n, i) => n + (i.to_buy ?? 0), 0);
  return { waitingBought, missingStock, fromStock, toBuy, ready: Boolean(row.readiness?.ready) };
}

