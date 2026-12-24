import { Button, Group, NumberInput, Text } from '@mantine/core';
import type { GoodsReceiptLine, OrderLineState } from '@/api/warehouse/goodsReceipts';
import { formatNumber, formatQuantity } from '@/lib/format';

// Sheets are billed by the weighed kg and bars by the delivered metres. Stock keeps
// the calculated amount; what the irsaliye says is entered beside it.

/** Above this either way procurement has to confirm it (backend procurement/delivered.py). */
export const TOLERANCE_PERCENT = 10;

/** How far the irsaliye is from the calculated amount, in percent. */
export const differencePercent = (booked: number, irsaliye: number) =>
  booked > 0 ? ((irsaliye - booked) / booked) * 100 : 0;

/** "%14 fazla", "%6,5 eksik", "aynı". */
export function differenceText(percent: number): string {
  const size = formatNumber(Math.abs(percent), { maximumFractionDigits: 1 });
  if (size === '0') return percent === 0 ? 'aynı' : 'neredeyse aynı';
  return `%${size} ${percent > 0 ? 'fazla' : 'eksik'}`;
}

/** The irsaliye amounts procurement will have to confirm. */
export const needsConfirming = (booked: number, irsaliye: number) =>
  Math.abs(differencePercent(booked, irsaliye)) > TOLERANCE_PERCENT + 1e-9;

export function IrsaliyeAmount({
  line,
  booked,
  value,
  onChange,
}: {
  line: OrderLineState;
  /** The calculated kg / metres this receipt puts into stock. */
  booked: number;
  value: string | number;
  onChange: (value: string | number) => void;
}) {
  const metres = line.billed_unit === 'metre';
  const unit = metres ? 'm' : 'kg';
  const irsaliye = Number(value) || 0;
  const large = irsaliye > 0 && needsConfirming(booked, irsaliye);
  return (
    <Group gap="xs" align="center" justify="flex-end" wrap="wrap">
      <Text size="xs" fw={600}>
        {metres ? 'İrsaliyedeki metre' : 'İrsaliyedeki ağırlık'}
        <Text span c="red" aria-hidden>
          {' *'}
        </Text>
      </Text>
      <NumberInput
        size="xs"
        w={130}
        min={0}
        decimalScale={3}
        decimalSeparator=","
        thousandSeparator="."
        hideControls
        rightSection={<Text size="xs">{unit}</Text>}
        aria-label={`İrsaliye miktarı ${line.item_code}`}
        value={value}
        onChange={onChange}
      />
      <Button variant="subtle" size="compact-xs" onClick={() => onChange(booked)}>
        Hesaplananla aynı ({formatQuantity(booked)} {unit})
      </Button>
      {irsaliye > 0 ? (
        <Text size="xs" fw={large ? 600 : undefined} c={large ? 'orange.8' : 'dimmed'}>
          {differenceText(differencePercent(booked, irsaliye))}
          {large ? '; faturalanması için satın alma onayına gider' : ''}
        </Text>
      ) : null}
    </Group>
  );
}

/** What the irsaliye said on a saved receipt line; nothing when it was not entered. */
export function IrsaliyeNote({ line }: { line: GoodsReceiptLine }) {
  if (line.irsaliye_quantity === null || line.irsaliye_quantity === undefined) return null;
  const booked = Number(line.quantity);
  const irsaliye = Number(line.irsaliye_quantity);
  const billed = line.billed_quantity == null ? null : Number(line.billed_quantity);
  return (
    <Text
      size="xs"
      c={line.billed_status === 'pending' ? 'orange.8' : 'dimmed'}
      style={{ whiteSpace: 'normal' }}
    >
      {`İrsaliye: ${formatQuantity(irsaliye)} ${line.item_unit}`}
      {` (${differenceText(differencePercent(booked, irsaliye))})`}
      {line.billed_status === 'pending' ? ' · satın alma onayı bekliyor' : ''}
      {billed !== null && billed !== irsaliye
        ? ` · faturalanan ${formatQuantity(billed)} ${line.item_unit}`
        : ''}
    </Text>
  );
}
