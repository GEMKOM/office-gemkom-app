import { Alert, Badge, Button, Group, Stack, Table, Text, Textarea } from '@mantine/core';
import { useState, type FormEvent } from 'react';
import {
  useSetExternalReview,
  type DrawingRelease,
  type DrawingReturn,
  type ReleaseApproval,
} from '@/api/projects/design';
import { formatDateTime } from '@/lib/format';
import { FaIcon, FormModal, ModalSection, notify } from '@/ui';
import {
  CHECKLIST_ITEMS,
  checklistAnswerLabel,
  formatDuration,
  VOTE_ROLE_LABELS,
} from './checklist';
import { apiErrorText } from './apiErrorText';
import { ReturnCard } from './ReturnCard';

/** "Dış inceleme gerekli" on a release that needs it; nothing otherwise. */
export function ExternalReviewBadge({ release }: { release: DrawingRelease }) {
  if (!release.external_review_required) return null;
  return (
    <Badge color="grape" variant="light">
      Dış inceleme gerekli
    </Badge>
  );
}

function ChecklistSummary({ vote }: { vote: ReleaseApproval }) {
  if (vote.decision !== 'approved') return null;
  if (!vote.checklist) {
    return (
      <Text size="xs" c="dimmed">
        Kontrol listesi yok
      </Text>
    );
  }
  return (
    <Text size="xs" c="dimmed">
      {CHECKLIST_ITEMS.map(
        (item) => `${item.label}: ${checklistAnswerLabel(vote.checklist?.[item.key])}`,
      ).join(' · ')}
    </Text>
  );
}

