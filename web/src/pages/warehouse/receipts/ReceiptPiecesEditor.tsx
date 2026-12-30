import { ActionIcon, Button, Group, NumberInput, Stack, Text, TextInput } from '@mantine/core';
import { useQueries } from '@tanstack/react-query';
import type { OrderLineState, ReceiptPieceInput } from '@/api/warehouse/goodsReceipts';
import { missingWeightText, previewWeight } from '@/api/warehouse/pieces';
import {
  BAR_METRES_INPUT,
  barMetresProblem,
  formatNumber,
  formatQuantity,
  metresToMm,
  mmToMetres,
  round3,
} from '@/lib/format';
import { FaIcon } from '@/ui';

// The pieces that came on one plate / boy order line in Mal kabul: size,
// count, heat number, certificate. Weights come from the backend preview.

export interface PieceDraft {
  key: number;
  width: string | number;
  /** A plate's length in mm; a bar's in metres (bars read in metres, never mm; sent in mm). */
  length: string | number;
  quantity: string | number;
  heat: string;
  certificate: string;
}

let nextKey = 1;
export const emptyPiece = (): PieceDraft => ({
  key: nextKey++,
  width: '',
  length: '',
  quantity: '',
  heat: '',
  certificate: '',
});

/**
 * The rows a sized plate / bar line starts with while the warehouse hasn't touched them:
 * the pieces this receipt's quantity comes to (2 of 2 sheets outstanding, or 1 when the
 * quantity is lowered to one sheet's worth); one empty row otherwise.
 */
export function startPieces(
  line: Pick<OrderLineState, 'outstanding_pieces' | 'outstanding'>,
  quantity: number,
): PieceDraft[] {
  const pieces = line.outstanding_pieces;
  const outstanding = Number(line.outstanding);
  if (!pieces?.count || !(outstanding > 0)) return [emptyPiece()];
  const count = Math.round(quantity / (outstanding / pieces.count));
  if (!(count >= 1)) return [emptyPiece()];
  return [
    {
      ...emptyPiece(),
      width: pieces.width_mm ? Number(pieces.width_mm) : '',
      // No width: a bar, in metres.
      length: pieces.width_mm ? Number(pieces.length_mm) : mmToMetres(pieces.length_mm),
      quantity: count,
    },
  ];
}

/** A row the backend can take, or null while it is incomplete. */
export function pieceInput(kind: 'plate' | 'boy', row: PieceDraft): ReceiptPieceInput | null {
  const length = Number(kind === 'plate' ? row.length : metresToMm(row.length));
  const quantity = Number(row.quantity);
  if (!(length > 0) || !(quantity >= 1) || !Number.isInteger(quantity)) return null;
  if (kind === 'plate' && !(Number(row.width) > 0)) return null;
  return {
    width_mm: kind === 'plate' ? String(row.width) : null,
    length_mm: String(length),
    quantity,
    heat_number: row.heat.trim(),
    certificate_no: row.certificate.trim(),
  };
}

/** Whether a row has anything typed in (an empty extra row is ignored). */
export const isBlankPiece = (row: PieceDraft) =>
  !String(row.width) &&
  !String(row.length) &&
  !String(row.quantity) &&
  !row.heat &&
  !row.certificate;

/**
 * The first bar row whose length no bar has (mm typed in metres), as a message. `cardName`
 * is the line's card: a coil card takes a coil's length.
 */
export const tooLongBar = (
  kind: 'plate' | 'boy',
  rows: readonly PieceDraft[],
  cardName?: string | null,
) =>
  kind === 'boy'
    ? rows.map((row) => barMetresProblem(row.length, cardName)).find(Boolean)
    : undefined;

/**
 * A bar line in metres or adet: its bars already say how much came, so the amount is
 * worked out from them and never typed as well. A kg card keeps its irsaliye amount.
 */
export const amountFromBars = (line: Pick<OrderLineState, 'piece_kind' | 'item_unit'>) =>
  line.piece_kind === 'boy' && (line.item_unit === 'metre' || line.item_unit === 'adet');

/** A row whose count says none came (0). */
const noneCame = (row: PieceDraft) =>
  String(row.quantity).trim() !== '' && Number(row.quantity) === 0;

/** Nothing typed yet, not even that none came (0, or every row removed). */
export const barsNotEntered = (rows: readonly PieceDraft[]) =>
  rows.length > 0 && rows.every(isBlankPiece);

/** The rows that say something came: not empty, not 0 bars. */
export const arrivedRows = (rows: readonly PieceDraft[]) =>
  rows.filter((row) => !isBlankPiece(row) && !noneCame(row));

/**
 * What the bars of a line come to against what it still waits for, in the card's unit.
 * - The last bar may reach past the end of the line (a 6 m bar for 1.2 m): bars come whole,
 *   so the line is complete and the whole bar goes into stock.
 * - A centimetre off what is left is rounding, not a remainder; never as much as half a bar,
 *   or 7 of 8 bushes of 50 mm would close the line.
 * - More bars than that are too many: the order has to be corrected first.
 */
