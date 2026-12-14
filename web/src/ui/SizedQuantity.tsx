import { Text } from '@mantine/core';
import type { SizeParts } from '@/api/types';
import { formatQuantity, type NumberInput } from '@/lib/format';

export interface SizedQuantityProps {
  /** A plate / bar line's size, pieces first (backend size_parts). */
  sizeParts?: SizeParts | null;
  /** Shown as before when there are no parts: "3 metre". */
  quantity?: NumberInput;
  /** Left out where the unit has a column of its own. */
  unit?: string | null;
  /** The fallback figure's weight (some tables bold the quantity). */
  fallbackFw?: number;
}

/**
 * A line's quantity, pieces first for plate / bar lines: "3 adet × 0,05 m" on top and
 * "toplam 0,15 m · 2,3 kg" small under it. Read by its total alone ("0,15 metre") a bar
 * line got bought wrong; the pieces are what is cut, bought and received.
 * Other lines (and older backends without size_parts) show `quantity unit` as before.
 */
export function SizedQuantity({ sizeParts, quantity, unit, fallbackFw }: SizedQuantityProps) {
  if (!sizeParts?.pieces) {
    const text = `${formatQuantity(quantity ?? 0)}${unit ? ` ${unit}` : ''}`;
    return fallbackFw ? (
      <Text span inherit fw={fallbackFw}>
        {text}
      </Text>
    ) : (
      <>{text}</>
    );
  }
  return (
    <span data-testid="sized-quantity" style={{ display: 'inline-block' }}>
      <Text span inherit fw={600} style={{ display: 'block', whiteSpace: 'nowrap' }}>
        {sizeParts.pieces}
      </Text>
      {sizeParts.total ? (
        // Wraps inside a narrow cell instead of widening it.
        <Text span size="xs" c="dimmed" style={{ display: 'block', whiteSpace: 'normal' }}>
          {sizeParts.total}
        </Text>
      ) : null}
    </span>
  );
}
