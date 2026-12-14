import {
  ActionIcon,
  Alert,
  Group,
  NumberInput,
  Stack,
  Table,
  Text,
  Textarea,
  Tooltip,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  fillPlanningItemFromStock,
  planningRequestKeys,
  type PlanningRequestItem,
  type StockFill,
} from '@/api/planning/planningRequests';
import { pieceKeys, piecesQueryOptions, type MaterialPiece } from '@/api/warehouse/pieces';
import { barMetres, formatDateTime, formatQuantity, toNumber } from '@/lib/format';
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

/** One piece of a sized bar line (mm); null for a plain metre line. Same rule as the backend. */
function pieceLength(item: PlanningRequestItem): number | null {
  if (item.size_mode !== 'standard' && item.size_mode !== 'custom') return null;
  return toNumber(item.piece_length_mm) || null;
}

/** Bars picked per lot: piece id → count. */
type Picks = Record<number, number | string>;

const freeBars = (lot: MaterialPiece) => lot.available_quantity ?? lot.quantity;
const count = (value: unknown) => Math.max(Math.trunc(toNumber(value as string) ?? 0), 0);

/** What `n` bars of a lot come to in the card's unit (null: kg card without kg/m). */
export function barsQuantity(lot: MaterialPiece, n: number, unit: string): number | null {
  const u = unit.toLowerCase();
  if (u === 'metre') return ((toNumber(lot.length_mm) ?? 0) * n) / 1000;
  if (u === 'adet') return n;
  return lot.unit_kg === null ? null : (toNumber(lot.unit_kg) ?? 0) * n;
}

/** The shortest free bar that alone covers what is left (a sensible first pick). */
function suggestion(
  lots: MaterialPiece[],
  remaining: number,
  unit: string,
  tooShort: (lot: MaterialPiece) => boolean,
): Picks {
  const fits = lots
    .filter((lot) => !tooShort(lot))
    .map((lot) => ({ lot, q: barsQuantity(lot, 1, unit) }))
    .filter((x): x is { lot: MaterialPiece; q: number } => x.q !== null && x.q >= remaining - 1e-9)
    .sort((a, b) => a.q - b.q);
  return fits[0] ? { [fits[0].lot.id]: 1 } : {};
}

