import { queryOptions } from '@tanstack/react-query';
import { apiFetch } from '../client';

// Satın Alma asks planning about planning request lines ("Planlamaya Sor"):
// only another size can be found, the supplier's minimum is above the amount,
// or the line is wrong. The conversation is a discussion topic; until planning
// answers, the asked lines cannot go on a purchase request (planning.questions).

export type QuestionReason = 'size' | 'min_order' | 'faulty' | 'other';
export type QuestionStatus = 'open' | 'resolved' | 'rejected';
export type QuestionOutcome = Exclude<QuestionStatus, 'open'>;

export const QUESTION_REASONS: { value: QuestionReason; label: string; hint: string }[] = [
  {
    value: 'size',
    label: 'Farklı boy / ölçü',
    hint: 'Örn. 6 m boy bulunamıyor, yalnızca 12 m var; ya da bu sac ölçüsü yok, başka ölçüler var.',
  },
  {
    value: 'min_order',
    label: 'Minimum sipariş miktarı',
    hint: 'Örn. tedarikçi en az 400 m satıyor, talep 260 m.',
  },
  { value: 'faulty', label: 'Talep hatalı / revize edilmeli', hint: 'Talepte neyin yanlış olduğunu yazın.' },
  { value: 'other', label: 'Diğer', hint: '' },
];

/** A line's open question, as /planning/items/ rows carry it. */
export interface OpenQuestion {
  id: number;
  topic_id: number | null;
  reason: QuestionReason;
  reason_label: string;
  asked_by_name: string;
  asked_at: string;
}

export interface PlanningQuestionLine {
  id: number;
  item_code: string;
  item_name: string;
  item_unit: string | null;
  job_no: string;
  quantity: string;
}

export interface PlanningQuestion {
  id: number;
  planning_request: number;
  request_number: string;
  reason: QuestionReason;
  reason_label: string;
  status: QuestionStatus;
  status_label: string;
  topic_id: number | null;
  items: PlanningQuestionLine[];
  asked_by_name: string;
  asked_at: string;
  answered_by_name: string;
  answered_at: string | null;
  answer_note: string;
}

export const planningQuestionKeys = {
  all: ['planningQuestions'] as const,
  ofRequest: (requestId: number) => ['planningQuestions', 'request', requestId] as const,
};

/** Every question asked about a planning request, newest first. */
export function requestQuestionsQueryOptions(requestId: number) {
  return queryOptions({
    queryKey: planningQuestionKeys.ofRequest(requestId),
    queryFn: ({ signal }) =>
      apiFetch<PlanningQuestion[]>('/planning/questions/', {
        params: { planning_request: requestId },
        signal,
      }),
  });
}

/** Ask planning about lines: one question per planning request among them. */
export function askPlanning(
  itemIds: readonly number[],
  reason: QuestionReason,
  text: string,
): Promise<PlanningQuestion[]> {
  return apiFetch('/planning/items/ask_planning/', {
    method: 'POST',
    body: { item_ids: itemIds, reason, text },
  });
}

/** Planning answers: the lines were changed, or they are bought as requested. */
export function answerPlanningQuestion(
  id: number,
  outcome: QuestionOutcome,
  note: string,
): Promise<PlanningQuestion> {
  return apiFetch(`/planning/questions/${id}/answer/`, {
    method: 'POST',
    body: { outcome, note },
  });
}
