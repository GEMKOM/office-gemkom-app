import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  Modal,
  NumberInput,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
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
  unconfirmCuttingPlan,
  type PlanConfirmResult,
  type PlanReadiness,
  type PlanSummary,
} from '@/api/manufacturing/cuttingPlans';
import type { LinearCuttingSession } from '@/api/manufacturing/linearCuttingSessions';
import { formatDateTime } from '@/lib/format';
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
} from '@/ui';

// Lineer Kesim cutting plans (backend linear_cutting/plans.py): bar requests
// come from here. The plan cuts from bars in stock first; confirm holds them
// and opens whole new bars as planning lines; the warehouse's hand-out
// (Depo → Kesim Planı Çıkışı) counts the plan as cut.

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
        {stock.map((s) => (
          <Table.Tr key={s.piece_id}>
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
  opened,
  onClose,
  onDone,
}: {
  sessionKey: string | null;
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
        res.planning_request_number
          ? `Plan onaylandı; planlama talebi ${res.planning_request_number} satın almaya hazır.`
          : 'Plan onaylandı; boylar stoktan ayrıldı.',
      );
      onDone(res);
    } catch (e) {
      notify.error(e, { fallback: 'Plan onaylanamadı.' });
    } finally {
      setBusy(false);
    }
  };

  const buys = Boolean(preview?.lines.length);
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size="xl"
      withCloseButton={false}
      classNames={modalClassNames}
    >
      <ModalHeader
        title="Kesim Planını Onayla"
        subtitle="Stoktaki boylar plana ayrılır; eksik boylar tam boy olarak planlama talebine girer."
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
            <ModalSection title="Stoktan Kullanılacak Boylar" icon="fas fa-warehouse">
              <StockTable stock={preview.stock} />
            </ModalSection>
            <ModalSection title="Satın Alınacak Yeni Boylar" icon="fas fa-shopping-cart">
              <LinesTable lines={preview.lines} />
            </ModalSection>
            {buys ? (
              <ModalSection title="Planlama Talebi" icon="fas fa-file-alt">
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
          disabled={!preview}
          loading={busy}
          onClick={() => void submit()}
        >
          Onayla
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

/** A confirmed plan: bars ready for the warehouse, hand-out, undo confirm. */
export function PlanStatus({
  session,
  onChanged,
}: {
  session: LinearCuttingSession;
  onChanged: () => void | Promise<void>;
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

  if (handedOutAt) {
    return (
      <Alert color="green" icon={<FaIcon icon="fas fa-check-double" />} mt="sm">
        İmalata çıkışı yapıldı ({formatDateTime(handedOutAt)}). Kesilen boylar işlere,
        kullanılabilir artıklar ({session.min_remnant_mm ?? '-'} mm ve üzeri) Hammadde&apos;ye
        işlendi.
      </Alert>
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
          ) : (
            <Badge
              color="green"
              variant="light"
              tt="none"
              leftSection={<FaIcon icon="fas fa-check-circle" />}
            >
              Onaylandı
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
        <ReadinessTable readiness={row.readiness} />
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
      notify.success('En kısa artık boy kaydedildi.');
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
        label="En kısa artık boy (mm)"
        description="Bundan kısa kalan parça fire sayılır"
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
