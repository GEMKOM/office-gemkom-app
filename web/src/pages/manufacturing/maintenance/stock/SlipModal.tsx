import {
  ActionIcon,
  Button,
  Group,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Textarea,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  createSlip,
  destinationsQueryOptions,
  formatQty,
  itemOptionsQueryOptions,
  maintenanceStockKeys,
  negativeText,
  type DestinationType,
  type MaintenanceItem,
  type SlipInput,
} from '@/api/maintenance/stock';
import { errorMessage, FaIcon, FormModal, notify } from '@/ui';
import { ItemFormModal } from './ItemFormModal';

export type MoveKind = 'in' | 'out' | 'return';

const TITLES: Record<MoveKind, { title: string; icon: string; submit: string; saved: string }> = {
  in: {
    title: 'Giriş',
    icon: 'fas fa-arrow-down',
    submit: 'Girişi Kaydet',
    saved: 'Giriş kaydedildi',
  },
  out: {
    title: 'Malzeme Ver',
    icon: 'fas fa-hand-holding',
    submit: 'Verildi Olarak Kaydet',
    saved: 'Verilenler kaydedildi',
  },
  return: { title: 'İade', icon: 'fas fa-undo', submit: 'İadeyi Kaydet', saved: 'İade kaydedildi' },
};

interface Row {
  key: number;
  item: string | null;
  quantity: string | number;
}

let rowKey = 0;
const newRow = (item: string | null = null): Row => ({ key: ++rowKey, item, quantity: '' });

/**
 * Giriş (material came in), Malzeme Ver (handed out to a subcontractor, a
 * manufacturing team or own use) and İade (came back). One or more items per
 * entry; a hand-out may take an item below zero, with a warning.
 */
