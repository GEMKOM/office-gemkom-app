// The builder's draft and its translation to / from a saved definition. Pure,
// so the rules the page enforces before asking the server are unit-tested.

import type {
  Bucket,
  DatasetField,
  DatasetInfo,
  GanttSpec,
  MeasureFn,
  ReportDefinition,
  ReportFilter,
  ReportGroup,
  ReportMeasure,
  ReportVisual,
  SavedReport,
  VisualType,
} from '@/api/customReports';
import { measureKey } from './format';

export type Mode = 'list' | 'summary';

export interface Draft {
  title: string;
  description: string;
  dataset: string;
  visual: VisualType;
  mode: Mode;
  columns: string[];
  filters: ReportFilter[];
  groupBy: ReportGroup[];
  measures: ReportMeasure[];
  chartMeasure: string;
  sortBy: string;
  sortDir: 'asc' | 'desc';
  limit: number | '';
  gantt: GanttSpec;
}

export const MAX_COLUMNS = 14;
export const MAX_FILTERS = 8;
export const MAX_MEASURES = 4;

export const isDate = (f?: DatasetField) => f?.type === 'date' || f?.type === 'datetime';

export function emptyDraft(dataset = ''): Draft {
  return {
    title: '',
    description: '',
    dataset,
    visual: 'bar',
    mode: 'summary',
    columns: [],
    filters: [],
    groupBy: [],
    measures: [{ fn: 'count' }],
    chartMeasure: 'count',
    sortBy: '',
    sortDir: 'desc',
    limit: '',
    gantt: { start: '', end: '', label: '' },
  };
}

/** Which mode a look needs; a table can be either. */
export function modeFor(visual: VisualType, current: Mode): Mode {
  if (visual === 'gantt') return 'list';
  if (visual === 'table') return current;
  return 'summary';
}

/** Sensible starting fields for a dataset and look, so a new report previews at once. */
export function seedFor(draft: Draft, ds: DatasetInfo | undefined): Draft {
  if (!ds) return draft;
  const outputs = ds.fields.filter((f) => f.output);
  const dates = ds.fields.filter((f) => isDate(f) && f.output);
  const choice = ds.fields.find((f) => f.type === 'choice' && f.groupable);
  const text = ds.fields.find((f) => f.type === 'text' && f.groupable);
  const next = { ...draft };

  if (next.mode === 'list') {
    if (!next.columns.length) next.columns = outputs.slice(0, 6).map((f) => f.key);
    if (next.visual === 'gantt') {
      const g = { ...next.gantt };
      if (!g.start) g.start = dates[0]?.key ?? '';
      if (!g.end) g.end = dates.find((f) => f.key !== g.start)?.key ?? '';
      if (!g.label) g.label = outputs.find((f) => f.type === 'text')?.key ?? outputs[0]?.key ?? '';
      if (!g.color_by && choice) g.color_by = choice.key;
      next.gantt = g;
    }
    return next;
  }

  if (!next.measures.length) next.measures = [{ fn: 'count' }];
  if (next.visual === 'kpi') {
    next.groupBy = [];
  } else if (next.visual === 'line') {
    const first = next.groupBy[0];
    const firstField = ds.fields.find((f) => f.key === first?.field);
    if (!first || !isDate(firstField)) {
      const date = dates.find((f) => f.key === 'created_at') ?? dates[0];
      if (date) next.groupBy = [{ field: date.key, bucket: 'month' }, ...next.groupBy.slice(1, 2)];
    }
  } else if (!next.groupBy.length && next.visual !== 'table') {
    const pick = choice ?? text;
    if (pick) next.groupBy = [{ field: pick.key }];
  }
  if (next.visual === 'pie') next.groupBy = next.groupBy.slice(0, 1);
  const keys = next.measures.map((m) => measureKey(m.fn, m.field));
  if (!keys.includes(next.chartMeasure)) next.chartMeasure = keys[0] ?? 'count';
  return next;
}

/** A sum/avg of money with no currency grouped or pinned: the server refuses it. */
export function currencyProblem(draft: Draft, ds: DatasetInfo | undefined): DatasetField | null {
  if (!ds || draft.mode !== 'summary') return null;
  const grouped = new Set(draft.groupBy.map((g) => g.field));
  const pinned = new Set(draft.filters.filter((f) => f.op === 'eq').map((f) => f.field));
  for (const m of draft.measures) {
    if ((m.fn !== 'sum' && m.fn !== 'avg') || !m.field) continue;
    const field = ds.fields.find((f) => f.key === m.field);
    if (field?.currency && !grouped.has(field.currency) && !pinned.has(field.currency))
      return field;
  }
  return null;
}

