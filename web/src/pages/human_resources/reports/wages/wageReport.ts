import dayjs from 'dayjs';
import type { Leaver, ReportEmployee, WagePerson } from '@/api/human_resources/wageReport';
import { departmentLabel } from '@/api/human_resources/organization';
import { formatCurrency, formatPercent } from '@/lib/format';

// The report's sums, kept apart from the page so they test plainly. Every
// figure is worked out from the rows the filters leave.

export const NO_POSITION = 'none';
/** Months without a raise after which a person is flagged. */
export const STALE_MONTHS = 12;

export const money = (value: number | null) =>
  value === null ? '–' : formatCurrency(value, 'TRY', 0);
export const percent = (value: number | null) =>
  value === null ? '–' : `${value > 0 ? '+' : ''}${formatPercent(value)}`;

export const departmentKey = (row: ReportEmployee) => row.department_code || NO_POSITION;
export const departmentName = (key: string) =>
  key === NO_POSITION ? 'Pozisyonsuz' : departmentLabel(key);
export const positionName = (row: ReportEmployee) => row.position_title || 'Pozisyonsuz';

/** The net wage in TRY; null without one, or in another currency (not summed). */
export function wageOf(row: WagePerson): number | null {
  if (row.wage === null || (row.currency || 'TRY') !== 'TRY') return null;
  const n = Number(row.wage);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export interface Stats {
  count: number;
  total: number;
  average: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
}

export function statsOf(values: readonly number[]): Stats {
  const sorted = [...values].sort((a, b) => a - b);
  const count = sorted.length;
  const total = sorted.reduce((sum, v) => sum + v, 0);
  const mid = Math.floor(count / 2);
  return {
    count,
    total,
    average: count ? total / count : null,
    median: count ? (count % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2) : null,
    min: sorted[0] ?? null,
    max: sorted[count - 1] ?? null,
  };
}

const numbers = (values: (number | null)[]) => values.filter((v): v is number => v !== null);

// ---- which departments have their wages recorded ----

export interface Coverage {
  /** Departments where most people have no wage yet (the offices, for now). */
  open: { key: string; name: string; people: number }[];
  openKeys: Set<string>;
  /** People without a wage in the departments whose wages are recorded. */
  missing: number;
}

/**
 * HR records the production wages; the office departments come later. A
 * department counts as recorded once half of its people have a wage, so it
 * joins by itself when HR enters them.
 */
export function coverageOf(people: readonly WagePerson[]): Coverage {
  const groups = new Map<string, { people: number; paid: number }>();
  for (const p of people) {
    const g = groups.get(departmentKey(p)) ?? { people: 0, paid: 0 };
    g.people += 1;
    if (p.wage !== null) g.paid += 1;
    groups.set(departmentKey(p), g);
  }
  const open: Coverage['open'] = [];
  let missing = 0;
  for (const [key, g] of groups) {
    if (g.paid * 2 < g.people) open.push({ key, name: departmentName(key), people: g.people });
    else missing += g.people - g.paid;
  }
  open.sort((a, b) => b.people - a.people || a.name.localeCompare(b.name, 'tr'));
  return { open, openKeys: new Set(open.map((o) => o.key)), missing };
}

// ---- breakdown by department or position ----

export type GroupBy = 'department' | 'position';

export interface GroupRow {
  key: string;
  name: string;
  people: number;
  wages: Stats;
  /** Last raise of each person, in percent. */
  raises: Stats;
}

export function groupRows(people: readonly WagePerson[], by: GroupBy): GroupRow[] {
  const groups = new Map<string, WagePerson[]>();
  for (const p of people) {
    // The same title can exist in two departments.
    const key = by === 'department' ? departmentKey(p) : `${departmentKey(p)}|${positionName(p)}`;
    const list = groups.get(key);
    if (list) list.push(p);
    else groups.set(key, [p]);
  }
  return [...groups].map(([key, rows]) => ({
    key,
    name: by === 'department' ? departmentName(key) : positionName(rows[0]!),
    people: rows.length,
    wages: statsOf(numbers(rows.map(wageOf))),
    raises: statsOf(numbers(rows.map((r) => r.raise_pct))),
  }));
}

// ---- raises ----

export interface RaiseRound {
  month: string;
  label: string;
  people: number;
  median: number;
}

const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
export const monthLabel = (month: string) =>
  `${MONTHS[Number(month.slice(5, 7)) - 1] ?? ''} ${month.slice(0, 4)}`;

/** Every wage change, by the month it took effect; oldest first. */
export function raiseRounds(people: readonly WagePerson[]): RaiseRound[] {
  const months = new Map<string, number[]>();
  for (const raise of people.flatMap((p) => p.raises)) {
    const month = raise.from.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), raise.pct]);
  }
  return [...months]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, list]) => ({
      month,
      label: monthLabel(month),
      people: list.length,
      median: statsOf(list).median!,
    }));
}

/** Whole months since the amount last changed, or since the first wage; null without a wage. */
export function monthsSinceRaise(row: WagePerson, asOf: string): number | null {
  const since = row.raise_from ?? row.first_wage_from;
  return since ? dayjs(asOf).diff(dayjs(since), 'month') : null;
}

// ---- people ----

export function yearsSince(date: string | null, asOf: string): number | null {
  if (!date) return null;
  const years = dayjs(asOf).diff(dayjs(date), 'year', true);
  return years >= 0 ? years : null;
}

export interface Band {
  label: string;
  people: number;
}

/** Bands by their lower bounds: [0, 1, 3] -> "1 altı", "1–3", "3+". */
export function bands(values: readonly (number | null)[], from: readonly number[]): Band[] {
  return from.map((low, i) => {
    const high = from[i + 1];
    return {
      label: high === undefined ? `${low}+` : low === 0 ? `${high} altı` : `${low}–${high}`,
      people: numbers([...values]).filter((v) => v >= low && (high === undefined || v < high))
        .length,
    };
  });
}

export const TENURE_BANDS = [0, 1, 3, 5, 10];
export const AGE_BANDS = [0, 25, 35, 45, 55];

export interface YearRow {
  year: string;
  joined: number;
  left: number;
}

/** Joiners (people still here and leavers) and leavers by year, without gaps. */
export function movementByYear(
  people: readonly WagePerson[],
  leavers: readonly Leaver[],
  asOf: string,
): YearRow[] {
  const joined = [...people, ...leavers].flatMap((p) =>
    p.hire_date && p.hire_date <= asOf ? [Number(p.hire_date.slice(0, 4))] : [],
  );
  const left = leavers
    .filter((p) => p.leave_date <= asOf)
    .map((p) => Number(p.leave_date.slice(0, 4)));
  if (!joined.length && !left.length) return [];
  const rows: YearRow[] = [];
  for (let y = Math.min(...joined, ...left); y <= Number(asOf.slice(0, 4)); y += 1) {
    rows.push({
      year: String(y),
      joined: joined.filter((v) => v === y).length,
      left: left.filter((v) => v === y).length,
    });
  }
  return rows;
}

/** Whether `date` falls in the 12 months up to `asOf`. */
export function inLastYear(date: string | null, asOf: string): boolean {
  if (!date) return false;
  return date <= asOf && date > dayjs(asOf).subtract(12, 'month').format('YYYY-MM-DD');
}
