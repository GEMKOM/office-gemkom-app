import { ActionIcon, Button, Center, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createComment, topicCommentsQueryOptions, topicKeys } from '@/api/projects/topics';
import {
  consultationTaskQueryOptions,
  DEPARTMENT_CHOICES,
  type ConsultationFile,
  type ConsultationTask,
} from '@/api/sales/offers';
import {
  downloadFilesAsZip,
  FaIcon,
  FileAttachments,
  ModalBody,
  ModalHeader,
  ModalSection,
  modalClassNames,
  notify,
  RichText,
  RichTextEditor,
  StatusBadge,
  type AttachmentFile,
} from '@/ui';
import { consultationStatus, copyConsultationNote } from '../consultation';
import { shortDate, shortDateTime } from '../logic';
import css from '../OffersPage.module.css';

function toAttachment(file: ConsultationFile): AttachmentFile {
  return {
    id: file.id,
    url: file.file_url ?? '',
    name: file.filename || file.name || 'Dosya',
    size: file.file_size ?? null,
    uploadedBy: file.uploaded_by_name || null,
    uploadedAt: file.uploaded_at || null,
    typeLabel: file.file_type_display || null,
    description: file.name ? `İsim: ${file.name}` : null,
  };
}

function departmentLabel(task: ConsultationTask): string {
  return (
    task.department_display ||
    DEPARTMENT_CHOICES.find((d) => d.value === task.department)?.label ||
    task.department ||
    '-'
  );
}

/**
 * One consultation in full: what was sent to the department (note and shared
 * files), what the department answered (reply note and files) and the task's
 * discussion comments with a box to add one. Opened from the row, its
 * "Detay ve Yorumlar" button and a comment notification's ?consult_task= link
 * (`toComments`: the window then scrolls to the discussion).
 */
