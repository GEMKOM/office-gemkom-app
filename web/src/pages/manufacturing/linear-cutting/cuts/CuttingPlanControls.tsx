import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  Loader,
  Modal,
  NumberInput,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  confirmCuttingPlan,
  cuttingPlanKeys,
  cuttingPlanReadinessQueryOptions,
  cuttingSettingsQueryOptions,
  patchCuttingSettings,
  planningRequestHref,
  previewCuttingPlan,
  REMNANT_STATUS,
  setCuttingPlanStockLots,
  cuttingPlanStockLotsQueryOptions,
  unconfirmCuttingPlan,
  type PlanConfirmResult,
  type PlanReadiness,
  type PlanRemnant,
  type PlanStockLot,
  type PlanSummary,
  type StockLotState,
} from '@/api/manufacturing/cuttingPlans';
import type { LinearCuttingSession } from '@/api/manufacturing/linearCuttingSessions';
import { formatDateTime } from '@/lib/format';
import { RevisionChanges } from '../shared/RevisionChanges';
import { RevisionStatus, StartRevisionButton } from './PlanRevisionControls';
import {
  confirm,
  errorMessage,
  FaIcon,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalSection,
  modalClassNames,
  notify,
  Panel,
} from '@/ui';

// Lineer Kesim cutting plans (backend linear_cutting/plans.py): bar requests
// come from here. The plan cuts from bars in stock first; confirm holds them
// and opens whole new bars as planning lines; the warehouse's hand-out
// (Depo → Kesim Planı Çıkışı) counts the plan as cut. Planning chooses which
// stock lots the plan may use (Stoktaki Boylar); the warehouse receives each
// bar's remnant afterwards (Kesim Artıkları).

/** "1.250 mm". */
export function mmText(value: number | null | undefined) {
  return value != null ? `${value.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} mm` : '-';
}

/**
 * A session on the cutting-plan flow: optimized/confirmed as a plan, or new (not
 * confirmed the old way). A backend without the field (undefined) is the old flow.
 */
export function isPlanFlow(session: LinearCuttingSession | null | undefined) {
  if (!session || session.uses_piece_stock === undefined) return false;
  return session.uses_piece_stock || !session.planning_request_created;
}

const PRIORITIES = [
  { value: 'normal', label: 'Normal' },
  { value: 'urgent', label: 'Acil' },
  { value: 'critical', label: 'Kritik' },
];

