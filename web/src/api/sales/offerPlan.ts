import { queryOptions } from '@tanstack/react-query';
import type {
  OfferPlanData,
  OfferPlanInput,
  OfferPlanLinkField,
  OfferPlanDateMode,
  OfferPlanLang,
  OfferPlanLink,
  OfferPlanView,
  SharedOfferPlan,
} from '@/features/offer-plan/types';
import { backendBase } from '@/lib/backend';
import { apiFetch } from '../client';

// The sales offer's manufacturing plan (Teklifler → Plan tab) and the
// customer's login-free link to it (backend sales/offer_plan.py).

const planPath = (offerId: number) => `/sales/offers/${offerId}/plan/`;

export function getOfferPlan(offerId: number, signal?: AbortSignal): Promise<OfferPlanData> {
  return apiFetch<OfferPlanData>(planPath(offerId), { signal });
}

export const offerPlanQueryOptions = (offerId: number) =>
  queryOptions({
    queryKey: ['sales', 'offers', offerId, 'plan'],
    queryFn: ({ signal }) => getOfferPlan(offerId, signal),
  });

/** PUT replaces the whole plan, lines in display order. */
export function saveOfferPlan(offerId: number, plan: OfferPlanInput): Promise<OfferPlanData> {
  return apiFetch<OfferPlanData>(planPath(offerId), { method: 'PUT', body: plan });
}

export const offerPlanLinksQueryOptions = (offerId: number) =>
  queryOptions({
    queryKey: ['sales', 'offers', offerId, 'plan', 'links'],
    queryFn: ({ signal }) => apiFetch<OfferPlanLink[]>(`${planPath(offerId)}shares/`, { signal }),
  });

export function issueOfferPlanLink(
  offerId: number,
  {
    days,
    language,
    hidden = [],
    dates = 'day',
    view = 'gantt',
  }: {
    days: number;
    language: OfferPlanLang;
    hidden?: OfferPlanLinkField[];
    dates?: OfferPlanDateMode;
    view?: OfferPlanView;
  },
): Promise<OfferPlanLink> {
  return apiFetch<OfferPlanLink>(`${planPath(offerId)}share/`, {
    method: 'POST',
    body: { expires_in_days: days, language, hidden, dates, view },
  });
}

export function revokeOfferPlanLink(offerId: number, token: string): Promise<unknown> {
  return apiFetch(`${planPath(offerId)}share/${encodeURIComponent(token)}/`, { method: 'DELETE' });
}

/** The customer page's address for a token. */
export function offerPlanShareUrl(token: string): string {
  return `${window.location.origin}/sales/offer-plan/?share=${encodeURIComponent(token)}`;
}

/** The office preview (signed in): the saved plan, printable. */
export function offerPlanPreviewUrl(offerId: number): string {
  return `${window.location.origin}/sales/offer-plan/?offer=${offerId}`;
}

/** GET /sales/offer-plan/shared/{token}/: plain fetch, never apiFetch, so
 *  the customer's page cannot bounce to the login screen. */
export async function getSharedOfferPlan(
  token: string,
  { lang, signal }: { lang?: string | null; signal?: AbortSignal } = {},
): Promise<SharedOfferPlan> {
  const response = await fetch(
    `${backendBase}/sales/offer-plan/shared/${encodeURIComponent(token)}/`,
    {
      headers: { Accept: 'application/json' },
      signal,
    },
  );
  if (response.status === 404) {
    throw new Error(
      lang === 'en'
        ? 'This link was not found or has expired.'
        : 'Bu bağlantı bulunamadı ya da süresi dolmuş.',
    );
  }
  if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
  return (await response.json()) as SharedOfferPlan;
}
