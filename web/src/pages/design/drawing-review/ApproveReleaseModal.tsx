import { Alert, Group, Radio, Stack, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  drawingReleaseQueryOptions,
  useApproveRelease,
  type ApprovalChecklist,
  type ChecklistAnswer,
  type VoteRole,
} from '@/api/projects/design';
import { FaIcon, FormModal, ModalSection, notify } from '@/ui';
import { CHECKLIST_ANSWERS, CHECKLIST_ITEMS, VOTE_ROLE_LABELS, unansweredItems } from './checklist';
import { apiErrorText } from './apiErrorText';
import { VoteNotReady, voteReadiness } from './voteReadiness';

interface Props {
  releaseId: number;
  /** One line under the title, e.g. the job order and the revision. */
  subtitle?: string;
  onClose: () => void;
  onApproved: (response: { message?: string; published?: boolean } | undefined) => void;
}

/**
 * The approval of a drawing release: every item of the checklist answered
 * "Kontrol edildi" or "Bu çizimde yok" before the vote is sent. There is no
 * "tick all": the point is that each one is looked at.
 *
 * Nothing is sent until the release has loaded: it says what this user's vote
 * may count as, and a superuser's vote sent without that choice would be
 * saved as whatever the backend picks first.
 */
export function ApproveReleaseModal({ releaseId, subtitle, onClose, onApproved }: Props) {
  // The detail says what this user's vote may count as.
  const detail = useQuery(drawingReleaseQueryOptions(releaseId));
  const roles = detail.data?.vote_roles ?? [];
  const approve = useApproveRelease();
  const [answers, setAnswers] = useState<Partial<ApprovalChecklist>>({});
  const [chosenRole, setChosenRole] = useState<VoteRole | null>(null);
  const [showMissing, setShowMissing] = useState(false);
  const role = chosenRole ?? roles[0] ?? null;
  const canChooseRole = roles.length > 1;
  const readiness = voteReadiness(detail);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (readiness !== 'ready') return;
    if (unansweredItems(answers).length) {
      setShowMissing(true);
      notify.error('Kontrol listesindeki her madde yanıtlanmalıdır');
      return;
    }
    try {
      const response = await approve.mutateAsync({
        id: releaseId,
        checklist: answers as ApprovalChecklist,
        ...(canChooseRole && role ? { role } : {}),
      });
      notify.success(response?.message || 'Değerlendirmeniz kaydedildi');
      onApproved(response);
    } catch (error) {
      console.error('Error approving release:', error);
      notify.error(apiErrorText(error, 'Değerlendirme kaydedilirken hata oluştu'));
    }
  };

  return (
    <FormModal
      opened
      onClose={onClose}
      title="Olumlu Değerlendirme"
      subtitle={subtitle}
      icon="fas fa-check-circle"
      size={620}
      submitLabel="Olumlu Değerlendir"
      submitIcon="fas fa-check"
      submitting={approve.isPending}
      submitDisabled={readiness !== 'ready'}
      onSubmit={(event) => void submit(event)}
    >
      <VoteNotReady readiness={readiness} onRetry={() => void detail.refetch()} />
      <ModalSection title="Kontrol Listesi" icon="fas fa-list-check">
        <Stack gap="sm">
          <Text size="sm" c="dimmed">
            Her madde için çizimde kontrol ettiyseniz &quot;Kontrol edildi&quot;, o konu bu çizimde
            hiç yoksa &quot;Bu çizimde yok&quot; seçin. Yanıtlarınız değerlendirmenizle birlikte
            kaydedilir.
          </Text>
          {CHECKLIST_ITEMS.map((item) => (
            <Radio.Group
              key={item.key}
              label={item.label}
              withAsterisk
              value={answers[item.key] ?? null}
              error={showMissing && !answers[item.key] ? 'Bu madde yanıtlanmalıdır' : undefined}
              onChange={(value) =>
                setAnswers((current) => ({ ...current, [item.key]: value as ChecklistAnswer }))
              }
            >
              <Group mt={4} gap="lg">
                {CHECKLIST_ANSWERS.map((answer) => (
                  <Radio key={answer.value} value={answer.value} label={answer.label} />
                ))}
              </Group>
            </Radio.Group>
          ))}
        </Stack>
      </ModalSection>

      {canChooseRole ? (
        <ModalSection title="Oyunuzun Türü" icon="fas fa-user-check">
          <Radio.Group
            label="Bu onay ne olarak sayılsın?"
            description="Tek bir oy hem tasarım onayı hem dış inceleme sayılmaz."
            value={role}
            onChange={(value) => setChosenRole(value as VoteRole)}
          >
            <Group mt={6} gap="lg">
              {roles.map((r) => (
                <Radio key={r} value={r} label={VOTE_ROLE_LABELS[r] ?? r} />
              ))}
            </Group>
          </Radio.Group>
        </ModalSection>
      ) : role === 'external' ? (
        <Alert color="blue" mt="md" icon={<FaIcon icon="fas fa-info-circle" />}>
          Onayınız dış inceleme olarak kaydedilir; iki tasarım onayından biri sayılmaz.
        </Alert>
      ) : null}
    </FormModal>
  );
}