function today() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function StockTable({ stock }: { stock: PlanSummary['stock'] }) {
  if (!stock.length) return <Text c="dimmed">Stoktan boy kullanılmıyor.</Text>;
  return (
    <Table striped withTableBorder fz="sm">
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Malzeme</Table.Th>
          <Table.Th>Boy</Table.Th>
          <Table.Th>Yer</Table.Th>
          <Table.Th ta="right">Adet</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {stock.map((s, i) => (
          <Table.Tr key={s.piece_id ?? `expected-${i}`}>
            <Table.Td>{s.item_code || '-'}</Table.Td>
            <Table.Td>
              {s.length_mm != null ? `${(s.length_mm / 1000).toLocaleString('tr-TR')} m` : '-'}
            </Table.Td>
            <Table.Td>{s.warehouse || '-'}</Table.Td>
            <Table.Td ta="right">{s.count}</Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

/** The remnants of other plans this plan counts on, and what to do when one won't come. */
function ClaimsNote({ readiness, revise }: { readiness: PlanReadiness; revise: boolean }) {
  const claims = readiness.claims ?? [];
  if (!claims.length) return null;
  const broken = claims.filter((c) => c.status === 'broken');
  return (
    <Alert
      color={broken.length ? 'red' : 'blue'}
      icon={<FaIcon icon={broken.length ? 'fas fa-exclamation-triangle' : 'fas fa-recycle'} />}
    >
      <Text size="sm" fw={500}>Başka planların fireleri</Text>
      {claims.map((c) => (
        <Text key={`${c.source_session}-${c.bar_index}`} size="sm">
          {`${c.source_session} · ${c.item_code} · ${c.length_label}: `}
          {c.status === 'held'
            ? 'geldi, bu plana ayrıldı'
            : c.status === 'waiting'
              ? 'o plan imalata verilince firesi bu plana ayrılır'
              : c.reason}
        </Text>
      ))}
      {broken.length ? (
        <Text size="sm" mt={4}>
          Bu fire(ler) gelmeyecek: {revise ? <b>Planı Revize Et</b> : <b>Onayı Geri Al</b>}
          {revise ? "'e" : "'a"} basıp planı yeniden optimize edin.
        </Text>
      ) : null}
    </Alert>
  );
}

function LinesTable({ lines }: { lines: PlanSummary['lines'] }) {
  if (!lines.length)
    return <Text c="dimmed">Satın alınacak boy yok; plan stoktan karşılanıyor.</Text>;
  return (
    <Table striped withTableBorder fz="sm">
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Malzeme</Table.Th>
          <Table.Th>İş No</Table.Th>
          <Table.Th>Boy</Table.Th>
          <Table.Th ta="right">Adet</Table.Th>
          <Table.Th ta="right">Miktar</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {lines.map((l, i) => (
          <Table.Tr key={`${l.item_id}-${l.stock_length_mm}-${l.job_no}-${i}`}>
            <Table.Td>
              <Text size="sm" fw={600}>
                {l.item_code}
              </Text>
              <Text size="xs" c="dimmed">
                {l.item_name}
              </Text>
            </Table.Td>
            <Table.Td>{l.job_no || '-'}</Table.Td>
            <Table.Td>{l.length_label}</Table.Td>
            <Table.Td ta="right">{l.count}</Table.Td>
            <Table.Td ta="right">
              {l.quantity != null
                ? `${Number(l.quantity).toLocaleString('tr-TR')} ${l.unit || ''}`
                : '-'}
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

/** Confirm with an editable preview: what the plan holds from stock and buys. */
export function PlanConfirmModal({
  sessionKey,
  revising = false,
  opened,
  onClose,
  onDone,
}: {
  sessionKey: string | null;
  /** The plan is being revised: what goes to the warehouse is its changes. */
  revising?: boolean;
  opened: boolean;
  onClose: () => void;
  onDone: (result: PlanConfirmResult) => void;
}) {
  // Mounted only while open (see the page), so every opening asks afresh.
  const previewQuery = useQuery({
    queryKey: [...cuttingPlanKeys.all, 'preview', sessionKey],
    queryFn: () => previewCuttingPlan(sessionKey!),
    enabled: opened && !!sessionKey,
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });
  const preview: PlanSummary | null = previewQuery.data ?? null;
  const error = previewQuery.error ? errorMessage(previewQuery.error) : null;
  const [neededDate, setNeededDate] = useState(today());
  const [priority, setPriority] = useState<string>('normal');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!sessionKey) return;
    setBusy(true);
    try {
      const res = await confirmCuttingPlan(sessionKey, {
        needed_date: neededDate || null,
        priority,
      });
      notify.success(
        res.revision
          ? 'Revizyon depo onayına gönderildi.'
          : res.planning_request_number
          ? `Plan onaylandı; planlama talebi ${res.planning_request_number} satın almaya hazır.`
          : res.request_after_review
            ? 'Plan onaylandı; stoktaki boylar ayrıldı. Planlama talebi depo onaylayınca açılır.'
            : 'Plan onaylandı; boylar stoktan ayrıldı.',
      );
      onDone(res);
    } catch (e) {
      notify.error(e, { fallback: 'Plan onaylanamadı.' });
    } finally {
      setBusy(false);
    }
  };

  const revision = preview?.revision ?? null;
  const unchanged = Boolean(revision && !revision.changes.length);
  const buys = Boolean(preview?.lines.length);
  const stale = Boolean(preview?.stock_choice_changed);
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size="xl"
      withCloseButton={false}
      classNames={modalClassNames}
    >
      <ModalHeader
        title={revising ? 'Revizyonu Depoya Gönder' : 'Kesim Planını Onayla'}
        subtitle={
          revising
            ? 'Depo yalnız değişen boyları onaylar. Onaylanınca aynı planlama talebinin açık kalemleri güncellenir.'
            : 'Stoktaki boylar plana ayrılır. Depo onaylayınca planlama talebi açılır; eksik boylar satın almaya geçer.'
        }
        icon="fas fa-check-circle"
      />
      <ModalBody>
        {error ? (
          <Alert color="red" icon={<FaIcon icon="fas fa-exclamation-triangle" />}>
            {error}
          </Alert>
        ) : !preview ? (
          <Group justify="center" p="lg">
            <Loader size="sm" />
          </Group>
        ) : (
          <Stack gap="md">
            {stale ? (
              <Alert color="orange" icon={<FaIcon icon="fas fa-exclamation-triangle" />}>
                Stoktaki boyların seçimi son optimizasyondan sonra değişti. Onaylamadan önce{' '}
                <b>Optimize Et</b>&apos;e basın.
              </Alert>
            ) : null}
            {revision ? (
              <ModalSection title="Değişen Boylar" icon="fas fa-exchange-alt">
                <RevisionChanges changes={revision.changes} />
              </ModalSection>
            ) : (
              <>
                <ModalSection title="Stoktan Kullanılacak Boylar" icon="fas fa-warehouse">
                  <StockTable stock={preview.stock} />
                </ModalSection>
                <ModalSection title="Satın Alınacak Yeni Boylar" icon="fas fa-shopping-cart">
                  <LinesTable lines={preview.lines} />
                </ModalSection>
              </>
            )}
            {buys && !revision ? (
              <ModalSection
                title="Planlama Talebi"
                icon="fas fa-file-alt"
                description="Talep, depo planı onaylayınca bu tarih ve öncelikle açılır."
              >
                <Group grow>
                  <TextInput
                    type="date"
                    label="İhtiyaç Tarihi"
                    value={neededDate}
                    onChange={(e) => setNeededDate(e.currentTarget.value)}
                  />
                  <Select
                    label="Öncelik"
                    data={PRIORITIES}
                    value={priority}
                    onChange={(v) => setPriority(v || 'normal')}
                    allowDeselect={false}
                  />
                </Group>
              </ModalSection>
            ) : null}
          </Stack>
        )}
      </ModalBody>
      <ModalFooter>
        <Button variant="default" onClick={onClose}>
          Vazgeç
        </Button>
        <Button
          color="green"
          leftSection={<FaIcon icon="fas fa-check" />}
          disabled={!preview || stale || unchanged}
          loading={busy}
          onClick={() => void submit()}
        >
          {revising ? 'Depoya Gönder' : 'Onayla'}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function ReadinessTable({ readiness }: { readiness: PlanReadiness }) {
  return (
    <Table withTableBorder fz="sm">
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Malzeme</Table.Th>
          <Table.Th>Boy</Table.Th>
          <Table.Th ta="right">Gereken</Table.Th>
          <Table.Th ta="right">Depoda</Table.Th>
          <Table.Th ta="right">Bekleniyor</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {readiness.items.map((i) => (
          <Table.Tr key={`${i.item_id}-${i.length_mm}`}>
            <Table.Td>{i.item_code}</Table.Td>
            <Table.Td>{i.length_label}</Table.Td>
            <Table.Td ta="right">{i.needed}</Table.Td>
            <Table.Td ta="right">{i.ready}</Table.Td>
            <Table.Td
              ta="right"
              c={i.missing ? 'orange' : undefined}
              fw={i.missing ? 600 : undefined}
            >
              {i.missing}
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

/** Each handed-out bar's remnant and what the warehouse did with it. */
function RemnantsTable({ remnants }: { remnants: PlanRemnant[] }) {
  return (
    <Table withTableBorder fz="sm">
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Boy</Table.Th>
          <Table.Th>Malzeme</Table.Th>
          <Table.Th ta="right">Beklenen Fire</Table.Th>
          <Table.Th ta="right">Teslim Alınan</Table.Th>
          <Table.Th>Durum</Table.Th>
          <Table.Th>Not</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {remnants.map((r) => (
          <Table.Tr key={r.id}>
            <Table.Td>{r.bar_index}</Table.Td>
            <Table.Td>{r.item_code}</Table.Td>
            <Table.Td ta="right">{mmText(r.expected_mm)}</Table.Td>
            <Table.Td ta="right">{r.received_mm != null ? mmText(r.received_mm) : '-'}</Table.Td>
            <Table.Td>
              <Badge color={REMNANT_STATUS[r.status].color} variant="light" tt="none">
                {REMNANT_STATUS[r.status].label}
              </Badge>
            </Table.Td>
            <Table.Td>
              {[r.note, r.remnant_piece?.location ? `Konum ${r.remnant_piece.location}` : '']
                .filter(Boolean)
                .join(' · ') || '-'}
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

/** A confirmed plan: bars ready for the warehouse, hand-out, undo confirm. */
/** The warehouse rejected the confirmed plan: its note, so planning can fix the plan. */
export function WarehouseRejected({
  review,
}: {
  review: NonNullable<LinearCuttingSession['last_review']>;
}) {
  return (
    <Alert
      mt="sm"
      color="red"
      title="Depo planı reddetti"
      icon={<FaIcon icon="fas fa-times-circle" />}
    >
      <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
        {review.note || '-'}
      </Text>
      <Text size="xs" c="dimmed" mt={4}>
        {`${review.decided_by || 'Depo'} · ${formatDateTime(review.decided_at)}. Planın onayı geri alındı ve stoktan ayrılan boylar serbest kaldı. Planı düzeltip yeniden onaylayın; depo tekrar kontrol eder.`}
      </Text>
    </Alert>
  );
}

export function PlanStatus({
  session,
  onChanged,
  onRevised,
}: {
  session: LinearCuttingSession;
  onChanged: () => void | Promise<void>;
  /** A revision started, was withdrawn or cancelled: the plan as it is now. */
  onRevised: (session: LinearCuttingSession) => void | Promise<void>;
}) {
  const queryClient = useQueryClient();
  const readiness = useQuery({
    ...cuttingPlanReadinessQueryOptions(session.key),
    enabled: !!session.confirmed_at,
  });
  const [busy, setBusy] = useState(false);
  const row = readiness.data;
  const handedOutAt = row?.handed_out_at || session.handed_out_at;
  const requestNumber = row?.planning_request_number ?? session.planning_request_number ?? null;
  // Its planning request was cancelled: the new bars won't be bought, the warehouse can't hand
  // it out; undo the confirm and confirm again (a new request).
  const cancelled = row
    ? Boolean(row.request_cancelled)
    : session.planning_request_status === 'cancelled';
  // A plan the warehouse approved can be changed in part (undefined: an older backend).
  const canRevise =
    session.revision !== undefined && !cancelled && session.warehouse_review !== 'pending';

  const undo = async () => {
    const ok = await confirm({
      title: 'Onayı Geri Al',
      message:
        'Stoktan ayrılan boylar serbest kalır, planın planlama talebi kalemleri ve kesim görevleri silinir.',
      confirmLabel: 'Evet, Geri Al',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await unconfirmCuttingPlan(session.key);
      notify.success('Onay geri alındı; plan yeniden düzenlenebilir.');
      void queryClient.invalidateQueries({ queryKey: cuttingPlanKeys.all });
      await onChanged();
    } catch (e) {
      notify.error(e, { fallback: 'Onay geri alınamadı.' });
    } finally {
      setBusy(false);
    }
  };

  if (session.revision) {
    return (
      <RevisionStatus session={session} revision={session.revision} onRevised={onRevised} />
    );
  }
  if (handedOutAt) {
    const remnants = row?.remnants ?? [];
    return (
      <Stack gap="xs" mt="sm">
        <Alert color="green" icon={<FaIcon icon="fas fa-check-double" />}>
          İmalata çıkışı yapıldı ({formatDateTime(handedOutAt)}). Kesilen boylar işlere işlendi.
          Kullanılabilir fireler ({session.min_remnant_mm ?? '-'} mm ve üzeri) depo teslim
          aldığında Hammadde&apos;ye girer; gelmeyen fire kayıp sayılır.
        </Alert>
        {readiness.isPending ? (
          <Loader size="xs" />
        ) : remnants.length ? (
          <RemnantsTable remnants={remnants} />
        ) : (
          <Text size="xs" c="dimmed">
            Bu planda kullanılabilir fire kalmadı.
          </Text>
        )}
      </Stack>
    );
  }
  return (
    <Stack gap="xs" mt="sm">
      <Group justify="space-between">
        <Group gap="xs">
          {cancelled ? (
            <Badge color="red" variant="light" tt="none" leftSection={<FaIcon icon="fas fa-ban" />}>
              Planlama talebi iptal edildi
            </Badge>
          ) : session.warehouse_review === 'pending' ? (
            <Badge
              color="orange"
              variant="light"
              tt="none"
              leftSection={<FaIcon icon="fas fa-hourglass-half" />}
              title="Depo planın boylarını kontrol edip onaylayınca talep satın almaya geçer"
            >
              Onaylandı · Depo onayı bekliyor
            </Badge>
          ) : (
            <Badge
              color="green"
              variant="light"
              tt="none"
              leftSection={<FaIcon icon="fas fa-check-circle" />}
            >
              {session.revision_no ? `Onaylandı · Revizyon ${session.revision_no}` : 'Onaylandı'}
            </Badge>
          )}
          {requestNumber ? (
            <Badge
              component="a"
              href={planningRequestHref(requestNumber)}
              target="_blank"
              rel="noopener"
              title="Planlama talebini yeni sekmede aç"
              color={cancelled ? 'red' : undefined}
              variant="light"
              tt="none"
              style={{ cursor: 'pointer' }}
              rightSection={<FaIcon icon="fas fa-external-link-alt" />}
            >
              Planlama Talebi {requestNumber}
            </Badge>
          ) : null}
          {cancelled ? null : row?.readiness ? (
            row.readiness.ready ? (
              <Badge color="teal" variant="light" tt="none">
                Boylar depoda · çıkış yapılabilir
              </Badge>
            ) : (
              <Badge color="orange" variant="light" tt="none">
                Boylar bekleniyor
              </Badge>
            )
          ) : null}
        </Group>
        <Group gap="xs">
          {canRevise ? <StartRevisionButton sessionKey={session.key} onRevised={onRevised} /> : null}
          <Button
            size="xs"
            variant="default"
            color="red"
            leftSection={<FaIcon icon="fas fa-undo" />}
            loading={busy}
            onClick={() => void undo()}
          >
            Onayı Geri Al
          </Button>
        </Group>
      </Group>
      {cancelled ? (
        <Alert color="orange" icon={<FaIcon icon="fas fa-exclamation-triangle" />}>
          Planın planlama talebi{requestNumber ? ` (${requestNumber})` : ''} iptal edildi: yeni
          boylar satın alınmayacak ve depo bu planın çıkışını yapamaz; stoktan ayrılan boylar
          serbest bırakıldı. Planı düzenleyip yeniden onaylamak için <b>Onayı Geri Al</b>&apos;a
          basın; yeni onay yeni bir planlama talebi açar.
        </Alert>
      ) : readiness.isPending ? (
        <Loader size="xs" />
      ) : row?.readiness ? (
        <>
          <ClaimsNote readiness={row.readiness} revise={canRevise} />
          <ReadinessTable readiness={row.readiness} />
        </>
      ) : null}
      {cancelled ? null : (
        <Text size="xs" c="dimmed">
          Depo, boylar geldikten sonra Depo → Kesim Planı Çıkışı&apos;ndan planı imalata verir; o
          anda plan kesilmiş sayılır.
        </Text>
      )}
    </Stack>
  );
}

/** The minimum length of a usable remnant (planning can change it). */
export function MinRemnantSetting() {
  const queryClient = useQueryClient();
  const settings = useQuery(cuttingSettingsQueryOptions());
  // What the user typed; until then the saved value.
  const [draft, setDraft] = useState<number | string | null>(null);
  const value = draft ?? settings.data?.min_remnant_mm ?? '';
  const setValue = setDraft;
  const [busy, setBusy] = useState(false);
  const dirty =
    Boolean(settings.data) && draft !== null && Number(draft) !== settings.data?.min_remnant_mm;
  const save = async () => {
    setBusy(true);
    try {
      await patchCuttingSettings(Number(value));
      notify.success('En kısa fire boyu kaydedildi.');
      await queryClient.invalidateQueries({ queryKey: cuttingPlanKeys.settings() });
      setDraft(null);
    } catch (e) {
      notify.error(e, { fallback: 'Kaydedilemedi.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Group gap="xs" align="flex-end">
      <NumberInput
        label="En kısa fire boyu (mm)"
        description="Bundan kısa kalan parça kayıp sayılır"
        w={220}
        min={0}
        max={20000}
        value={value}
        onChange={setValue}
        size="xs"
      />
      <Button
        size="xs"
        variant="light"
        disabled={!dirty}
        loading={busy}
        onClick={() => void save()}
      >
        Kaydet
      </Button>
    </Group>
  );
}

function StockLotRow({
  lot,
  editable,
  busy,
  onChange,
}: {
  lot: PlanStockLot;
  editable: boolean;
  busy: boolean;
  onChange: (state: StockLotState) => void;
}) {
  const excluded = lot.state === 'exclude';
  const required = lot.state === 'require';
  return (
    <Table.Tr style={excluded ? { opacity: 0.55 } : undefined}>
      <Table.Td>
        <Checkbox
          aria-label={`${mmText(lot.length_mm)} lotunu kullan`}
          checked={!excluded}
          disabled={!editable || busy}
          onChange={(e) => onChange(e.currentTarget.checked ? 'auto' : 'exclude')}
        />
      </Table.Td>
      <Table.Td>{mmText(lot.length_mm)}</Table.Td>
      <Table.Td>{lot.warehouse}</Table.Td>
      <Table.Td>{lot.location || '-'}</Table.Td>
      <Table.Td>{lot.heat_number || '-'}</Table.Td>
      <Table.Td ta="right">{lot.free}</Table.Td>
      <Table.Td ta="right" fw={lot.used ? 600 : undefined} c={lot.used ? 'teal' : 'dimmed'}>
        {lot.used || '-'}
      </Table.Td>
      <Table.Td>
        <Tooltip
          label={required ? 'Önce kullanılıyor; kaldırmak için tıklayın' : 'Önce bu lotu kullan'}
        >
          <ActionIcon
            variant={required ? 'filled' : 'subtle'}
            color="yellow"
            size="sm"
            aria-label={required ? 'Önceliği kaldır' : 'Önce bu lotu kullan'}
            aria-pressed={required}
            disabled={!editable || busy || excluded}
            onClick={() => onChange(required ? 'auto' : 'require')}
          >
            <FaIcon icon="fas fa-star" />
          </ActionIcon>
        </Tooltip>
      </Table.Td>
    </Table.Tr>
  );
}

/**
 * Stoktaki Boylar: the stock lots the plan may cut from. Untick a lot to leave it
 * out, star one to use it first; optimize again to apply it.
 */
export function StockLotsPanel({
  sessionKey,
  useStock,
  confirmed,
}: {
  sessionKey: string;
  useStock: boolean;
  confirmed: boolean;
}) {
  const queryClient = useQueryClient();
  const lots = useQuery(cuttingPlanStockLotsQueryOptions(sessionKey));
  const [busyId, setBusyId] = useState<number | null>(null);
  const data = lots.data;
  const editable = Boolean(data?.editable) && !confirmed;

  const change = async (lot: PlanStockLot, state: StockLotState) => {
    setBusyId(lot.id);
    try {
      const next = await setCuttingPlanStockLots(sessionKey, [{ id: lot.id, state }]);
      queryClient.setQueryData(cuttingPlanKeys.stockLots(sessionKey), next);
    } catch (e) {
      notify.error(e, { fallback: 'Seçim kaydedilemedi.' });
    } finally {
      setBusyId(null);
    }
  };

  const cards = data?.cards ?? [];
  const count = cards.reduce((n, c) => n + c.lots.length, 0);
  return (
    <Panel title="Stoktaki Boylar" icon="fas fa-warehouse">
      <Text size="sm" c="dimmed" mb="sm">
        Plan bu boylardan keser. İşaretini kaldırdığınız lot kullanılmaz; yıldızladığınız lot önce
        kullanılır. Seçimi değiştirdikten sonra <b>Optimize Et</b>&apos;e basın.
      </Text>
      {lots.isPending ? (
        <Loader size="sm" />
      ) : lots.isError ? (
        <Alert color="red">Stoktaki boylar yüklenemedi.</Alert>
      ) : (
        <Stack gap="sm">
          {data?.choice_changed && editable ? (
            <Alert color="orange" icon={<FaIcon icon="fas fa-exclamation-triangle" />} p="xs">
              Seçim değişti; sonuç güncel değil. <b>Optimize Et</b>&apos;e basın.
            </Alert>
          ) : null}
          {!useStock ? (
            <Alert color="gray" icon={<FaIcon icon="fas fa-info-circle" />} p="xs">
              &quot;Stoktaki boyları kullan&quot; kapalı: optimizasyon yalnızca yeni boy açar.
            </Alert>
          ) : null}
          {!count ? (
            <Text size="sm" c="dimmed">
              Planın malzemelerinden stokta boy yok; tüm boylar yeni açılır.
            </Text>
          ) : (
            cards
              .filter((card) => card.lots.length)
              .map((card) => (
                <div key={card.item_id}>
                  <Text size="sm" fw={600} mb={4}>
                    {card.item_code}{' '}
                    <Text span size="xs" c="dimmed">
                      {card.item_name}
                    </Text>
                  </Text>
                  <Table withTableBorder fz="sm">
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th w={60}>Kullan</Table.Th>
                        <Table.Th>Boy</Table.Th>
                        <Table.Th>Yer</Table.Th>
                        <Table.Th>Konum</Table.Th>
                        <Table.Th>Döküm No</Table.Th>
                        <Table.Th ta="right">Serbest</Table.Th>
                        <Table.Th ta="right">Planda</Table.Th>
                        <Table.Th w={60}>Önce</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {card.lots.map((lot) => (
                        <StockLotRow
                          key={lot.id}
                          lot={lot}
                          editable={editable}
                          busy={busyId === lot.id}
                          onChange={(state) => void change(lot, state)}
                        />
                      ))}
                    </Table.Tbody>
                  </Table>
                </div>
              ))
          )}
        </Stack>
      )}
    </Panel>
  );
}
