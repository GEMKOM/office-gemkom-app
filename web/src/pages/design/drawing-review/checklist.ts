import type { ApprovalChecklist, ChecklistAnswer } from '@/api/projects/design';

// What an approver confirms they looked at. The codes are the API's.
export const CHECKLIST_ITEMS = [
  { key: 'dimensions', label: 'Ölçüler' },
  { key: 'tolerances', label: 'Toleranslar' },
  { key: 'material', label: 'Malzeme' },
  { key: 'bom', label: 'Malzeme listesi (BOM)' },
  { key: 'weld_symbols', label: 'Kaynak sembolleri' },
  { key: 'mating_fit', label: 'Karşı parçalarla uyum' },
] as const;

export const CHECKLIST_ANSWERS: { value: ChecklistAnswer; label: string }[] = [
  { value: 'checked', label: 'Kontrol edildi' },
  { value: 'na', label: 'Bu çizimde yok' },
];

export function checklistAnswerLabel(answer: string | undefined): string {
  return CHECKLIST_ANSWERS.find((a) => a.value === answer)?.label ?? '-';
}

/** The items still without an answer. */
export function unansweredItems(answers: Partial<ApprovalChecklist>): string[] {
  return CHECKLIST_ITEMS.filter((item) => !answers[item.key]).map((item) => item.label);
}

export const VOTE_ROLE_LABELS: Record<string, string> = {
  design: 'Tasarım onayı',
  external: 'Dış inceleme',
};

/** "45 sn", "12 dk", "3 sa 20 dk", "2 gün 4 sa": how long after submission a vote came. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '-';
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} sn`;
  const minutes = Math.floor(s / 60);
  if (minutes < 60) return `${minutes} dk`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} sa ${minutes % 60} dk` : `${hours} sa`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} gün ${hours % 24} sa` : `${days} gün`;
}
