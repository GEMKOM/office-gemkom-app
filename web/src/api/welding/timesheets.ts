import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../client';

// Port of apis/welding/timesheets.js (Kaynak Günlük Puantaj, office side), as
// far as Puantaj Onayı (manufacturing/welding/timesheets) uses it.

export type DayState = 'none' | 'pending' | 'approved' | 'blank';

export interface TimesheetFlag {
  level: 'error' | 'warn' | 'info' | string;
  text: string;
}

/** A job line as the daily status lists it. */
export interface DailyRow {
  job_no: string;
  title?: string | null;
  cells?: boolean[];
  hours?: Record<string, number>;
}

/** One rostered welder on GET /welding/timesheets/daily-status/?date=. */
export interface DailyWelder {
  employee_id?: number;
  full_name: string;
  team_names?: string[];
  state: DayState;
  scan_id?: number | null;
  scan_status?: string | null;
  submitted_at?: string | null;
  approved_at?: string | null;
  approved_by?: string | null;
  total_hours?: number | null;
  blank_day?: boolean;
  rows?: DailyRow[];
  note?: string | null;
  flags?: TimesheetFlag[];
  has_errors?: boolean;
  [key: string]: unknown;
}

export interface DailyStatus {
  date?: string;
  counts?: Partial<Record<DayState, number>>;
  results?: DailyWelder[];
}

/** A row of a submission's parsed sheet. */
export interface ParsedRow {
  key?: string;
  kind?: string;
  job_no?: string;
  title?: string | null;
  cells?: boolean[];
}

/**
 * GET /welding/timesheets/submissions/{id}/. `id` is null on the unsaved
 * draft of a day nobody entered (GET .../submissions/draft/).
 */
export interface Submission {
  id: number | null;
  status?: string;
  employee_name?: string;
  date?: string;
  sheet_code?: string | null;
  parsed?: {
    date?: string;
    kind?: string;
    kind_label?: string;
    code?: string;
    rows?: ParsedRow[];
    blank_day?: boolean;
    note?: string;
    flags?: TimesheetFlag[];
  } | null;
  [key: string]: unknown;
}

export interface ApproveResult {
  created_count?: number;
  [key: string]: unknown;
}

export interface ApproveCleanResult {
  approved: unknown[];
  failed?: unknown[];
}

const BASE = '/welding/timesheets';

export const timesheetKeys = {
  all: ['welding', 'timesheets'] as const,
  daily: (date: string) => ['welding', 'timesheets', 'daily', date] as const,
  submission: (id: number) => ['welding', 'timesheets', 'submission', id] as const,
};

export function dailyStatusQueryOptions(date: string) {
  return queryOptions({
    queryKey: timesheetKeys.daily(date),
    queryFn: ({ signal }) => apiFetch<DailyStatus>(`${BASE}/daily-status/`, { params: { date }, signal }),
  });
}

export function submissionQueryOptions(id: number) {
  return queryOptions({
    queryKey: timesheetKeys.submission(id),
    queryFn: ({ signal }) => apiFetch<Submission>(`${BASE}/submissions/${id}/`, { signal }),
    staleTime: 0,
  });
}

/** The welder and day an office entry is opened for. */
export interface DraftTarget {
  employee: number;
  date: string;
}

/**
 * The editor's rows for a day the welder did not enter. Nothing is stored
 * until createOfficeSubmission; if the welder entered meanwhile, their
 * submission comes back instead (with its id).
 */
export function officeDraftQueryOptions(target: DraftTarget) {
  return queryOptions({
    queryKey: [...timesheetKeys.all, 'draft', target.employee, target.date] as const,
    queryFn: ({ signal }) =>
      apiFetch<Submission>(`${BASE}/submissions/draft/`, {
        params: { employee: target.employee, date: target.date },
        signal,
      }),
    staleTime: 0,
    gcTime: 0,
  });
}

/** The office enters the day itself: worked hours per job, or a day off. */
export function createOfficeSubmission(
  target: DraftTarget,
  entry: { jobs: { job_no: string; cells: boolean[] }[]; blank_day: boolean; note: string },
): Promise<Submission> {
  return apiFetch<Submission>(`${BASE}/submissions/draft/`, { method: 'POST', body: { ...target, ...entry } });
}

export function updateSubmission(id: number, edits: unknown): Promise<Submission> {
  return apiFetch<Submission>(`${BASE}/submissions/${id}/`, { method: 'PATCH', body: edits });
}

export function approveSubmission(id: number): Promise<ApproveResult> {
  return apiFetch<ApproveResult>(`${BASE}/submissions/${id}/approve/`, { method: 'POST', body: {} });
}

export function sendBackSubmission(id: number, reason = ''): Promise<unknown> {
  return apiFetch<unknown>(`${BASE}/submissions/${id}/send-back/`, { method: 'POST', body: { reason } });
}

/** Takes an approval back: the day's time entries are removed and it returns to review. */
export function reopenSubmission(id: number): Promise<{ submission: Submission }> {
  return apiFetch<{ submission: Submission }>(`${BASE}/submissions/${id}/reopen/`, { method: 'POST', body: {} });
}

export function approveCleanSubmissions(payload: { date?: string; submission_ids?: number[] }): Promise<ApproveCleanResult> {
  return apiFetch<ApproveCleanResult>(`${BASE}/submissions/approve-clean/`, { method: 'POST', body: payload });
}

/** Wraps a timesheet call and reloads the day lists after it. */
export function useTimesheetMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...timesheetKeys.all, 'daily'] }),
  });
}
