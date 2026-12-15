import {
  Group,
  NumberInput,
  ScrollArea,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  createSlip,
  formatQty,
  groupsQueryOptions,
  itemOptionsQueryOptions,
  maintenanceStockKeys,
  type SlipInput,
} from '@/api/maintenance/stock';
import { formatDate } from '@/lib/format';
import { errorMessage, FormModal, notify } from '@/ui';

/**
 * Sayım: the item list with a "Sayılan" box per row. Only the rows filled in
 * are saved, so a shelf can be counted in five minutes whenever there is time;
 * each filled row's quantity becomes what was counted.
 */
export function CountModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const items = useQuery(itemOptionsQueryOptions());
  const groups = useQuery(groupsQueryOptions());
  const [group, setGroup] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [counted, setCounted] = useState<Record<number, string | number>>({});
  const [note, setNote] = useState('');

  const visible = useMemo(() => {
    const words = search.toLocaleLowerCase('tr').split(/\s+/).filter(Boolean);
    return (items.data ?? [])
      .filter((it) => it.is_active)
      .filter((it) => !group || it.group === group)
      .filter((it) => {
        const text = `${it.name} ${it.group} ${it.place}`.toLocaleLowerCase('tr');
        return words.every((w) => text.includes(w));
      })
      .sort((a, b) => a.place.localeCompare(b.place, 'tr') || a.name.localeCompare(b.name, 'tr'));
  }, [items.data, group, search]);

  const filled = Object.entries(counted).filter(([, v]) => v !== '' && v !== undefined);

  const run = useMutation({
    mutationFn: (data: SlipInput) => createSlip(data),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: maintenanceStockKeys.all }),
  });

  const save = async () => {
    if (!filled.length) return notify.warning('Sayılan miktarı en az bir satıra girin');
    try {
      const slip = await run.mutateAsync({
        kind: 'count',
        lines: filled.map(([id, value]) => ({ item: Number(id), quantity: String(value) })),
        note: note.trim(),
      });
      const changed = slip.lines.filter((l) => Number(l.change) !== 0).length;
      notify.success(
        `Sayım kaydedildi: ${slip.lines.length} kalem, ${changed ? `${changed} kalemde fark düzeltildi` : 'fark yok'}`,
      );
      onClose();
    } catch (error) {
      notify.error(errorMessage(error, 'Sayım kaydedilemedi'));
    }
  };

  return (
    <FormModal
      opened
      onClose={onClose}
      title="Sayım"
      subtitle="Bakım Deposu · yalnız doldurulan satırlar düzeltilir"
      icon="fas fa-clipboard-check"
      size="xl"
      submitLabel={filled.length ? `Sayımı Kaydet (${filled.length})` : 'Sayımı Kaydet'}
      submitting={run.isPending}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Stack gap="sm">
        <Group grow align="flex-end">
          <TextInput
            label="Ara"
            placeholder="Ad, grup, yer…"
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
          />
          <Select
            label="Grup"
            placeholder="Tümü"
            clearable
            searchable
            data={groups.data ?? []}
            value={group}
            onChange={setGroup}
          />
        </Group>
        <ScrollArea.Autosize mah="50vh">
          <Table striped highlightOnHover stickyHeader>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Malzeme</Table.Th>
                <Table.Th>Yeri</Table.Th>
                <Table.Th ta="right">Kayıtta</Table.Th>
                <Table.Th>Son sayım</Table.Th>
                <Table.Th w={150}>Sayılan</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {visible.map((it) => (
                <Table.Tr key={it.id}>
                  <Table.Td>
                    <Text size="sm">{it.name}</Text>
                    {it.group ? (
                      <Text size="xs" c="dimmed">
                        {it.group}
                      </Text>
                    ) : null}
                  </Table.Td>
                  <Table.Td>{it.place || '–'}</Table.Td>
                  <Table.Td ta="right" c={Number(it.quantity) < 0 ? 'red' : undefined}>
                    {formatQty(it.quantity)} {it.unit}
                  </Table.Td>
                  <Table.Td>{it.last_counted_at ? formatDate(it.last_counted_at) : '–'}</Table.Td>
                  <Table.Td>
                    <NumberInput
                      aria-label={`${it.name} sayılan`}
                      size="xs"
                      min={0}
                      decimalScale={3}
                      decimalSeparator=","
                      value={counted[it.id] ?? ''}
                      onChange={(value) => setCounted((prev) => ({ ...prev, [it.id]: value }))}
                    />
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
          {items.isSuccess && !visible.length ? (
            <Text size="sm" c="dimmed" ta="center" py="md">
              Malzeme yok
            </Text>
          ) : null}
        </ScrollArea.Autosize>
        <TextInput label="Not" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
      </Stack>
    </FormModal>
  );
}
