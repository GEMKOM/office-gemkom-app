import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch, cleanParams } from '../client';

/**
 * Fason jobs (backend fason app): a workshop department request with
 * workshop-route F cards (büküm, işleme, galvaniz…). Purchasing goes the usual
 * way (department approval → planning → purchase request → PO); once the
 * request is approved the material goes manufacturing → warehouse (one step:
 * taken in, ready to send) → supplier (sent by the warehouse or procurement)
 * → back in Mal Kabul → pulled. The requester follows it on Fason Talepleri,
 * the warehouse on Fason Sevkiyatı, procurement on Fason Takibi.
 */

export type FasonPurchaseStep =
  | 'request'
  | 'approved'
  | 'planning'
  | 'purchase_request'
  | 'pr_approved'
  | 'ordered'
  | 'cancelled';

/** A job's lines may go to different suppliers: partly sent / back until every line is. */
export type FasonMaterialStep =
  | 'waiting'
  | 'handed_over'
  | 'received'
  | 'partly_sent'
  | 'sent'
  | 'partly_returned'
  | 'returned'
  | 'pulled';

/** Where one line's work stands, on its own order. */
export type FasonLineStep = 'no_order' | 'to_send' | 'at_supplier' | 'partly_back' | 'back';

export type FasonTab =
  'open' | 'warehouse' | 'to_receive' | 'to_send' | 'at_supplier' | 'done' | 'all';

export interface FasonJob {
  id: number;
  department_request: {
    id: number;
    number: string;
    title: string;
    status: string;
    status_label: string;
    priority: string;
    department: string;
    requestor: string | null;
    created_at: string | null;
    needed_date: string | null;
  };
  operations: string[];
  job_nos: string[];
  purchase_step: FasonPurchaseStep;
  purchase_label: string;
  material_step: FasonMaterialStep;
  material_label: string;
  /** The suppliers of its orders / shipments. */
  suppliers: string[];
  /** While the order waits: the supplier recommended on the purchase request. */
  proposed_suppliers?: string[];
  material_note: string;
  discussion_topic_id: number | null;
  /** Waiting for department approval: no material step yet. */
  awaiting_approval: boolean;
  can_hand_over: boolean;
  /** The warehouse's one step (taken in = ready to send). */
  can_receive: boolean;
  /** The warehouse or procurement marks it sent. */
  can_send: boolean;
  created_at: string | null;
}

/** A file of the request (planning FileAttachmentSerializer). */
export interface FasonFile {
  id: number;
  asset_id: number;
  file_url: string;
  file_name: string;
  uploaded_at: string | null;
  uploaded_by_username?: string | null;
}

/** Where the job goes: an order's supplier, or the one proposed on the purchase request. */
export interface FasonSupplier {
  id: number;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  address: string;
  source: 'order' | 'proposed';
}

/** A step's button: shown while not done; disabled with the reason why. */
export interface FasonActionState {
  done: boolean;
  enabled: boolean;
  reason: string;
}

export type FasonActionName = 'hand_over' | 'receive' | 'send' | 'receive_return';

/** An order whose fason lines may come back (Fason Sevkiyatı's Teslim Al). */
export interface FasonReturnOrder {
  id: number;
  supplier: string;
  lines: {
    po_line: number;
    item_code: string;
    item_name: string;
    description: string;
    job_no: string;
    unit: string;
    ordered: string;
    received: string;
    receivable: string;
  }[];
}

export interface FasonStepMark {
  at: string | null;
  by: string | null;
}

export interface FasonJobDetail extends FasonJob {
  rows: {
    item_code: string;
    item_name: string;
    quantity: number | string | null;
    unit: string;
    job_no: string;
    description: string;
    /** The part's own files. */
    files?: FasonFile[];
  }[];
  /** The request's general files (not tied to a part). */
  files?: FasonFile[];
  lines: {
    id: number;
    planning_request: string;
    item_code: string;
    item_name: string;
    description: string;
    job_no: string;
    quantity: string;
    delivered_quantity: string | null;
    pulled_quantity: string;
    purchase_step: FasonPurchaseStep;
    purchase_label: string;
    orders: { id: number; supplier: string; sent?: boolean }[];
    material_step?: FasonLineStep;
    material_label?: string;
  }[];
  unsent_orders: {
    id: number;
    supplier: string;
    lines: number;
    /** What the order carries (each order goes out on its own). */
    items?: { item_name: string; description: string; job_no: string; quantity: string }[];
  }[];
  shipments: {
    id: number;
    supplier: string;
    purchase_order: number | null;
    irsaliye_no: string;
    note: string;
    sent_at: string | null;
    sent_by: string | null;
  }[];
  steps: { handed_over: FasonStepMark; received: FasonStepMark };
  supplier_details?: FasonSupplier[];
  actions?: Record<FasonActionName, FasonActionState>;
  returnable_orders?: FasonReturnOrder[];
  /** What each save changed on the request, newest first (its parties were told). */
  changes?: FasonChange[];
}

/** One save's changes on a fason request: files, details, lines, a status. */
export interface FasonChange {
  id: number;
  at: string | null;
  by: string | null;
  entries: string[];
}

export const fasonKeys = {
  all: ['fason'] as const,
  list: (params: { tab: FasonTab; search?: string }) => ['fason', 'list', params] as const,
  detail: (id: number) => ['fason', 'detail', id] as const,
};

export function fasonJobsQueryOptions(params: { tab: FasonTab; search?: string }) {
  return queryOptions({
    queryKey: fasonKeys.list(params),
    queryFn: ({ signal }) =>
      apiFetch<{ count: number; results: FasonJob[] }>('/fason/jobs/', {
        params: cleanParams(params),
        signal,
      }),
  });
}

export function fasonJobQueryOptions(id: number) {
  return queryOptions({
    queryKey: fasonKeys.detail(id),
    queryFn: ({ signal }) => apiFetch<FasonJobDetail>(`/fason/jobs/${id}/`, { signal }),
    enabled: id > 0,
  });
}

export type FasonAction =
  | { action: 'hand_over'; note?: string }
  | { action: 'receive' }
  | { action: 'send'; purchase_order: number; irsaliye_no?: string; note?: string }
  | {
      action: 'receive_return';
      purchase_order: number;
      lines: { po_line: number; quantity: string }[];
      irsaliye_no: string;
      irsaliye_date: string | null;
      note: string;
    };

/** One material step of a job; the job comes back with its new state. */
export function useFasonAction(jobId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ action, ...body }: FasonAction) =>
      apiFetch<FasonJobDetail>(`/fason/jobs/${jobId}/${action}/`, { method: 'POST', body }),
    onSuccess: (job) => {
      queryClient.setQueryData(fasonKeys.detail(jobId), job);
      void queryClient.invalidateQueries({ queryKey: ['fason', 'list'] });
    },
  });
}
