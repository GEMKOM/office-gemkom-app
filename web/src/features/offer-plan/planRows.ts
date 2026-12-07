/**
 * The offer plan as chart rows, and the edits the Plan tab makes to it.
 *
 * The plan is a flat list in display order; a line's `parent_key` names the
 * phase above it, and a phase's lines always follow it directly (its
 * "block"). Every edit here keeps that true, so the list order alone is the
 * tree — which is also how the backend stores it.
 */
import type { GridRowBase } from '@/features/plan-grid/PlanningGrid';
import type { WorkdayCalendar } from '@/features/plan-sheet/workdays';
import type { OfferPlanKind, OfferPlanTask } from './types';

export const MAX_DEPTH = 3;

export interface PlanRow extends GridRowBase {
  key: string;
  groupKey: string | null;
  task: OfferPlanTask;
  kind: OfferPlanKind;
  depth: number;
  /** What the row draws: a phase spans its lines' dates. */
  start: string | null;
  end: string | null;
  /** A phase whose dates come from its lines (its own cells are not edited). */
  derived: boolean;
  /** Working days of [start, end]. */
  wd: number | null;
  hasChildren: boolean;
  collapsed: boolean;
}

// ---- dates -------------------------------------------------------------------

function parts(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d);
}

function iso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function addDays(day: string, days: number): string {
  const d = parts(day);
  d.setDate(d.getDate() + days);
  return iso(d);
}

/** The first working day on or after `day`. */
export function nextWorkday(calendar: WorkdayCalendar, day: string): string {
  let d = day;
  for (let i = 0; i < 60 && calendar.isNonWorkingDay(d); i++) d = addDays(d, 1);
  return d;
}

/** The end of a `wd`-working-day job starting on `start` (inclusive). */
export function endAfterWorkdays(calendar: WorkdayCalendar, start: string, wd: number): string {
  let d = nextWorkday(calendar, start);
  let left = Math.max(1, Math.round(wd)) - 1;
  for (let i = 0; i < 1100 && left > 0; i++) {
    d = addDays(d, 1);
    if (!calendar.isNonWorkingDay(d)) left -= 1;
  }
  return d;
}

export function todayIso(now: Date = new Date()): string {
  return iso(now);
}

// ---- the tree ------------------------------------------------------------------

function depthMap(tasks: readonly OfferPlanTask[]): Map<string, number> {
  const depth = new Map<string, number>();
  for (const t of tasks) depth.set(t.key, t.parent_key ? (depth.get(t.parent_key) ?? 0) + 1 : 1);
  return depth;
}

/** [index, end) of the line and every line under it. */
export function blockRange(tasks: readonly OfferPlanTask[], index: number): [number, number] {
  const depth = depthMap(tasks);
  const own = depth.get(tasks[index]!.key) ?? 1;
  let end = index + 1;
  while (end < tasks.length && (depth.get(tasks[end]!.key) ?? 1) > own) end += 1;
  return [index, end];
}

function blockDepth(tasks: readonly OfferPlanTask[], index: number): number {
  const depth = depthMap(tasks);
  const [from, to] = blockRange(tasks, index);
  const top = depth.get(tasks[from]!.key) ?? 1;
  let deepest = top;
  for (let i = from; i < to; i++) deepest = Math.max(deepest, depth.get(tasks[i]!.key) ?? 1);
  return deepest - top + 1;
}