/** Why the draft cannot preview yet, or null when it can. */
export function draftProblem(draft: Draft, ds: DatasetInfo | undefined): string | null {
  if (!ds) return 'Bir veri kümesi seçin.';
  if (draft.mode === 'list') {
    if (draft.visual === 'gantt') {
      const { start, end, label } = draft.gantt;
      if (!start || !end) return 'Gantt için başlangıç ve bitiş tarihlerini seçin.';
      if (start === end) return 'Başlangıç ve bitiş farklı alanlar olmalı.';
      if (!label) return 'Gantt satırlarının adı için bir alan seçin.';
    }
    if (!draft.columns.length && draft.visual !== 'gantt') return 'En az bir sütun seçin.';
  } else {
    if (!draft.measures.length) return 'En az bir ölçü ekleyin.';
    for (const m of draft.measures) {
      if (m.fn !== 'count' && !m.field) return 'Ölçülerin alanını seçin.';
    }
    const needsGroup = ['bar', 'hbar', 'line', 'pie'].includes(draft.visual);
    if (needsGroup && !draft.groupBy.length) return 'Grafik için bir gruplama alanı seçin.';
    if (draft.groupBy.some((g) => !g.field)) return 'Gruplama alanını seçin.';
    if (draft.visual === 'line') {
      const first = ds.fields.find((f) => f.key === draft.groupBy[0]?.field);
      if (!isDate(first)) return 'Çizgi grafiğin ilk gruplaması bir tarih olmalı.';
    }
    if (currencyProblem(draft, ds))
      return 'Para tutarını toplamak için para birimiyle gruplayın ya da tek para birimine filtreleyin.';
  }
  for (const f of draft.filters) {
    if (!f.field) return 'Filtrenin alanını seçin.';
    if (f.op !== 'empty' && f.op !== 'not_empty') {
      const empty =
        f.value === undefined || f.value === '' || (Array.isArray(f.value) && !f.value.length);
      if (empty) return 'Filtre değerini girin.';
    }
  }
  return null;
}

export function toDefinition(draft: Draft): { definition: ReportDefinition; visual: ReportVisual } {
  const definition: ReportDefinition = { dataset: draft.dataset, filters: draft.filters };
  if (draft.mode === 'summary') {
    definition.group_by = draft.visual === 'kpi' ? [] : draft.groupBy;
    definition.measures = draft.measures.map((m) =>
      m.fn === 'count' && !m.field ? { fn: 'count' } : m,
    );
  } else {
    definition.columns = draft.columns;
  }
  if (draft.sortBy) definition.sort = { by: draft.sortBy, dir: draft.sortDir };
  if (draft.limit !== '') definition.limit = draft.limit;
  const visual: ReportVisual = { type: draft.visual };
  if (draft.mode === 'summary' && draft.visual !== 'table') visual.measure = draft.chartMeasure;
  if (draft.visual === 'gantt') {
    visual.gantt = Object.fromEntries(
      Object.entries(draft.gantt).filter(([, v]) => Boolean(v)),
    ) as unknown as GanttSpec;
  }
  return { definition, visual };
}

export function fromReport(report: SavedReport): Draft {
  const d = report.definition;
  const summary = Boolean(d.group_by?.length || d.measures?.length);
  const measures = d.measures?.length ? d.measures : [{ fn: 'count' as MeasureFn }];
  return {
    title: report.title,
    description: report.description ?? '',
    dataset: d.dataset,
    visual: report.visual.type,
    mode: summary ? 'summary' : 'list',
    columns: d.columns ?? [],
    filters: d.filters ?? [],
    groupBy: (d.group_by ?? []).map((g) => ({
      field: g.field,
      ...(g.bucket ? { bucket: g.bucket as Bucket } : {}),
    })),
    measures,
    chartMeasure: report.visual.measure ?? measureKey(measures[0]!.fn, measures[0]!.field),
    sortBy: d.sort?.by ?? '',
    sortDir: d.sort?.dir ?? 'desc',
    limit: d.limit ?? '',
    gantt: report.visual.gantt ?? { start: '', end: '', label: '' },
  };
}
