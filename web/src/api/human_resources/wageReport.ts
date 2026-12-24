import { queryOptions } from '@tanstack/react-query';
import { apiFetch } from '../client';
import { WAGES_KEY } from './wages';

// Ücret ve Personel Analizi (backend users/wage_report.py). manage_hr only.
// Wages are NET monthly amounts, as HR records them.

type Amount = string | number | null;

export interface ReportEmployee {
  id: number;
  username: string;
  full_name: string;
  personel_kodu: string | null;
  position_title: string | null;
  department_code: string | null;
  hire_date: string | null;
}

export interface WageRaise {
  from: string;
  pct: number;
}

export interface WagePerson extends ReportEmployee {
  birth_date: string | null;
  wage: Amount;
  currency: string | null;
  wage_from: string | null;
  first_wage_from: string | null;
  previous_wage: Amount;
  /** When the amount last changed, and by how much; null when it never did. */
  raise_from: string | null;
  raise_pct: number | null;
  raises: WageRaise[];
}

export interface Leaver extends ReportEmployee {
  leave_date: string;
}

export interface WageReport {
  as_of: string;
  people: WagePerson[];
  leavers: Leaver[];
  /** Closed employee accounts without a leaving date. */
  undated_leavers: number;
}

/** Under WAGES_KEY, so a wage added or deleted refreshes it. */
export function wageReportQueryOptions() {
  return queryOptions({
    queryKey: [...WAGES_KEY, 'report'] as const,
    queryFn: ({ signal }) => apiFetch<WageReport>('/users/wage-report/', { signal }),
    staleTime: 0,
  });
}
