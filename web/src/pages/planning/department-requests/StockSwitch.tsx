import {
  ActionIcon,
  Alert,
  Group,
  NumberInput,
  Stack,
  Text,
  Textarea,
  Tooltip,
} from '@mantine/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  fillPlanningItemFromStock,
  planningRequestKeys,
  type PlanningRequestItem,
  type StockFill,
} from '@/api/planning/planningRequests';
import { formatDateTime, formatQuantity, toNumber } from '@/lib/format';
import { errorMessage, FaIcon, FormModal, notify } from '@/ui';

// Stoktan Karşıla: a line that went to procurement turns up in Hammadde, so
// planning gives it from stock instead (backend planning.stock_switch). The
// backend decides whether the line may switch and says why not.

/** Request statuses in which a line can be with procurement. */
export const SWITCHABLE_STATUSES = new Set(['pending_erp_entry', 'ready', 'converted']);

const ICON = 'fas fa-dolly';

/** The per-line button; off (with the reason in its hover) when the line cannot switch. */
export function StockSwitchButton({
  item,
  onOpen,
}: {
  item: PlanningRequestItem;
  onOpen: (item: PlanningRequestItem) => void;
}) {
  const state = item.stock_switch;
  if (!state) return null;
  const label = state.allowed
    ? 'Stoktan Karşıla: satın almadan çıkar, Hammadde’den ver'
    : `Stoktan karşılanamaz: ${state.reason}`;
  return (
    <Tooltip label={label} multiline maw={320} withArrow openDelay={150}>
      {/* A disabled button gets no hover; the span keeps the reason readable. */}
      <span style={{ display: 'inline-block' }}>
        <ActionIcon
          variant="light"
          color="teal"
          size="sm"
          disabled={!state.allowed}
          aria-label={`Stoktan Karşıla ${item.item_code ?? ''}`.trim()}
          onClick={() => onOpen(item)}
        >
          <FaIcon icon={ICON} />
        </ActionIcon>
      </span>
    </Tooltip>
  );
}

function fillLine(fill: StockFill, unit: string) {
  const parts = [
    `${formatQuantity(fill.quantity)} ${unit}`,
    fill.by || '',
    fill.at ? formatDateTime(fill.at) : '',
  ].filter(Boolean);
  return parts.join(' · ');
}

/** A small mark next to Envanterden: who gave the line from stock, when, and the note. */
export function StockFillsMark({ item }: { item: PlanningRequestItem }) {
  const fills = item.stock_fills ?? [];
  if (fills.length === 0) return null;
  const unit = item.item_unit || 'adet';
  const label = fills
    .map((fill) => [fillLine(fill, unit), fill.note].filter(Boolean).join('\n'))
    .join('\n\n');
  return (
    <Tooltip label={label} multiline maw={360} withArrow style={{ whiteSpace: 'pre-line' }}>
      <span data-testid="stock-fills" aria-label="Stoktan karşılama kaydı">
        {' '}
        <FaIcon icon={ICON} color="var(--mantine-color-teal-7)" />
      </span>
    </Tooltip>
  );
}

/** The form: how much to give from Hammadde, and an optional note. */
export function StockSwitchModal({
  item,
  onClose,
}: {
  item: PlanningRequestItem;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const unit = item.item_unit || 'adet';
  const remaining = toNumber(item.stock_switch?.max_quantity) ?? 0;
  const hammadde = toNumber(item.stock_switch?.hammadde_quantity) ?? 0;
  const most = Math.max(Math.min(remaining, hammadde), 0);
  const [quantity, setQuantity] = useState<number | string>(most);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const fill = useMutation({
    mutationFn: () =>
      fillPlanningItemFromStock(item.id!, {
        quantity: String(quantity),
        note: note.trim() || undefined,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: planningRequestKeys.all }),
  });

  const value = typeof quantity === 'number' ? quantity : (toNumber(quantity) ?? 0);
  const invalid = !(value > 0) || value > most + 1e-9;
  const rest = remaining - value;

  return (
    <FormModal
      opened
      onClose={onClose}
      title="Stoktan Karşıla"
      subtitle={[item.item_code, item.job_no ? `İş No ${item.job_no}` : '']
        .filter(Boolean)
        .join(' · ')}
      icon={ICON}
      size="md"
      submitLabel="Stoktan Karşıla"
      submitIcon={ICON}
      submitting={fill.isPending}
      submitDisabled={invalid}
      error={error}
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        try {
          await fill.mutateAsync();
          notify.success(
            `${item.item_code ?? 'Kalem'} stoktan karşılandı; satın almadan çıkarıldı`,
          );
          onClose();
        } catch (err) {
          setError(errorMessage(err));
        }
      }}
    >
      <Stack gap="sm">
        <Text size="sm">
          {item.item_name || item.item_code}. Miktar satın almadan çıkarılır ve Hammadde’den iş emri
          stoğuna aktarılır (İş No {item.job_no || '-'}); depo İmalata Çıkış Talebi ile verebilir.
        </Text>
        <Group gap="xl">
          <div>
            <Text size="xs" c="dimmed">
              Karşılanacak
            </Text>
            <Text fw={700} data-testid="switch-remaining">
              {formatQuantity(remaining)} {unit}
            </Text>
          </div>
          <div>
            <Text size="xs" c="dimmed">
              Hammadde
            </Text>
            <Text fw={700} data-testid="switch-hammadde">
              {formatQuantity(hammadde)} {unit}
            </Text>
          </div>
        </Group>
        {hammadde < remaining ? (
          <Alert color="yellow" variant="light" p="xs">
            Hammadde’de {formatQuantity(hammadde)} {unit} var; en fazla bu kadarı karşılanabilir,
            kalanı satın almada kalır.
          </Alert>
        ) : null}
        <NumberInput
          label="Miktar"
          data-autofocus
          withAsterisk
          min={0}
          max={most}
          decimalScale={3}
          decimalSeparator=","
          allowNegative={false}
          rightSection={
            <Text size="xs" c="dimmed" pr={6}>
              {unit}
            </Text>
          }
          rightSectionWidth={56}
          value={quantity}
          onChange={setQuantity}
          description={
            !invalid && rest > 1e-9
              ? `Kalan ${formatQuantity(rest)} ${unit} satın almada kalır.`
              : undefined
          }
          error={value > most + 1e-9 ? `En fazla ${formatQuantity(most)} ${unit}` : undefined}
        />
        <Textarea
          label="Not"
          placeholder="Örn. rafta bulundu, sayımda çıktı"
          rows={2}
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.currentTarget.value)}
        />
      </Stack>
    </FormModal>
  );
}