export function ConsultationDetailModal({
  offerId,
  offerNo,
  taskId,
  toComments = false,
  onClose,
}: {
  offerId: number;
  offerNo?: string | null;
  taskId: number;
  toComments?: boolean;
  onClose: () => void;
}) {
  // The department answers from another page, so each opening asks again; a
  // copy from an earlier opening shows meanwhile, marked as being refreshed.
  const query = useQuery({
    ...consultationTaskQueryOptions(offerId, taskId),
    refetchOnMount: 'always',
  });
  const task = query.data;
  const failedEmpty = query.isError && !task;

  // Nothing to show: say why and close. A failed refresh keeps the window open.
  useEffect(() => {
    if (failedEmpty) {
      notify.error(
        query.error instanceof Error && query.error.message
          ? query.error.message
          : 'Danışma görevi yüklenemedi',
      );
      onClose();
    }
  }, [failedEmpty, query.error, onClose]);

  if (!task) return null;
  const department = departmentLabel(task);
  const status = consultationStatus(task.status);
  const shared = (task.shared_files ?? []).map(toAttachment);
  const completion = (task.completion_files ?? []).map(toAttachment);
  const deadline = task.target_completion_date ?? task.deadline ?? task.due_date;
  const topicId = task.discussion_topic?.id ?? null;
  const zipPrefix = offerNo || 'Teklif';

  return (
    <Modal
      opened
      onClose={onClose}
      size="min(1100px, 96vw)"
      withCloseButton={false}
      classNames={modalClassNames}
    >
      <ModalHeader
        title={`${task.title || 'Danışma Görevi'} - Danışma Detayı`}
        subtitle={[offerNo, department].filter(Boolean).join(' · ')}
        icon="fas fa-comments"
      />
      <ModalBody>
        {query.isFetching ? (
          <p className={css.consultStale} role="status">
            <Loader size={10} color="gray" mr={6} />
            Güncelleniyor…
          </p>
        ) : query.isError ? (
          <p className={css.consultStale} role="alert">
            <FaIcon icon="fas fa-triangle-exclamation" /> Son hali alınamadı; aşağıdaki bilgiler
            eski olabilir.
          </p>
        ) : null}
        <dl className={css.consultFacts}>
          <Fact label="Departman">{department}</Fact>
          <Fact label="Durum">
            <StatusBadge color={status.family}>{status.label}</StatusBadge>
          </Fact>
          <Fact label="Atanan">{task.assigned_to_name || '-'}</Fact>
          <Fact label="Hedef Tarih">{shortDate(deadline)}</Fact>
          {task.started_at ? <Fact label="Başlama">{shortDateTime(task.started_at)}</Fact> : null}
          {task.completed_at ? (
            <Fact label="Tamamlanma">
              {[shortDateTime(task.completed_at), task.completed_by_name]
                .filter(Boolean)
                .join(' · ')}
            </Fact>
          ) : null}
        </dl>

        <div className={css.consultColumns}>
          <div>
            <ModalSection title="Departmana Gönderilen" icon="fas fa-paper-plane">
              <NoteBlock
                label="Danışma Notu"
                text={String(task.description ?? '')}
                emptyText="Not yazılmamış."
              />
              <FileAttachments
                title="Paylaşılan Dosyalar"
                files={shared}
                readOnly
                emptyText="Paylaşılan dosya yok."
                actions={<ZipButton files={shared} name={`${zipPrefix} - Paylaşılan Dosyalar`} />}
              />
            </ModalSection>
          </div>
          <div>
            <ModalSection title="Departmanın Yanıtı" icon="fas fa-reply">
              <NoteBlock
                label="Yanıt Notu"
                text={String(task.notes ?? '')}
                emptyText="Henüz yanıt notu yok."
              />
              <FileAttachments
                title="Yanıt Dosyaları"
                files={completion}
                readOnly
                emptyText="Henüz yanıt dosyası yok."
                actions={
                  <ZipButton
                    files={completion}
                    name={`${zipPrefix} - ${department} Yanıt Dosyaları`}
                  />
                }
              />
            </ModalSection>
          </div>
        </div>

        {topicId ? (
          <Comments topicId={topicId} scrollTo={toComments} />
        ) : (
          <ModalSection title="Yorumlar" icon="fas fa-comments">
            <Text c="dimmed">Bu görev için tartışma konusu bulunamadı.</Text>
          </ModalSection>
        )}
      </ModalBody>
    </Modal>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** A note in full, line breaks kept, with a copy button. */
function NoteBlock({ label, text, emptyText }: { label: string; text: string; emptyText: string }) {
  const full = text.trim();
  return (
    <section className={css.consultNote} aria-label={label}>
      <Group justify="space-between" gap="xs" mb={4}>
        <Text size="xs" fw={600} c="dimmed">
          {label}
        </Text>
        {full ? (
          <ActionIcon
            variant="subtle"
            color="gray"
            size="xs"
            title={`${label}: panoya kopyala`}
            aria-label={`${label}: panoya kopyala`}
            onClick={() => void copyConsultationNote(full)}
          >
            <FaIcon icon="fas fa-copy" />
          </ActionIcon>
        ) : null}
      </Group>
      {full ? (
        <p className={css.consultNoteText}>{full}</p>
      ) : (
        <Text size="sm" c="dimmed">
          {emptyText}
        </Text>
      )}
    </section>
  );
}

function ZipButton({ files, name }: { files: AttachmentFile[]; name: string }) {
  const [busy, setBusy] = useState(false);
  if (files.length < 2) return null;
  const download = async () => {
    setBusy(true);
    try {
      const result = await downloadFilesAsZip(files, name);
      if (result.status === 'done' && result.count < files.length) {
        notify.warning(
          `${files.length} dosyadan ${result.count} tanesi indirildi, kalanlar alınamadı`,
        );
      } else if (result.status === 'done') {
        notify.success(`${result.count} dosya zip olarak indirildi`);
      } else {
        notify.warning('Zip içine eklenecek geçerli dosya bulunamadı');
      }
    } catch (error) {
      console.error('Error creating zip file:', error);
      notify.error('Zip dosyası oluşturulurken hata oluştu');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      size="compact-xs"
      variant="outline"
      color="green"
      loading={busy}
      leftSection={<FaIcon icon="fas fa-download" />}
      onClick={() => void download()}
    >
      Tümünü İndir (ZIP)
    </Button>
  );
}

/** The discussion; `scrollTo` brings it into view once it has loaded. */
function Comments({ topicId, scrollTo }: { topicId: number; scrollTo: boolean }) {
  const queryClient = useQueryClient();
  const comments = useQuery(topicCommentsQueryOptions(topicId));
  const [text, setText] = useState('');
  const [posting, setPosting] = useState(false);
  const list = comments.data ?? [];
  const box = useRef<HTMLDivElement>(null);
  const loaded = !comments.isPending;
  useEffect(() => {
    if (scrollTo && loaded) box.current?.scrollIntoView?.({ block: 'start' });
  }, [scrollTo, loaded]);

  const post = async () => {
    const content = text.trim();
    if (!content) {
      notify.warning('Lütfen yorum metni girin');
      return;
    }
    setPosting(true);
    try {
      await createComment({ topic: topicId, content });
      notify.success('Yorum eklendi');
      setText('');
      await queryClient.invalidateQueries({ queryKey: topicKeys.comments(topicId) });
    } catch (error) {
      console.error('Error creating consultation comment:', error);
      notify.error('Yorum eklenirken hata oluştu');
    } finally {
      setPosting(false);
    }
  };

  if (comments.isPending) {
    return (
      <ModalSection title="Yorumlar" icon="fas fa-comments">
        <Center py="xl">
          <Loader size="sm" />
        </Center>
      </ModalSection>
    );
  }
  return (
    <div ref={box} className={css.consultComments}>
      <ModalSection
        title={comments.isError ? 'Yorumlar' : `Yorumlar (${list.length})`}
        icon="fas fa-comments"
      >
        <Stack gap="md">
          {comments.isError ? (
            <Text c="red" role="alert">
              Yorumlar yüklenemedi.
            </Text>
          ) : list.length ? (
            <div>
              {list.map((c) => (
                <div key={c.id} className={css.comment}>
                  <Group gap="xs" mb={4}>
                    <Text fw={600} size="sm">
                      {String(c.created_by_name || c.created_by_username || 'Kullanıcı')}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {c.created_at ? new Date(c.created_at).toLocaleString('tr-TR') : '-'}
                    </Text>
                  </Group>
                  <RichText
                    content={c.content}
                    mentionedUsers={c.mentioned_users_data}
                    mentionedGroups={c.mentioned_groups_data}
                  />
                </div>
              ))}
            </div>
          ) : (
            <Text c="dimmed" ta="center" py="md">
              Henüz yorum yok.
            </Text>
          )}
          <div className={css.commentForm}>
            <Text size="sm" fw={500} mb={4}>
              <FaIcon icon="fas fa-pen" /> Yeni Yorum
            </Text>
            <RichTextEditor value={text} onChange={setText} placeholder="Yorum yazın..." />
            <Button
              mt="xs"
              size="xs"
              loading={posting}
              leftSection={<FaIcon icon="fas fa-paper-plane" />}
              onClick={() => void post()}
            >
              Yorum Ekle
            </Button>
          </div>
        </Stack>
      </ModalSection>
    </div>
  );
}