export function barsAmount(
  line: Pick<OrderLineState, 'item_unit' | 'receivable'>,
  rows: readonly PieceDraft[],
): { came: number; quantity: number; left: number; tooMany: boolean } {
  const perBar = (lengthMm: string) => (line.item_unit === 'metre' ? Number(lengthMm) / 1000 : 1);
  const bars = rows.map((row) => pieceInput('boy', row)).filter((bar) => bar !== null);
  const receivable = Number(line.receivable) || 0;
  const count = bars.reduce((n, bar) => n + bar.quantity, 0);
  const came = round3(bars.reduce((sum, bar) => sum + perBar(bar.length_mm) * bar.quantity, 0));
  if (count === 0) return { came: 0, quantity: 0, left: receivable, tooMany: false };
  const shortest = Math.min(...bars.map((bar) => perBar(bar.length_mm)));
  const rounding = Math.min(0.01, shortest / 2) + 1e-9;
  const over = came - receivable;
  if (over > -rounding) {
    const tooMany = over > rounding && over >= shortest - 1e-9;
    return { came, quantity: receivable, left: 0, tooMany };
  }
  return { came, quantity: came, left: round3(-over), tooMany: false };
}

/** Why more bars than the line waits for can't be received. */
export const tooManyBarsText = (
  line: Pick<OrderLineState, 'item_unit' | 'receivable'>,
  came: number,
) =>
  `Girilen boylar ${formatQuantity(came)} ${line.item_unit}, siparişte ` +
  `${formatQuantity(line.receivable)} ${line.item_unit} kaldı; önce sipariş düzeltilmeli.`;

/** Bu Teslimat of a bar line: worked out from Gelen parçalar, not typed. */
export function BarsAmount({ line, rows }: { line: OrderLineState; rows: readonly PieceDraft[] }) {
  if (tooLongBar('boy', rows, line.item_name)) {
    return (
      <Text size="sm" c="red.8">
        -
      </Text>
    );
  }
  const { came, quantity, left, tooMany } = barsAmount(line, rows);
  if (tooMany) {
    return (
      <Text size="xs" c="red.8">
        {tooManyBarsText(line, came)}
      </Text>
    );
  }
  if (quantity <= 0) {
    // A line without a size starts empty: it must be filled in, or said not to have come.
    const missing = arrivedRows(rows).length > 0 || barsNotEntered(rows);
    return (
      <Text size={missing ? 'xs' : 'sm'} c="dimmed">
        {missing ? 'Boy ve adet girin; gelmediyse adet 0 yazın' : 'Bu teslimatta yok'}
      </Text>
    );
  }
  const receivable = Number(line.receivable) || 0;
  return (
    <>
      <Text size="sm" fw={600}>
        {formatQuantity(came)} {line.item_unit}
      </Text>
      {left > 0 ? (
        <Text size="xs" c="dimmed">
          {formatQuantity(left)} {line.item_unit} beklemede kalır
        </Text>
      ) : came - receivable > 0.0101 ? (
        <Text size="xs" c="orange.8">
          Siparişte {formatQuantity(receivable)} {line.item_unit} kalmıştı; boy stoğa tam girer
        </Text>
      ) : null}
    </>
  );
}

