import { Alert, Button, Group, Paper, Text, Tooltip } from '@mantine/core';
import { Link } from 'react-router';
import {
  countErrorMessage,
  submitCountPart,
  useCountMutation,
  type CountPart,
  type CountPartStatus,
  type StockCount,
} from '@/api/warehouse/counts';
import { formatDateTime } from '@/lib/format';
import { confirm, FaIcon, notify, StatusBadge, type StatusFamily } from '@/ui';
import type { CountMode } from './countShared';

// Each shelf, föy and job box goes to approval on its own (a "part").

export const APPROVALS_PATH = '/warehouse/count-approvals';

export const PART_STATUS_LABELS: Record<CountPartStatus, string> = {
  counting: 'Sayımda',
  review: 'Onayda',
  approved: 'Onaylandı',
};

const PART_COLOR: Record<CountPartStatus, StatusFamily> = {
  counting: 'yellow',
  review: 'blue',
  approved: 'green',
};

export function partOf(count: StockCount, key: string): CountPart | undefined {
  return (count.parts ?? []).find((p) => p.key === key);
}

export function partStatus(count: StockCount, key: string): CountPartStatus {
  return partOf(count, key)?.status ?? 'counting';
}

/** The mode inside one part: its lines are entered only while it is being counted. */
export function partMode(mode: CountMode, status: CountPartStatus): CountMode {
  const open = status === 'counting';
  return { ...mode, counting: mode.counting && open, managing: mode.managing && open };
}

export function PartStatusBadge({ status }: { status: CountPartStatus }) {
  return <StatusBadge color={PART_COLOR[status]}>{PART_STATUS_LABELS[status]}</StatusBadge>;
}

/** The approval link of one part (Sayım Onayları, that part open). */
export function approvalLink(countId: number, key: string) {
  return `${APPROVALS_PATH}?sayim=${countId}&bolum=${encodeURIComponent(key)}`;
}

/**
 * Where one shelf / föy / job box stands: its status, why it was sent back,
 * and Onaya Gönder once every line of it is counted.
 */
export function CountPartBar({
  count,
  partKey,
  label,
  lines,
  counted,
  mode,
}: {
  count: StockCount;
  partKey: string;
  /** "R-01 rafı", "Boy föyü 2", "İş 254-01 kutusu". */
  label: string;
  lines: number;
  counted: number;
  /** The count's mode (not the part's). */
  mode: CountMode;
}) {
  const part = partOf(count, partKey);
  const status = part?.status ?? 'counting';
  const submit = useCountMutation((key: string) => submitCountPart(count.id, key));
  const ready = lines > 0 && counted === lines;

  const doSubmit = async () => {
    const ok = await confirm({
      title: 'Onaya Gönder',
      icon: 'fas fa-paper-plane',
      message: `${label} (${lines} satır) onaya gönderilecek; onaylayan inceleyene kadar satırları değiştirilemez. Devam edilsin mi?`,
      confirmLabel: 'Evet, Gönder',
      cancelLabel: 'Vazgeç',
    });
    if (!ok) return;
    try {
      await submit.mutateAsync(partKey);
      notify.success(`${label} onaya gönderildi`);
    } catch (error) {
      notify.error(countErrorMessage(error, 'Onaya gönderilemedi'));
    }
  };

  if (count.status !== 'draft' && status === 'counting') return null;
  return (
    <Paper withBorder p="sm">
      <Group justify="space-between" gap="sm">
        <Group gap="xs">
          <PartStatusBadge status={status} />
          <Text size="sm" c="dimmed">
            {status === 'review'
              ? `${part?.submitted_by_name || '-'} gönderdi · ${formatDateTime(part?.submitted_at)}. Onaylayan inceleyip onaylayacak ya da geri gönderecek.`
              : status === 'approved'
                ? `${part?.decided_by_name || '-'} onayladı · ${formatDateTime(part?.decided_at)}. Sayım işlenene kadar kilitli.`
                : 'Sayımı bitince onaya gönderin; ayrı ayrı onaylanır.'}
          </Text>
        </Group>
        <Group gap="xs">
          {status === 'review' && count.can_approve ? (
            <Button
              component={Link}
              to={approvalLink(count.id, partKey)}
              variant="light"
              leftSection={<FaIcon icon="fas fa-user-check" />}
            >
              İncele
            </Button>
          ) : null}
          {status === 'counting' && mode.counting ? (
            <Tooltip
              label={lines ? 'Önce her satırın sayılanını girin' : 'Satır yok'}
              disabled={ready}
              withArrow
            >
              <span>
                <Button
                  leftSection={<FaIcon icon="fas fa-paper-plane" />}
                  disabled={!ready}
                  loading={submit.isPending}
                  onClick={() => void doSubmit()}
                >
                  Onaya Gönder
                </Button>
              </span>
            </Tooltip>
          ) : null}
        </Group>
      </Group>
      {status === 'counting' && part?.note ? (
        <Alert color="grape" mt="xs" icon={<FaIcon icon="fas fa-undo" />}>
          Geri gönderildi ({part.decided_by_name || '-'}): {part.note}
        </Alert>
      ) : null}
    </Paper>
  );
}
