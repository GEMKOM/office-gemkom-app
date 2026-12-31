import {
  ActionIcon,
  Box,
  Button,
  Group,
  NumberInput,
  Paper,
  Select,
  Stack,
  Text,
  Textarea,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { cardFromSearch, itemKeys, searchConsumableCards } from '@/api/procurement/items';
import { itemBalancesQueryOptions, stockKeys } from '@/api/procurement/stock';
import {
  consumableKeys,
  handOutConsumables,
  type ConsumableInput,
  type ConsumableSlip,
} from '@/api/warehouse/consumables';
import { transferShortages, type TransferShortage } from '@/api/warehouse/transfers';
import { formatQuantity } from '@/lib/format';
import { confirm, FaIcon, FormModal, notify, SelectRemote } from '@/ui';
import {
  AMOUNT_FIELD,
  ambiguousAmountMessage,
  isAmbiguousAmount,
  isUnanswered,
  saveErrorMessage,
} from './amounts';
import { parseDestination, useDestinations } from './destinations';

interface DraftLine {
  key: number;
  code: string | null;
  quantity: string | number;
}

let nextKey = 1;
const emptyLine = (): DraftLine => ({ key: nextKey++, code: null, quantity: '' });

/** What Hammadde holds of one card, under its amount. */
function InStock({ code, quantity }: { code: string; quantity: number }) {
  const card = cardFromSearch(code);
  const balances = useQuery({ ...itemBalancesQueryOptions(card?.id ?? 0), enabled: !!card });
  if (!card || !balances.data) return null;
  const row = balances.data.find((b) => b.warehouse_code === 'HAMMADDE');
  const available = Number(row?.quantity ?? 0);
  return (
    <Text size="xs" c={quantity > available ? 'red.8' : 'dimmed'}>
      Stokta: {formatQuantity(available)} {card.unit}
    </Text>
  );
}

function shortageList(shortages: TransferShortage[]) {
  return (
    <Stack gap={2}>
      {shortages.map((s) => {
        const unit = cardFromSearch(s.item_code)?.unit ?? '';
        return (
          <Text key={s.item} size="sm">
            <strong>{s.item_name}</strong> ({s.item_code}): verilen{' '}
            <strong>
              {formatQuantity(s.quantity)} {unit}
            </strong>
            , stokta {formatQuantity(s.available)} {unit}
          </Text>
        );
      })}
    </Stack>
  );
}

/** Yeni Sarf Çıkışı: who takes it, what and how much. Mount it to open it. */
export function HandOutModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const destinations = useDestinations();
  const [destination, setDestination] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<DraftLine[]>(() => [emptyLine()]);
  // One per opened form, also when it is sent again: the backend keeps one slip per key.
  const [requestKey] = useState(() => crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  // A save went unanswered: it may be booked, and only this form's key says which.
  const [lost, setLost] = useState(false);
  const handOut = useMutation({ mutationFn: handOutConsumables });

  const update = (key: number, patch: Partial<DraftLine>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: consumableKeys.all });
    void queryClient.invalidateQueries({ queryKey: stockKeys.all });
    void queryClient.invalidateQueries({ queryKey: ['procurementItems'] });
  };

  // Escape or a tap outside must not throw away a filled form.
  const close = async () => {
    const typed = note !== '' || lines.some((l) => l.code || l.quantity !== '');
    if (
      typed &&
      !(await confirm({
        title: 'Form Kapatılsın mı?',
        icon: 'fas fa-exclamation-triangle',
        message: lost
          ? 'Bu çıkış kaydedilmiş olabilir. Forma dönüp tekrar Kaydet deyin; iki kez kaydedilmez. Kapatırsanız yeniden girmeden önce listeye bakın.'
          : 'Yazdıklarınız kaydedilmedi. Kapatırsanız silinir.',
        confirmLabel: 'Kapat',
        cancelLabel: 'Forma Dön',
        danger: true,
      }))
    ) {
      return;
    }
    onClose();
  };

  const save = async () => {
    const target = parseDestination(destination);
    if (!target) {
      notify.warning('Kime verildiğini seçin');
      return;
    }
    const used = lines.filter((l) => l.code || l.quantity !== '');
    if (used.length === 0) {
      notify.warning('En az bir ürün ve miktar girin');
      return;
    }
    // A half-filled row is not dropped silently: it would leave stock unrecorded.
    if (used.some((l) => !l.code || !(Number(l.quantity) > 0))) {
      notify.warning('Her satırda ürün ve miktar olmalı; boş satırı silin');
      return;
    }
    if (new Set(used.map((l) => l.code)).size !== used.length) {
      notify.warning('Aynı ürün iki satırda; miktarı tek satırda yazın');
      return;
    }
    const unclear = used.find((l) => isAmbiguousAmount(l.quantity));
    if (unclear) {
      const name = cardFromSearch(unclear.code!)?.name ?? unclear.code!;
      notify.warning(ambiguousAmountMessage(name, unclear.quantity));
      return;
    }
    const rows = used.map((l) => ({
      card: cardFromSearch(l.code!),
      quantity: String(l.quantity),
    }));
    if (rows.some((r) => !r.card)) {
      notify.error('Bir satırdaki ürün bulunamadı; yeniden seçin');
      return;
    }
    const input: ConsumableInput = {
      team: target.type === 'team' ? target.id : null,
      subcontractor: target.type === 'subcontractor' ? target.id : null,
      note,
      request_key: requestKey,
      lines: rows.map((r) => ({ item: r.card!.id, quantity: r.quantity })),
    };
    setSaving(true);
    try {
      let slip: ConsumableSlip;
      try {
        slip = await handOut.mutateAsync(input);
      } catch (error) {
        const shortages = transferShortages(error);
        if (!shortages) throw error;
        // The stock shown in the form was older than this answer.
        void queryClient.invalidateQueries({ queryKey: stockKeys.all });
        const ok = await confirm({
          title: 'Stokta bu kadar yok',
          icon: 'fas fa-exclamation-triangle',
          message:
            'Bu ürünlerde stokta görünenden fazla yazdınız. Miktar ve birim doğruysa kaydedin; stok eksiye düşer.',
          details: shortageList(shortages),
          confirmLabel: 'Yine de Kaydet',
          cancelLabel: 'Vazgeç',
          danger: true,
        });
        if (!ok) return;
        slip = await handOut.mutateAsync({ ...input, allow_negative: true });
      }
      refresh();
      notify.success(`${slip.number} kaydedildi: ${slip.destination_name}`);
      onClose();
    } catch (error) {
      // It may be in the list after all (a lost answer, or a form saved before).
      refresh();
      if (isUnanswered(error)) setLost(true);
      notify.error(
        saveErrorMessage(
          error,
          'Sarf çıkışı kaydedilemedi',
          'Yanıt alınamadı, çıkış kaydedilmiş olabilir. Formu kapatmadan tekrar Kaydet deyin; iki kez kaydedilmez.',
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal
      opened
      onClose={() => void close()}
      title="Yeni Sarf Çıkışı"
      icon="fas fa-hand-holding"
      size="lg"
      submitLabel="Kaydet"
      submitting={saving}
      onSubmit={(event) => {
        event.preventDefault();
        if (!saving) void save();
      }}
    >
      <Stack gap="sm">
        <Select
          label="Kime verildi"
          placeholder={destinations.isLoading ? 'Yükleniyor…' : 'Ekip veya taşeron seçin'}
          searchable
          required
          error={destinations.isError ? 'Ekipler ve taşeronlar yüklenemedi' : undefined}
          data={destinations.active}
          value={destination}
          onChange={setDestination}
        />
        {lines.map((line, index) => (
          <Paper key={line.key} withBorder p="xs">
            <Group align="flex-start" gap="xs">
              <Box style={{ flex: '1 1 260px' }}>
                <SelectRemote
                  aria-label={`Ürün ${index + 1}`}
                  placeholder="Ürün adı veya kodu ile ara…"
                  minSearchLength={2}
                  queryKey={[...itemKeys.search, 'consumables']}
                  search={searchConsumableCards}
                  value={line.code}
                  onChange={(value) => update(line.key, { code: value })}
                />
              </Box>
              <Box>
                <Group gap={6} wrap="nowrap">
                  <NumberInput
                    w={110}
                    {...AMOUNT_FIELD}
                    placeholder="Miktar"
                    aria-label={`Miktar ${index + 1}`}
                    value={line.quantity}
                    onChange={(value) => update(line.key, { quantity: value })}
                  />
                  <Text fw={700} size="lg" miw={56} aria-label={`Birim ${index + 1}`}>
                    {line.code ? (cardFromSearch(line.code)?.unit ?? '') : ''}
                  </Text>
                </Group>
                {line.code ? (
                  <InStock code={line.code} quantity={Number(line.quantity) || 0} />
                ) : null}
              </Box>
              <ActionIcon
                variant="subtle"
                color="red"
                size="lg"
                aria-label={`Satır ${index + 1} sil`}
                disabled={lines.length === 1}
                onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
              >
                <FaIcon icon="fas fa-times" />
              </ActionIcon>
            </Group>
          </Paper>
        ))}
        <Group>
          <Button
            size="xs"
            variant="default"
            leftSection={<FaIcon icon="fas fa-plus" />}
            onClick={() => setLines((prev) => [...prev, emptyLine()])}
          >
            Ürün Ekle
          </Button>
        </Group>
        <Textarea
          label="Not"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
      </Stack>
    </FormModal>
  );
}
