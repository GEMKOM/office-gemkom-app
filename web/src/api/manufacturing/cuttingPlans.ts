import { queryOptions } from '@tanstack/react-query';
import { apiFetch, apiUpload } from '../client';

// Lineer Kesim cutting plans (backend linear_cutting/plans.py): bar requests
// come from a plan that cuts from real bar stock first; confirm holds the stock
// bars and opens whole new bars as planning lines; the warehouse's hand-out
// (İmalata Çıkış) counts the plan as cut. Planning may leave stock lots out or
// use them first; the warehouse receives each bar's remnant afterwards
// (Kesim Artıkları), or marks it not coming.

/** A stock lot the plan holds (count bars of it). */
export interface PlanStockUse {
  /** null for another plan's remnant (expected_from). */
  piece_id: number | null;
  count: number;
  item_code: string | null;
  length_mm: number | null;
  warehouse: string | null;
  /** The approved plan whose remnant this bar will be (cut and received first). */
  expected_from?: string | null;
}

/** A remnant of another approved plan this plan counts on (backend LinearCuttingRemnantClaim). */
export interface PlanRemnantClaim {
  source_session: string;
  bar_index: number;
  item_code: string;
  length_mm: number;
  length_label: string;
  needed_mm: number;
  /** waiting: the source plan isn't cut / the remnant not received; held: received and held for this plan; broken: it won't do. */
  status: 'waiting' | 'held' | 'broken';
  reason: string;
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

/** One difference between the approved plan and its revision. */
export interface PlanRevisionChange {
  /** buy: a line to purchase; stock: a bar taken from stock. */
  source: 'buy' | 'stock';
  kind: 'added' | 'removed' | 'changed';
  item_id: number;
  item_code: string;
  item_name: string;
  length_mm: number;
  length_label: string;
  job_no: string;
  piece_id: number | null;
  expected_from: string | null;
  /** Where the stock bar is ("Hammadde · R-03"), or whose fire it is. */
  place: string;
  old_count: number;
  new_count: number;
  old_specs: string;
  new_specs: string;
}

/**
 * Planı Revize Et (backend linear_cutting/revision.py, 2026-12-23): an approved
 * plan's bars not bought, received or given are open again; the rest are fixed.
 */
export interface PlanRevision {
  /** draft: planning works on it; review: waits for the warehouse's approval. */
  state: 'draft' | 'review';
  number: number;
  started_at: string | null;
  started_by: string | null;
  locked_bars: { bar_index: number; reason: string }[];
  /** Part id -> pieces of it on fixed bars. */
  locked_parts: Record<string, number>;
  /** Request lines procurement can't buy until the revision is over. */
  held_lines: number;
  changes: PlanRevisionChange[];
}

export interface PlanSummary {
  stock: PlanStockUse[];
  lines: PlanNewLine[];
  /** The plan's open revision: what it changes. */
  revision?: PlanRevision | null;
  /** The stock lot choice changed since the last optimize: confirm refuses until it is run again. */
  stock_choice_changed?: boolean;
}

export interface PlanConfirmResult extends PlanSummary {
  planning_request_number: string | null;
  /** The planning request is made when the warehouse approves (Depo onayı), not at confirm. */
  request_after_review?: boolean;
  created_tasks: string[];
}

/** A lot the plan holds for a bar length: where the warehouse picks it. */
export interface PlanReadinessLot {
  piece_id: number;
  length_mm: number;
  /** "Hammadde" or "İş Emri 293-17". */
  warehouse: string;
  location: string | null;
  heat_number: string | null;
  /** stock: a lot that was in stock at confirm; bought: a bar bought for the plan, received. */
  source: 'stock' | 'bought';
  count: number;
  /** Parts cut from these bars at the hand-out, in mm (missing on older backends). */
  cut_mm?: number;
  /** Fire that comes back to stock (Kesim Fireleri), one per bar, in mm. */
  remnants_mm?: number[];
}

/** Where the plan's bought bars of a length stand (Planlama Talebi line status). */
export interface PlanPurchaseState {
  status: string;
  label: string;
  bars: number;
}

/** Parts the bars of one length give, by length: what planning asked for. */
export interface PlanReadinessPiece {
  label: string;
  length_mm: number;
  count: number;
}

export interface PlanReadinessItem {
  item_id: number;
  item_code: string;
  item_name: string;
  length_mm: number;
  length_label: string;
  /** All bars of this length the plan cuts. */
  needed: number;
  /** Bars of them in the warehouse, held for the plan. */
  ready: number;
  /** Bars not in the warehouse yet. */
  missing: number;
  /** Bars cut from stock lots (held at confirm), and how many are still there. */
  from_stock?: number;
  from_stock_ready?: number;
  /** New bars bought through the plan's planning request, and how many arrived. */
  to_buy?: number;
  to_buy_received?: number;
  /** Held lots of the bars still to give: the warehouse can give these now. */
  lots?: PlanReadinessLot[];
  purchase?: PlanPurchaseState[];
  /** Bars of this length already handed out (a plan may be given in parts); counted as in hand. */
  given?: number;
  /** All bars of this length: parts cut, remnants back to stock, loss (mm). */
  cut_mm?: number;
  remnant_mm?: number;
  loss_mm?: number;
  /** The parts cut from these bars ("14 × 180 mm"); missing on older backends. */
  pieces?: PlanReadinessPiece[];
}

export interface PlanReadiness {
  /** False also when the plan's planning request was cancelled. */
  ready: boolean;
  /** All bars of the plan, the ones already given included. */
  bars: number;
  /** Bars already handed out (İmalata Ver of the bars in hand, 2026-12-21). */
  bars_given?: number;
  items: PlanReadinessItem[];
  request_cancelled?: boolean;
  /** Shorter ends are loss, not remnants. */
  min_remnant_mm?: number;
  /** Remnants of other approved plans this plan counts on. */
  claims?: PlanRemnantClaim[];
  /** One of them won't come or came too short: revise the plan and optimize again. */
  claims_broken?: boolean;
  /** The plan is being revised: nothing is given until it is over (ready is false). */
  revising?: boolean;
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
  /** A handed-out plan: each bar's remnant and what the warehouse did with it. */
  remnants?: PlanRemnant[];
  /** Who confirmed the plan (planning). */
  confirmed_by?: string | null;
  /** Depo onayı: '' for a plan confirmed before the review existed. */
  warehouse_review?: PlanReviewState;
  warehouse_review_label?: string | null;
  /** The warehouse's decisions on the plan, newest first. */
  reviews?: PlanReview[];
  /** Approved revisions so far. */
  revision_no?: number;
  /** The open revision; readiness is the approved plan's until it is approved. */
  revision?: PlanRevision | null;
}

/** Depo onayı of a confirmed plan (backend LinearCuttingSession.warehouse_review). */
export type PlanReviewState = '' | 'pending' | 'approved' | 'rejected';
export type PlanReviewDecision = 'approved' | 'rejected';

export interface PlanReview {
  id: number;
  decision: PlanReviewDecision;
  decision_label: string;
  note: string;
  decided_by: string | null;
  decided_at: string;
  files: { id: number; name: string; url: string | null }[];
  /** The revision decided on (0: the plan itself) and what it changed. */
  revision_no?: number;
  changes?: PlanRevisionChange[];
}

/** Planning's choice for a stock lot: offered as usual, left out, or used first. */
export type StockLotState = 'auto' | 'exclude' | 'require';

/** A bar lot in stock the plan may cut from (backend plans.stock_lots_payload). */
export interface PlanStockLot {
  id: number;
  length_mm: number;
  quantity: number;
  /** Bars free for this plan (held by other plans don't count). */
  free: number;
  /** "Hammadde" or "İş Emri · 293-17". */
  warehouse: string;
  warehouse_code: string;
  job_no: string;
  location: string | null;
  heat_number: string | null;
  origin?: string;
  state: StockLotState;
  /** Bars the current layout takes from this lot. */
  used: number;
}

export interface PlanStockLotCard {
  item_id: number;
  item_code: string;
  item_name: string;
  unit: string | null;
  lots: PlanStockLot[];
}

export interface PlanStockLots {
  cards: PlanStockLotCard[];
  /** False once the plan is confirmed or handed out. */
  editable: boolean;
  /** The last optimize used stock ("Stoktaki boyları kullan"). */
  uses_stock: boolean;
  /** The choice changed since the last optimize. */
  choice_changed: boolean;
  optimized: boolean;
}

/** awaited: the workshop still has it; received: in Hammadde; not_coming: loss. */
export type RemnantStatus = 'awaited' | 'received' | 'not_coming';

/** The remnant of one handed-out bar (backend plans.remnant_row). */
export interface PlanRemnant {
  id: number;
  session: string;
  session_title: string;
  bar_index: number;
  item_id: number;
  item_code: string;
  item_name: string;
  unit: string | null;
  stock_length_mm: number;
  cut_mm: number;
  expected_mm: number;
  received_mm: number | null;
  loss_mm: number;
  status: RemnantStatus;
  note: string;
  decided_by: string | null;
  decided_at: string | null;
  handed_out_at: string | null;
  heat_number: string | null;
  certificate_no: string | null;
  source: { id: number; length_mm: number; warehouse: string; location: string | null };
  remnant_piece: { id: number; length_mm: number; location: string | null } | null;
  jobs: string[];
}

export const REMNANT_STATUS: Record<RemnantStatus, { label: string; color: string }> = {
  awaited: { label: 'Bekleniyor', color: 'orange' },
  received: { label: 'Teslim alındı', color: 'teal' },
  not_coming: { label: 'Gelmeyecek / hurda', color: 'red' },
};

export type RemnantFilter = 'awaited' | 'done' | 'all';

export interface RemnantList {
  results: PlanRemnant[];
  /** Awaited remnants of every plan: the tab's bubble. */
  awaited_count: number;
}

export const cuttingPlanKeys = {
  all: ['cuttingPlans'] as const,
  readiness: (key: string) => ['cuttingPlans', 'readiness', key] as const,
  queue: (stage: PlanQueueStage) => ['cuttingPlans', 'queue', stage] as const,
  settings: () => ['cuttingPlans', 'settings'] as const,
  stockLots: (key: string) => ['cuttingPlans', 'stockLots', key] as const,
  remnants: (status: RemnantFilter) => ['cuttingPlans', 'remnants', status] as const,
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
/** Kesim Planı Çıkışı's lists: waiting for the warehouse's approval, waiting to be handed out, handed out. */
export type PlanQueueStage = 'review' | 'waiting' | 'done';

export function cuttingPlanQueueQueryOptions(stage: PlanQueueStage) {
  return queryOptions({
    queryKey: cuttingPlanKeys.queue(stage),
    queryFn: ({ signal }) =>
      apiFetch<{ results: PlanRow[] }>('/linear_cutting/plans/hand-out/', {
        params: stage === 'done' ? { done: 'true' } : stage === 'review' ? { stage: 'review' } : {},
        signal,
      }),
  });
}

/**
 * Depo onayı: approve the plan (its request goes to procurement) or reject it
 * (back to planning; the note is required). Files go with the decision.
 */
export function reviewCuttingPlan(
  key: string,
  decision: PlanReviewDecision,
  note: string,
  files: readonly File[] = [],
) {
  const form = new FormData();
  form.append('decision', decision);
  form.append('note', note);
  for (const file of files) form.append('files', file);
  return apiUpload<PlanRow>(`${sessionPath(key)}warehouse-review/`, form);
}

/**
 * İmalata Ver: every bar of the plan, or (pieceIds) only the bars cut from these
 * held lots, the rows the warehouse ticked; the rest are given when they come.
 */
export function handOutCuttingPlan(key: string, pieceIds?: readonly number[]) {
  return apiFetch<PlanRow>(`${sessionPath(key)}hand-out/`, {
    method: 'POST',
    body: pieceIds ? { piece_ids: pieceIds } : {},
  });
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

/** The plan's candidate stock lots per card, with planning's choice. */
export function cuttingPlanStockLotsQueryOptions(key: string) {
  return queryOptions({
    queryKey: cuttingPlanKeys.stockLots(key),
    queryFn: ({ signal }) => apiFetch<PlanStockLots>(`${sessionPath(key)}stock-lots/`, { signal }),
  });
}

/** Use / don't use / use first; only before confirm. Optimize again to apply it. */
export function setCuttingPlanStockLots(key: string, lots: { id: number; state: StockLotState }[]) {
  return apiFetch<PlanStockLots>(`${sessionPath(key)}stock-lots/`, {
    method: 'POST',
    body: { lots },
  });
}

/** Fire of handed-out bars for Depo → Kesim Planı Çıkışı → Kesim Fireleri. */
export function cuttingRemnantsQueryOptions(status: RemnantFilter) {
  return queryOptions({
    queryKey: cuttingPlanKeys.remnants(status),
    queryFn: ({ signal }) =>
      apiFetch<RemnantList>('/linear_cutting/remnants/', { params: { status }, signal }),
  });
}

/** Teslim Al: into Hammadde at the measured length (default: expected), on a shelf. */
export function receiveRemnant(id: number, body: { length_mm?: number; location?: number | null }) {
  return apiFetch<PlanRemnant>(`/linear_cutting/remnants/${id}/receive/`, {
    method: 'POST',
    body,
  });
}

/** Gelmeyecek / Hurda: nothing enters stock; the remnant is loss. */
export function remnantNotComing(id: number, reason: string) {
  return apiFetch<PlanRemnant>(`/linear_cutting/remnants/${id}/not-coming/`, {
    method: 'POST',
    body: { reason },
  });
}

/** Tümünü Teslim Al: every awaited remnant of the plan at its expected length. */
export function receiveAllRemnants(key: string, body: { location?: number | null }) {
  return apiFetch<{ received: number; remnants: PlanRemnant[] }>(
    `${sessionPath(key)}remnants/receive-all/`,
    { method: 'POST', body },
  );
}
