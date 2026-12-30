import { notify, type StatusFamily } from '@/ui';

const TASK_STATUS: Record<string, { label: string; family: StatusFamily }> = {
  pending: { label: 'Bekliyor', family: 'yellow' },
  in_progress: { label: 'Devam Ediyor', family: 'blue' },
  completed: { label: 'Tamamlandı', family: 'green' },
  cancelled: { label: 'İptal', family: 'red' },
};

/** A consultation task's status as the Danışmalar tab and its detail window show it. */
export function consultationStatus(status: string | null | undefined): {
  label: string;
  family: StatusFamily;
} {
  return TASK_STATUS[status ?? ''] ?? { label: status || '-', family: 'grey' };
}

export async function copyConsultationNote(text: string) {
  if (!text) {
    notify.warning('Kopyalanacak not yok');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    notify.success('Not panoya kopyalandı');
  } catch {
    notify.error('Not kopyalanamadı');
  }
}