/** Chart rows: depth, phase spans, folding, working days. */
export function buildPlanRows(
  tasks: readonly OfferPlanTask[],
  collapsed: ReadonlySet<string>,
  calendar: WorkdayCalendar,
): PlanRow[] {
  const depth = depthMap(tasks);
  const parentOf = new Map(tasks.map((t) => [t.key, t.parent_key]));
  const hasChildren = new Set(tasks.filter((t) => t.parent_key).map((t) => t.parent_key!));

  // Phase spans, bottom-up: a line hands its dates to every phase above it.
  const span = new Map<string, { start: string | null; end: string | null }>();
  for (let i = tasks.length - 1; i >= 0; i--) {
    const t = tasks[i]!;
    const own = span.get(t.key);
    const start = own?.start ?? t.start_date ?? t.end_date;
    const end = own?.end ?? t.end_date ?? t.start_date;
    let p = t.parent_key;
    while (p) {
      const s = span.get(p) ?? { start: null, end: null };
      if (start && (!s.start || start < s.start)) s.start = start;
      if (end && (!s.end || end > s.end)) s.end = end;
      span.set(p, s);
      p = parentOf.get(p) ?? null;
    }
  }

  return tasks.map((t) => {
    // Hidden under the outermost folded phase above it (one key per row).
    const chain: string[] = [];
    let p = t.parent_key;
    while (p) {
      chain.unshift(p);
      p = parentOf.get(p) ?? null;
    }
    const groupKey = chain.find((k) => collapsed.has(k)) ?? null;
    const derivedSpan = t.kind === 'phase' ? span.get(t.key) : undefined;
    const derived = !!derivedSpan && !!(derivedSpan.start || derivedSpan.end);
    const start = derived ? derivedSpan!.start : (t.start_date ?? t.end_date);
    const end = derived ? derivedSpan!.end : (t.end_date ?? t.start_date);
    return {
      key: t.key,
      groupKey,
      task: t,
      kind: t.kind,
      depth: depth.get(t.key) ?? 1,
      start,
      end,
      derived,
      wd: calendar.workingDaysInclusive(start, end),
      hasChildren: hasChildren.has(t.key),
      collapsed: collapsed.has(t.key),
    };
  });
}

// ---- edits ---------------------------------------------------------------------

let counter = 0;
/** A new line's key until the server gives it an id. */
export function newKey(): string {
  counter += 1;
  return `new-${Date.now().toString(36)}-${counter}`;
}

export interface AddOptions {
  kind: OfferPlanKind;
  /** Insert after this line's block (as its sibling); a phase takes it inside, last. */
  after?: string | null;
  name?: string;
}

/** Add a line with sensible dates: right after the line above it ends. */
export function addTask(
  tasks: readonly OfferPlanTask[],
  calendar: WorkdayCalendar,
  { kind, after = null, name }: AddOptions,
  today: string = todayIso(),
): { tasks: OfferPlanTask[]; key: string } {
  const list = [...tasks];
  let at = list.length;
  let parent: string | null = null;
  const anchorIndex = after ? list.findIndex((t) => t.key === after) : -1;
  if (anchorIndex >= 0) {
    const anchor = list[anchorIndex]!;
    const [, end] = blockRange(list, anchorIndex);
    at = end;
    // A phase takes the new line inside it; anything else gets a sibling.
    const depth = depthMap(list);
    if (anchor.kind === 'phase' && (depth.get(anchor.key) ?? 1) < MAX_DEPTH) parent = anchor.key;
    else parent = anchor.parent_key;
  }
  // The latest date written above the insertion point: work follows on.
  let before: string | null = null;
  for (let i = 0; i < at; i++) {
    const d = list[i]!.end_date ?? list[i]!.start_date;
    if (d && (!before || d > before)) before = d;
  }
  const start = nextWorkday(calendar, before ? addDays(before, 1) : today);
  const key = newKey();
  const task: OfferPlanTask = {
    key,
    parent_key: parent,
    kind,
    name:
      name ??
      (kind === 'phase' ? 'Yeni aşama' : kind === 'milestone' ? 'Kilometre taşı' : 'Yeni iş'),
    start_date: kind === 'phase' ? null : start,
    end_date:
      kind === 'phase' ? null : kind === 'milestone' ? start : endAfterWorkdays(calendar, start, 5),
    responsible: '',
    note: '',
  };
  list.splice(at, 0, task);
  return { tasks: list, key };
}

/** Remove a line and everything under it. */
export function removeTask(tasks: readonly OfferPlanTask[], key: string): OfferPlanTask[] {
  const index = tasks.findIndex((t) => t.key === key);
  if (index < 0) return [...tasks];
  const [from, to] = blockRange(tasks, index);
  return [...tasks.slice(0, from), ...tasks.slice(to)];
}

/** Swap a line (with its block) with its previous / next sibling's block. */
export function moveTask(
  tasks: readonly OfferPlanTask[],
  key: string,
  dir: -1 | 1,
): OfferPlanTask[] {
  const index = tasks.findIndex((t) => t.key === key);
  if (index < 0) return [...tasks];
  const parent = tasks[index]!.parent_key;
  const [from, to] = blockRange(tasks, index);
  if (dir === -1) {
    let prev = from - 1;
    while (prev >= 0 && tasks[prev]!.parent_key !== parent) {
      if (tasks[prev]!.key === parent) return [...tasks];
      prev -= 1;
    }
    if (prev < 0) return [...tasks];
    return [
      ...tasks.slice(0, prev),
      ...tasks.slice(from, to),
      ...tasks.slice(prev, from),
      ...tasks.slice(to),
    ];
  }
  if (to >= tasks.length || tasks[to]!.parent_key !== parent) return [...tasks];
  const [, nextEnd] = blockRange(tasks, to);
  return [
    ...tasks.slice(0, from),
    ...tasks.slice(to, nextEnd),
    ...tasks.slice(from, to),
    ...tasks.slice(nextEnd),
  ];
}

