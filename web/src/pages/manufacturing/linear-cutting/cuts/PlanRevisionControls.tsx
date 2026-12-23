import { Alert, Badge, Button, Group, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { planningRequestHref, type PlanRevision } from '@/api/manufacturing/cuttingPlans';
import {
  reviseLinearSession,
  type LinearCuttingSession,
} from '@/api/manufacturing/linearCuttingSessions';
import { formatDateTime } from '@/lib/format';
import { confirm, FaIcon, notify } from '@/ui';
import { RevisionChanges } from '../shared/RevisionChanges';

// Planı Revize Et (backend linear_cutting/revision.py, user decision
// 2026-12-23): an approved plan is opened again without taking its onay back.
// The bars already in purchasing, received, given out or whose fire another
// plan uses stay fixed with their parts; the rest can be optimized again with
// today's stock, and the warehouse approves only what changed.

type RevisionAction = 'start' | 'withdraw' | 'cancel';

const ASK: Record<RevisionAction, { title: string; message: string; confirmLabel: string }> = {
  start: {
    title: 'Planı Revize Et',
    message:
      'Satın almada olan, teslim alınan, imalata verilen ya da firesi başka plana ayrılan boylar ' +
      'parçalarıyla birlikte sabit kalır; diğer boylar düzenlemeye açılır. Revizyon bitene kadar ' +
      'satın alma açık kalemleri alamaz ve depo bu planı imalata veremez. Değişiklikler depo ' +
      'onayından sonra geçerli olur.',
    confirmLabel: 'Revizyonu Başlat',
  },
  withdraw: {
    title: 'Revizyonu Geri Çek',
    message: 'Revizyon depo onayından geri alınır; düzenleyip yeniden gönderebilirsiniz.',
    confirmLabel: 'Evet, Geri Çek',
  },
  cancel: {
    title: 'Revizyondan Vazgeç',
    message:
      'Revizyonda yapılan tüm değişiklikler silinir; plan ve parçaları revizyondan önceki haline döner.',
    confirmLabel: 'Evet, Vazgeç',
  },
};

const DONE: Record<RevisionAction, string> = {
  start: 'Revizyon başladı; açık boylar düzenlenebilir.',
  withdraw: 'Revizyon geri çekildi; yeniden düzenlenebilir.',
  cancel: 'Revizyondan vazgeçildi; plan önceki haline döndü.',
};

/** Ask, then start / withdraw / cancel; the page gets the plan as it is now. */
function useRevisionAction(
  sessionKey: string,
  onRevised: (session: LinearCuttingSession) => void | Promise<void>,
) {
  const [busy, setBusy] = useState<RevisionAction | null>(null);
  const run = async (action: RevisionAction) => {
    if (!(await confirm({ ...ASK[action], danger: action === 'cancel' }))) return;
    setBusy(action);
    try {
      const session = await reviseLinearSession(sessionKey, action);
      notify.success(DONE[action]);
      await onRevised(session);
    } catch (e) {
      notify.error(e, { fallback: 'Revizyon işlemi yapılamadı.' });
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}

export function StartRevisionButton({
  sessionKey,
  onRevised,
}: {
  sessionKey: string;
  onRevised: (session: LinearCuttingSession) => void | Promise<void>;
}) {
  const { busy, run } = useRevisionAction(sessionKey, onRevised);
  return (
    <Button
      size="xs"
      leftSection={<FaIcon icon="fas fa-pen" />}
      loading={busy !== null}
      onClick={() => void run('start')}
    >
      Planı Revize Et
    </Button>
  );
}

/** "Boy 1, 2, 5: satın almada (PR-2026-0101)", one line per reason. */
export function lockedBarLines(bars: PlanRevision['locked_bars']): string[] {
  const byReason = new Map<string, number[]>();
  for (const b of bars) byReason.set(b.reason, [...(byReason.get(b.reason) ?? []), b.bar_index]);
  return [...byReason].map(([reason, list]) => `Boy ${list.join(', ')}: ${reason}`);
}

function FixedBars({ revision }: { revision: PlanRevision }) {
  const lines = lockedBarLines(revision.locked_bars);
  if (!lines.length) {
    return <Text size="sm">Sabit boy yok: planın tamamı düzenlenebilir.</Text>;
  }
  return (
    <div>
      <Text size="sm" fw={500}>
        Sabit kalan {revision.locked_bars.length} boy (parçalarıyla birlikte değişmez):
      </Text>
      {lines.map((line) => (
        <Text key={line} size="sm">
          {line}
        </Text>
      ))}
    </div>
  );
}

/** The plan's open revision: being edited, sent back by the warehouse, or waiting for it. */
export function RevisionStatus({
  session,
  revision,
  onRevised,
}: {
  session: LinearCuttingSession;
  revision: PlanRevision;
  onRevised: (session: LinearCuttingSession) => void | Promise<void>;
}) {
  const { busy, run } = useRevisionAction(session.key, onRevised);
  const waiting = revision.state === 'review';
  const rejected = !waiting && session.warehouse_review === 'rejected' && session.last_review;
  const requestNumber = session.planning_request_number;
  return (
    <Stack gap="xs" mt="sm">
      <Group justify="space-between">
        <Group gap="xs">
          <Badge
            color="orange"
            variant="light"
            tt="none"
            leftSection={<FaIcon icon={waiting ? 'fas fa-hourglass-half' : 'fas fa-pen'} />}
          >
            {waiting
              ? `Revizyon ${revision.number} · Depo onayı bekliyor`
              : `Revizyon ${revision.number} · Düzenleniyor`}
          </Badge>
          {requestNumber ? (
            <Badge
              component="a"
              href={planningRequestHref(requestNumber)}
              target="_blank"
              rel="noopener"
              title="Planlama talebini yeni sekmede aç"
              variant="light"
              tt="none"
              style={{ cursor: 'pointer' }}
              rightSection={<FaIcon icon="fas fa-external-link-alt" />}
            >
              Planlama Talebi {requestNumber}
            </Badge>
          ) : null}
          <Text size="xs" c="dimmed">
            {[revision.started_by, formatDateTime(revision.started_at)].filter(Boolean).join(' · ')}
          </Text>
        </Group>
        <Group gap="xs">
          {waiting ? (
            <Button
              size="xs"
              variant="default"
              leftSection={<FaIcon icon="fas fa-undo" />}
              loading={busy === 'withdraw'}
              disabled={busy !== null}
              onClick={() => void run('withdraw')}
            >
              Geri Çek
            </Button>
          ) : null}
          <Button
            size="xs"
            variant="light"
            color="red"
            leftSection={<FaIcon icon="fas fa-times" />}
            loading={busy === 'cancel'}
            disabled={busy !== null}
            onClick={() => void run('cancel')}
          >
            Revizyondan Vazgeç
          </Button>
        </Group>
      </Group>
      {rejected ? (
        <Alert
          color="red"
          title="Depo revizyonu reddetti"
          icon={<FaIcon icon="fas fa-times-circle" />}
        >
          <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
            {rejected.note || '-'}
          </Text>
          <Text size="xs" c="dimmed" mt={4}>
            {`${rejected.decided_by || 'Depo'} · ${formatDateTime(rejected.decided_at)}. Düzeltip yeniden gönderin ya da revizyondan vazgeçin; onaylı plan değişmedi.`}
          </Text>
        </Alert>
      ) : null}
      <Alert color="blue" icon={<FaIcon icon="fas fa-lock" />}>
        <Stack gap={4}>
          <FixedBars revision={revision} />
          {revision.held_lines ? (
            <Text size="sm">
              Satın alma, talebin açık {revision.held_lines} kalemini revizyon bitene kadar alamaz.
            </Text>
          ) : null}
        </Stack>
      </Alert>
      {waiting ? (
        <RevisionChanges changes={revision.changes} />
      ) : (
        <Text size="xs" c="dimmed">
          Açık parçaları değiştirip <b>Optimize Et</b>&apos;e basın, sonra <b>Revizyonu Gönder</b>
          &apos;e basın. Sabit bir parçayı değiştirmek için satın alma önce o kalemi Revize Et ile
          bırakmalı; ardından revizyondan vazgeçip yeniden başlatın.
        </Text>
      )}
    </Stack>
  );
}