/** Every round of a release's review with its votes and how long after submission each came. */
export function ReviewRounds({ release }: { release: DrawingRelease }) {
  const rounds = release.review_rounds ?? [];
  if (!rounds.length) {
    return (
      <Text c="dimmed" size="sm">
        Kayıt yok
      </Text>
    );
  }
  return (
    <Stack gap="md">
      {rounds.map((round) => (
        <div key={round.round}>
          <Group gap="xs" mb={4}>
            <Text fw={600} size="sm">
              {round.round}. tur
            </Text>
            {round.is_current ? (
              <Badge size="sm" color="blue" variant="light">
                Güncel
              </Badge>
            ) : (
              <Badge size="sm" color="gray" variant="light">
                Önceki tur, sayılmaz
              </Badge>
            )}
            <Text size="xs" c="dimmed">
              Gönderim: {round.submitted_at ? formatDateTime(round.submitted_at) : '-'}
              {round.submitted_by_name ? ` · ${round.submitted_by_name}` : ''}
              {round.submitted_at_reliable === false
                ? ' · gönderim zamanı kesin değil, süre gösterilmiyor'
                : ''}
            </Text>
          </Group>
          {round.approvals.length ? (
            // Scrolls inside its own box on a phone, instead of the whole window panning.
            <Table.ScrollContainer minWidth={560}>
              <Table withTableBorder striped fz="sm">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>İnceleyen</Table.Th>
                    <Table.Th>Tür</Table.Th>
                    <Table.Th>Karar</Table.Th>
                    <Table.Th>Tarih</Table.Th>
                    <Table.Th>Gönderimden sonra</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {round.approvals.map((vote, index) => (
                    <Table.Tr key={vote.id ?? index}>
                      <Table.Td>
                        {vote.approver_name || '-'}
                        <ChecklistSummary vote={vote} />
                      </Table.Td>
                      <Table.Td>
                        {vote.role_display || VOTE_ROLE_LABELS[vote.role ?? ''] || '-'}
                      </Table.Td>
                      <Table.Td>{vote.decision_display || vote.decision || '-'}</Table.Td>
                      <Table.Td>{vote.created_at ? formatDateTime(vote.created_at) : '-'}</Table.Td>
                      <Table.Td>{formatDuration(vote.seconds_from_submission)}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          ) : (
            <Text c="dimmed" size="sm">
              Bu turda henüz değerlendirme yok
            </Text>
          )}
        </div>
      ))}
    </Stack>
  );
}

/**
 * Adds or removes the external review requirement. Opened by the release
 * window beside itself, not inside it: two windows stacked would both close
 * on one Escape.
 */
export function SetExternalReviewModal({
  release,
  onClose,
}: {
  release: DrawingRelease;
  onClose: () => void;
}) {
  const setExternalReview = useSetExternalReview();
  const [note, setNote] = useState('');
  const adding = !release.external_review_required;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      const response = await setExternalReview.mutateAsync({
        id: release.id,
        required: adding,
        note: note.trim(),
      });
      notify.success(
        response?.message ||
          (adding ? 'Dış inceleme zorunluluğu eklendi' : 'Dış inceleme zorunluluğu kaldırıldı'),
      );
      onClose();
    } catch (error) {
      console.error('Error changing external review:', error);
      notify.error(apiErrorText(error, 'Dış inceleme zorunluluğu değiştirilirken hata oluştu'));
    }
  };
  return (
    <FormModal
      opened
      onClose={onClose}
      title={adding ? 'Dış İnceleme Zorunluluğu Ekle' : 'Dış İnceleme Zorunluluğunu Kaldır'}
      icon="fas fa-user-shield"
      size={520}
      submitLabel={adding ? 'Ekle' : 'Kaldır'}
      submitIcon="fas fa-check"
      submitting={setExternalReview.isPending}
      onSubmit={(event) => void submit(event)}
    >
      <ModalSection title="Dış İnceleme" icon="fas fa-user-shield">
        <Stack gap="sm">
          <Text size="sm">
            {adding
              ? 'Bu yayın, iki tasarım onayına ek olarak dış inceleyicinin onayı olmadan yayınlanmaz.'
              : 'Bu yayın yalnızca iki tasarım onayıyla yayınlanır. Onaylar tamamsa hemen yayınlanır.'}{' '}
            Değişiklik adınızla ve tarihle kaydedilir.
          </Text>
          <Textarea
            label="Not"
            description="Opsiyonel"
            rows={2}
            value={note}
            onChange={(event) => setNote(event.currentTarget.value)}
          />
        </Stack>
      </ModalSection>
    </FormModal>
  );
}

/**
 * Whether the external review of the current round was given. The live state
 * says so while the release is in review; once it is published or rejected
 * there is no live state, and the votes of the round do.
 */
export function hasExternalApproval(release: DrawingRelease): boolean {
  if (release.approval_state) return release.approval_state.has_external_approval === true;
  const current = (release.review_rounds ?? []).find((round) => round.is_current);
  return (current?.approvals ?? []).some(
    (vote) => vote.role === 'external' && vote.decision === 'approved',
  );
}

/** Whether a release needs the external review, why, what happened to that requirement, and the control to change it. */
export function ExternalReviewPanel({
  release,
  onChange,
}: {
  release: DrawingRelease;
  /** Opens the window that adds or removes the requirement. */
  onChange?: () => void;
}) {
  const state = release.approval_state;
  const isPending = release.status === 'pending_approval';
  const reasons = release.external_review_reasons ?? [];
  const log = release.external_review_log ?? [];
  const approved = hasExternalApproval(release);
  // Published although it needed the review and never got it: nobody was left to give it.
  const publishedWithout = release.status === 'released' && !approved;
  return (
    <Stack gap="sm">
      {release.external_review_required ? (
        <Alert color="grape" icon={<FaIcon icon="fas fa-user-shield" />}>
          <strong>Dış inceleme gerekli.</strong>{' '}
          {reasons.length ? `Neden: ${reasons.map((r) => r.label).join(', ')}. ` : ''}
          {approved
            ? 'Dış inceleme onayı alındı.'
            : isPending
              ? state?.external_review_waived
                ? 'Şu anda bu yayını inceleyebilecek bir dış inceleyici yok; iki tasarım onayıyla yayınlanır.'
                : 'İki tasarım onayına ek olarak dış inceleme onayı bekleniyor.'
              : publishedWithout
                ? 'İnceleyebilecek bir dış inceleyici olmadığı için dış inceleme onayı olmadan yayınlandı.'
                : ''}
        </Alert>
      ) : (
        <Text size="sm" c="dimmed">
          Bu yayın için dış inceleme gerekmiyor; iki tasarım onayıyla yayınlanır.
        </Text>
      )}
      {release.high_risk ? (
        <Text size="sm">
          <FaIcon icon="fas fa-triangle-exclamation" /> Yayınlayan bu yayını yüksek riskli olarak
          işaretledi.
        </Text>
      ) : null}
      {isPending && release.can_set_external_review && onChange ? (
        <div>
          <Button
            size="xs"
            variant="default"
            leftSection={<FaIcon icon="fas fa-user-shield" />}
            onClick={onChange}
          >
            {release.external_review_required
              ? 'Dış inceleme zorunluluğunu kaldır'
              : 'Dış inceleme zorunluluğu ekle'}
          </Button>
        </div>
      ) : null}
      {log.length ? (
        <Stack gap={2}>
          <Text size="sm" fw={600}>
            Değişiklik kaydı
          </Text>
          {log.map((entry) => (
            <Text key={entry.id} size="xs" c="dimmed">
              {entry.created_at ? formatDateTime(entry.created_at) : '-'} ·{' '}
              {entry.action_display || entry.action}
              {entry.reasons?.length ? ` (${entry.reasons.join(', ')})` : ''}
              {entry.actor_name ? ` · ${entry.actor_name}` : ' · sistem'}
              {entry.note ? ` · ${entry.note}` : ''}
            </Text>
          ))}
        </Stack>
      ) : null}
    </Stack>
  );
}

/** Why this release came back, and why the one before it was revised. Reviewers confirm or correct the cause here. */
export function ReleaseReturns({
  release,
  onConfirm: openConfirm,
}: {
  release: DrawingRelease;
  /** Opens the window that confirms or corrects a return's cause. */
  onConfirm?: (drawingReturn: DrawingReturn) => void;
}) {
  const own = release.returns ?? [];
  const origin = release.origin_returns ?? [];
  const onConfirm = release.can_confirm_returns ? openConfirm : undefined;
  if (!own.length && !origin.length) {
    return (
      <Text c="dimmed" size="sm">
        Bu yayın için geri dönüş kaydı yok.
      </Text>
    );
  }
  return (
    <Stack gap="sm">
      {origin.length ? (
        <>
          <Text size="sm" fw={600}>
            Bu revizyonun nedeni (önceki yayın)
          </Text>
          {origin.map((r) => (
            <ReturnCard key={r.id} drawingReturn={r} onConfirm={onConfirm} />
          ))}
        </>
      ) : null}
      {own.length ? (
        <>
          <Text size="sm" fw={600}>
            Bu yayının geri dönüşleri
          </Text>
          {own.map((r) => (
            <ReturnCard key={r.id} drawingReturn={r} onConfirm={onConfirm} />
          ))}
        </>
      ) : null}
    </Stack>
  );
}
