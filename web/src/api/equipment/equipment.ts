import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, cleanParams, type QueryParams } from '@/api/client';
import { toPaginated, type Paginated } from '@/api/types';

// Port of the item endpoints in apis/equipment/equipment.js that the
// planning/inventory/equipment page used.

/** The kinds the backend knows, in the page's words (backend equipment.loads.TYPE_LABELS). */
export const EQUIPMENT_TYPE_LABELS: Record<string, string> = {
  hand_tool: 'El aleti',
  power_tool: 'Elektrikli alet',
  instrument: 'Ölçü aleti',
  cutting_tool: 'Kesici takım',
  consumable: 'Sarf',
  other: 'Diğer',
};

/** A kind as shown: its label, or what an old record has typed in. */
export const equipmentTypeLabel = (type: string | null | undefined) =>
  type ? (EQUIPMENT_TYPE_LABELS[type] ?? type) : '';

/** needed: marked by hand; overdue / soon / ok: by the next calibration date. */
export type CalibrationState = 'needed' | 'overdue' | 'soon' | 'ok';

export interface EquipmentItem {
  id: number;
  code?: string | null;
  name?: string | null;
  description?: string | null;
  asset_type?: string | null;
  serial_no?: string | null;
  needs_calibration?: boolean;
  /** YYYY-MM-DD */
  calibrated_on?: string | null;
  calibration_due_on?: string | null;
  calibration_state?: CalibrationState | null;
  /** The Excel load that added the record. */
  load?: number | null;
  category?: string | null;
  location?: string | null;
  quantity?: number | null;
  available_quantity?: number | null;
  checked_out_quantity?: number | null;
  is_active?: boolean;
  /** The backend may add fields; the detail modal lists them all. */
  [key: string]: unknown;
}

/**
 * Body of POST / PATCH /equipment/items/. The legacy form could merge any
 * extra fields from its JSON box, so other keys are allowed.
 */
export interface EquipmentItemInput {
  code?: string | null;
  name?: string;
  description?: string | null;
  asset_type?: string | null;
  serial_no?: string;
  needs_calibration?: boolean;
  calibrated_on?: string | null;
  calibration_due_on?: string | null;
  category?: string | null;
  location?: string | null;
  quantity?: number;
  is_active?: boolean;
  [key: string]: unknown;
}

/** GET /equipment/items/ filters as the legacy page sent them. */
export type EquipmentItemsParams = {
  name?: string;
  asset_type?: string;
  /** 'true' / 'false', sent as text like the legacy dropdown value. */
  is_active?: string;
  /** 'attention': marked "kalibrasyon gerekli" or past the next calibration date. */
  calibration?: string;
  /** Only the records one Excel load added. */
  load?: string;
  ordering?: string;
  page?: number;
  page_size?: number;
};

const BASE = '/equipment/items/';
const detailPath = (id: string | number) => `${BASE}${encodeURIComponent(String(id))}/`;

export const equipmentKeys = {
  all: ['equipmentItems'] as const,
  list: (params: QueryParams = {}) => ['equipmentItems', 'list', cleanParams(params)] as const,
};

export interface EquipmentItemsPage extends Paginated<EquipmentItem> {
  /** May add, change, load and take back (the backend decides). */
  can_manage: boolean;
}

/** listEquipmentItems: GET /equipment/items/ (a bare array is read as one page). */
export function equipmentItemsQueryOptions(params: EquipmentItemsParams = {}) {
  return queryOptions({
    queryKey: equipmentKeys.list(params),
    queryFn: async ({ signal }): Promise<EquipmentItemsPage> => {
      const body = await apiFetch<unknown>(BASE, { params, signal });
      const can_manage =
        typeof body === 'object' && body !== null && 'can_manage' in body
          ? body.can_manage === true
          : false;
      return { ...toPaginated<EquipmentItem>(body), can_manage };
    },
  });
}

export function useEquipmentItems(params: EquipmentItemsParams = {}) {
  return useQuery(equipmentItemsQueryOptions(params));
}

/** createEquipmentItem: POST /equipment/items/. */
export function createEquipmentItem(data: EquipmentItemInput): Promise<EquipmentItem> {
  return apiFetch<EquipmentItem>(BASE, { method: 'POST', body: data });
}

