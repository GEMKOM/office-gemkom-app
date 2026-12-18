import { Badge, Group, Stack, Text } from '@mantine/core';
import type { PlanReadinessItem, PlanReadinessPiece } from '@/api/manufacturing/cuttingPlans';

// The bar rows of a cutting plan on Kesim Planı Çıkışı: what it takes from
// stock (held at confirm), what it buys, and where the warehouse picks them.

/** "1.250 mm". */
export function mmText(value: number | null | undefined) {
  return value != null ? `${value.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} mm` : '-';
}

/** "1,4 m": a length in metres, as the bars are ordered. */
export function mText(mm: number) {
  return `${(mm / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 3 })} m`;
}

/**
 * What the hand-out cuts from a lot's bars and what comes back: "Kesilecek 1,4 m ·
 * 4,195 m artık depoya döner". The plan holds a stock bar whole, so its length alone
 * (5,6 m) does not say how much the plan uses (user request, 2026-12-17).
 */
export function cutText(cutMm: number | undefined, remnantsMm: readonly number[] | undefined) {
  if (cutMm == null) return '';
  const remnants = remnantsMm ?? [];
  return `Kesilecek ${mText(cutMm)} · ${
    remnants.length ? `${remnants.map(mText).join(' + ')} artık depoya döner` : 'artık yok'
  }`;
}

/**
 * "14 × 180 mm": the parts a length's bars give, which is what planning asked
 * for; the bar length alone does not say it (user request, 2026-12-17). The part's
 * name follows when the bars carry more than one.
 */
export function piecesText(pieces: readonly PlanReadinessPiece[] | undefined) {
  const list = pieces ?? [];
  const named = new Set(list.map((p) => p.label)).size > 1;
  return list
    .map((p) => `${p.count} × ${mmText(p.length_mm)}${named && p.label ? ` (${p.label})` : ''}`)
    .join(', ');
}

/** The parts cut from a length's bars, with their total length. */
export function PiecesCell({ item }: { item: PlanReadinessItem }) {
  const pieces = item.pieces ?? [];
  if (!pieces.length) return <Text c="dimmed">-</Text>;
  const total = pieces.reduce((n, p) => n + p.count * p.length_mm, 0);
  return (
    <Stack gap={2}>
      {pieces.map((p) => (
        <Text key={`${p.label}-${p.length_mm}`} size="sm">
          {p.count} × {mmText(p.length_mm)}
          {new Set(pieces.map((x) => x.label)).size > 1 && p.label ? (
            <Text span size="xs" c="dimmed">
              {` · ${p.label}`}
            </Text>
          ) : null}
        </Text>
      ))}
      {pieces.length > 1 || (pieces[0]?.count ?? 0) > 1 ? (
        <Text size="xs" c="dimmed">
          Toplam {mText(total)}
        </Text>
      ) : null}
    </Stack>
  );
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
          {l.cut_mm != null ? (
            <Text component="span" display="block" size="xs" c="blue">
              {cutText(l.cut_mm, l.remnants_mm)}
            </Text>
          ) : null}
        </Text>
      ))}
    </Stack>
  );
}
