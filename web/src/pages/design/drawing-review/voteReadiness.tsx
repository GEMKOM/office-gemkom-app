import { Alert, Anchor } from '@mantine/core';
import type { UseQueryResult } from '@tanstack/react-query';
import type { DrawingRelease } from '@/api/projects/design';
import { FaIcon } from '@/ui';

export type VoteReadiness = 'loading' | 'failed' | 'not-waiting' | 'ready';

/**
 * Whether a vote on the release may be sent yet. The release says what this
 * user's vote may count as (a superuser chooses between a design approval and
 * the external review), so a vote sent before it loaded would be saved as
 * whatever the backend picks first, and a vote cannot be taken back.
 */
export function voteReadiness(detail: UseQueryResult<DrawingRelease>): VoteReadiness {
  if (detail.isSuccess) return detail.data.can_approve === false ? 'not-waiting' : 'ready';
  return detail.isError ? 'failed' : 'loading';
}

/** Why the vote cannot be sent, above the form. Nothing while it can. */
export function VoteNotReady({
  readiness,
  onRetry,
}: {
  readiness: VoteReadiness;
  onRetry: () => void;
}) {
  if (readiness === 'ready') return null;
  if (readiness === 'loading') {
    return (
      <Alert color="gray" mb="md" icon={<FaIcon icon="fas fa-spinner" />}>
        Yayın bilgisi yükleniyor…
      </Alert>
    );
  }
  if (readiness === 'not-waiting') {
    return (
      <Alert color="yellow" mb="md" icon={<FaIcon icon="fas fa-circle-info" />}>
        Bu yayın artık sizin değerlendirmenizi beklemiyor.
      </Alert>
    );
  }
  return (
    <Alert color="red" mb="md" icon={<FaIcon icon="fas fa-triangle-exclamation" />}>
      Yayın bilgisi yüklenemedi; yüklenmeden değerlendirme gönderilemez.{' '}
      <Anchor component="button" type="button" size="sm" onClick={onRetry}>
        Tekrar dene
      </Anchor>
    </Alert>
  );
}
