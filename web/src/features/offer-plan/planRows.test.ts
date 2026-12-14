import { createWorkdayCalendar } from '@/features/plan-sheet/workdays';
import {
  addTask,
  buildPlanRows,
  canIndent,
  changeKind,
  endAfterWorkdays,
  indentTask,
  moveTask,
  outdentTask,
  planProblem,
  removeTask,
} from './planRows';
import type { OfferPlanTask } from './types';

const calendar = createWorkdayCalendar([{ date: '2027-01-06' }]);

function task(key: string, extra: Partial<OfferPlanTask> = {}): OfferPlanTask {
  return {
    key,
    parent_key: null,
    kind: 'task',
    name: key,
    start_date: null,
    end_date: null,
    responsible: '',
    note: '',
    ...extra,
  };
}

// Tasarım (p1) > Dizayn (a), Onay (b) · İmalat (p2) > Kaynak (c)
const PLAN: OfferPlanTask[] = [
  task('p1', { kind: 'phase' }),
  task('a', { parent_key: 'p1', start_date: '2027-01-04', end_date: '2027-01-08' }),
  task('b', {
    parent_key: 'p1',
    kind: 'milestone',
    start_date: '2027-01-11',
    end_date: '2027-01-11',
  }),
  task('p2', { kind: 'phase' }),
  task('c', { parent_key: 'p2', start_date: '2027-01-12', end_date: '2027-02-05' }),
];

const keys = (tasks: OfferPlanTask[]) => tasks.map((t) => t.key);

describe('buildPlanRows', () => {
  it('spans a phase over its lines and counts working days without holidays', () => {
    const rows = buildPlanRows(PLAN, new Set(), calendar);
    const p1 = rows[0]!;
    expect(p1).toMatchObject({
      start: '2027-01-04',
      end: '2027-01-11',
      derived: true,
      hasChildren: true,
    });
    // 4–8 Jan is five weekdays, one of them a holiday.
    expect(rows[1]!.wd).toBe(4);
    expect(rows[1]!.depth).toBe(2);
  });

  it('hides the lines of a folded phase behind its key', () => {
    const rows = buildPlanRows(PLAN, new Set(['p1']), calendar);
    expect(rows.filter((r) => r.groupKey === 'p1').map((r) => r.key)).toEqual(['a', 'b']);
    expect(rows[0]!.collapsed).toBe(true);
  });
});

describe('editing', () => {
  it('adds a line inside a phase, starting the working day after the work above it', () => {
    const { tasks, key } = addTask(PLAN, calendar, { kind: 'task', after: 'p1' });
    expect(keys(tasks)).toEqual(['p1', 'a', 'b', key, 'p2', 'c']);
    const added = tasks.find((t) => t.key === key)!;
    expect(added.parent_key).toBe('p1');
    expect(added.start_date).toBe('2027-01-12');
    // Five working days.
    expect(added.end_date).toBe('2027-01-18');
  });

  it('adds a sibling after a line, and phases without dates at the end', () => {
    const sibling = addTask(PLAN, calendar, { kind: 'task', after: 'a' });
    expect(keys(sibling.tasks)).toEqual(['p1', 'a', sibling.key, 'b', 'p2', 'c']);
    const phase = addTask(PLAN, calendar, { kind: 'phase' });
    expect(phase.tasks.at(-1)).toMatchObject({ kind: 'phase', parent_key: null, start_date: null });
  });

  it('moves a phase with its lines past the next phase', () => {
    expect(keys(moveTask(PLAN, 'p1', 1))).toEqual(['p2', 'c', 'p1', 'a', 'b']);
    expect(keys(moveTask(PLAN, 'p2', -1))).toEqual(['p2', 'c', 'p1', 'a', 'b']);
    expect(keys(moveTask(PLAN, 'b', -1))).toEqual(['p1', 'b', 'a', 'p2', 'c']);
    // The first line of a phase stays inside it.
    expect(keys(moveTask(PLAN, 'a', -1))).toEqual(keys(PLAN));
  });

  it('nests a line under the phase above it and takes it out again', () => {
    const flat = [...PLAN, task('d', { start_date: '2027-02-08', end_date: '2027-02-10' })];
    expect(canIndent(flat, 'd')).toBe(true);
    const nested = indentTask(flat, 'd');
    expect(nested.at(-1)!.parent_key).toBe('p2');
    expect(canIndent(PLAN, 'a')).toBe(false);

    const out = outdentTask(PLAN, 'a');
    expect(keys(out)).toEqual(['p1', 'b', 'a', 'p2', 'c']);
    expect(out.find((t) => t.key === 'a')!.parent_key).toBeNull();
  });

  it('removes a phase with everything under it', () => {
    expect(keys(removeTask(PLAN, 'p1'))).toEqual(['p2', 'c']);
  });

  it('keeps a phase with lines a phase, and makes a milestone one day', () => {
    expect(() => changeKind(PLAN, 'p1', 'task')).toThrow();
    const ms = changeKind(PLAN, 'c', 'milestone').find((t) => t.key === 'c')!;
    expect(ms).toMatchObject({
      kind: 'milestone',
      start_date: '2027-01-12',
      end_date: '2027-01-12',
    });
  });

  it('ends a job after its working days, skipping weekends and holidays', () => {
    expect(endAfterWorkdays(calendar, '2027-01-04', 5)).toBe('2027-01-11');
    expect(endAfterWorkdays(calendar, '2027-01-09', 1)).toBe('2027-01-11');
  });

  it('names what would stop the save', () => {
    expect(planProblem(PLAN)).toBeNull();
    expect(planProblem([task('x', { name: ' ' })])).toMatch(/adı boş/);
    expect(planProblem([task('x', { start_date: '2027-02-02', end_date: '2027-02-01' })])).toMatch(
      /bitiş/,
    );
  });
});