/** patchEquipmentItem: PATCH /equipment/items/{id}/. */
export function patchEquipmentItem(
  id: string | number,
  data: EquipmentItemInput,
): Promise<EquipmentItem> {
  return apiFetch<EquipmentItem>(detailPath(id), { method: 'PATCH', body: data });
}

/** deleteEquipmentItem: DELETE /equipment/items/{id}/ (the backend soft-deletes, is_active=false). */
export function deleteEquipmentItem(id: string | number): Promise<unknown> {
  return apiFetch<unknown>(detailPath(id), { method: 'DELETE' });
}

function useInvalidateEquipment() {
  const queryClient = useQueryClient();
  // The list refetches in the background; the mutation does not wait for it.
  return () => {
    void queryClient.invalidateQueries({ queryKey: equipmentKeys.all });
  };
}

export function useCreateEquipmentItem() {
  const invalidate = useInvalidateEquipment();
  return useMutation({ mutationFn: createEquipmentItem, onSuccess: () => invalidate() });
}

export function usePatchEquipmentItem() {
  const invalidate = useInvalidateEquipment();
  return useMutation({
    mutationFn: ({ id, data }: { id: string | number; data: EquipmentItemInput }) =>
      patchEquipmentItem(id, data),
    onSuccess: () => invalidate(),
  });
}

export function useDeleteEquipmentItem() {
  const invalidate = useInvalidateEquipment();
  return useMutation({
    mutationFn: (id: string | number) => deleteEquipmentItem(id),
    onSuccess: () => invalidate(),
  });
}

// ---- Excel loads: a list of tools added as a whole, and taken back as a whole ----

/** One row of the Excel as it is sent: every value as text. */
export interface EquipmentLoadRow {
  row: number;
  sheet: string;
  code: string;
  name: string;
  asset_type: string;
  category: string;
  location: string;
  quantity: string;
  description: string;
  serial_no: string;
  needs_calibration: string;
  calibrated_on: string;
  calibration_due_on: string;
}

/** A row as the backend read it: what would be saved, and why it cannot be. */
export interface CheckedEquipmentRow {
  row: number;
  sheet: string;
  code: string;
  name: string;
  asset_type: string | null;
  asset_type_label: string;
  category: string;
  location: string;
  quantity: number | null;
  description: string;
  serial_no: string;
  needs_calibration: boolean;
  calibrated_on: string | null;
  calibration_due_on: string | null;
  errors: string[];
  warnings: string[];
}

export interface EquipmentLoadPreview {
  rows: CheckedEquipmentRow[];
  ok: number;
  errors: number;
  warnings: number;
  pieces: number;
  needs_calibration: number;
}

export interface EquipmentLoad {
  id: number;
  file_name: string;
  note: string;
  item_count: number;
  created_at: string;
  created_by_name: string | null;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
}

const LOADS = '/equipment/loads/';

export const equipmentLoadKeys = { all: ['equipmentLoads'] as const };

export function equipmentLoadsQueryOptions(page: number, pageSize: number) {
  return queryOptions({
    queryKey: [...equipmentLoadKeys.all, 'list', page, pageSize],
    queryFn: async ({ signal }) =>
      toPaginated<EquipmentLoad>(
        await apiFetch<unknown>(LOADS, { params: { page, page_size: pageSize }, signal }),
      ),
  });
}

/** Checks the rows and saves nothing. */
export function previewEquipmentLoad(rows: EquipmentLoadRow[], signal?: AbortSignal) {
  return apiFetch<EquipmentLoadPreview>(`${LOADS}preview/`, {
    method: 'POST',
    body: { rows },
    signal,
  });
}

/** Saves every row as one load, or nothing when a row is wrong. */
export function saveEquipmentLoad(body: {
  rows: EquipmentLoadRow[];
  file_name: string;
  note: string;
}) {
  return apiFetch<EquipmentLoad>(LOADS, { method: 'POST', body });
}

/** Takes the load back: the records it added are removed. */
export function cancelEquipmentLoad(id: number) {
  return apiFetch<EquipmentLoad>(`${LOADS}${id}/cancel/`, { method: 'POST', body: {} });
}
