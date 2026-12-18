import { queryOptions } from '@tanstack/react-query';
import { apiFetch, apiUpload, cleanParams, type QueryParams } from '../client';
import type { PlanningItem } from '../planning/planningItems';
import type { PieceShape } from '../warehouse/pieces';
import { extractResults, toPaginated } from '../types';

// Port of apis/cnc_cutting/crud.js, parts.js and files.js (the CNC Kesimler
// page): CNC cutting tasks ("kesim"), their parts and files.

export type Decimal = string | number;

export interface CncPart {
  id: number;
  cnc_task?: string;
  job_no?: string | null;
  image_no?: string | null;
  position_no?: string | null;
  weight_kg?: Decimal | null;
  quantity?: number | null;
  [key: string]: unknown;
}

export interface CncTaskFile {
  id: number;
  file_name?: string | null;
  file_url: string;
  uploaded_at?: string | null;
  uploaded_by_username?: string | null;
  [key: string]: unknown;
}

/**
 * An old remnant plate (cnc_cutting.RemnantPlate) as a cut's plate source; cuts
 * from before piece stock still carry one. New cuts take sheets from piece stock.
 */
export interface RemnantChoice {
  id: number;
  thickness_mm?: string | number | null;
  dimensions?: string | null;
  quantity?: number | string | null;
  /** quantity minus what cuts have used. */
  available_quantity?: number | string | null;
  material?: string | null;
  heat_number?: string | null;
  [key: string]: unknown;
}

export interface PlateUsageRecord {
  remnant_plate: number;
  remnant_plate_details?: RemnantChoice | null;
  quantity_used?: number | string | null;
  [key: string]: unknown;
}

/** A plate lot as the cut sees it (warehouse.MaterialPiece, trimmed). */
export interface CncPieceDetails {
  id: number;
  /** The plate sheet's code (S26-00001); null for an old uncoded lot. */
  code?: string | null;
  item: number;
  item_code: string;
  item_name: string;
  width_mm: string | null;
  length_mm: string;
  /** The sheet's outline, when the payload carries it (else a rectangle). */
  shape?: PieceShape;
  area_m2?: string | null;
  heat_number: string;
  warehouse_code: string | null;
  job_no: string;
  unit_kg: string | null;
  quantity?: number;
}

/** Sheets of a lot the cut has set aside; issued when the warehouse processes it. */
/** A lot of the cut's plate line in another size, with free sheets. */
export interface CncPlateMismatch {
  piece: number;
  width_mm: string;
  length_mm: string;
  available_quantity: number;
}

export interface CncPieceReservation {
  id: number;
  piece: number;
  quantity: number;
  /** Free sheets of the lot for this cut (its own reservation counted back in). */
  available_quantity: number;
  piece_details: CncPieceDetails;
}

export interface CncPieceIssue {
  id: number;
  piece: number;
  quantity: number;
  unit_kg: string | null;
  created_at: string;
  piece_details: CncPieceDetails;
}

