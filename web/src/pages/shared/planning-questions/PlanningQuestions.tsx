import { Button, Group, Modal, Paper, Select, Stack, Text, Textarea } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { planningItemKeys } from '@/api/planning/planningItems';
import { planningRequestKeys } from '@/api/planning/planningRequests';
import {
  answerPlanningQuestion,
  askPlanning,
  planningQuestionKeys,
  QUESTION_REASONS,
  requestQuestionsQueryOptions,
  type OpenQuestion,
  type PlanningQuestion,
  type QuestionOutcome,
  type QuestionReason,
  type QuestionStatus,
} from '@/api/planning/questions';
import { formatDateTime, formatQuantity } from '@/lib/format';
import {
  FaIcon,
  FormModal,
  ModalBody,
  ModalHeader,
  modalClassNames,
  notify,
  StatusBadge,
  type StatusFamily,
} from '@/ui';
import { TopicDiscussion } from '../topic-discussion/TopicDiscussion';

// "Planlamaya Sor": Satın Alma asks planning about planning request lines
// (another size, a supplier minimum, a wrong line); the conversation is a
// discussion topic, and the lines wait until planning answers.

const STATUS_COLOR: Record<QuestionStatus, StatusFamily> = {
  open: 'orange',
  resolved: 'green',
  rejected: 'grey',
};

