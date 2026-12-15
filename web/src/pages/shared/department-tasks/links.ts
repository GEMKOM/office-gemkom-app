import { hasRouteAccess } from '@/auth/accessControl';
import type { StatusFamily } from '@/ui';

/**
 * Cross-page links between a sales offer's consultation tasks, the job orders
 * the offer became and the offer itself. Each returns null when the user may
 * not open the target page (the caller then shows plain text), so a link is
 * only drawn where it leads somewhere. They open in a new tab: the page they
 * leave is usually a modal the user is still working in.
 */

/** The department task page of each department that has one (painting has none). */
export const DEPARTMENT_TASK_PAGES: Readonly<Record<string, string>> = {
  design: '/design/projects',
  logistics: '/logistics/projects',
  manufacturing: '/manufacturing/projects',
  planning: '/planning/projects',
  procurement: '/procurement/projects',
};

const PROJECT_TRACKING = '/projects/project-tracking';
const SALES_OFFERS = '/sales/offers';

/** The task's modal on its department's page (`?task=` opens it). */
export function departmentTaskHref(department: string | null | undefined, taskId: number) {
  const page = department ? DEPARTMENT_TASK_PAGES[department] : undefined;
  if (!page || !hasRouteAccess(page)) return null;
  return `${page}?task=${encodeURIComponent(String(taskId))}`;
}

/** The job order's detail modal on Proje Takibi. */
export function jobOrderHref(jobNo: string | null | undefined) {
  if (!jobNo || !hasRouteAccess(PROJECT_TRACKING)) return null;
  return `${PROJECT_TRACKING}?job_no=${encodeURIComponent(jobNo)}`;
}

/** The offer's modal on Teklifler, at `tab` (Genel by default). */
export function offerHref(offerNo: string | null | undefined, tab = 'genel') {
  if (!offerNo || !hasRouteAccess(SALES_OFFERS)) return null;
  return `${SALES_OFFERS}?offer_no=${encodeURIComponent(offerNo)}&tab=${encodeURIComponent(tab)}`;
}

/** Department task status → badge family (never yellow: pending is grey). */
export function taskStatusFamily(status: string | null | undefined): StatusFamily {
  switch (status) {
    case 'completed':
      return 'green';
    case 'in_progress':
      return 'blue';
    case 'blocked':
      return 'red';
    default:
      return 'grey';
  }
}

/** Job order status → badge family (on hold is orange, never yellow). */
export function jobStatusFamily(status: string | null | undefined): StatusFamily {
  switch (status) {
    case 'active':
      return 'blue';
    case 'on_hold':
      return 'orange';
    case 'completed':
      return 'green';
    case 'cancelled':
      return 'red';
    default:
      return 'grey';
  }
}

/** Props that make an anchor open in a new tab. */
export const NEW_TAB = { target: '_blank', rel: 'noopener noreferrer' } as const;