export interface CncTask {
  key: string;
  id?: number;
  name?: string | null;
  nesting_id?: string | null;
  material?: string | null;
  dimensions?: string | null;
  thickness_mm?: Decimal | null;
  quantity?: number | null;
  machine_fk?: number | null;
  machine_name?: string | null;
  parts_count?: number | null;
  completion_date?: string | number | null;
  estimated_hours?: Decimal | null;
  total_hours_spent?: Decimal | null;
  // List payload: the plate source, flattened.
  planning_request_item?: number | null;
  plate_item_code?: string | null;
  plate_item_name?: string | null;
  plate_item_quantity?: Decimal | null;
  plate_item_delivered_quantity?: Decimal | null;
  plate_item_is_delivered?: boolean | null;
  has_remnant_plate?: boolean | null;
  /** The cut takes sheets from piece stock. */
  has_piece?: boolean | null;
  /**
   * Talep Edilen Sac: sheets the cut still waits for from Mal kabul (0 = none).
   * While above 0 the cut can't be started or finished ("Sac bekleniyor").
   */
  sheets_waiting?: number | null;
  /** Waiting, and sheets of another size arrived for its line ("farklı ölçüde geldi"). */
  plate_mismatch?: CncPlateMismatch[];
  // Warehouse processing (Ağırlık Düşüşü).
  processed_by_warehouse?: boolean | null;
  processed_warehouse_date?: string | null;
  processed_by_username?: string | null;
  consumed_kg?: string | null;
  consumed_estimated?: boolean | null;
  parts_kg?: string | null;
  remnant_kg?: string | null;
  fire_kg?: string | null;
  /** The operator entered the cut's remnants at finish, or confirmed it left none. */
  remnants_entered?: boolean | null;
  // Detail payload.
  parts?: CncPart[];
  files?: CncTaskFile[];
  /** The remnant link (selected_plate_id is write-only on the backend). */
  plate_usage_records?: PlateUsageRecord[];
  /** The planning-item link. */
  plate_item?: PlanningItem | null;
  piece_reservations?: CncPieceReservation[];
  piece_issues?: CncPieceIssue[];
  remnant_pieces?: CncPieceDetails[];
  [key: string]: unknown;
}

export type CncTasksParams = QueryParams & {
  page?: number;
  page_size?: number;
  ordering?: string;
  key?: string;
  name?: string;
  nesting_id?: string;
  material?: string;
  machine_fk?: string;
  thickness_mm?: string;
  completion_date__isnull?: 'true' | 'false';
  processed_by_warehouse?: 'true' | 'false';
};

export const cncTaskKeys = {
  all: ['cncTasks'] as const,
  list: (params: CncTasksParams) => ['cncTasks', 'list', cleanParams(params)] as const,
  detail: (key: string) => ['cncTasks', 'detail', key] as const,
};

const BASE = '/cnc_cutting';
const taskPath = (key: string) => `${BASE}/tasks/${encodeURIComponent(key)}/`;

export function cncTasksQueryOptions(params: CncTasksParams) {
  return queryOptions({
    queryKey: cncTaskKeys.list(params),
    queryFn: async ({ signal }) =>
      toPaginated<CncTask>(await apiFetch<unknown>(`${BASE}/tasks/`, { params, signal })),
  });
}

export function cncTaskQueryOptions(key: string) {
  return queryOptions({
    queryKey: cncTaskKeys.detail(key),
    queryFn: ({ signal }) => apiFetch<CncTask>(taskPath(key), { signal }),
  });
}

export interface CncPartInput {
  job_no: string;
  image_no: string;
  position_no: string;
  weight_kg: number | null;
  quantity: number | null;
}

/** Create and edit share these; the backend derives material and thickness from the plate source. */
export interface CncTaskInput {
  name: string;
  nesting_id: string;
  dimensions: string;
  machine_fk: number | null;
  estimated_hours: number | null;
  quantity: number | null;
  selected_plate_id: number | null;
  quantity_used: number | null;
  planning_request_item_id: number | null;
  /** A plate lot from piece stock; quantity_used sheets of it are reserved. */
  selected_piece_id: number | null;
  /** The coded sheets the cut is cut from, one id each (the cut's Adet is their count). */
  selected_piece_ids?: number[];
  /** Sent only with a planning item. */
  mark_item_consumed?: boolean;
  /** Leave the plate source as it is (a processed cut's source is fixed). */
  keepSource?: boolean;
}

export interface CncTaskCreateInput extends CncTaskInput {
  files: File[];
  parts_data: CncPartInput[];
}

const present = (value: unknown) => value !== undefined && value !== null && value !== '';

function appendIf(form: FormData, name: string, value: unknown) {
  if (present(value)) form.append(name, String(value));
}

function appendConsumed(form: FormData, value: boolean | undefined) {
  // Only an explicit boolean; the backend applies it only when the key is present.
  if (typeof value === 'boolean') form.append('mark_item_consumed', value ? 'true' : 'false');
}

