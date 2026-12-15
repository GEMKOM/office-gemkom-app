import type { ReactNode } from 'react';
import type {
  Cell,
  GroupsResult,
  ReportVisual,
  RowsResult,
  RunMeasure,
  RunResult,
} from '@/api/customReports';
import {
  ACCENT,
  BarsChart,
  CATEGORICAL,
  ChartLegendList,
  DonutBreakdown,
  KpiGrid,
  KpiTile,
  NEUTRAL,
  TrendChart,
  valueFormats,
  type ChartSeriesDef,
  type ValueFormat,
} from '@/ui/charts';
import { DAY, Gantt, type GanttBar, type GanttRow, type GanttTone } from '@/ui/Gantt';
import { formatCell, periodLabel } from './format';
import classes from './MyReports.module.css';

/** Past five named series or slices the rest fold into "Diğer" (palette rule). */
const MAX_SERIES = 5;
const OTHER = 'Diğer';

const KPI_ICON: Record<string, string> = {
  count: 'fas fa-hashtag',
  sum: 'fas fa-calculator',
  avg: 'fas fa-divide',
  min: 'fas fa-arrow-down-short-wide',
  max: 'fas fa-arrow-up-wide-short',
};

const GANTT_TONES: GanttTone[] = ['blue', 'orange', 'green', 'purple', 'red', 'yellow'];
const GANTT_SWATCH: Record<GanttTone, string> = {
  blue: '#2f6fd0',
  orange: '#d0731c',
  green: '#1f8a57',
  purple: '#7048c8',
  red: '#c92a2a',
  yellow: '#b7791f',
  brand: ACCENT,
  grey: NEUTRAL,
};

function measureFormat(measure: RunMeasure | undefined, values: Cell[]): ValueFormat {
  if (!measure || measure.fn === 'count') return valueFormats.number(0);
  const whole = values.every((v) => typeof v !== 'number' || Number.isInteger(v));
  return valueFormats.number(whole ? 0 : 2);
}

function dimText(result: GroupsResult, index: number, value: Cell): string {
  const dim = result.dimensions[index];
  if (!dim) return String(value ?? '');
  if (dim.type === 'period') return periodLabel(value, dim.bucket);
  if (value === null || value === '') return '(boş)';
  return formatCell(value, dim.type);
}

interface Pivot {
  rows: Record<string, string | number>[];
  series: ChartSeriesDef[];
}

/**
 * Groups as chart rows. One dimension: one series in the accent red. Two:
 * the second becomes the series, its five largest named and coloured in a
 * stable (alphabetical) order, the rest folded into "Diğer".
 */
function pivot(result: GroupsResult, measureKey: string, measureLabel: string): Pivot {
  const [first, second] = result.dimensions;
  if (!first) return { rows: [], series: [] };
  const order: string[] = [];
  const byCategory = new Map<string, Record<string, string | number>>();
  const category = (group: Record<string, Cell>) => {
    const text = dimText(result, 0, group[first.key] ?? null);
    if (!byCategory.has(text)) {
      order.push(text);
      byCategory.set(text, { label: text });
    }
    return byCategory.get(text)!;
  };

  if (!second) {
    for (const group of result.groups) {
      const row = category(group);
      row.s0 = Number(row.s0 ?? 0) + Number(group[measureKey] ?? 0);
    }
    return {
      rows: order.map((c) => byCategory.get(c)!),
      series: [{ key: 's0', label: measureLabel, color: ACCENT }],
    };
  }

  const totals = new Map<string, number>();
  for (const group of result.groups) {
    const name = dimText(result, 1, group[second.key] ?? null);
    totals.set(name, (totals.get(name) ?? 0) + Math.abs(Number(group[measureKey] ?? 0)));
  }
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const overflow = ranked.length > MAX_SERIES + 1;
  const named = (overflow ? ranked.slice(0, MAX_SERIES) : ranked.slice(0, MAX_SERIES + 1)).sort(
    (a, b) => a.localeCompare(b, 'tr'),
  );
  const keyOf = new Map(named.map((name, i) => [name, `s${i}`]));

  for (const group of result.groups) {
    const row = category(group);
    const name = dimText(result, 1, group[second.key] ?? null);
    const key = keyOf.get(name) ?? 'other';
    row[key] = Number(row[key] ?? 0) + Number(group[measureKey] ?? 0);
  }
  const series: ChartSeriesDef[] = named.map((name, i) => ({
    key: `s${i}`,
    label: name,
    color: CATEGORICAL[i] ?? NEUTRAL,
  }));
  if (overflow) series.push({ key: 'other', label: OTHER, color: NEUTRAL });
  const rows = order.map((c) => {
    const row = byCategory.get(c)!;
    for (const s of series) row[s.key] = row[s.key] ?? 0;
    return row;
  });
  return { rows, series };
}

