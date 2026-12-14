import { formatDate, toDate } from '@/lib/format';
import { StatusBadge, type StatusFamily } from '@/ui';

// Satın Alma Talebi approval deadline: each stage has 3 work days and is due at
// the end of the shift (17:00) on the last day. The backend computes due_at
// (approvals.deadlines); the pages only colour it.

export type DeadlineState = 'open' | 'today' | 'late';

export interface DeadlineInfo {
  state: DeadlineState;
  due: Date;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** open → before the last day; today → the last day; late → past the deadline. */
export function deadlineInfo(
  dueAt: string | null | undefined,
  now: Date = new Date(),
): DeadlineInfo | null {
  const due = toDate(dueAt ?? null);
  if (!due) return null;
  if (now.getTime() >= due.getTime()) return { state: 'late', due };
  return { state: sameDay(now, due) ? 'today' : 'open', due };
}

const DUE_FORMAT: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
};
const TIME_FORMAT: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };

const FAMILY: Record<DeadlineState, StatusFamily> = {
  open: 'grey',
  today: 'orange',
  late: 'red',
};

export function deadlineLabel(info: DeadlineInfo): string {
  if (info.state === 'late') return `Gecikti · ${formatDate(info.due, DUE_FORMAT)}`;
  if (info.state === 'today') return `Bugün ${formatDate(info.due, TIME_FORMAT)}'e kadar`;
  return `Son gün: ${formatDate(info.due, DUE_FORMAT)}`;
}

/** The waiting stage's deadline as a pill; nothing when there is none. */
export function DeadlineBadge({ dueAt, now }: { dueAt: string | null | undefined; now?: Date }) {
  const info = deadlineInfo(dueAt, now);
  if (!info) return null;
  const icon =
    info.state === 'late'
      ? 'fas fa-exclamation-circle'
      : info.state === 'today'
        ? 'fas fa-hourglass-end'
        : 'fas fa-hourglass-half';
  return (
    <span
      data-testid="approval-deadline"
      data-state={info.state}
      title="Her onay aşamasının karar için 3 iş günü var"
    >
      <StatusBadge color={FAMILY[info.state]}>
        <i className={icon} style={{ marginRight: 4 }} />
        {deadlineLabel(info)}
      </StatusBadge>
    </span>
  );
}