/** createCncTask: multipart POST, parts as a JSON string, every file under `files`. */
export function createCncTask(input: CncTaskCreateInput) {
  const form = new FormData();
  form.append('name', input.name);
  form.append('nesting_id', input.nesting_id);
  appendIf(form, 'dimensions', input.dimensions);
  appendIf(form, 'machine_fk', input.machine_fk);
  appendIf(form, 'estimated_hours', input.estimated_hours);
  appendIf(form, 'quantity', input.quantity);
  appendIf(form, 'selected_plate_id', input.selected_plate_id);
  appendIf(form, 'quantity_used', input.quantity_used);
  appendIf(form, 'planning_request_item_id', input.planning_request_item_id);
  if (input.selected_piece_ids?.length) {
    form.append('selected_piece_ids', input.selected_piece_ids.join(','));
  } else {
    appendIf(form, 'selected_piece_id', input.selected_piece_id);
  }
  appendConsumed(form, input.mark_item_consumed);
  for (const file of input.files) form.append('files', file);
  if (input.parts_data.length) form.append('parts_data', JSON.stringify(input.parts_data));
  return apiFetch<CncTask>(`${BASE}/tasks/`, { method: 'POST', body: form });
}

/**
 * updateCncTask: multipart PATCH. The plate-source keys always go out ('' clears)
 * so switching sources works, unless keepSource; machine, hours and quantity
 * only when set (legacy).
 */
export function updateCncTask(key: string, input: CncTaskInput) {
  const form = new FormData();
  form.append('name', input.name);
  form.append('nesting_id', input.nesting_id);
  form.append('dimensions', input.dimensions);
  appendIf(form, 'machine_fk', input.machine_fk);
  appendIf(form, 'estimated_hours', input.estimated_hours);
  appendIf(form, 'quantity', input.quantity);
  if (!input.keepSource) {
    const id = (value: number | null) => (value === null ? '' : String(value));
    form.append('selected_plate_id', id(input.selected_plate_id));
    appendIf(form, 'quantity_used', input.quantity_used);
    form.append('planning_request_item_id', id(input.planning_request_item_id));
    if (input.selected_piece_ids?.length) {
      form.append('selected_piece_ids', input.selected_piece_ids.join(','));
    } else {
      form.append('selected_piece_id', id(input.selected_piece_id));
    }
    appendConsumed(form, input.mark_item_consumed);
  }
  return apiFetch<CncTask>(taskPath(key), { method: 'PATCH', body: form });
}

// ---- finishing a cut: its sheets are booked, remnants back to stock ----

export interface ProcessConsumedInput {
  piece: number;
  quantity: number;
}

export interface ProcessRemnantInput {
  /** The bounding box: a circle's diameter both ways, a triangle's base × height. */
  width_mm: string;
  length_mm: string;
  shape: PieceShape;
  /** Irregular only: the estimated area (m²), which its weight comes from. */
  area_m2?: string;
  quantity: number;
  item?: number | null;
  heat_number?: string;
}

/** Preview input. consumed omitted = the lot the cut reserved; [] = no lot (kg estimated from the cut). */
export interface ProcessInput {
  consumed?: ProcessConsumedInput[];
  remnants: ProcessRemnantInput[];
}

export interface ProcessPart {
  id: number;
  job_no: string;
  image_no: string | null;
  position_no: string | null;
  weight_kg: string | null;
  quantity: number | null;
  /** The part's kg over all sheets of the cut. */
  parts_kg: string;
  /** Its share of the fire, by weight. */
  fire_kg: string;
  /** What Mikro deducts for it: parts_kg + fire_kg. */
  deduct_kg: string;
}

