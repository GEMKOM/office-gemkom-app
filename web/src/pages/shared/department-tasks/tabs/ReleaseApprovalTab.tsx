import { Alert, Badge, Button, Center, Group, Loader, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { drawingReleaseQueryOptions } from '@/api/projects/design';
import type { DepartmentTask } from '@/api/projects/departmentTasks';
import { ApproveReleaseModal } from '@/pages/design/drawing-review/ApproveReleaseModal';
import { VOTE_ROLE_LABELS } from '@/pages/design/drawing-review/checklist';
import { FaIcon } from '@/ui';
import { useDepartmentTasks } from '../context';
import classes from '../DepartmentTasks.module.css';
import { TabTitle } from './SimpleTabs';

/** Legacy renderReleaseApprovalTab + handleApproveReleaseFromTask / handleRejectReleaseFromTask. */
export function ReleaseApprovalTab({ task }: { task: DepartmentTask }) {
  const { openDialog, refreshRow, closeTask } = useDepartmentTasks();
  const releaseId = task.pending_approval_release_id;
  const query = useQuery({
    ...drawingReleaseQueryOptions(releaseId ?? 0),
    enabled: Boolean(releaseId),
  });
  const [approving, setApproving] = useState(false);

  if (!releaseId) return <Text c="dimmed">İnceleme bekleyen yayın bulunamadı.</Text>;
  if (query.isPending) {
    return (
      <Center py="lg">
        <Loader size="sm" />
      </Center>
    );
  }
  // Only when there is nothing to show: a refresh that fails while the
  // approval window is open must not take the window and its answers away
  // (the window itself then says the release could not be loaded).
  const release = query.data;
  if (!release) return <Text c="red">İçerik yüklenirken hata oluştu</Text>;
  const state = {
    ...(task.pending_release_approval_state ?? {}),
    ...(release.approval_state ?? {}),
  };
  const approvals = (release.approvals ?? []).filter((a) => a.decision === 'approved');
  const externalReasons = (release.external_review_reasons ?? []).map((r) => r.label).join(', ');

  return (
    <>
      <TabTitle icon="fas fa-search">Çizim İncelemesi</TabTitle>
      <Alert color="blue" mb="md">
        <strong>İnceleme İlerlemesi:</strong> {state.approval_count || 0}/
        {state.required_count || 2}
        <br />
        <strong>Kıdemli üye değerlendirmesi:</strong>{' '}
        {state.has_lead_approval ? (
          <Badge color="green">Alındı</Badge>
        ) : (
          <Badge color="yellow">Bekleniyor</Badge>
        )}
        {release.external_review_required ? (
          <>
            <br />
            <strong>Dış inceleme:</strong>{' '}
            {state.has_external_approval ? (
              <Badge color="green">Alındı</Badge>
            ) : state.external_review_waived ? (
              <Badge color="gray">İnceleyici yok, beklenmiyor</Badge>
            ) : (
              <Badge color="grape">Bekleniyor</Badge>
            )}
            {externalReasons ? ` (${externalReasons})` : ''}
          </>
        ) : null}
      </Alert>
      <Text mb="xs">
        <strong>Revizyon:</strong> {release.revision_code || release.revision_number}
      </Text>
      <Text mb="xs">
        <strong>Klasör:</strong> {release.folder_path || '-'}
      </Text>
      <Text fw={700}>Değişiklikler:</Text>
      <pre
        className={classes.pre}
        style={{ background: 'var(--gk-surface-subtle)', padding: 8, borderRadius: 6 }}
      >
        {release.changelog || '-'}
      </pre>
      <Text fw={700} mt="xs">
        Olumlu değerlendirenler:
      </Text>
      <ul>
        {approvals.length ? (
          approvals.map((a, i) => (
            <li key={i}>
              {a.approver_name} —{' '}
              {a.created_at ? new Date(a.created_at).toLocaleString('tr-TR') : ''}
              {a.role === 'external' ? ` (${VOTE_ROLE_LABELS.external})` : ''}
            </li>
          ))
        ) : (
          <li className={classes.muted}>Henüz olumlu değerlendirme yok</li>
        )}
      </ul>
      {release.release_topic_id ? (
        <Button
          component="a"
          href={`/design/release-approvals/?release_id=${release.id}`}
          target="_blank"
          size="xs"
          variant="outline"
          leftSection={<FaIcon icon="fas fa-comments" />}
        >
          İncelemeyi Aç
        </Button>
      ) : null}
      {release.can_approve ? (
        <Group mt="md">
          <Button
            color="green"
            leftSection={<FaIcon icon="fas fa-check" />}
            onClick={() => setApproving(true)}
          >
            Olumlu
          </Button>
          <Button
            color="red"
            leftSection={<FaIcon icon="fas fa-times" />}
            onClick={() =>
              openDialog({ kind: 'reject-release', releaseId: release.id, taskId: task.id })
            }
          >
            Reddet
          </Button>
        </Group>
      ) : (
        <Text c="dimmed" mt="md">
          Bu yayını değerlendirme yetkiniz yok veya zaten oy kullandınız.
        </Text>
      )}
      {approving ? (
        <ApproveReleaseModal
          releaseId={release.id}
          subtitle={`${task.job_order || ''} · ${release.revision_code || release.revision_number || ''}`}
          onClose={() => setApproving(false)}
          onApproved={() => {
            setApproving(false);
            void refreshRow(task.id);
            closeTask();
          }}
        />
      ) : null}
    </>
  );
}
