import { queryOptions } from '@tanstack/react-query';
import { apiFetch, type QueryParams } from '../client';
import { toPaginated } from '../types';
import {
  appendFiles,
  type AttachTarget,
  type PlanningRequestFile,
  type PlanningRequestFileInput,
} from './planningRequests';

// Planning's drafts (Taslak): a planning request still being prepared. Only
// planning sees them; they are no planning request until "Gönder" posts the
// finished form to /planning/requests/ with `draft_id`, which deletes the draft.

const BASE = '/planning/request-drafts/';

/** A draft's file: an asset on the draft, with the form targets it had. */
export interface PlanningRequestDraftFile extends PlanningRequestFile {
  attach_to: AttachTarget[];
}

export interface PlanningRequestDraft {
  id: number;
  title: string;
  description: string;
  priority: string;
  needed_date: string | null;
  check_inventory: boolean;
  department_request: number | null;
  department_request_number?: string | null;
  department_request_title?: string | null;
  /** The form's rows as saved (the detail only). */
  items?: Record<string, unknown>[];
  files?: PlanningRequestDraftFile[];
  item_count: number;
  created_by: number;
  created_by_name?: string | null;
  updated_by?: number | null;
  updated_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

/** The whole form: every save replaces the draft (files left out are removed). */
export interface PlanningRequestDraftInput {
  title: string;
  description: string;
  priority: string;
  needed_date: string | null;
  check_inventory: boolean;
  department_request_id: number | null;
  items: Record<string, unknown>[];
  files: PlanningRequestFileInput[];
}

const keys = {
  all: ['planningRequestDrafts'] as const,
  list: (params: QueryParams) => ['planningRequestDrafts', 'list', params] as const,
  detail: (id: number | string) => ['planningRequestDrafts', 'detail', String(id)] as const,
};

export const planningRequestDraftKeys = keys;

export function planningRequestDraftsQueryOptions(params: QueryParams = {}) {
  return queryOptions({
    queryKey: keys.list(params),
    queryFn: async ({ signal }) =>
      toPaginated<PlanningRequestDraft>(await apiFetch<unknown>(BASE, { params, signal })),
  });
}

export function planningRequestDraftQueryOptions(id: number | string) {
  return queryOptions({
    queryKey: keys.detail(id),
    queryFn: ({ signal }) => apiFetch<PlanningRequestDraft>(`${BASE}${id}/`, { signal }),
  });
}

/** Create (no id) or replace (id) a draft; always multipart, files as the create sends them. */
export function savePlanningRequestDraft(
  input: PlanningRequestDraftInput,
  id?: number,
): Promise<PlanningRequestDraft> {
  const form = new FormData();
  form.append('title', input.title);
  form.append('description', input.description);
  form.append('priority', input.priority);
  form.append('needed_date', input.needed_date ?? '');
  form.append('check_inventory', String(input.check_inventory));
  form.append(
    'department_request_id',
    input.department_request_id ? String(input.department_request_id) : '',
  );
  form.append('items', JSON.stringify(input.items));
  appendFiles(form, input.files);
  return apiFetch<PlanningRequestDraft>(id ? `${BASE}${id}/` : BASE, {
    method: id ? 'PUT' : 'POST',
    body: form,
  });
}

export function deletePlanningRequestDraft(id: number) {
  return apiFetch<void>(`${BASE}${id}/`, { method: 'DELETE' });
}
