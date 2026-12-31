import { queryOptions } from '@tanstack/react-query';
import { apiFetch } from '../client';

// GET /planning/job-recipe/?job_no=&children= — İş Emri Reçetesi: one row per
// material line of a job (and its sub-jobs) with its documents along the
// chain DR → GS → PR → PO → Mal Kabul → İmalata Çıkış (planning.job_recipe).

export type RecipeSource = 'department' | 'planning' | 'cut_plan' | 'order' | 'stock';

export type RecipeStatus =
  | 'request'
  | 'planning'
  | 'purchase_request'
  | 'ordered'
  | 'partly_received'
  | 'received'
  | 'from_stock'
  | 'pull_pending'
  | 'partly_given'
  | 'given'
  /** Plate / bar lines: some or all of their sheets / lots cut or used up. */
  | 'partly_used'
  | 'used';

export interface RecipeCard {
  id: number | null;
  code: string;
  name: string;
  unit: string;
  /** 'plate' (sac) and 'boy' (bar) cards hold pieces. */
  kind: 'plate' | 'boy' | null;
}

export interface RecipeDocRef {
  id: number;
  number: string;
  status: string;
  status_label: string;
}

export interface RecipeDepartmentRequest extends RecipeDocRef {
  fason_job_id: number | null;
}

export interface RecipePurchaseOrder {
  id: number;
  supplier: string;
  status: string;
  status_label: string;
  ordered_at: string | null;
}

export interface RecipeReceipt {
  /** The Mal Kabul id; null for a delivery booked outside Mal Kabul (Teslim Al). */
  id: number | null;
  number: string;
  kind: 'receipt' | 'manual';
  quantity: string;
  date: string | null;
  /** Teslim Al only: what "Teslimatı Geri Al" names (absent on an older backend). */
  delivery_id?: number;
  by?: string;
  /**
   * What taking it back does to the stock: 'back' its amount leaves again,
   * 'unchanged' it was booked before stock was kept, 'none' the card is not
   * kept in stock, 'pieces' its sheets / bars are in piece stock: refused.
   */
  stock?: 'back' | 'unchanged' | 'none' | 'pieces';
}

/** A Teslim Al that was taken back, with who did it and why. */
export interface RecipeUndoneReceipt {
  id: number;
  quantity: string;
  date: string | null;
  undone_at: string | null;
  undone_by: string;
  reason: string;
}

export interface RecipePull extends RecipeDocRef {
  quantity: string;
  returned: string;
  destination: string;
  date: string | null;
}

export interface RecipePieceUse {
  type: string;
  label: string;
  quantity: number;
  cnc_task: string | null;
  date: string | null;
}

export interface RecipePiece {
  id: number;
  /** A plate sheet's S26-xxxxx code; bars have none. */
  code: string;
  kind: 'plate' | 'boy' | null;
  item_code: string;
  width_mm: string | null;
  length_mm: string;
  /** Pieces still in this lot (0 = all used). */
  quantity: number;
  heat_number: string;
  place: string;
  location: string;
  origin: string;
  origin_label: string;
  used: RecipePieceUse[];
}

export interface RecipeLine {
  key: string;
  source: RecipeSource;
  job_no: string;
  item: RecipeCard;
  description: string;
  size: string;
  is_critical: boolean;
  is_consumed?: boolean;
  requested_qty: string;
  from_stock_qty: string;
  ordered_qty: string;
  received_qty: string;
  given_qty: string;
  pending_pull_qty: string;
  returned_qty: string;
  status: RecipeStatus;
  status_label: string;
  department_request: RecipeDepartmentRequest | null;
  planning_request: RecipeDocRef | null;
  planning_item_id: number | null;
  purchase_requests: RecipeDocRef[];
  purchase_orders: RecipePurchaseOrder[];
  receipts: RecipeReceipt[];
  undone_receipts?: RecipeUndoneReceipt[];
  pulls: RecipePull[];
  pieces: RecipePiece[];
}

export interface RecipeCutPiece extends RecipePiece {
  taken?: number;
  returned?: number;
}

export interface RecipeCut {
  key: string;
  nesting_id: string;
  name: string;
  material: string;
  thickness_mm: string | null;
  sheets: number;
  finished: boolean;
  finished_at: number | null;
  job_nos: string[];
  parts: number;
  all_parts: number;
  parts_kg: string;
  planning_item_id: number | null;
  planning_request: string;
  taken: RecipeCutPiece[];
  remnants: RecipeCutPiece[];
}

export interface RecipeLinearSession {
  key: string;
  title: string;
  planning_request: string;
  job_nos: string[];
  parts: number;
  pieces: number;
  items: string[];
}

export interface RecipeFasonJob {
  id: number;
  department_request: string;
  department_request_id: number;
  material_note: string;
  step: string;
  step_label: string;
  suppliers: string[];
}

export interface JobRecipe {
  job_no: string;
  title: string;
  customer: string;
  children: boolean;
  jobs: { job_no: string; title: string; parent_id: string | null }[];
  summary: {
    lines: number;
    by_status: { status: RecipeStatus; label: string; count: number }[];
    by_source: Record<RecipeSource, number>;
  };
  lines: RecipeLine[];
  cuts: RecipeCut[];
  linear_sessions: RecipeLinearSession[];
  fason_jobs: RecipeFasonJob[];
}

export const jobRecipeKeys = {
  all: ['planning', 'jobRecipe'] as const,
  job: (jobNo: string, children: boolean) => [...jobRecipeKeys.all, jobNo, children] as const,
};

export function jobRecipeQueryOptions(jobNo: string, children = true) {
  return queryOptions({
    queryKey: jobRecipeKeys.job(jobNo, children),
    queryFn: ({ signal }) =>
      apiFetch<JobRecipe>('/planning/job-recipe/', {
        params: { job_no: jobNo, children: children ? 'true' : 'false' },
        signal,
      }),
  });
}

/**
 * Teslimatı Geri Al: takes one Teslim Al back (warehouse grant; a reason is
 * required). The receipt is named, so the same click twice takes one back.
 */
export function undoDelivery(planningItemId: number, deliveryId: number, reason: string) {
  return apiFetch<unknown>(`/planning/items/${planningItemId}/unmark_delivered/`, {
    method: 'POST',
    body: { delivery: deliveryId, reason },
  });
}