function GroupChart({
  result,
  visual,
  title,
}: {
  result: GroupsResult;
  visual: ReportVisual;
  title: string;
}) {
  const measure = result.measures.find((m) => m.key === visual.measure) ?? result.measures[0];
  const measureKey = measure?.key ?? 'count';
  const baseFormat = measureFormat(
    measure,
    result.groups.map((g) => g[measureKey] ?? null),
  );
  // An amount whose currency the report pins carries it: "35.176.000 EUR".
  const format: ValueFormat = measure?.unit
    ? (v) => `${baseFormat(v)} ${measure.unit}`
    : baseFormat;
  const data = pivot(result, measureKey, measure?.label ?? 'Adet');
  const categoryLabel = result.dimensions[0]?.label ?? '';
  const emptyText = result.groups.length ? undefined : 'Bu filtrelere uyan kayıt yok.';

  if (visual.type === 'kpi') {
    return (
      <KpiGrid minWidth={200}>
        {result.measures.map((m) => {
          const value = result.totals[m.key] ?? null;
          return (
            <KpiTile
              key={m.key}
              label={m.label}
              icon={KPI_ICON[m.fn]}
              value={
                formatCell(value, m.type === 'number' || m.fn === 'count' ? 'number' : m.type) +
                (m.unit && value !== null ? ` ${m.unit}` : '')
              }
              hint={
                m.fn === 'count'
                  ? undefined
                  : `${result.total_matches.toLocaleString('tr-TR')} kayıt`
              }
            />
          );
        })}
      </KpiGrid>
    );
  }

  if (visual.type === 'pie') {
    const sorted = [...data.rows].sort((a, b) => Number(b.s0) - Number(a.s0));
    const head = sorted.slice(0, sorted.length > MAX_SERIES + 1 ? MAX_SERIES : MAX_SERIES + 1);
    const rest = sorted.slice(head.length).reduce((sum, r) => sum + Number(r.s0), 0);
    const slices = head.map((r, i) => ({
      name: String(r.label),
      value: Number(r.s0),
      color: CATEGORICAL[i] ?? NEUTRAL,
    }));
    if (rest > 0) slices.push({ name: OTHER, value: rest, color: NEUTRAL });
    const total = slices.reduce((sum, s) => sum + s.value, 0);
    return (
      <div className={classes.pieWrap}>
        <DonutBreakdown
          label={title}
          data={slices}
          format={format}
          center={format(total)}
          size={220}
          thickness={34}
          empty={emptyText}
        />
      </div>
    );
  }

  if (visual.type === 'line') {
    return (
      <TrendChart
        label={title}
        data={data.rows}
        categoryKey="label"
        categoryLabel={categoryLabel}
        series={data.series}
        format={format}
        height={320}
        area={data.series.length === 1}
        empty={emptyText}
      />
    );
  }

  const horizontal = visual.type === 'hbar';
  const few = data.rows.length <= 12 && data.series.length === 1;
  return (
    <BarsChart
      label={title}
      data={data.rows}
      categoryKey="label"
      categoryLabel={categoryLabel}
      series={data.series}
      format={format}
      stacked={data.series.length > 1}
      horizontal={horizontal}
      categoryWidth={horizontal ? 200 : undefined}
      height={horizontal ? Math.max(240, data.rows.length * 30 + 60) : 320}
      valueLabels={few}
      legend={data.series.length === 1 ? [] : undefined}
      empty={emptyText}
    />
  );
}

