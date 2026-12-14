import { queryOptions } from '@tanstack/react-query';
import { apiFetch } from '../client';

// The accounting export of subcontracting statements
// (accounting/subcontracting-statements/subcontracting-statements.js).

export type AccountingExportRow = Record<string, unknown>;

/** Legacy normalizeRows: an array, or results / rows / data, or one object as a single row. */
export function normalizeAccountingRows(payload: unknown): AccountingExportRow[] {
  if (Array.isArray(payload)) return payload as AccountingExportRow[];
  if (payload && typeof payload === 'object') {
    const body = payload as Record<string, unknown>;
    for (const key of ['results', 'rows', 'data']) {
      if (Array.isArray(body[key])) return body[key] as AccountingExportRow[];
    }
    return [body];
  }
  return [];
}

/**
 * GET /subcontracting/statements/accounting-export/?year=&month=
 *
 * `distribute`: the month's paint cost as one row per job (by painted weight)
 * instead of a single DEPO1 row — what Hakediş ve Boya Düşüşleri asks for.
 */
export function accountingExportQueryOptions(
  year: number,
  month: number,
  { distribute = false }: { distribute?: boolean } = {},
) {
  return queryOptions({
    queryKey: ['subcontractingStatements', 'accountingExport', year, month, distribute] as const,
    queryFn: async ({ signal }) =>
      normalizeAccountingRows(
        await apiFetch<unknown>('/subcontracting/statements/accounting-export/', {
          params: distribute ? { year, month, distribute: 'true' } : { year, month },
          signal,
        }),
      ),
    staleTime: 30_000,
  });
}
