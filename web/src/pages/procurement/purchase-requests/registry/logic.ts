import type { AuthUser } from '@/auth/authService';
import type {
  PurchaseRequestListParams,
  PurchaseRequestRow,
  StatusChoice,
} from '@/api/procurement/purchaseRequests';
import type { UserOption } from '@/api/reference/users';
import type { DateRange, FilterOption } from '@/ui';

export const PROCUREMENT_TEAM_GROUP = 'satn-alma';

export type RegistryFilters = {
  q: string;
  supplier: string;
  job_no: string;
  requestor: string;
  status: string;
  priority: string;
  created: DateRange;
  page: string;
  page_size: string;
};

/** The filter values Temizle goes back to (every user, nothing else). */
export const CLEARED_FILTERS: Omit<RegistryFilters, 'page' | 'page_size'> = {
  q: '',
  supplier: '',
  job_no: '',
  requestor: '',
  status: '',
  priority: '',
  created: { start: '', end: '' },
};

/** getStatusChoices failed: the legacy fallback list. */
export const FALLBACK_STATUSES: StatusChoice[] = [
  { value: 'draft', label: 'Taslak' },
  { value: 'submitted', label: 'Gönderildi' },
  { value: 'completed', label: 'Tamamlandı' },
  { value: 'cancelled', label: 'İptal Edildi' },
];

/** Filter values → list params (empty values dropped). */
export function registryParams(values: RegistryFilters): PurchaseRequestListParams {
  const params: PurchaseRequestListParams = {};
  const q = values.q.trim();
  const jobNo = values.job_no.trim();
  if (q) params.q = q;
  if (values.supplier) params.supplier = values.supplier;
  if (jobNo) params.job_no = jobNo;
  if (values.requestor) params.requestor = values.requestor;
  if (values.status) params.status = values.status;
  if (values.priority) params.priority = values.priority;
  if (values.created.start) params.created_after = values.created.start;
  if (values.created.end) params.created_before = values.created.end;
  return params;
}

/** A planning request number (GS-10460, GR-2026-0012, SF-2629). */
const PLANNING_NUMBER = /^(?:GS|GR|SF)-\d[\d-]*$/i;

/**
 * The empty list's message. A planning request number that finds nothing is
 * not a broken search: none of its lines is on a purchase request yet.
 */
export function emptyListMessage(q: string): string {
  const term = q.trim();
  if (PLANNING_NUMBER.test(term)) {
    return (
      `${term.toUpperCase()} kalemlerinden açılmış satın alma talebi yok. ` +
      'Kalemleri stoktan karşılanmış ya da Satın Alma Talebi Oluştur sayfasında bekliyor olabilir.'
    );
  }
  return 'Satın alma talebi bulunamadı.';
}

type SearchKeys = Pick<RegistryFilters, 'q' | 'supplier' | 'job_no' | 'requestor'>;

const searching = (v: Partial<SearchKeys>) =>
  Boolean(v.q?.trim() || v.supplier || v.job_no?.trim());

/**
 * The registry opens on the current user's own requests. A search started
 * from there (Arama, Tedarikçi or İş Emri filled in, Talep Eden left as it
 * was) looks across every user, or a supplier's requests would seem missing
 * because someone else raised them. A Talep Eden picked in the same apply
 * is kept.
 */
export function applyWithSearchScope<T extends SearchKeys>(
  current: T,
  next: Partial<T>,
  defaultRequestor: string,
): Partial<T> {
  const startsSearch = !searching(current) && searching({ ...current, ...next });
  const requestorUntouched = (next.requestor ?? current.requestor) === current.requestor;
  if (
    startsSearch &&
    requestorUntouched &&
    defaultRequestor &&
    current.requestor === defaultRequestor
  ) {
    return { ...next, requestor: '' };
  }
  return next;
}

/** Up to three values, then "+N"; '-' when there are none. */
export function listSummary(values: readonly string[] | undefined): string {
  if (!values?.length) return '-';
  return values.length > 3
    ? `${values.slice(0, 3).join(', ')} +${values.length - 3}`
    : values.join(', ');
}

function userName(u: {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}): string {
  return `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.username || `Kullanıcı #${u.id}`;
}

/** The procurement team, with the current user first when not a member. */
export function requestorOptions(
  users: readonly UserOption[],
  current: AuthUser | null | undefined,
): FilterOption[] {
  const options = users.map((u) => ({ value: String(u.id), label: userName(u) }));
  if (current && !options.some((o) => o.value === String(current.id))) {
    options.unshift({ value: String(current.id), label: userName(current) });
  }
  return options;
}

/**
 * The header counts, from the current page's rows as legacy did. Legacy
 * mapped them to the cards by position (Bekleyen showed drafts); each card
 * shows its own status here.
 */
export function registryCounts(rows: readonly PurchaseRequestRow[]) {
  const count = (status: string) => rows.filter((r) => r.status === status).length;
  return {
    all: rows.length,
    submitted: count('submitted'),
    completed: count('completed'),
    cancelled: count('cancelled'),
  };
}
