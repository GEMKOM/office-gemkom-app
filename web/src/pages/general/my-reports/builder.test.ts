import { describe, expect, it } from 'vitest';
import type { DatasetInfo, SavedReport } from '@/api/customReports';
import {
  currencyProblem,
  draftProblem,
  emptyDraft,
  eurMeasures,
  fromReport,
  maxGroups,
  modeFor,
  nextMeasure,
  seedFor,
  toDefinition,
} from './builder';
import { ageText, formatCell, periodLabel } from './format';

const field = (key: string, type: string, extra: Record<string, unknown> = {}) => ({
  key,
  label: key,
  type,
  operators: [],
  options: null,
  groupable: true,
  output: true,
  currency: null,
  ...extra,
});

const OFFERS = {
  name: 'sales_offers',
  label: 'Satış teklifleri',
  notes: null,
  invariants: null,
  fields: [
    field('offer_no', 'text'),
    field('customer', 'text'),
    field('status', 'choice'),
    field('approved_amount', 'number', { currency: 'currency', eur: 'approved_amount_eur' }),
    field('approved_amount_eur', 'number'),
    field('total_weight_kg', 'number'),
    field('currency', 'text'),
    field('created_at', 'datetime'),
    field('offer_expiry_date', 'date'),
  ],
} as DatasetInfo;

describe('report builder', () => {
  it('seeds a chart with a grouping so it previews at once', () => {
    const draft = seedFor({ ...emptyDraft(), dataset: 'sales_offers' }, OFFERS);
    expect(draft.groupBy).toEqual([{ field: 'status' }]);
    expect(draft.measures).toEqual([{ fn: 'count' }]);
    expect(draftProblem(draft, OFFERS)).toBeNull();
  });

  it('a line chart starts on a date axis by month', () => {
    const draft = seedFor({ ...emptyDraft(), dataset: 'sales_offers', visual: 'line' }, OFFERS);
    expect(draft.groupBy[0]).toEqual({ field: 'created_at', bucket: 'month' });
  });

  it('a gantt is a list with two dates', () => {
    const base = {
      ...emptyDraft(),
      dataset: 'sales_offers',
      visual: 'gantt' as const,
      mode: modeFor('gantt', 'summary'),
    };
    const draft = seedFor(base, OFFERS);
    expect(draft.mode).toBe('list');
    expect(draft.gantt.start).toBe('created_at');
    expect(draft.gantt.end).toBe('offer_expiry_date');
    const { definition, visual } = toDefinition(draft);
    expect(definition.columns?.length).toBeGreaterThan(0);
    expect(definition.measures).toBeUndefined();
    expect(visual.gantt).toMatchObject({ start: 'created_at', end: 'offer_expiry_date' });
  });

  it('refuses to sum money across currencies until currency is grouped or pinned', () => {
    const draft = {
      ...seedFor({ ...emptyDraft(), dataset: 'sales_offers' }, OFFERS),
      measures: [{ fn: 'sum' as const, field: 'approved_amount' }],
    };
    expect(currencyProblem(draft, OFFERS)?.key).toBe('approved_amount');
    expect(draftProblem(draft, OFFERS)).toMatch(/para birimi/);
    expect(
      currencyProblem({ ...draft, groupBy: [...draft.groupBy, { field: 'currency' }] }, OFFERS),
    ).toBeNull();
    expect(
      currencyProblem(
        { ...draft, filters: [{ field: 'currency', op: 'eq', value: 'EUR' }] },
        OFFERS,
      ),
    ).toBeNull();
  });

  it('kpi sends no grouping; filters without a value block the preview', () => {
    const draft = {
      ...emptyDraft(),
      dataset: 'sales_offers',
      visual: 'kpi' as const,
      groupBy: [{ field: 'status' }],
    };
    expect(toDefinition(draft).definition.group_by).toEqual([]);
    expect(draftProblem({ ...draft, filters: [{ field: 'status', op: 'eq' }] }, OFFERS)).toMatch(
      /değer/,
    );
    expect(
      draftProblem({ ...draft, filters: [{ field: 'status', op: 'empty' }] }, OFFERS),
    ).toBeNull();
  });

  it('round-trips a stored report', () => {
    const report = {
      title: 'Kazanılanlar',
      description: '',
      definition: {
        dataset: 'sales_offers',
        filters: [{ field: 'status', op: 'eq', value: 'won' }],
        group_by: [{ field: 'created_at', bucket: 'quarter' }],
        measures: [{ fn: 'count' }],
        limit: 50,
      },
      visual: { type: 'bar', measure: 'count' },
    } as unknown as SavedReport;
    const draft = fromReport(report);
    expect(draft.mode).toBe('summary');
    expect(toDefinition(draft)).toEqual({ definition: report.definition, visual: report.visual });
  });
});

describe('report formatting', () => {
  it('labels periods the Turkish way', () => {
    expect(periodLabel('2026-11-01', 'month')).toBe('Kas 2026');
    expect(periodLabel('2026-10-01', 'quarter')).toBe('2026 Ç4');
    expect(periodLabel('2026-01-01', 'year')).toBe('2026');
  });

  it('formats cells by type', () => {
    expect(formatCell(null, 'text')).toBe('–');
    expect(formatCell(1234.5, 'number')).toBe('1.234,50');
    expect(formatCell(true, 'bool')).toBe('Evet');
  });

  it('says how old the data is', () => {
    const now = Date.parse('2026-12-15T10:00:00Z');
    expect(ageText('2026-12-15T09:58:00Z', now)).toBe('2 dk önce');
    expect(ageText('2026-12-15T09:59:50Z', now)).toBe('az önce');
  });
});

describe('measures and groups', () => {
  const numeric = OFFERS.fields.filter((f) => f.type === 'number');

  it('never offers a measure that is already there', () => {
    const first = nextMeasure([{ fn: 'count' }], numeric);
    expect(first).toEqual({ fn: 'sum', field: 'approved_amount_eur' });
    const all = [
      { fn: 'count' as const },
      { fn: 'sum' as const, field: 'approved_amount_eur' },
      { fn: 'sum' as const, field: 'total_weight_kg' },
    ];
    expect(nextMeasure(all, numeric)).toEqual({ fn: 'avg', field: 'approved_amount_eur' });
    expect(nextMeasure([], [])).toEqual({ fn: 'count' });
    expect(nextMeasure([{ fn: 'count' }], [])).toBeNull();
  });

  it('swaps a money sum for its EUR equivalent without duplicating it', () => {
    const money = OFFERS.fields.find((f) => f.key === 'approved_amount')!;
    expect(eurMeasures([{ fn: 'sum', field: 'approved_amount' }], money)).toEqual([
      { fn: 'sum', field: 'approved_amount_eur' },
    ]);
    expect(
      eurMeasures(
        [
          { fn: 'sum', field: 'approved_amount_eur' },
          { fn: 'sum', field: 'approved_amount' },
        ],
        money,
      ),
    ).toEqual([{ fn: 'sum', field: 'approved_amount_eur' }]);
  });

  it('a table takes three groupings, a chart two, a pie one', () => {
    expect([maxGroups('table'), maxGroups('bar'), maxGroups('pie'), maxGroups('kpi')]).toEqual([
      3, 2, 1, 0,
    ]);
    const three = {
      ...emptyDraft('sales_offers'),
      visual: 'table' as const,
      groupBy: [{ field: 'customer' }, { field: 'status' }, { field: 'currency' }],
    };
    expect(seedFor(three, OFFERS).groupBy).toHaveLength(3);
    expect(seedFor({ ...three, visual: 'bar' }, OFFERS).groupBy).toHaveLength(2);
  });
});