function parseTime(value: Cell, end: boolean): number | null {
  if (typeof value !== 'string' || !value) return null;
  // A date-only end covers its whole day.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const t = new Date(`${value}T00:00:00`).getTime();
    return Number.isFinite(t) ? t + (end ? DAY : 0) : null;
  }
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : null;
}

function GanttView({
  result,
  visual,
  title,
}: {
  result: RowsResult;
  visual: ReportVisual;
  title: string;
}) {
  const spec = visual.gantt;
  // Open where the bars are, not on today; a long span starts as a year.
  const { rows, bars, legend } = (() => {
    const rows: GanttRow[] = [];
    const bars: GanttBar[] = [];
    const tones = new Map<string, GanttTone>();
    if (!spec) return { rows, bars, legend: [] as { label: string; color: string }[] };
    const typeOf = (key: string) => result.columns.find((c) => c.key === key)?.type ?? 'text';
    for (const row of result.rows) {
      let start = parseTime(row[spec.start] ?? null, false);
      let end = parseTime(row[spec.end] ?? null, true);
      if (start === null || end === null) continue;
      if (end < start) [start, end] = [end, start];
      if (end - start < DAY / 4) end = start + DAY / 4;
      const id = String(row._id);
      const label = formatCell(row[spec.label] ?? null, typeOf(spec.label));
      const sublabel = spec.sublabel
        ? formatCell(row[spec.sublabel] ?? null, typeOf(spec.sublabel))
        : undefined;
      let tone: GanttTone = 'brand';
      if (spec.color_by) {
        const key = String(row[spec.color_by] ?? '(boş)');
        if (!tones.has(key)) tones.set(key, GANTT_TONES[tones.size] ?? 'grey');
        tone = tones.get(key)!;
      }
      rows.push({ id, label, sublabel });
      bars.push({
        id,
        rowId: id,
        start,
        end,
        tone,
        label,
        title: [label, sublabel].filter(Boolean).join(' · '),
      });
    }
    const legend = [...tones.entries()].map(([label, tone]) => ({
      label,
      color: GANTT_SWATCH[tone],
    }));
    return { rows, bars, legend };
  })();
  const first = bars.length ? Math.min(...bars.map((b) => b.start)) : 0;
  const last = bars.length ? Math.max(...bars.map((b) => b.end)) : 0;
  const long = last - first > 90 * DAY;

  return (
    <div className={classes.ganttWrap}>
      <Gantt
        rows={rows}
        bars={bars}
        ariaLabel={title}
        labelHeader={result.columns.find((c) => c.key === spec?.label)?.label ?? 'Kayıt'}
        defaultScale={long ? 'year' : 'month'}
        defaultAnchor={long ? first : undefined}
        scales={['week', 'month', 'year']}
        monthsPerView="auto"
        rowHeight={38}
        labelWidth={240}
        emptyMessage="Başlangıç ve bitiş tarihi olan kayıt yok."
      />
      {legend.length ? (
        <div className={classes.ganttLegend}>
          <ChartLegendList items={legend.map((l) => ({ label: l.label, color: l.color }))} />
        </div>
      ) : null}
    </div>
  );
}

/** The report's picture. Tables are drawn by ReportTable; this returns null for them. */
export function ReportChart({
  result,
  visual,
  title,
}: {
  result: RunResult;
  visual: ReportVisual;
  title: string;
}): ReactNode {
  if (visual.type === 'table') return null;
  if (result.mode === 'rows') {
    return visual.type === 'gantt' ? (
      <GanttView result={result} visual={visual} title={title} />
    ) : null;
  }
  return <GroupChart result={result} visual={visual} title={title} />;
}