export interface ProcessResult {
  key: string;
  sheets: number;
  consumed: {
    piece: number;
    /** The sheet's code (S26-00001); null for an old uncoded lot. */
    code?: string | null;
    item: number;
    item_code: string;
    item_name: string;
    width_mm: string | null;
    length_mm: string;
    heat_number: string;
    quantity: number;
    unit_kg: string | null;
    total_kg: string | null;
  }[];
  consumed_kg: string | null;
  consumed_estimated: boolean;
  parts_kg: string;
  parts_without_weight: number;
  remnants: {
    item: number;
    item_code: string;
    item_name?: string;
    width_mm: string;
    length_mm: string;
    shape?: PieceShape;
    area_m2?: string | null;
    quantity: number;
    heat_number: string;
    /** Always true now: every remnant entered goes to stock (no minimum size since 2026-12-18). */
    kept: boolean;
    unit_kg: string | null;
    total_kg: string | null;
    /** Finish only: the new remnant sheets, one per remnant, with the code to write on each. */
    sheets?: { id: number; code: string | null; heat_number: string }[];
  }[];
  remnant_kg: string | null;
  fire_kg: string | null;
  parts: ProcessPart[];
}

/** What finishing the cut would book; nothing is written. */
export function previewCncFinish(key: string, input: ProcessInput) {
  return apiFetch<ProcessResult>(`${taskPath(key)}finish-preview/`, {
    method: 'POST',
    body: input,
  });
}

/**
 * Finish the cut: its reserved sheets leave stock, the remnants come back as
 * pieces, the fire is stored. remnants, or no_remnant to confirm it left none.
 * consumed: for a cut on a plate line with no lot, the line's received sheets
 * it was cut from.
 */
export function finishCncTask(
  key: string,
  input: {
    remnants: ProcessRemnantInput[];
    no_remnant: boolean;
    consumed?: ProcessConsumedInput[];
  },
) {
  return apiFetch<{ status: string; booked?: ProcessResult }>(`${BASE}/tasks/mark-completed/`, {
    method: 'POST',
    body: { key, ...input },
  });
}

/** Ağırlık Düşüşü: the cut's kg was deducted in Mikro (the stock was booked at finish). */
export function markCncTaskDeducted(key: string) {
  return apiFetch<unknown>(`${BASE}/tasks/warehouse-process/`, { method: 'POST', body: { key } });
}

export function deleteCncTask(key: string) {
  return apiFetch<void>(taskPath(key), { method: 'DELETE' });
}

/**
 * apis/tasks.js markTaskCompleted / unmarkTaskCompleted with module 'cnc_cutting'.
 * Reopening a cut puts its sheets back and takes its remnants out of stock;
 * finishing one goes through finishCncTask (with its remnants).
 */
export function setCncTaskCompleted(key: string, completed: boolean) {
  return apiFetch<unknown>(`${BASE}/tasks/${completed ? 'mark' : 'unmark'}-completed/`, {
    method: 'POST',
    body: { key },
  });
}

/** addFilesToCncTask for one file, with upload progress (FileAttachments uploads one at a time). */
export function uploadCncTaskFile(
  key: string,
  file: File,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
) {
  const form = new FormData();
  form.append('files', file);
  return apiUpload<unknown>(`${taskPath(key)}add-file/`, form, options);
}

export function deleteCncFile(id: number | string) {
  return apiFetch<void>(`${BASE}/files/${id}/`, { method: 'DELETE' });
}

// ---- parts ----

export function fetchCncParts(taskKey: string) {
  return apiFetch<unknown>(`${BASE}/parts/`, { params: { cnc_task: taskKey } }).then((data) =>
    extractResults<CncPart>(data),
  );
}

export function createCncPart(data: CncPartInput & { cnc_task: string }) {
  return apiFetch<CncPart>(`${BASE}/parts/`, { method: 'POST', body: data });
}

export function bulkCreateCncParts(data: (CncPartInput & { cnc_task: string })[]) {
  return apiFetch<unknown>(`${BASE}/parts/bulk-create/`, { method: 'POST', body: data });
}

export function updateCncPart(id: number, data: Partial<CncPartInput>) {
  return apiFetch<CncPart>(`${BASE}/parts/${id}/`, { method: 'PATCH', body: data });
}

export function deleteCncPart(id: number) {
  return apiFetch<void>(`${BASE}/parts/${id}/`, { method: 'DELETE' });
}