export function SlipModal({
  kind,
  initialItem,
  onClose,
}: {
  kind: MoveKind;
  initialItem?: MaintenanceItem | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const items = useQuery(itemOptionsQueryOptions());
  const destinations = useQuery({ ...destinationsQueryOptions(), enabled: kind !== 'in' });
  const [rows, setRows] = useState<Row[]>(() => [
    newRow(initialItem ? String(initialItem.id) : null),
  ]);
  const [destType, setDestType] = useState<DestinationType>('team');
  const [subcontractor, setSubcontractor] = useState<string | null>(null);
  const [team, setTeam] = useState<string | null>(null);
  const [machine, setMachine] = useState<string | null>(null);
  const [jobNo, setJobNo] = useState('');
  const [supplier, setSupplier] = useState('');
  const [note, setNote] = useState('');
  const [addingItem, setAddingItem] = useState(false);
  const meta = TITLES[kind];

  const byId = useMemo(() => {
    const map = new Map<string, MaintenanceItem>();
    for (const it of items.data ?? []) map.set(String(it.id), it);
    if (initialItem) map.set(String(initialItem.id), initialItem);
    return map;
  }, [items.data, initialItem]);
  const itemOptions = useMemo(
    () =>
      [...byId.values()]
        .filter((it) => it.is_active)
        .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
        .map((it) => ({
          value: String(it.id),
          label: `${it.name} · ${formatQty(it.quantity)} ${it.unit}`,
        })),
    [byId],
  );

  const run = useMutation({
    mutationFn: (data: SlipInput) => createSlip(data),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: maintenanceStockKeys.all }),
  });

  const setRow = (key: number, patch: Partial<Row>) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = async () => {
    const filled = rows.filter((r) => r.item && r.quantity !== '' && Number(r.quantity) > 0);
    if (!filled.length) return notify.warning('En az bir malzeme ve miktar girin');
    const ids = filled.map((r) => r.item);
    if (new Set(ids).size !== ids.length) {
      return notify.warning('Aynı malzeme iki satırda; tek satırda toplayın');
    }
    const body: SlipInput = {
      kind,
      lines: filled.map((r) => ({ item: Number(r.item), quantity: String(r.quantity) })),
      note: note.trim(),
    };
    if (kind === 'in') {
      body.supplier = supplier.trim();
    } else {
      if (kind === 'out' || subcontractor || team || destType === 'own_use') {
        body.destination_type = destType;
      }
      if (destType === 'subcontractor') {
        if (!subcontractor && kind === 'out') return notify.warning('Taşeronu seçin');
        body.subcontractor = subcontractor ? Number(subcontractor) : null;
      } else if (destType === 'team') {
        if (!team && kind === 'out') return notify.warning('Ekibi seçin');
        body.team = team ? Number(team) : null;
      } else {
        body.machine = machine ? Number(machine) : null;
      }
      if (kind === 'return' && destType !== 'own_use' && !subcontractor && !team) {
        body.destination_type = '';
      }
      body.job_no = jobNo.trim();
    }
    try {
      const slip = await run.mutateAsync(body);
      notify.success(`${meta.saved} (${slip.lines.length} kalem)`);
      if (slip.went_negative.length) {
        notify.warning(`Eksiye düştü, sayımda düzeltin: ${negativeText(slip.went_negative)}`);
      }
      onClose();
    } catch (error) {
      notify.error(errorMessage(error, 'Kaydedilemedi'));
    }
  };

  const subcontractorOptions = (destinations.data?.subcontractors ?? []).map((s) => ({
    value: String(s.id),
    label: s.name,
  }));
  const teamOptions = (destinations.data?.teams ?? []).map((t) => ({
    value: String(t.id),
    label: t.name,
  }));
  const machineOptions = (destinations.data?.machines ?? []).map((m) => ({
    value: String(m.id),
    label: m.code ? `${m.name} (${m.code})` : m.name,
  }));

  return (
    <>
      <FormModal
        opened
        onClose={onClose}
        title={meta.title}
        subtitle="Bakım Deposu"
        icon={meta.icon}
        size="lg"
        submitLabel={meta.submit}
        submitting={run.isPending}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Stack gap="sm">
          {kind === 'in' ? (
            <TextInput
              label="Nereden geldi"
              description="İsteğe bağlı: tedarikçi, Mal Kabul, eski stok…"
              maxLength={200}
              value={supplier}
              onChange={(e) => setSupplier(e.currentTarget.value)}
            />
          ) : (
            <>
              <Stack gap={4}>
                <Text size="sm" fw={500}>
                  {kind === 'out' ? 'Kime verildi' : 'Kimden geldi'}
                </Text>
                <SegmentedControl
                  value={destType}
                  onChange={(v) => setDestType(v as DestinationType)}
                  data={[
                    { value: 'team', label: 'İmalat ekibi' },
                    { value: 'subcontractor', label: 'Taşeron' },
                    { value: 'own_use', label: 'Bakım (kendi)' },
                  ]}
                />
              </Stack>
              <Group grow align="flex-start">
                {destType === 'subcontractor' ? (
                  <Select
                    label="Taşeron"
                    required={kind === 'out'}
                    searchable
                    data={subcontractorOptions}
                    value={subcontractor}
                    onChange={setSubcontractor}
                    nothingFoundMessage="Taşeron yok"
                  />
                ) : destType === 'team' ? (
                  <Select
                    label="Ekip"
                    required={kind === 'out'}
                    searchable
                    data={teamOptions}
                    value={team}
                    onChange={setTeam}
                    nothingFoundMessage="Ekip yok"
                  />
                ) : (
                  <Select
                    label="Makine"
                    description="İsteğe bağlı"
                    searchable
                    clearable
                    data={machineOptions}
                    value={machine}
                    onChange={setMachine}
                    nothingFoundMessage="Makine yok"
                  />
                )}
                <TextInput
                  label="İş Emri no"
                  description="İsteğe bağlı"
                  maxLength={50}
                  value={jobNo}
                  onChange={(e) => setJobNo(e.currentTarget.value)}
                />
              </Group>
            </>
          )}

          <Stack gap={6}>
            <Group justify="space-between">
              <Text size="sm" fw={500}>
                Malzemeler
              </Text>
              <Button
                variant="subtle"
                size="xs"
                leftSection={<FaIcon icon="fas fa-plus" />}
                onClick={() => setAddingItem(true)}
              >
                Yeni Malzeme
              </Button>
            </Group>
            {rows.map((row, index) => {
              const it = row.item ? byId.get(row.item) : undefined;
              const qty = Number(row.quantity);
              const short =
                kind === 'out' && it && row.quantity !== '' && qty > Number(it.quantity);
              return (
                <Group key={row.key} gap="xs" align="flex-start" wrap="nowrap">
                  <Select
                    aria-label={`Malzeme ${index + 1}`}
                    placeholder="Malzeme seçin"
                    searchable
                    style={{ flex: 1 }}
                    data={itemOptions}
                    value={row.item}
                    onChange={(value) => setRow(row.key, { item: value })}
                    nothingFoundMessage="Bulunamadı; Yeni Malzeme ile ekleyin"
                    error={
                      short
                        ? `Kayıtta ${formatQty(it.quantity)} ${it.unit} var; eksiye düşecek`
                        : undefined
                    }
                  />
                  <NumberInput
                    aria-label={`Miktar ${index + 1}`}
                    placeholder="Miktar"
                    w={130}
                    min={0}
                    decimalScale={3}
                    decimalSeparator=","
                    rightSection={
                      it ? (
                        <Text size="xs" c="dimmed">
                          {it.unit}
                        </Text>
                      ) : undefined
                    }
                    rightSectionWidth={it ? 48 : undefined}
                    value={row.quantity}
                    onChange={(value) => setRow(row.key, { quantity: value })}
                  />
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    mt={6}
                    aria-label="Satırı sil"
                    disabled={rows.length === 1}
                    onClick={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
                  >
                    <FaIcon icon="fas fa-times" />
                  </ActionIcon>
                </Group>
              );
            })}
            <Button
              variant="light"
              size="xs"
              w="fit-content"
              leftSection={<FaIcon icon="fas fa-plus" />}
              onClick={() => setRows((prev) => [...prev, newRow()])}
            >
              Satır Ekle
            </Button>
          </Stack>

          <Textarea label="Not" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
        </Stack>
      </FormModal>
      {addingItem ? (
        <ItemFormModal
          item={null}
          onClose={() => setAddingItem(false)}
          onSaved={(saved) => {
            queryClient.setQueryData(
              maintenanceStockKeys.itemOptions,
              (prev: MaintenanceItem[] | undefined) => (prev ? [...prev, saved] : [saved]),
            );
            setRows((prev) => {
              const empty = prev.find((r) => !r.item);
              if (empty)
                return prev.map((r) => (r === empty ? { ...r, item: String(saved.id) } : r));
              return [...prev, newRow(String(saved.id))];
            });
          }}
        />
      ) : null}
    </>
  );
}
