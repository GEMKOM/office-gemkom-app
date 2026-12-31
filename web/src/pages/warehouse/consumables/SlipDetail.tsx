import { Button, Group, NumberInput, Stack, Table, Text } from '@mantine/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { stockKeys } from '@/api/procurement/stock';
import {
  cancelConsumables,
  consumableKeys,
  returnConsumables,
  type ConsumableLine,
  type ConsumableReturnInput,
  type ConsumableSlip,
} from '@/api/warehouse/consumables';
import { formatDateTime, formatQuantity, round3 } from '@/lib/format';
import { confirm, DetailModal, FaIcon, FormModal, notify } from '@/ui';
import {
  AMOUNT_FIELD,
  ambiguousAmountMessage,
  isAmbiguousAmount,
  saveErrorMessage,
} from './amounts';

/** Still with whoever took it. */
const stillOut = (line: ConsumableLine) =>
  round3(Number(line.quantity) - Number(line.returned_quantity));

function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: consumableKeys.all });
    void queryClient.invalidateQueries({ queryKey: stockKeys.all });
    void queryClient.invalidateQueries({ queryKey: ['procurementItems'] });
  };
}

/** İade: what came back unused, per line, never more than is still out. */
function ReturnModal({ slip: current, onClose }: { slip: ConsumableSlip; onClose: () => void }) {
  const refresh = useRefresh();
  // The slip as it was when this form opened, not as refetched under it: the
  // backend compares `seen` with what is returned by now, so a return booked
  // while this form is open (its own lost answer too) is refused, not doubled.
  const [slip] = useState(current);
  const [amounts, setAmounts] = useState<Record<number, string | number>>({});
  const open = slip.lines.filter((line) => stillOut(line) > 0);
  const takeBack = useMutation({
    mutationFn: (data: ConsumableReturnInput) => returnConsumables(slip.id, data),
  });

  const save = async () => {
    const lines = open.filter((line) => Number(amounts[line.id]) > 0);
    if (lines.length === 0) {
      notify.warning('Geri gelen miktarı girin');
      return;
    }
    const over = lines.find((line) => Number(amounts[line.id]) > stillOut(line));
    if (over) {
      notify.warning(
        `${over.item_name}: en fazla ${formatQuantity(stillOut(over))} ${over.item_unit} iade edilebilir`,
      );
      return;
    }
    const unclear = lines.find((line) => isAmbiguousAmount(amounts[line.id]!, stillOut(line)));
    if (unclear) {
      notify.warning(ambiguousAmountMessage(unclear.item_name, amounts[unclear.id]!));
      return;
    }
    try {
      await takeBack.mutateAsync({
        lines: lines.map((line) => ({ line: line.id, quantity: String(amounts[line.id]) })),
        seen: Object.fromEntries(lines.map((line) => [String(line.id), line.returned_quantity])),
      });
      refresh();
      notify.success('İade kaydedildi, stoğa eklendi');
      onClose();
    } catch (error) {
      refresh();
      notify.error(
        saveErrorMessage(
          error,
          'İade kaydedilemedi',
          'Yanıt alınamadı, iade kaydedilmiş olabilir. Bu pencereyi kapatıp İade sütununa bakın.',
        ),
      );
    }
  };

  return (
    <FormModal
      opened
      onClose={onClose}
      title={`İade - ${slip.number} · ${slip.destination_name}`}
      icon="fas fa-undo"
      size="lg"
      submitLabel="İadeyi Kaydet"
      submitting={takeBack.isPending}
      onSubmit={(event) => {
        event.preventDefault();
        if (!takeBack.isPending) void save();
      }}
    >
      <Stack gap="sm">
        <Text size="sm">Kullanılmadan geri gelen miktarı yazın; stoğa geri eklenir.</Text>
        {open.map((line) => (
          <Group key={line.id} justify="space-between" align="flex-start">
            <div style={{ flex: '1 1 220px' }}>
              <Text size="sm" fw={600}>
                {line.item_name}
              </Text>
              <Text size="xs" c="dimmed">
                {line.item_code} · en fazla {formatQuantity(stillOut(line))} {line.item_unit}
              </Text>
            </div>
            <Group gap={6} wrap="nowrap">
              <NumberInput
                w={110}
                {...AMOUNT_FIELD}
                placeholder="0"
                aria-label={`${line.item_name} iade miktarı`}
                value={amounts[line.id] ?? ''}
                onChange={(value) => setAmounts((prev) => ({ ...prev, [line.id]: value }))}
              />
              <Text fw={700} size="lg" miw={56}>
                {line.item_unit}
              </Text>
            </Group>
          </Group>
        ))}
      </Stack>
    </FormModal>
  );
}