/** The phase a line could go under: its previous sibling, when that is a phase. */
function previousSiblingPhase(
  tasks: readonly OfferPlanTask[],
  index: number,
): OfferPlanTask | null {
  const parent = tasks[index]!.parent_key;
  for (let i = index - 1; i >= 0; i--) {
    const t = tasks[i]!;
    if (t.key === parent) return null;
    if (t.parent_key === parent) return t.kind === 'phase' ? t : null;
  }
  return null;
}

export function canIndent(tasks: readonly OfferPlanTask[], key: string): boolean {
  const index = tasks.findIndex((t) => t.key === key);
  if (index < 0) return false;
  const phase = previousSiblingPhase(tasks, index);
  if (!phase) return false;
  const depth = depthMap(tasks);
  return (depth.get(phase.key) ?? 1) + blockDepth(tasks, index) <= MAX_DEPTH;
}

/** Put a line under the phase just above it (as its last line). */
export function indentTask(tasks: readonly OfferPlanTask[], key: string): OfferPlanTask[] {
  if (!canIndent(tasks, key)) return [...tasks];
  const index = tasks.findIndex((t) => t.key === key);
  const phase = previousSiblingPhase(tasks, index)!;
  // The phase's block ends right before this line, so the order stays.
  return tasks.map((t, i) => (i === index ? { ...t, parent_key: phase.key } : t));
}

export function canOutdent(tasks: readonly OfferPlanTask[], key: string): boolean {
  return !!tasks.find((t) => t.key === key)?.parent_key;
}

/** Take a line out of its phase: it follows the phase, one level up. */
export function outdentTask(tasks: readonly OfferPlanTask[], key: string): OfferPlanTask[] {
  const index = tasks.findIndex((t) => t.key === key);
  if (index < 0 || !tasks[index]!.parent_key) return [...tasks];
  const parentKey = tasks[index]!.parent_key!;
  const parentIndex = tasks.findIndex((t) => t.key === parentKey);
  const grand = tasks[parentIndex]?.parent_key ?? null;
  const [from, to] = blockRange(tasks, index);
  const block = tasks.slice(from, to).map((t, i) => (i === 0 ? { ...t, parent_key: grand } : t));
  const rest = [...tasks.slice(0, from), ...tasks.slice(to)];
  const newParentIndex = rest.findIndex((t) => t.key === parentKey);
  const [, parentEnd] = blockRange(rest, newParentIndex);
  return [...rest.slice(0, parentEnd), ...block, ...rest.slice(parentEnd)];
}

export function updateTask(
  tasks: readonly OfferPlanTask[],
  key: string,
  patch: Partial<OfferPlanTask>,
): OfferPlanTask[] {
  return tasks.map((t) => (t.key === key ? { ...t, ...patch } : t));
}

/** A line's kind; a phase with lines under it stays a phase. */
export function changeKind(
  tasks: readonly OfferPlanTask[],
  key: string,
  kind: OfferPlanKind,
): OfferPlanTask[] {
  const task = tasks.find((t) => t.key === key);
  if (!task || task.kind === kind) return [...tasks];
  if (task.kind === 'phase' && tasks.some((t) => t.parent_key === key)) {
    throw new Error('Altında satırlar olan bir aşamanın türü değiştirilemez.');
  }
  const day = task.start_date ?? task.end_date;
  const patch: Partial<OfferPlanTask> = { kind };
  if (kind === 'milestone') patch.start_date = patch.end_date = day;
  return updateTask(tasks, key, patch);
}

/** Problems that would stop the save, worded for the user (first one wins). */
export function planProblem(tasks: readonly OfferPlanTask[]): string | null {
  for (const [i, t] of tasks.entries()) {
    if (!t.name.trim()) return `${i + 1}. satırın adı boş.`;
    if (t.start_date && t.end_date && t.end_date < t.start_date) {
      return `${t.name}: bitiş başlangıçtan önce olamaz.`;
    }
  }
  return null;
}
