import { Group, Radio, Stack, Textarea } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { drawingReleaseQueryOptions, useRejectRelease, type VoteRole } from '@/api/projects/design';
import { FormModal, ModalSection, notify } from '@/ui';
import { VOTE_ROLE_LABELS } from './checklist';
import { apiErrorText } from './apiErrorText';
import { ReturnCategoryFields } from './ReturnCategoryFields';
import {
  emptyReturnCategories,
  returnCategoryPayload,
  validateReturnCategories,
  type ReturnCategoryErrors,
} from './returnCategories';
import { VoteNotReady, voteReadiness } from './voteReadiness';

interface Props {
  releaseId: number;
  subtitle?: string;
  onClose: () => void;
  onRejected: () => void;
}

/**
 * Rejecting a release in review: the reason in words, and why in categories
 * so the returns can be counted. A rejection in review was caught at the
 * design review, so that field opens on it.
 */
export function RejectReleaseModal({ releaseId, subtitle, onClose, onRejected }: Props) {
  const detail = useQuery(drawingReleaseQueryOptions(releaseId));
  const roles = detail.data?.vote_roles ?? [];
  const reject = useRejectRelease();
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [categories, setCategories] = useState(() =>
    emptyReturnCategories({ caught_at: 'design_review' }),
  );
  const [errors, setErrors] = useState<ReturnCategoryErrors>({});
  const [chosenRole, setChosenRole] = useState<VoteRole | null>(null);
  const role = chosenRole ?? roles[0] ?? null;
  const canChooseRole = roles.length > 1;
  // As in the approval: nothing is sent before the release says what this
  // user's vote may count as.
  const readiness = voteReadiness(detail);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (readiness !== 'ready') return;
    const missing = validateReturnCategories(categories);
    setErrors(missing);
    if (!reason.trim()) {
      setReasonError('Reddetme nedeni gereklidir');
      return;
    }
    if (Object.keys(missing).length) return;
    try {
      await reject.mutateAsync({
        id: releaseId,
        reason: reason.trim(),
        ...returnCategoryPayload(categories),
        ...(canChooseRole && role ? { role } : {}),
      });
      notify.success('Yayın reddedildi');
      onRejected();
    } catch (error) {
      console.error('Error rejecting release:', error);
      notify.error(apiErrorText(error, 'Yayın reddedilirken hata oluştu'));
    }
  };

  return (
    <FormModal
      opened
      onClose={onClose}
      title="Yayını Reddet"
      subtitle={subtitle}
      icon="fas fa-times-circle"
      size={620}
      submitLabel="Reddet"
      submitIcon="fas fa-times"
      submitting={reject.isPending}
      submitDisabled={readiness !== 'ready'}
      onSubmit={(event) => void submit(event)}
    >
      <VoteNotReady readiness={readiness} onRetry={() => void detail.refetch()} />
      <ModalSection title="Reddetme Nedeni" icon="fas fa-times-circle">
        <Stack gap="sm">
          <Textarea
            label="Reddetme Nedeni"
            withAsterisk
            rows={4}
            placeholder="Reddetme nedenini açıklayın..."
            value={reason}
            error={reasonError}
            data-autofocus
            onChange={(event) => {
              setReason(event.currentTarget.value);
              setReasonError(null);
            }}
          />
          <ReturnCategoryFields
            values={categories}
            errors={errors}
            onChange={(next) => {
              setCategories(next);
              setErrors({});
            }}
          />
        </Stack>
      </ModalSection>
      {canChooseRole ? (
        <ModalSection title="Oyunuzun Türü" icon="fas fa-user-check">
          <Radio.Group
            label="Bu ret ne olarak kaydedilsin?"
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
      ) : null}
    </FormModal>
  );
}
