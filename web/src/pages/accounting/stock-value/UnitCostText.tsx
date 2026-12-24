import { Stack, Text } from '@mantine/core';
import { BASIS_LABELS, unitLabel, type UnitCost } from '@/api/warehouse/stockValue';
import { formatCurrency, formatDate } from '@/lib/format';

/** A small part can cost a fraction of a kuruş, so up to four decimals. */
export const unitPrice = (amount: string, currency: string) =>
  formatCurrency(amount, currency, { minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** "42,50 ₺ / kg" with the day it is from (and where from) under it. */
export function UnitCostText({ cost, showBasis }: { cost: UnitCost | null; showBasis?: boolean }) {
  if (!cost)
    return (
      <Text span size="sm" c="dimmed">
        –
      </Text>
    );
  return (
    <Stack gap={0} align="flex-end">
      <Text size="sm" style={{ whiteSpace: 'nowrap' }}>
        {unitPrice(cost.amount, cost.currency)} / {unitLabel(cost.unit)}
      </Text>
      <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
        {showBasis ? `${BASIS_LABELS[cost.basis]} · ` : ''}
        {formatDate(cost.date)}
      </Text>
    </Stack>
  );
}
