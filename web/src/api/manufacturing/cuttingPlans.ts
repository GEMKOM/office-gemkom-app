import { queryOptions } from '@tanstack/react-query';
import { apiFetch } from '../client';

// Lineer Kesim cutting plans (backend linear_cutting/plans.py): bar requests
// come from a plan that cuts from real bar stock first; confirm holds the stock
// bars and opens whole new bars as planning lines; the warehouse's hand-out
// (İmalata Çıkış) counts the plan as cut.

/** A stock lot the plan holds (count bars of it). */
export interface PlanStockUse {
  piece_id: number;
  count: number;
  item_code: string | null;
  length_mm: number | null;
  warehouse: string | null;
}

/** Whole new bars confirm opens as one planning line. */
export interface PlanNewLine {
  item_id: number;
  item_code: string;
  item_name: string;
  unit: string | null;
  stock_length_mm: number;
  length_label: string;
  job_no: string;
  count: number;
  quantity: string | null;
  specs: string;
}

export interface PlanSummary {
  stock: PlanStockUse[];
  lines: PlanNewLine[];
}

export interface PlanConfirmResult extends PlanSummary {
  planning_request_number: string | null;
  created_tasks: string[];
}

export interface PlanReadinessItem {
  item_id: number;
  item_code: string;
  item_name: string;
  length_mm: number;
  length_label: string;
  needed: number;
  ready: number;
  missing: number;
}

export interface PlanReadiness {
  /** False also when the plan's planning request was cancelled. */
  ready: boolean;
  bars: number;
  items: PlanReadinessItem[];
  request_cancelled?: boolean;
}

export interface PlanRow {
  key: string;
  title: string;
  planning_request_number: string | null;
  /** The planning request's status ('cancelled': its bars won't be bought); missing on older backends. */
  planning_request_status?: string | null;
  request_cancelled?: boolean;
  confirmed_at: string | null;
  handed_out_at: string | null;
  handed_out_by: string | null;
  jobs: string[];
  readiness?: PlanReadiness;
}

export const cuttingPlanKeys = {
  all: ['cuttingPlans'] as const,
  readiness: (key: string) => ['cuttingPlans', 'readiness', key] as const,
  queue: (done: boolean) => ['cuttingPlans', 'queue', done] as const,
  settings: () => ['cuttingPlans', 'settings'] as const,
};

/** The Lineer Kesim page with this plan open. */
export function cuttingPlanHref(key: string) {
  return `/planning/linear-cutting/cuts/?session=${encodeURIComponent(key)}`;
}

/**
 * Departman Talepleri → Planlama Talepleri, filtered to this request with its details open
 * (`talep` opens the modal, `pr_request_number` filters the list behind it).
 */
export function planningRequestHref(requestNumber: string) {
  const n = encodeURIComponent(requestNumber);
  return `/planning/department-requests?tab=planning&pr_request_number=${n}&talep=${n}`;
}

/**
 * The parts a plan's bar line is cut into, as its specifications hold them
 * ("P1 1100.00mm ×10, P2 700.00mm ×4"), read cleanly: "P1 1100 mm ×10 · P2 700 mm ×4".
 */
export function cutPartsText(specifications: string | null | undefined) {
  const text = (specifications || '').trim();
  if (!text) return '';
  return text
    .split(/,\s+/)
    .map((part) =>
      part.replace(
        /(\d+(?:\.\d+)?)\s*mm\b/g,
        (_m, mm: string) =>
          `${Number(mm).toLocaleString('tr-TR', { useGrouping: false, maximumFractionDigits: 1 })} mm`,
      ),
    )
    .join(' · ');
}

const sessionPath = (key: string) => `/linear_cutting/sessions/${encodeURIComponent(key)}/`;

/** What confirm would hold and buy; nothing is saved. */
export function previewCuttingPlan(key: string) {
  return apiFetch<PlanSummary & { preview: true }>(`${sessionPath(key)}confirm/`, {
    method: 'POST',
    body: { preview: true },
  });
}

export function confirmCuttingPlan(
  key: string,
  body: { needed_date: string | null; priority: string },
) {
  return apiFetch<PlanConfirmResult>(`${sessionPath(key)}confirm/`, { method: 'POST', body });
}

export function unconfirmCuttingPlan(key: string) {
  return apiFetch<{ ok: true }>(`${sessionPath(key)}unconfirm/`, { method: 'POST', body: {} });
}

export function cuttingPlanReadinessQueryOptions(key: string) {
  return queryOptions({
    queryKey: cuttingPlanKeys.readiness(key),
    queryFn: ({ signal }) => apiFetch<PlanRow>(`${sessionPath(key)}readiness/`, { signal }),
  });
}

/** Confirmed plans for the warehouse (done: the ones already handed out). */
export function cuttingPlanQueueQueryOptions(done: boolean) {
  return queryOptions({
    queryKey: cuttingPlanKeys.queue(done),
    queryFn: ({ signal }) =>
      apiFetch<{ results: PlanRow[] }>('/linear_cutting/plans/hand-out/', {
        params: done ? { done: 'true' } : {},
        signal,
      }),
  });
}

export function handOutCuttingPlan(key: string) {
  return apiFetch<PlanRow>(`${sessionPath(key)}hand-out/`, { method: 'POST', body: {} });
}

export interface CuttingSettings {
  min_remnant_mm: number;
  updated_at?: string | null;
}

export function cuttingSettingsQueryOptions() {
  return queryOptions({
    queryKey: cuttingPlanKeys.settings(),
    queryFn: ({ signal }) => apiFetch<CuttingSettings>('/linear_cutting/settings/', { signal }),
    staleTime: 5 * 60_000,
  });
}

export function patchCuttingSettings(min_remnant_mm: number) {
  return apiFetch<CuttingSettings>('/linear_cutting/settings/', {
    method: 'PATCH',
    body: { min_remnant_mm },
  });
}
