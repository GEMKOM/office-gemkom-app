// Raporlarım (gemkom-backend custom_reports): reports people build, share and
// ask Neo to change. Only definitions live here; a run reads the data live,
// within the backend's limits (5 s, capped rows, 5 min cache, rate limits).
//
// Cost rules on this side: a report runs only when it is opened, paged,
// exported or refreshed. No polling, no refetch on focus, results kept for
// 5 minutes, and the builder's preview is debounced and skipped while the
// definition is incomplete.

import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { ApiError, apiFetch } from './client';

// ------------------------------------------------------------------- types

export type FieldType = 'text' | 'choice' | 'ref' | 'number' | 'date' | 'datetime' | 'bool';
export type FilterOp =
  'eq' | 'ne' | 'contains' | 'in' | 'gt' | 'gte' | 'lt' | 'lte' | 'empty' | 'not_empty';
export type MeasureFn = 'count' | 'sum' | 'avg' | 'min' | 'max';
export type Bucket = 'day' | 'week' | 'month' | 'quarter' | 'year';
export type VisualType = 'table' | 'bar' | 'hbar' | 'line' | 'pie' | 'kpi' | 'gantt';
export type ReportRole = 'owner' | 'editor' | 'viewer';
export type ReportScope = 'mine' | 'shared' | 'hidden';

export interface Option<V extends string = string> {
  value: V;
  label: string;
}

export interface DatasetField {
  key: string;
  label: string;
  type: FieldType;
  operators: FilterOp[];
  options: Option[] | null;
  groupable: boolean;
  output: boolean;
  currency: string | null;
  /** The same amount in EUR (summable across currencies), when the dataset has one. */
  eur?: string | null;
  /** A person: filters offer a user picker; the column holds the username or full name. */
  user?: 'username' | 'name' | null;
}

export interface DatasetInfo {
  name: string;
  label: string;
  notes: string | null;
  invariants: string | null;
  fields: DatasetField[];
}

export interface Catalog {
  datasets: DatasetInfo[];
  buckets: Option<Bucket>[];
  relative_dates: Option[];
  measures: Option<MeasureFn>[];
}

export interface ReportFilter {
  field: string;
  op: FilterOp;
  value?: string | number | boolean | (string | number)[];
}

export interface ReportGroup {
  field: string;
  bucket?: Bucket;
}

export interface ReportMeasure {
  fn: MeasureFn;
  field?: string;
}

export interface ReportDefinition {
  dataset: string;
  columns?: string[];
  filters?: ReportFilter[];
  group_by?: ReportGroup[];
  measures?: ReportMeasure[];
  sort?: { by: string; dir: 'asc' | 'desc' };
  limit?: number;
}

export interface GanttSpec {
  start: string;
  end: string;
  label: string;
  sublabel?: string;
  color_by?: string;
}

export interface ReportVisual {
  type: VisualType;
  measure?: string;
  gantt?: GanttSpec;
}

export interface ReportShare {
  user: number;
  name: string;
  username: string;
  role: Exclude<ReportRole, 'owner'>;
  is_active: boolean;
}

export interface SavedReportSummary {
  id: number;
  title: string;
  description: string;
  dataset: string;
  dataset_label: string;
  visual_type: VisualType;
  owner: { id: number; name: string };
  my_role: ReportRole;
  hidden: boolean;
  share_count: number;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
}

export interface SavedReport extends SavedReportSummary {
  definition: ReportDefinition;
  visual: ReportVisual;
  summary: string;
  can_edit: boolean;
  can_share: boolean;
  can_read_data: boolean;
  shares: ReportShare[];
}

export interface RunColumn {
  key: string;
  label: string;
  type: FieldType;
}

export interface RunDimension {
  key: string;
  field: string;
  label: string;
  type: FieldType | 'period';
  bucket: Bucket | null;
}

export interface RunMeasure {
  key: string;
  fn: MeasureFn;
  field: string | null;
  label: string;
  type: FieldType;
  /** The currency the report pins for this amount ('EUR'), if any. */
  unit?: string | null;
}

