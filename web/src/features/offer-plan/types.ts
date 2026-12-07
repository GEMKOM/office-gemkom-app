// The sales offer's manufacturing plan (backend sales/offer_plan.py): what the
// Plan tab edits and what the customer's link shows.
import type { SheetHoliday } from '@/features/plan-sheet/types';

export type OfferPlanKind = 'phase' | 'task' | 'milestone';
export type OfferPlanLang = 'tr' | 'en';
/** How a share link writes dates: days, or only calendar weeks. */
export type OfferPlanDateMode = 'day' | 'week';
/** What the customer's page opens with: table + Gantt, or the table alone. */
export type OfferPlanView = 'gantt' | 'table';
/** What a share link can keep from the customer (backend LINK_FIELDS). */
export type OfferPlanLinkField = 'responsible' | 'start' | 'end' | 'duration' | 'note' | 'notes';

/** What the office picks when it makes a link. */
export interface OfferPlanLinkOptions {
  language?: OfferPlanLang;
  hidden?: OfferPlanLinkField[];
  dates?: OfferPlanDateMode;
  view?: OfferPlanView;
}

/** One line. `key` is the server id as a string, or a new line's own key
 *  until it is saved; `parent_key` points at a phase written above it. */
export interface OfferPlanTask {
  key: string;
  parent_key: string | null;
  kind: OfferPlanKind;
  name: string;
  start_date: string | null;
  end_date: string | null;
  responsible: string;
  note: string;
}

/** The offer as the plan's page shows it: never a price. */
export interface OfferPlanFace {
  offer_no: string;
  title: string;
  customer_name: string;
  customer_inquiry_ref?: string;
  delivery_date_requested: string | null;
}

export interface OfferPlanBody {
  notes: string;
  start: string | null;
  end: string | null;
  updated_at: string | null;
  tasks: OfferPlanTask[];
}

/** GET/PUT /sales/offers/{id}/plan/ */
export interface OfferPlanData {
  exists: boolean;
  title: string;
  notes: string;
  language: OfferPlanLang;
  updated_at: string | null;
  updated_by: string | null;
  tasks: OfferPlanTask[];
  offer: OfferPlanFace;
  plan: OfferPlanBody;
  holidays: SheetHoliday[];
}

/** What PUT takes. */
export interface OfferPlanInput {
  title: string;
  notes: string;
  language: OfferPlanLang;
  tasks: OfferPlanTask[];
}

export interface OfferPlanLink {
  token: string;
  offer_id: number;
  options: OfferPlanLinkOptions;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  view_count: number;
  last_viewed_at: string | null;
  active: boolean;
}

/** GET /sales/offer-plan/shared/{token}/ (no login). */
export interface SharedOfferPlan {
  link: {
    token: string;
    expires_at: string;
    language: OfferPlanLang;
    /** Left out by the server (older links: none). */
    hidden?: OfferPlanLinkField[];
    dates?: OfferPlanDateMode;
    view?: OfferPlanView;
  };
  offer: OfferPlanFace;
  plan: OfferPlanBody;
  holidays: SheetHoliday[];
}