export function ReceiptPiecesEditor({
  line,
  quantity,
  rows,
  onChange,
}: {
  line: OrderLineState;
  /** The line's quantity on this receipt (irsaliye), in the card's unit. */
  quantity: number;
  rows: PieceDraft[];
  onChange: (rows: PieceDraft[]) => void;
}) {
  const kind = line.piece_kind === 'plate' ? 'plate' : 'boy';
  const inputs = rows.map((row) => pieceInput(kind, row));
  const weights = useQueries({
    queries: inputs.map((input) => ({
      queryKey: [
        'receipt-piece-weight',
        line.item,
        input?.width_mm ?? null,
        input?.length_mm ?? null,
      ],
      queryFn: () =>
        previewWeight({
          item: line.item,
          width_mm: input!.width_mm ?? null,
          length_mm: input!.length_mm,
          quantity: 1,
        }),
      enabled: input !== null && !line.weight_missing,
      staleTime: Infinity,
    })),
  });
  const unitKg = (index: number) => {
    const value = weights[index]?.data?.unit_kg;
    return value === null || value === undefined ? null : Number(value);
  };
  const totalPieces = inputs.reduce((n, input) => n + (input?.quantity ?? 0), 0);
  const allWeighed = inputs.every((input, i) => input === null || unitKg(i) !== null);
  const totalKg = inputs.reduce(
    (sum, input, i) => sum + (input ? (unitKg(i) ?? 0) * input.quantity : 0),
    0,
  );
  // A kg line's irsaliye quantity should be about what the pieces weigh.
  const mismatch =
    line.item_unit === 'kg' &&
    allWeighed &&
    totalKg > 0 &&
    quantity > 0 &&
    Math.abs(quantity - totalKg) / totalKg > 0.05;
  const update = (key: number, patch: Partial<PieceDraft>) =>
    onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const label = `${line.item_code}`;
  const tooLong = tooLongBar(kind, rows, line.item_name);
  // These bars are the line's amount: none (0, or no row) means the line did not come.
  const isAmount = amountFromBars(line);

  return (
    <Stack gap={4} p="xs" style={{ background: 'var(--mantine-color-gray-0)', borderRadius: 6 }}>
      <Text size="xs" fw={600}>
        Gelen parçalar ({kind === 'plate' ? 'en × boy' : 'boy'}, adet)
      </Text>
      {kind === 'plate' ? (
        <Text size="xs" c="dimmed">
          Döküm no’su farklı saclar için ayrı satır girin. Kaydedince her sac kendi kodunu alır
          (S26-…); kodları sacların üzerine yazmanız için gösterilir.
        </Text>
      ) : null}
      {rows.map((row, index) => (
        <Group key={row.key} gap={6} wrap="nowrap" align="flex-end">
          {kind === 'plate' ? (
            <NumberInput
              size="xs"
              w={90}
              min={0}
              decimalScale={1}
              hideControls
              placeholder="En (mm)"
              aria-label={`${label} parça ${index + 1} en`}
              value={row.width}
              onChange={(v) => update(row.key, { width: v })}
            />
          ) : null}
          {kind === 'plate' ? (
            <NumberInput
              size="xs"
              w={90}
              min={0}
              decimalScale={1}
              hideControls
              placeholder="Boy (mm)"
              aria-label={`${label} parça ${index + 1} boy`}
              value={row.length}
              onChange={(v) => update(row.key, { length: v })}
            />
          ) : (
            <NumberInput
              size="xs"
              w={90}
              {...BAR_METRES_INPUT}
              error={Boolean(barMetresProblem(row.length, line.item_name))}
              placeholder="Boy (m)"
              aria-label={`${label} parça ${index + 1} boy`}
              value={row.length}
              onChange={(v) => update(row.key, { length: v })}
            />
          )}
          <NumberInput
            size="xs"
            w={70}
            min={isAmount ? 0 : 1}
            allowDecimal={false}
            hideControls
            placeholder="Adet"
            aria-label={`${label} parça ${index + 1} adet`}
            value={row.quantity}
            onChange={(v) => update(row.key, { quantity: v })}
          />
          <TextInput
            size="xs"
            w={110}
            placeholder="Döküm no"
            aria-label={`${label} parça ${index + 1} döküm no`}
            value={row.heat}
            onChange={(e) => update(row.key, { heat: e.currentTarget.value })}
          />
          <TextInput
            size="xs"
            w={110}
            placeholder="Sertifika no"
            aria-label={`${label} parça ${index + 1} sertifika no`}
            value={row.certificate}
            onChange={(e) => update(row.key, { certificate: e.currentTarget.value })}
          />
          <Text size="xs" c="dimmed" w={90} ta="right">
            {inputs[index] && unitKg(index) !== null
              ? `${formatNumber((unitKg(index) ?? 0) * inputs[index]!.quantity, 2)} kg`
              : ''}
          </Text>
          <ActionIcon
            size="sm"
            variant="subtle"
            color="red"
            aria-label={`${label} parça ${index + 1} sil`}
            disabled={rows.length === 1 && !isAmount}
            onClick={() => onChange(rows.filter((r) => r.key !== row.key))}
          >
            <FaIcon icon="fas fa-times" />
          </ActionIcon>
        </Group>
      ))}
      <Group justify="space-between">
        <Button
          size="compact-xs"
          variant="subtle"
          leftSection={<FaIcon icon="fas fa-plus" />}
          onClick={() => {
            // A plate row of another heat no is mostly the same size: start from the last row's.
            const last = rows[rows.length - 1];
            const next = emptyPiece();
            onChange([
              ...rows,
              kind === 'plate' && last ? { ...next, width: last.width, length: last.length } : next,
            ]);
          }}
        >
          {kind === 'plate' ? 'Satır ekle (ölçü / döküm no)' : 'Ölçü ekle'}
        </Button>
        <Text size="xs" c={line.weight_missing ? 'orange.8' : 'dimmed'}>
          {totalPieces} parça
          {line.weight_missing
            ? ` · ağırlık yok: ${line.weight_missing || missingWeightText(kind)}`
            : allWeighed && totalPieces > 0
              ? ` · ${formatNumber(totalKg, 2)} kg`
              : ''}
        </Text>
      </Group>
      {tooLong ? (
        <Text size="xs" c="red.8">
          {tooLong}
        </Text>
      ) : null}
      {mismatch ? (
        <Text size="xs" c="orange.8">
          {line.billed_unit ? 'Bu teslimat' : 'İrsaliyedeki miktar'} ({formatQuantity(quantity)} kg)
          parçaların ağırlığından ({formatNumber(totalKg, 2)} kg) farklı; ölçüleri ve adedi kontrol
          edin.
        </Text>
      ) : null}
    </Stack>
  );
}
