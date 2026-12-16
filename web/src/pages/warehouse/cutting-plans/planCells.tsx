import { Badge, Group, Stack, Text } from '@mantine/core';
import type { PlanReadinessItem } from '@/api/manufacturing/cuttingPlans';

// The bar rows of a cutting plan on Kesim Planı Çıkışı: what it takes from
// stock (held at confirm), what it buys, and where the warehouse picks them.

/** "1.250 mm". */
export function mmText(value: number | null | undefined) {
  return value != null ? `${value.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} mm` : '-';
}

/** "2 boy". */
export function barsText(n: number) {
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
export function StockCell({ item }: { item: PlanReadinessItem }) {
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
export function PurchaseCell({ item }: { item: PlanReadinessItem }) {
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
export function LotsCell({ item }: { item: PlanReadinessItem }) {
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