/** The bar part of the form: the card's free Hammadde bars and how many of each to give. */
function BarPicks({
  item,
  remaining,
  picks,
  onChange,
}: {
  item: PlanningRequestItem;
  remaining: number;
  picks: Picks | null;
  onChange: (picks: Picks) => void;
}) {
  const unit = item.item_unit || 'adet';
  const cardId = item.item ?? item.item_id ?? null;
  const lots = useQuery({
    ...piecesQueryOptions({ item: cardId ?? undefined, warehouse: 'HAMMADDE', page_size: 100 }),
    enabled: cardId !== null,
  });
  const free = (lots.data?.results ?? []).filter((lot) => freeBars(lot) > 0);
  const pieceMm = pieceLength(item);
  const tooShort = (lot: MaterialPiece) =>
    pieceMm !== null && (toNumber(lot.length_mm) ?? 0) < pieceMm;
  if (lots.isPending && cardId !== null) {
    return (
      <Text size="sm" c="dimmed">
        Hammadde boyları yükleniyor…
      </Text>
    );
  }
  if (lots.isError || cardId === null) {
    return (
      <Text size="sm" c="red">
        Hammadde boyları yüklenemedi.
      </Text>
    );
  }
  // Until the planner touches a box, the shortest bar that covers the line is picked.
  const current = picks ?? suggestion(free, remaining, unit, tooShort);
  return (
    <div>
      <Text size="sm" fw={500} mb={4}>
        Hammadde boyları{pieceMm ? ` (parça boyu ${barMetres(pieceMm)})` : ''}
      </Text>
      {free.length === 0 ? (
        <Text size="sm" c="dimmed">
          Hammadde’de bu karttan boş boy yok.
        </Text>
      ) : (
        <Table withTableBorder verticalSpacing={4} fz="sm" data-testid="bar-picks">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Boy</Table.Th>
              <Table.Th ta="right">Boş</Table.Th>
              <Table.Th w={90}>Seçilen</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {free.map((lot) => {
              const short = tooShort(lot);
              return (
                <Table.Tr key={lot.id} c={short ? 'dimmed' : undefined}>
                  <Table.Td>
                    {barMetres(lot.length_mm)}
                    {short ? (
                      <Text span size="xs" c="dimmed">
                        {' '}
                        · {barMetres(pieceMm ?? 0)}&apos;lik parça çıkmaz
                      </Text>
                    ) : null}
                  </Table.Td>
                  <Table.Td ta="right">{freeBars(lot)} boy</Table.Td>
                  <Table.Td>
                    <NumberInput
                      size="xs"
                      min={0}
                      max={freeBars(lot)}
                      allowDecimal={false}
                      allowNegative={false}
                      clampBehavior="strict"
                      hideControls
                      placeholder="0"
                      disabled={short}
                      aria-label={`Seçilen ${barMetres(lot.length_mm)}`}
                      value={current[lot.id] ?? ''}
                      onChange={(value) => onChange({ ...current, [lot.id]: value })}
                    />
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      )}
    </div>
  );
}

/** What the picked bars come to, and whether the pick is acceptable. */
function pickSummary(picks: Picks, lots: MaterialPiece[], remaining: number, unit: string) {
  let total = 0;
  let smallest = Infinity;
  let unknown = false;
  const list: { piece: number; quantity: number }[] = [];
  for (const lot of lots) {
    const n = count(picks[lot.id]);
    if (n < 1) continue;
    const q = barsQuantity(lot, n, unit);
    if (q === null) {
      unknown = true;
      continue;
    }
    total += q;
    smallest = Math.min(smallest, q / n);
    list.push({ piece: lot.id, quantity: n });
  }
  const tooMany = list.length > 0 && total - smallest >= remaining - 1e-9;
  return { total, unknown, list, tooMany };
}

/** The form: how much to give from Hammadde (or which bars), and an optional note. */
export function StockSwitchModal({
  item,
  onClose,
}: {
  item: PlanningRequestItem;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const unit = item.item_unit || 'adet';
  const bar = item.stock_switch?.kind === 'boy';
  const remaining = toNumber(item.stock_switch?.max_quantity) ?? 0;
  const hammadde = toNumber(item.stock_switch?.hammadde_quantity) ?? 0;
  const most = Math.max(Math.min(remaining, hammadde), 0);
  const [quantity, setQuantity] = useState<number | string>(most);
  const [picks, setPicks] = useState<Picks | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  // The same list BarPicks shows (shared query cache), for the total and the request body.
  const cardId = item.item ?? item.item_id ?? null;
  const lots = useQuery({
    ...piecesQueryOptions({ item: cardId ?? undefined, warehouse: 'HAMMADDE', page_size: 100 }),
    enabled: bar && cardId !== null,
  });
  const freeLots = (lots.data?.results ?? []).filter((lot) => freeBars(lot) > 0);
  const pieceMm = pieceLength(item);
  const tooShort = (lot: MaterialPiece) =>
    pieceMm !== null && (toNumber(lot.length_mm) ?? 0) < pieceMm;
  const currentPicks = picks ?? suggestion(freeLots, remaining, unit, tooShort);
  const summary = pickSummary(currentPicks, freeLots, remaining, unit);

  const fill = useMutation({
    mutationFn: () =>
      fillPlanningItemFromStock(
        item.id!,
        bar
          ? { pieces: summary.list, note: note.trim() || undefined }
          : { quantity: String(quantity), note: note.trim() || undefined },
      ),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: planningRequestKeys.all }),
        bar ? queryClient.invalidateQueries({ queryKey: pieceKeys.all }) : null,
      ]),
  });

  const value = typeof quantity === 'number' ? quantity : (toNumber(quantity) ?? 0);
  const given = bar ? Math.min(summary.total, remaining) : value;
  const invalid = bar
    ? summary.list.length === 0 || summary.unknown || summary.tooMany
    : !(value > 0) || value > most + 1e-9;
  const rest = remaining - given;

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
          {item.item_name || item.item_code}.{' '}
          {bar
            ? 'Seçilen boylar satın almadan çıkarılır ve Hammadde’den iş emri stoğuna aktarılır'
            : 'Miktar satın almadan çıkarılır ve Hammadde’den iş emri stoğuna aktarılır'}{' '}
          (İş No {item.job_no || '-'}); depo İmalata Çıkış Talebi ile verebilir.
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
        {bar ? (
          <>
            <BarPicks item={item} remaining={remaining} picks={currentPicks} onChange={setPicks} />
            {summary.list.length > 0 || summary.unknown ? (
              <Text
                size="sm"
                fw={600}
                c={summary.tooMany || summary.unknown ? 'red' : undefined}
                data-testid="bar-total"
              >
                {summary.unknown
                  ? 'Kartta kg/m yok: boyların miktarı hesaplanamıyor.'
                  : summary.tooMany
                    ? `Seçilen boylar gerekenden fazla: bir boy eksiği de ${formatQuantity(remaining)} ${unit} için yeter.`
                    : `= ${formatQuantity(summary.total)} ${unit}` +
                      (summary.total > remaining + 1e-9
                        ? ` (kalemin tamamı; fazla ${formatQuantity(summary.total - remaining)} ${unit} iş emrine gider)`
                        : rest > 1e-9
                          ? ` · kalan ${formatQuantity(rest)} ${unit} satın almada kalır`
                          : '')}
              </Text>
            ) : null}
          </>
        ) : (
          <>
            {hammadde < remaining ? (
              <Alert color="yellow" variant="light" p="xs">
                Hammadde’de {formatQuantity(hammadde)} {unit} var; en fazla bu kadarı
                karşılanabilir, kalanı satın almada kalır.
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
          </>
        )}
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