/** One hand-out: its lines, İade and İptal. */
export function SlipDetail({
  slip,
  canWrite,
  onClose,
}: {
  slip: ConsumableSlip;
  canWrite: boolean;
  onClose: () => void;
}) {
  const refresh = useRefresh();
  const [returning, setReturning] = useState(false);
  const cancel = useMutation({ mutationFn: () => cancelConsumables(slip.id) });

  const undo = async () => {
    const ok = await confirm({
      title: 'Sarf Çıkışını İptal Et',
      icon: 'fas fa-ban',
      message: `${slip.number} yanlış girildiyse iptal edin: verilen her şey stoğa geri eklenir, kayıt iptal edilmiş olarak kalır.`,
      confirmLabel: 'Evet, İptal Et',
      cancelLabel: 'Vazgeç',
      danger: true,
    });
    if (!ok) return;
    try {
      await cancel.mutateAsync();
      refresh();
      notify.success(`${slip.number} iptal edildi, stok geri eklendi`);
      onClose();
    } catch (error) {
      refresh();
      notify.error(
        saveErrorMessage(
          error,
          'İptal edilemedi',
          'Yanıt alınamadı, iptal edilmiş olabilir. Listede durumuna bakın.',
        ),
      );
    }
  };

  if (returning) return <ReturnModal slip={slip} onClose={() => setReturning(false)} />;

  const posted = slip.status === 'posted';
  return (
    <DetailModal
      opened
      onClose={onClose}
      title={`Sarf Çıkışı - ${slip.number}`}
      icon="fas fa-hand-holding"
      size="lg"
      sections={[
        {
          title: 'Bilgiler',
          icon: 'fas fa-info-circle',
          content: (
            <Stack gap={4}>
              <Text size="sm">
                <strong>{slip.destination_type === 'team' ? 'Ekip' : 'Taşeron'}:</strong>{' '}
                {slip.destination_name}
              </Text>
              <Text size="sm">
                <strong>Veren:</strong> {slip.created_by_name} · {formatDateTime(slip.created_at)}
              </Text>
              {slip.went_negative ? (
                <Text size="sm" c="red.8">
                  Stokta görünenden fazla verildi; stok eksiye düştü.
                </Text>
              ) : null}
              {slip.cancelled_at ? (
                <Text size="sm" c="red.8">
                  İptal: {slip.cancelled_by_name} · {formatDateTime(slip.cancelled_at)}
                </Text>
              ) : null}
              {slip.note ? <Text size="sm">{slip.note}</Text> : null}
            </Stack>
          ),
        },
        {
          title: 'Verilenler',
          icon: 'fas fa-list',
          content: (
            <Table withTableBorder verticalSpacing={4}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Ürün</Table.Th>
                  <Table.Th ta="right">Verilen</Table.Th>
                  <Table.Th ta="right">İade</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {slip.lines.map((line) => (
                  <Table.Tr key={line.id}>
                    <Table.Td>
                      <Text size="sm">{line.item_name}</Text>
                      <Text size="xs" c="dimmed">
                        {line.item_code}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right">
                      {formatQuantity(line.quantity)} {line.item_unit}
                    </Table.Td>
                    <Table.Td ta="right">
                      {Number(line.returned_quantity) > 0
                        ? `${formatQuantity(line.returned_quantity)} ${line.item_unit}`
                        : '-'}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          ),
        },
      ]}
      footerActions={
        posted && canWrite ? (
          <>
            <Button
              color="red"
              variant="light"
              leftSection={<FaIcon icon="fas fa-ban" />}
              loading={cancel.isPending}
              onClick={() => void undo()}
            >
              İptal Et
            </Button>
            {slip.lines.some((line) => stillOut(line) > 0) ? (
              <Button
                variant="light"
                leftSection={<FaIcon icon="fas fa-undo" />}
                disabled={cancel.isPending}
                onClick={() => setReturning(true)}
              >
                İade Al
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    />
  );
}
