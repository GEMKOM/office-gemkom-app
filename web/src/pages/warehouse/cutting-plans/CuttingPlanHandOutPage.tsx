import {
  Alert,
  Anchor,
  Badge,
  Button,
  Group,
  Loader,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
} from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import {
  cuttingPlanKeys,
  cuttingPlanQueueQueryOptions,
  cuttingRemnantsQueryOptions,
  handOutCuttingPlan,
  planningRequestHref,
  receiveAllRemnants,
  receiveRemnant,
  REMNANT_STATUS,
  remnantNotComing,
  type PlanReadinessItem,
  type PlanRemnant,
  type PlanRow,
} from '@/api/manufacturing/cuttingPlans';
import { locationOptionsQueryOptions, pickableLocations } from '@/api/warehouse/locations';
import { formatDateTime } from '@/lib/format';
import {
  confirm,
  CountBadge,
  FaIcon,
  FormModal,
  ModalSection,
  notify,
  PageHeader,
  Panel,
} from '@/ui';

// Depo → Kesim Planı Çıkışı (backend linear_cutting/plans.py hand_out): the
// warehouse hands a Lineer Kesim cutting plan's bars to the workshop. At that
// moment the plan counts as cut: the bars leave stock and each job is charged
// its cut length and share of the loss. Each bar's usable remnant is awaited:
// the warehouse receives it into Hammadde (Kesim Artıkları), or marks it not
// coming, which makes it loss shared by the jobs on the bar.

/** "1.250 mm". */
function mmText(value: number | null | undefined) {
  return value != null ? `${value.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} mm` : '-';
}

/** "2 boy". */
function barsText(n: number) {
  return `${n} boy`;
}

const PURCHASE_COLOR: Record<string, string> = {
  to_buy: 'gray',
  question: 'orange',
  in_pr: 'blue',
  ordered: 'indigo',
  partially_received: 'yellow',
  received: 'teal',
  cancelled: 'red',
};

/** Bars cut from stock: held for the plan at confirm. */
function StockCell({ item }: { item: PlanReadinessItem }) {
  const total = item.from_stock ?? 0;
  if (!total) return <Text c="dimmed">-</Text>;
  const gone = total - (item.from_stock_ready ?? 0);
  return (
    <Stack gap={2}>
      <Text size="sm" fw={600}>
        {barsText(total)}
      </Text>
      {gone > 0 ? (
        <Text size="xs" c="red">
          {gone} boy stokta bulunamadı
        </Text>
      ) : (
        <Text size="xs" c="teal">
          Depoda, bu plana ayrıldı
        </Text>
      )}
    </Stack>
  );
}

/** New bars bought through the plan's planning request. */
function PurchaseCell({ item }: { item: PlanReadinessItem }) {
  const total = item.to_buy ?? 0;
  if (!total) return <Text c="dimmed">-</Text>;
  const received = item.to_buy_received ?? 0;
  const waiting = total - received;
  return (
    <Stack gap={4}>
      <Text size="sm" fw={600}>
        {barsText(total)}
      </Text>
      <Text size="xs" c={waiting ? 'orange' : 'teal'}>
        {waiting
          ? `${received} geldi · ${waiting} boy Mal Kabul bekleniyor`
          : 'Hepsi geldi, bu plana ayrıldı'}
      </Text>
      {item.purchase?.length ? (
        <Group gap={4}>
          {item.purchase.map((p) => (
            <Badge
              key={p.status}
              size="xs"
              variant="light"
              color={PURCHASE_COLOR[p.status] ?? 'gray'}
              tt="none"
            >
              {p.label}
              {item.purchase!.length > 1 ? ` · ${p.bars}` : ''}
            </Badge>
          ))}
        </Group>
      ) : null}
    </Stack>
  );
}