export type Cell = string | number | boolean | null;

interface RunBase {
  total_matches: number;
  truncated: boolean;
  generated_at: string;
  cached: boolean;
}

export interface RowsResult extends RunBase {
  mode: 'rows';
  columns: RunColumn[];
  rows: (Record<string, Cell> & { _id: number })[];
  page: number;
  page_size: number;
  max_page: number;
}

export interface GroupsResult extends RunBase {
  mode: 'groups';
  dimensions: RunDimension[];
  measures: RunMeasure[];
  groups: Record<string, Cell>[];
  totals: Record<string, Cell>;
}

export type RunResult = RowsResult | GroupsResult;

// ------------------------------------------------------------- validation
// The e2e mock backend answers unknown endpoints with {} or an empty page, so
// every shape is checked here rather than trusted.

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asArray = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

function asCatalog(data: unknown): Catalog {
  const raw = isObject(data) ? data : {};
  return {
    datasets: asArray<DatasetInfo>(raw.datasets)
      .filter((d) => isObject(d) && typeof d.name === 'string')
      .map((d) => ({ ...d, fields: asArray<DatasetField>(d.fields) })),
    buckets: asArray<Option<Bucket>>(raw.buckets),
    relative_dates: asArray<Option>(raw.relative_dates),
    measures: asArray<Option<MeasureFn>>(raw.measures),
  };
}

function asSummaries(data: unknown): SavedReportSummary[] {
  const list = Array.isArray(data) ? data : isObject(data) ? asArray(data.results) : [];
  return (list as SavedReportSummary[]).filter((r) => isObject(r) && typeof r.id === 'number');
}

function asReport(data: unknown): SavedReport {
  if (!isObject(data) || typeof data.id !== 'number') {
    throw new ApiError(404, data, 'Rapor bulunamadı.');
  }
  const report = data as unknown as SavedReport;
  return {
    ...report,
    definition: isObject(report.definition) ? report.definition : { dataset: '' },
    visual: isObject(report.visual) ? report.visual : { type: 'table' },
    shares: asArray<ReportShare>(report.shares),
    owner: isObject(report.owner) ? report.owner : { id: 0, name: '' },
  };
}

function asRun(data: unknown): RunResult {
  const raw = isObject(data) ? data : {};
  const base = {
    total_matches: typeof raw.total_matches === 'number' ? raw.total_matches : 0,
    truncated: raw.truncated === true,
    generated_at: typeof raw.generated_at === 'string' ? raw.generated_at : '',
    cached: raw.cached === true,
  };
  if (raw.mode === 'groups') {
    return {
      ...base,
      mode: 'groups',
      dimensions: asArray<RunDimension>(raw.dimensions),
      measures: asArray<RunMeasure>(raw.measures),
      groups: asArray<Record<string, Cell>>(raw.groups),
      totals: isObject(raw.totals) ? (raw.totals as Record<string, Cell>) : {},
    };
  }
  return {
    ...base,
    mode: 'rows',
    columns: asArray<RunColumn>(raw.columns),
    rows: asArray<RowsResult['rows'][number]>(raw.rows),
    page: typeof raw.page === 'number' ? raw.page : 1,
    page_size: typeof raw.page_size === 'number' ? raw.page_size : 50,
    max_page: typeof raw.max_page === 'number' ? raw.max_page : 1,
  };
}

// ----------------------------------------------------------------- queries

const RESULT_STALE_TIME = 5 * 60_000;

export const customReportKeys = {
  all: ['custom-reports'] as const,
  catalog: () => ['custom-reports', 'catalog'] as const,
  lists: () => ['custom-reports', 'list'] as const,
  list: (scope: ReportScope, q: string) => ['custom-reports', 'list', scope, q] as const,
  detail: (id: number) => ['custom-reports', 'detail', id] as const,
  runs: (id: number) => ['custom-reports', 'run', id] as const,
  run: (id: number, page: number) => ['custom-reports', 'run', id, page] as const,
};