/** Talep Oluştur → İşlemler → Planlamaya Sor. */
export function AskPlanningModal({
  lineIds,
  onClose,
  onAsked,
}: {
  lineIds: readonly number[];
  onClose: () => void;
  onAsked: (ids: number[]) => void;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<QuestionReason | null>(null);
  const [text, setText] = useState('');
  const ask = useMutation({
    mutationFn: () => askPlanning(lineIds, reason!, text.trim()),
    onSuccess: async (questions) => {
      const numbers = questions.map((q) => q.request_number).join(', ');
      notify.success(`Planlamaya soruldu (${numbers}). Kalemler yanıt gelene kadar bekleyecek.`);
      await queryClient.invalidateQueries({ queryKey: planningItemKeys.all });
      await queryClient.invalidateQueries({ queryKey: planningQuestionKeys.all });
      onAsked([...lineIds]);
      onClose();
    },
  });
  const hint = QUESTION_REASONS.find((r) => r.value === reason)?.hint;
  return (
    <FormModal
      opened
      onClose={onClose}
      title="Planlamaya Sor"
      subtitle={`${lineIds.length} kalem seçili`}
      icon="fas fa-comments"
      size="md"
      onSubmit={() => ask.mutate()}
      submitting={ask.isPending}
      error={ask.error}
      submitLabel="Sor"
      submitIcon="fas fa-paper-plane"
      submitDisabled={!reason || !text.trim()}
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          Planlama talebi oluşturan kişiye bildirim gider. Planlama yanıtlayana kadar bu kalemler
          satın alma talebine eklenemez; aynı talebin diğer kalemleri beklemez.
        </Text>
        <Select
          label="Konu"
          placeholder="Seçin"
          data={QUESTION_REASONS.map((r) => ({ value: r.value, label: r.label }))}
          value={reason}
          onChange={(v) => setReason(v as QuestionReason | null)}
          required
          comboboxProps={{ withinPortal: true }}
          data-autofocus
        />
        <Textarea
          label="Açıklama"
          description={hint || undefined}
          placeholder="Ne bulundu, ne önerirsiniz?"
          rows={3}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          required
        />
      </Stack>
    </FormModal>
  );
}

/** The question's conversation, in its own modal. */
export function QuestionThreadModal({
  topicId,
  title,
  onClose,
}: {
  topicId: number;
  title: string;
  onClose: () => void;
}) {
  return (
    <Modal opened onClose={onClose} size="lg" withCloseButton={false} classNames={modalClassNames}>
      <ModalHeader title={title} icon="fas fa-comments" />
      <ModalBody>
        <TopicDiscussion topicId={topicId} />
      </ModalBody>
    </Modal>
  );
}

/** "Planlamaya soruldu" on a line; opens the conversation when it has one. */
export function OpenQuestionBadge({ question }: { question: OpenQuestion }) {
  const [open, setOpen] = useState(false);
  const title = `${question.reason_label} — ${question.asked_by_name || 'Satın Alma'}, ${formatDateTime(question.asked_at)}. Planlama yanıtlayana kadar satın alınamaz.`;
  return (
    <>
      <Button
        size="compact-xs"
        variant="light"
        color="orange"
        title={title}
        leftSection={<FaIcon icon="fas fa-comments" />}
        onClick={(e) => {
          e.stopPropagation();
          if (question.topic_id) setOpen(true);
        }}
      >
        Planlamaya soruldu
      </Button>
      {open && question.topic_id ? (
        <QuestionThreadModal
          topicId={question.topic_id}
          title={`Planlamaya Soru — ${question.reason_label}`}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function AnswerModal({
  question,
  outcome,
  onClose,
}: {
  question: PlanningQuestion;
  outcome: QuestionOutcome;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const resolved = outcome === 'resolved';
  const save = useMutation({
    mutationFn: () => answerPlanningQuestion(question.id, outcome, note.trim()),
    onSuccess: async () => {
      notify.success('Yanıt gönderildi; kalemler yeniden satın alınabilir.');
      await queryClient.invalidateQueries({ queryKey: planningQuestionKeys.all });
      await queryClient.invalidateQueries({ queryKey: planningItemKeys.all });
      await queryClient.invalidateQueries({ queryKey: planningRequestKeys.all });
      onClose();
    },
  });
  return (
    <FormModal
      opened
      onClose={onClose}
      title={resolved ? 'Düzeltildi — satın alınabilir' : 'Olduğu gibi alınsın'}
      subtitle={`${question.request_number} · ${question.reason_label}`}
      icon={resolved ? 'fas fa-check' : 'fas fa-undo'}
      size="md"
      onSubmit={() => save.mutate()}
      submitting={save.isPending}
      error={save.error}
      submitLabel="Yanıtla"
      submitIcon="fas fa-paper-plane"
      submitDisabled={!resolved && !note.trim()}
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {resolved
            ? 'Kalemleri (ölçü, miktar ya da kesim planı) düzelttiyseniz yanıtlayın. Soran kişiye bildirim gider ve kalemler yeniden satın alınabilir.'
            : 'Talep değişmeden, istendiği gibi satın alınacak. Nedenini yazın; soran kişiye bildirim gider.'}
        </Text>
        <Textarea
          label={resolved ? 'Not (isteğe bağlı)' : 'Neden'}
          placeholder={resolved ? 'Ne değişti?' : 'Örn. 6 m kalsın, kesim planı değişmeyecek.'}
          rows={3}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
          required={!resolved}
          data-autofocus
        />
      </Stack>
    </FormModal>
  );
}

function QuestionCard({ question }: { question: PlanningQuestion }) {
  const [thread, setThread] = useState(false);
  const [answering, setAnswering] = useState<QuestionOutcome | null>(null);
  const open = question.status === 'open';
  return (
    <Paper withBorder p="sm" radius="sm" data-testid={`planning-question-${question.id}`}>
      <Stack gap={6}>
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <Group gap={6}>
            <Text fw={700} size="sm">
              {question.reason_label}
            </Text>
            <StatusBadge color={STATUS_COLOR[question.status]}>{question.status_label}</StatusBadge>
          </Group>
          <Text size="xs" c="dimmed">
            {`Soran: ${question.asked_by_name || '-'} · ${formatDateTime(question.asked_at)}`}
          </Text>
        </Group>
        <Stack gap={0}>
          {question.items.map((line) => (
            <Text key={line.id} size="sm">
              <Text span fw={600}>
                {line.item_code}
              </Text>
              {` — ${line.item_name} · İş ${line.job_no} · ${formatQuantity(line.quantity)} ${line.item_unit || ''}`}
            </Text>
          ))}
        </Stack>
        {!open ? (
          <Text size="sm">
            <Text span fw={600}>
              {`Yanıt (${question.answered_by_name || '-'}${question.answered_at ? `, ${formatDateTime(question.answered_at)}` : ''}): `}
            </Text>
            {question.answer_note || question.status_label}
          </Text>
        ) : null}
        <Group gap="xs">
          {question.topic_id ? (
            <Button
              size="compact-xs"
              variant="subtle"
              leftSection={<FaIcon icon="fas fa-comments" />}
              onClick={() => setThread((v) => !v)}
            >
              {thread ? 'Yazışmayı gizle' : 'Yazışmayı göster'}
            </Button>
          ) : null}
          {open ? (
            <>
              <Button
                size="compact-xs"
                color="green"
                leftSection={<FaIcon icon="fas fa-check" />}
                onClick={() => setAnswering('resolved')}
              >
                Düzeltildi — satın alınabilir
              </Button>
              <Button
                size="compact-xs"
                variant="default"
                leftSection={<FaIcon icon="fas fa-undo" />}
                onClick={() => setAnswering('rejected')}
              >
                Olduğu gibi alınsın
              </Button>
            </>
          ) : null}
        </Group>
        {thread && question.topic_id ? <TopicDiscussion topicId={question.topic_id} /> : null}
      </Stack>
      {answering ? (
        <AnswerModal question={question} outcome={answering} onClose={() => setAnswering(null)} />
      ) : null}
    </Paper>
  );
}

/** Satın Alma's questions about a planning request, open ones first. */
export function useRequestQuestions(requestId: number | null | undefined) {
  const query = useQuery({
    ...requestQuestionsQueryOptions(requestId ?? 0),
    enabled: Boolean(requestId),
  });
  // Anything but a list (an older backend, an error page) reads as no questions.
  const questions = [...(Array.isArray(query.data) ? query.data : [])].sort(
    (a, b) => Number(b.status === 'open') - Number(a.status === 'open'),
  );
  return { questions, openCount: questions.filter((q) => q.status === 'open').length };
}

export function RequestQuestions({ questions }: { questions: readonly PlanningQuestion[] }) {
  return (
    <Stack gap="xs">
      {questions.some((q) => q.status === 'open') ? (
        <Text size="sm" c="dimmed">
          Satın alma bu kalemler için yanıt bekliyor. Kalemleri düzenleyin (ya da kesim planını
          yeniden yapın), sonra yanıtlayın; yanıt gelene kadar bu kalemler satın alınamaz.
        </Text>
      ) : null}
      {questions.map((q) => (
        <QuestionCard key={q.id} question={q} />
      ))}
    </Stack>
  );
}