/** Where the warehouse picks the bars it holds for the plan. */
function LotsCell({ item }: { item: PlanReadinessItem }) {
  const lots = item.lots ?? [];
  if (!lots.length) return <Text c="dimmed">-</Text>;
  return (
    <Stack gap={2}>
      {lots.map((l) => (
        <Text key={`${l.piece_id}-${l.source}`} size="xs">
          {l.count} × {mmText(l.length_mm)} · {l.warehouse}
          {l.location ? ` · ${l.location}` : ' · konumsuz'}
          {l.heat_number ? ` · döküm ${l.heat_number}` : ''}
          <Text span size="xs" c="dimmed">
            {l.source === 'bought' ? ' (satın alındı)' : ' (stoktan)'}
          </Text>
        </Text>
      ))}
    </Stack>
  );
}

function PlanCard({ row, onDone }: { row: PlanRow; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const readiness = row.readiness;
  const items = readiness?.items ?? [];
  const waitingBought = items.reduce((n, i) => n + (i.to_buy ?? 0) - (i.to_buy_received ?? 0), 0);
  const missingStock = items.reduce(
    (n, i) => n + (i.from_stock ?? 0) - (i.from_stock_ready ?? 0),
    0,
  );
  const anyBought = items.some((i) => (i.to_buy ?? 0) > 0);
  const handOut = async () => {
    const ok = await confirm({
      title: 'Kesim Planını İmalata Ver',
      message:
        `${row.key} planının ${readiness?.bars ?? ''} boyu stoktan düşülecek; kullanılabilir artıklar ` +
        'Kesim Artıkları sekmesinde teslim alınmayı bekleyecek. Bu işlem geri alınamaz.',
      confirmLabel: 'Evet, İmalata Ver',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await handOutCuttingPlan(row.key);
      notify.success(`${row.key} imalata verildi.`);
      onDone();
    } catch (e) {
      notify.error(e, { fallback: 'Çıkış yapılamadı.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel
      title={`${row.key} · ${row.title}`}
      icon="fas fa-ruler-horizontal"
      actions={
        <Button
          size="xs"
          color="green"
          leftSection={<FaIcon icon="fas fa-dolly" />}
          disabled={!readiness?.ready}
          loading={busy}
          onClick={() => void handOut()}
        >
          İmalata Ver
        </Button>
      }
    >
      <Group gap="xs" mb="xs">
        {row.jobs.map((job) => (
          <Badge key={job} variant="light" tt="none">
            {job}
          </Badge>
        ))}
        {row.planning_request_number ? (
          <Anchor
            href={planningRequestHref(row.planning_request_number)}
            target="_blank"
            rel="noopener noreferrer"
            size="sm"
          >
            Planlama Talebi {row.planning_request_number}
          </Anchor>
        ) : (
          <Badge variant="outline" color="gray" tt="none">
            Satın alma yok, hepsi stoktan
          </Badge>
        )}
        {readiness?.ready ? (
          <Badge color="teal" variant="light" tt="none">
            Hazır: tüm boylar depoda
          </Badge>
        ) : null}
        {missingStock > 0 ? (
          <Badge color="red" variant="light" tt="none">
            {missingStock} stok boyu bulunamadı
          </Badge>
        ) : null}
        {waitingBought > 0 ? (
          <Badge color="orange" variant="light" tt="none">
            Satın alınan {waitingBought} boy bekleniyor
          </Badge>
        ) : null}
      </Group>
      {!readiness?.ready && waitingBought > 0 ? (
        <Text size="xs" c="dimmed" mb="xs">
          Satın alınan boylar Mal Kabul&apos;de teslim alınınca bu plana ayrılır; hepsi gelince
          İmalata Ver açılır.
        </Text>
      ) : null}
      {missingStock > 0 ? (
        <Text size="xs" c="red" mb="xs">
          Planın kullandığı stok boyu artık depoda değil. Planlama onayı geri alıp planı yeniden
          optimize etmeli.
        </Text>
      ) : null}
      {readiness ? (
        <Table withTableBorder fz="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Malzeme</Table.Th>
              <Table.Th>Boy</Table.Th>
              <Table.Th ta="right">Toplam</Table.Th>
              <Table.Th>Stoktan</Table.Th>
              {anyBought ? <Table.Th>Satın alınacak</Table.Th> : null}
              <Table.Th>Depodan alınacak yer</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {items.map((i) => (
              <Table.Tr key={`${i.item_id}-${i.length_mm}`}>
                <Table.Td>
                  <Text size="sm" fw={600}>
                    {i.item_code}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {i.item_name}
                  </Text>
                </Table.Td>
                <Table.Td>{i.length_label}</Table.Td>
                <Table.Td ta="right" fw={600}>
                  {barsText(i.needed)}
                </Table.Td>
                <Table.Td>
                  <StockCell item={i} />
                </Table.Td>
                {anyBought ? (
                  <Table.Td>
                    <PurchaseCell item={i} />
                  </Table.Td>
                ) : null}
                <Table.Td>
                  <LotsCell item={i} />
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      ) : null}
    </Panel>
  );
}

function DoneTable({ rows }: { rows: PlanRow[] }) {
  if (!rows.length) return <Text c="dimmed">Henüz imalata verilen kesim planı yok.</Text>;
  return (
    <Panel title="İmalata Verilen Kesim Planları" icon="fas fa-check-double">
      <Table striped withTableBorder fz="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Plan</Table.Th>
            <Table.Th>İşler</Table.Th>
            <Table.Th>Planlama Talebi</Table.Th>
            <Table.Th>Çıkış</Table.Th>
            <Table.Th>Veren</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((r) => (
            <Table.Tr key={r.key}>
              <Table.Td>
                <Text size="sm" fw={600}>
                  {r.key}
                </Text>
                <Text size="xs" c="dimmed">
                  {r.title}
                </Text>
              </Table.Td>
              <Table.Td>{r.jobs.join(', ') || '-'}</Table.Td>
              <Table.Td>{r.planning_request_number || '-'}</Table.Td>
              <Table.Td>{r.handed_out_at ? formatDateTime(r.handed_out_at) : '-'}</Table.Td>
              <Table.Td>{r.handed_out_by || '-'}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Panel>
  );
}

/** Shelf picker for remnants: active Boy Stoğu locations. */
function useBarLocations() {
  const all = useQuery(locationOptionsQueryOptions('boy'));
  return useMemo(
    () =>
      pickableLocations(all.data ?? [], ['boy']).map((l) => ({
        value: String(l.id),
        label: l.name ? `${l.code} · ${l.name}` : l.code,
      })),
    [all.data],
  );
}

function LocationSelect({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const options = useBarLocations();
  return (
    <Select
      label="Konum (raf)"
      placeholder="Konumsuz"
      data={options}
      value={value}
      onChange={onChange}
      searchable
      clearable
      nothingFoundMessage="Konum bulunamadı"
    />
  );
}

function ReceiveModal({
  remnant,
  onClose,
  onDone,
}: {
  remnant: PlanRemnant;
  onClose: () => void;
  onDone: () => void;
}) {
  const most = remnant.stock_length_mm - remnant.cut_mm;
  const [length, setLength] = useState<number | string>(remnant.expected_mm);
  const [location, setLocation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const measured = Number(length);
  const shorter = Number.isFinite(measured) ? remnant.expected_mm - measured : 0;
  const valid = Number.isFinite(measured) && measured > 0 && measured <= most;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      await receiveRemnant(remnant.id, {
        length_mm: measured,
        location: location ? Number(location) : null,
      });
      notify.success(`${remnant.session} boy ${remnant.bar_index} artığı Hammadde'ye alındı.`);
      onDone();
    } catch (e) {
      notify.error(e, { fallback: 'Artık teslim alınamadı.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormModal
      opened
      onClose={onClose}
      title="Artığı Teslim Al"
      subtitle={`${remnant.session} · boy ${remnant.bar_index} · ${remnant.item_code}`}
      icon="fas fa-box-open"
      size="md"
      submitLabel="Teslim Al"
      submitIcon="fas fa-check"
      submitting={busy}
      submitDisabled={!valid}
      onSubmit={(e) => void submit(e)}
    >
      <ModalSection title="Artık" icon="fas fa-ruler-horizontal">
        <Stack gap="sm">
          <NumberInput
            label="Ölçülen boy (mm)"
            description={`Plana göre beklenen ${mmText(remnant.expected_mm)}`}
            min={1}
            max={most}
            decimalScale={1}
            value={length}
            onChange={setLength}
            error={
              Number.isFinite(measured) && measured > most
                ? `En fazla ${mmText(most)} olabilir.`
                : undefined
            }
          />
          {valid && shorter > 0.05 ? (
            <Text size="xs" c="orange">
              Beklenenden {mmText(shorter)} kısa; fark fire olarak bu boydaki işlere dağıtılır.
            </Text>
          ) : null}
          <LocationSelect value={location} onChange={setLocation} />
        </Stack>
      </ModalSection>
    </FormModal>
  );
}

function NotComingModal({
  remnant,
  onClose,
  onDone,
}: {
  remnant: PlanRemnant;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!reason.trim()) return;
    setBusy(true);
    try {
      await remnantNotComing(remnant.id, reason.trim());
      notify.success(`${remnant.session} boy ${remnant.bar_index} artığı fire olarak işlendi.`);
      onDone();
    } catch (e) {
      notify.error(e, { fallback: 'Kaydedilemedi.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormModal
      opened
      onClose={onClose}
      title="Artık Gelmeyecek / Hurda"
      subtitle={`${remnant.session} · boy ${remnant.bar_index} · ${remnant.item_code}`}
      icon="fas fa-ban"
      size="md"
      submitLabel="Kaydet"
      submitIcon="fas fa-check"
      submitting={busy}
      submitDisabled={!reason.trim()}
      onSubmit={(e) => void submit(e)}
    >
      <ModalSection title="Neden" icon="fas fa-comment">
        <Stack gap="xs">
          <Text size="sm" c="dimmed">
            Stoğa bir şey girmez; {mmText(remnant.expected_mm)} fire sayılır ve bu boydaki işlere
            parça boylarına göre dağıtılır.
          </Text>
          <Textarea
            label="Neden"
            placeholder="Örn. hurdaya ayrıldı, kesimde kullanıldı…"
            withAsterisk
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
          />
        </Stack>
      </ModalSection>
    </FormModal>
  );
}

function ReceiveAllModal({
  plan,
  remnants,
  onClose,
  onDone,
}: {
  plan: string;
  remnants: PlanRemnant[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [location, setLocation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await receiveAllRemnants(plan, { location: location ? Number(location) : null });
      notify.success(`${plan}: ${res.received} artık Hammadde'ye alındı.`);
      onDone();
    } catch (e) {
      notify.error(e, { fallback: 'Artıklar teslim alınamadı.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormModal
      opened
      onClose={onClose}
      title="Tümünü Teslim Al"
      subtitle={plan}
      icon="fas fa-boxes"
      size="md"
      submitLabel="Tümünü Teslim Al"
      submitIcon="fas fa-check-double"
      submitting={busy}
      onSubmit={(e) => void submit(e)}
    >
      <ModalSection title="Artıklar" icon="fas fa-ruler-horizontal">
        <Stack gap="sm">
          <Text size="sm">
            {remnants.length} artık plana göre beklenen boylarıyla Hammadde&apos;ye girer. Ölçüsü
            farklı olanı tek tek teslim alın.
          </Text>
          <LocationSelect value={location} onChange={setLocation} />
        </Stack>
      </ModalSection>
    </FormModal>
  );
}

type RemnantAction =
  | { kind: 'receive' | 'not-coming'; remnant: PlanRemnant }
  | { kind: 'all'; plan: string; remnants: PlanRemnant[] };

function AwaitedRemnants({
  rows,
  onAction,
}: {
  rows: PlanRemnant[];
  onAction: (action: RemnantAction) => void;
}) {
  const plans = useMemo(() => {
    const out = new Map<string, PlanRemnant[]>();
    for (const r of rows) out.set(r.session, [...(out.get(r.session) ?? []), r]);
    return [...out.entries()];
  }, [rows]);
  if (!rows.length) return <Text c="dimmed">Teslim alınmayı bekleyen kesim artığı yok.</Text>;
  return (
    <>
      {plans.map(([plan, list]) => (
        <Panel
          key={plan}
          title={`${plan} · ${list[0]!.session_title}`}
          icon="fas fa-recycle"
          actions={
            <Button
              size="xs"
              variant="light"
              color="teal"
              leftSection={<FaIcon icon="fas fa-check-double" />}
              onClick={() => onAction({ kind: 'all', plan, remnants: list })}
            >
              Tümünü Teslim Al
            </Button>
          }
        >
          <Text size="xs" c="dimmed" mb="xs">
            İmalata verildi: {list[0]!.handed_out_at ? formatDateTime(list[0]!.handed_out_at) : '-'}
          </Text>
          <Table withTableBorder fz="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Boy</Table.Th>
                <Table.Th>Malzeme</Table.Th>
                <Table.Th ta="right">Beklenen Artık</Table.Th>
                <Table.Th>Döküm No</Table.Th>
                <Table.Th>Kaynak Boy</Table.Th>
                <Table.Th>İşler</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {list.map((r) => (
                <Table.Tr key={r.id}>
                  <Table.Td>{r.bar_index}</Table.Td>
                  <Table.Td>
                    <Text size="sm" fw={600}>
                      {r.item_code}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {r.item_name}
                    </Text>
                  </Table.Td>
                  <Table.Td ta="right" fw={600}>
                    {mmText(r.expected_mm)}
                  </Table.Td>
                  <Table.Td>{r.heat_number || '-'}</Table.Td>
                  <Table.Td>
                    {mmText(r.source.length_mm)} · {r.source.warehouse}
                    {r.source.location ? ` · ${r.source.location}` : ''}
                  </Table.Td>
                  <Table.Td>{r.jobs.join(', ') || '-'}</Table.Td>
                  <Table.Td>
                    <Group gap={6} justify="flex-end" wrap="nowrap">
                      <Button
                        size="xs"
                        color="teal"
                        leftSection={<FaIcon icon="fas fa-box-open" />}
                        onClick={() => onAction({ kind: 'receive', remnant: r })}
                      >
                        Teslim Al
                      </Button>
                      <Button
                        size="xs"
                        variant="default"
                        color="red"
                        leftSection={<FaIcon icon="fas fa-ban" />}
                        onClick={() => onAction({ kind: 'not-coming', remnant: r })}
                      >
                        Gelmeyecek
                      </Button>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Panel>
      ))}
    </>
  );
}

function DoneRemnants({ rows }: { rows: PlanRemnant[] }) {
  if (!rows.length) return <Text c="dimmed">Henüz sonuçlanan kesim artığı yok.</Text>;
  return (
    <Panel title="Sonuçlanan Kesim Artıkları" icon="fas fa-check-double">
      <Table striped withTableBorder fz="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Plan</Table.Th>
            <Table.Th>Boy</Table.Th>
            <Table.Th>Malzeme</Table.Th>
            <Table.Th ta="right">Beklenen</Table.Th>
            <Table.Th ta="right">Alınan</Table.Th>
            <Table.Th>Durum</Table.Th>
            <Table.Th>Konum / Neden</Table.Th>
            <Table.Th>Kaydeden</Table.Th>
            <Table.Th>Tarih</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((r) => (
            <Table.Tr key={r.id}>
              <Table.Td>{r.session}</Table.Td>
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
                {r.status === 'received' ? r.remnant_piece?.location || '-' : r.note || '-'}
              </Table.Td>
              <Table.Td>{r.decided_by || '-'}</Table.Td>
              <Table.Td>{r.decided_at ? formatDateTime(r.decided_at) : '-'}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Panel>
  );
}

function RemnantsTab({ awaited }: { awaited: ReturnType<typeof useAwaitedRemnants> }) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<'awaited' | 'done'>('awaited');
  const done = useQuery({ ...cuttingRemnantsQueryOptions('done'), enabled: filter === 'done' });
  const [action, setAction] = useState<RemnantAction | null>(null);
  const list = filter === 'awaited' ? awaited : done;
  const rows = list.data?.results ?? [];
  const finish = () => {
    setAction(null);
    void queryClient.invalidateQueries({ queryKey: cuttingPlanKeys.all });
  };
  return (
    <Stack gap="md">
      <Group justify="space-between">
        <SegmentedControl
          size="xs"
          value={filter}
          onChange={(v) => setFilter(v as 'awaited' | 'done')}
          data={[
            { value: 'awaited', label: 'Bekleyen' },
            { value: 'done', label: 'Sonuçlanan' },
          ]}
        />
        <Text size="xs" c="dimmed" maw={560}>
          İmalata verilen boyların kullanılabilir artıkları. Teslim alınan Hammadde&apos;ye girer;
          gelmeyecek olan fire sayılır ve boydaki işlere dağıtılır.
        </Text>
      </Group>
      {list.isPending ? (
        <Group justify="center" p="xl">
          <Loader />
        </Group>
      ) : list.isError ? (
        <Alert color="red">Kesim artıkları yüklenemedi.</Alert>
      ) : filter === 'awaited' ? (
        <AwaitedRemnants rows={rows} onAction={setAction} />
      ) : (
        <DoneRemnants rows={rows} />
      )}
      {action?.kind === 'receive' ? (
        <ReceiveModal remnant={action.remnant} onClose={() => setAction(null)} onDone={finish} />
      ) : action?.kind === 'not-coming' ? (
        <NotComingModal remnant={action.remnant} onClose={() => setAction(null)} onDone={finish} />
      ) : action?.kind === 'all' ? (
        <ReceiveAllModal
          plan={action.plan}
          remnants={action.remnants}
          onClose={() => setAction(null)}
          onDone={finish}
        />
      ) : null}
    </Stack>
  );
}

function useAwaitedRemnants() {
  return useQuery(cuttingRemnantsQueryOptions('awaited'));
}

type Tab = 'waiting' | 'done' | 'remnants';

export function CuttingPlanHandOutPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('waiting');
  const waiting = useQuery({ ...cuttingPlanQueueQueryOptions(false), enabled: tab === 'waiting' });
  const done = useQuery({ ...cuttingPlanQueueQueryOptions(true), enabled: tab === 'done' });
  // Always loaded: its awaited_count is the tab's bubble.
  const remnants = useAwaitedRemnants();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: cuttingPlanKeys.all });
  const list = tab === 'waiting' ? waiting : tab === 'done' ? done : remnants;
  const rows = tab === 'remnants' ? [] : ((tab === 'waiting' ? waiting : done).data?.results ?? []);

  return (
    <>
      <PageHeader
        title="Kesim Planı Çıkışı"
        subtitle="Lineer Kesim planlarının boylarını imalata verin. Verildiği anda plan kesilmiş sayılır: boylar stoktan düşer; kullanılabilir artıklar Kesim Artıkları sekmesinde teslim alınınca Hammadde'ye girer."
        icon="ruler-horizontal"
        backTo="/warehouse"
      />
      <Stack gap="md">
        <Group justify="space-between">
          <SegmentedControl
            value={tab}
            onChange={(v) => setTab(v as Tab)}
            data={[
              { value: 'waiting', label: 'Çıkış Bekleyen' },
              { value: 'done', label: 'İmalata Verilen' },
              {
                value: 'remnants',
                label: (
                  <Group gap={6} wrap="nowrap" justify="center">
                    <span>Kesim Artıkları</span>
                    <CountBadge
                      count={remnants.data?.awaited_count}
                      label="artık teslim alınmayı bekliyor"
                    />
                  </Group>
                ),
              },
            ]}
          />
          <Button
            size="xs"
            variant="default"
            leftSection={<FaIcon icon="fas fa-sync" />}
            loading={list.isFetching}
            onClick={refresh}
          >
            Yenile
          </Button>
        </Group>
        {tab === 'remnants' ? (
          <RemnantsTab awaited={remnants} />
        ) : list.isPending ? (
          <Group justify="center" p="xl">
            <Loader />
          </Group>
        ) : list.isError ? (
          <Alert color="red">Kesim planları yüklenemedi.</Alert>
        ) : tab === 'done' ? (
          <DoneTable rows={rows} />
        ) : rows.length ? (
          rows.map((row) => <PlanCard key={row.key} row={row} onDone={refresh} />)
        ) : (
          <Text c="dimmed">İmalata verilecek onaylı kesim planı yok.</Text>
        )}
      </Stack>
    </>
  );
}