/** A 4xx is an answer (no access, invalid, busy), not a reason to ask again. */
function retryServerErrors(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status < 500) return false;
  return failureCount < 1;
}

export function catalogQueryOptions() {
  return queryOptions({
    queryKey: customReportKeys.catalog(),
    queryFn: async ({ signal }) =>
      asCatalog(await apiFetch<unknown>('/custom-reports/datasets/', { signal })),
    staleTime: 30 * 60_000,
  });
}

export function reportListQueryOptions(scope: ReportScope, q: string) {
  return queryOptions({
    queryKey: customReportKeys.list(scope, q),
    queryFn: async ({ signal }) =>
      asSummaries(
        await apiFetch<unknown>('/custom-reports/reports/', {
          params: { scope, q: q || undefined },
          signal,
        }),
      ),
    placeholderData: keepPreviousData,
  });
}

export function reportQueryOptions(id: number) {
  return queryOptions({
    queryKey: customReportKeys.detail(id),
    queryFn: async ({ signal }) =>
      asReport(await apiFetch<unknown>(`/custom-reports/reports/${id}/`, { signal })),
    retry: retryServerErrors,
  });
}

export function reportRunQueryOptions(id: number, page: number) {
  return queryOptions({
    queryKey: customReportKeys.run(id, page),
    queryFn: async ({ signal }) =>
      asRun(
        await apiFetch<unknown>(`/custom-reports/reports/${id}/run/`, { params: { page }, signal }),
      ),
    staleTime: RESULT_STALE_TIME,
    gcTime: RESULT_STALE_TIME * 2,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: retryServerErrors,
    placeholderData: keepPreviousData,
  });
}

// --------------------------------------------------------------- mutations

export interface ReportInput {
  title: string;
  description?: string;
  definition: ReportDefinition;
  visual: ReportVisual;
}

export async function createReport(input: ReportInput): Promise<SavedReport> {
  return asReport(
    await apiFetch<unknown>('/custom-reports/reports/', { method: 'POST', body: input }),
  );
}

export async function updateReport(id: number, input: Partial<ReportInput>): Promise<SavedReport> {
  return asReport(
    await apiFetch<unknown>(`/custom-reports/reports/${id}/`, { method: 'PATCH', body: input }),
  );
}

export async function setReportShares(
  id: number,
  shares: { user: number; role: ReportShare['role'] }[],
): Promise<SavedReport> {
  return asReport(
    await apiFetch<unknown>(`/custom-reports/reports/${id}/shares/`, {
      method: 'PUT',
      body: { shares },
    }),
  );
}

export async function setReportHidden(id: number, hidden: boolean): Promise<SavedReport> {
  return asReport(
    await apiFetch<unknown>(`/custom-reports/reports/${id}/${hidden ? 'hide' : 'unhide'}/`, {
      method: 'POST',
    }),
  );
}

export async function duplicateReport(id: number): Promise<SavedReport> {
  return asReport(
    await apiFetch<unknown>(`/custom-reports/reports/${id}/duplicate/`, { method: 'POST' }),
  );
}

/** Fresh data: the server serves its cached copy if it is under a minute old. */
export async function refreshReportRun(id: number, page: number): Promise<RunResult> {
  return asRun(
    await apiFetch<unknown>(`/custom-reports/reports/${id}/run/`, { params: { page, refresh: 1 } }),
  );
}

export async function exportReportRows(id: number): Promise<RunResult> {
  return asRun(await apiFetch<unknown>(`/custom-reports/reports/${id}/export/`));
}

export async function previewReport(
  definition: ReportDefinition,
  visual: ReportVisual,
  signal?: AbortSignal,
): Promise<RunResult> {
  return asRun(
    await apiFetch<unknown>('/custom-reports/preview/', {
      method: 'POST',
      body: { definition, visual },
      signal,
    }),
  );
}
