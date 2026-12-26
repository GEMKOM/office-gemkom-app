import type { ReturnCategoryInput } from '@/api/projects/design';

// Why a drawing comes back. The codes are the API's; the labels match the ones
// the API sends back for a saved return.

export const DESIGN_ERROR = 'design_error';

export const CAUSE_OPTIONS = [
  { value: DESIGN_ERROR, label: 'Tasarım hatası' },
  { value: 'customer_change', label: 'Müşteri değişikliği' },
  { value: 'scope_change', label: 'Kapsam değişikliği' },
  { value: 'manufacturing_request', label: 'İmalat talebi' },
  { value: 'other', label: 'Diğer' },
];

export const ERROR_TYPE_OPTIONS = [
  { value: 'dimension', label: 'Ölçü' },
  { value: 'tolerance', label: 'Tolerans' },
  { value: 'material', label: 'Malzeme' },
  { value: 'bom', label: 'Malzeme listesi (BOM)' },
  { value: 'weld', label: 'Kaynak' },
  { value: 'mating_fit', label: 'Karşı parça ile uyum' },
  { value: 'missing_info', label: 'Eksik bilgi' },
  { value: 'other', label: 'Diğer' },
];

export const SEVERITY_OPTIONS = [
  { value: 'low', label: 'Düşük' },
  { value: 'medium', label: 'Orta' },
  { value: 'high', label: 'Yüksek' },
];

export const CAUGHT_AT_OPTIONS = [
  { value: 'design_review', label: 'Tasarım incelemesi' },
  { value: 'planning', label: 'Planlama' },
  { value: 'procurement', label: 'Satın alma' },
  { value: 'manufacturing', label: 'İmalat' },
  { value: 'quality', label: 'Kalite' },
  { value: 'site', label: 'Saha' },
];

/** The form's values: everything a string, a number field empty or a number. */
export interface ReturnCategoryValues {
  cause: string;
  error_type: string;
  severity: string;
  caught_at: string;
  estimated_cost_eur: number | string;
  hours_lost: number | string;
}

export type ReturnCategoryErrors = Partial<Record<keyof ReturnCategoryValues, string>>;

export function emptyReturnCategories(
  initial: Partial<ReturnCategoryValues> = {},
): ReturnCategoryValues {
  return {
    cause: '',
    error_type: '',
    severity: '',
    caught_at: '',
    estimated_cost_eur: '',
    hours_lost: '',
    ...initial,
  };
}

/**
 * What the form still misses. Cause and severity always; the error type for a
 * design error; where it was caught unless the form leaves that out (a
 * revision the designer starts was not caught by anyone else).
 */
export function validateReturnCategories(
  values: ReturnCategoryValues,
  { withCaughtAt = true }: { withCaughtAt?: boolean } = {},
): ReturnCategoryErrors {
  const errors: ReturnCategoryErrors = {};
  if (!values.cause) errors.cause = 'Neden türü seçilmelidir';
  if (values.cause === DESIGN_ERROR && !values.error_type) {
    errors.error_type = 'Hata türü seçilmelidir';
  }
  if (!values.severity) errors.severity = 'Önem derecesi seçilmelidir';
  if (withCaughtAt && !values.caught_at) errors.caught_at = 'Nerede fark edildiği seçilmelidir';
  return errors;
}

function amount(value: number | string): string | undefined {
  if (value === '' || value === null || value === undefined) return undefined;
  const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? String(n) : undefined;
}

/** The request fields: only what was filled in, the error type only for a design error. */
export function returnCategoryPayload(
  values: ReturnCategoryValues,
  { withCaughtAt = true }: { withCaughtAt?: boolean } = {},
): ReturnCategoryInput {
  const payload: ReturnCategoryInput = {};
  if (values.cause) payload.cause = values.cause;
  if (values.cause === DESIGN_ERROR && values.error_type) payload.error_type = values.error_type;
  if (values.severity) payload.severity = values.severity;
  if (withCaughtAt && values.caught_at) payload.caught_at = values.caught_at;
  const cost = amount(values.estimated_cost_eur);
  if (cost !== undefined) payload.estimated_cost_eur = cost;
  const hours = amount(values.hours_lost);
  if (hours !== undefined) payload.hours_lost = hours;
  return payload;
}
