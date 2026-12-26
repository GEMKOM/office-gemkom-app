import { Badge, Button, Group, Stack, Text } from '@mantine/core';
import type { DrawingReturn } from '@/api/projects/design';
import { formatDateTime } from '@/lib/format';
import { FaIcon } from '@/ui';

/**
 * "Neden doğrulandı" once a reviewer confirmed the cause; until then the cause
 * is only what the returner chose. Never "onaylandı": beside a drawing that
 * reads as the drawing being approved or not.
 */
export function ConfirmedBadge({ drawingReturn }: { drawingReturn: DrawingReturn }) {
  if (!drawingReturn.effective_cause) return <Badge color="gray">Sınıflandırılmamış</Badge>;
  return drawingReturn.is_confirmed ? (
    <Badge color="green">Neden doğrulandı</Badge>
  ) : (
    <Badge color="yellow">Neden doğrulanmadı</Badge>
  );
}

function money(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n)
    ? `${n.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} EUR`
    : null;
}

function hours(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n)
    ? `${n.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} saat`
    : null;
}

/** One return of a drawing: what kind, why, how bad, where it was caught, and its corrections. */
export function ReturnCard({
  drawingReturn,
  onConfirm,
}: {
  drawingReturn: DrawingReturn;
  /** Given to reviewers only: opens the confirm or correct form. */
  onConfirm?: (drawingReturn: DrawingReturn) => void;
}) {
  const r = drawingReturn;
  const facts = [
    r.severity_display ? `Önem: ${r.severity_display}` : null,
    r.caught_at_display ? `Fark edildiği yer: ${r.caught_at_display}` : null,
    money(r.estimated_cost_eur) ? `Tahmini maliyet: ${money(r.estimated_cost_eur)}` : null,
    hours(r.hours_lost) ? `Kaybedilen süre: ${hours(r.hours_lost)}` : null,
  ].filter(Boolean);
  return (
    <Stack
      gap={4}
      p="sm"
      style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: 8 }}
    >
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <div>
          <Text fw={600} size="sm">
            {r.kind_display || 'Geri dönüş'}
            {r.review_round ? ` · ${r.review_round}. tur` : ''}
          </Text>
          <Text size="xs" c="dimmed">
            {r.created_by_name || '-'} · {r.created_at ? formatDateTime(r.created_at) : '-'}
          </Text>
        </div>
        {onConfirm ? (
          <Button
            size="xs"
            variant="light"
            leftSection={<FaIcon icon="fas fa-clipboard-check" />}
            onClick={() => onConfirm(r)}
          >
            {r.is_confirmed ? 'Nedeni düzelt' : 'Nedeni doğrula / düzelt'}
          </Button>
        ) : null}
      </Group>
      <Group gap="xs">
        <Text size="sm">
          <strong>Neden:</strong> {r.effective_cause_display || 'Sınıflandırılmamış'}
          {r.effective_error_type_display ? ` · ${r.effective_error_type_display}` : ''}
        </Text>
        <ConfirmedBadge drawingReturn={r} />
      </Group>
      {facts.length ? (
        <Text size="sm" c="dimmed">
          {facts.join(' · ')}
        </Text>
      ) : null}
      {r.reason ? (
        <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
          {r.reason}
        </Text>
      ) : null}
      {(r.changes ?? []).map((change) => (
        <Text key={change.id} size="xs" c="dimmed">
          {change.changed_by_name || '-'},{' '}
          {change.changed_at ? formatDateTime(change.changed_at) : '-'}:{' '}
          {change.old_cause_display || 'Sınıflandırılmamış'}
          {change.old_error_type_display ? ` · ${change.old_error_type_display}` : ''} →{' '}
          {change.new_cause_display || '-'}
          {change.new_error_type_display ? ` · ${change.new_error_type_display}` : ''}
          {change.note ? ` (${change.note})` : ''}
        </Text>
      ))}
    </Stack>
  );
}
