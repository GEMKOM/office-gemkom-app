// A viewer's column choice for the offer plan (hidden columns, dragged widths),
// kept in their own browser: the Plan tab and the customer page each have one.
// Storage can be missing or throw (private windows); the plan still shows.
import { useState } from 'react';
import { NO_COLUMN_PREFS, type PlanColumnPrefs } from './OfferPlanGrid';

export const COLUMN_PREFS_KEYS = {
  editor: 'gk.offerPlan.columns.editor',
  customer: 'gk.offerPlan.columns.customer',
} as const;

function read(key: string): PlanColumnPrefs {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return NO_COLUMN_PREFS;
    const parsed = JSON.parse(raw) as Partial<PlanColumnPrefs>;
    const hidden = Array.isArray(parsed.hidden)
      ? parsed.hidden.filter((f) => typeof f === 'string')
      : [];
    const widths: Record<string, number> = {};
    if (parsed.widths && typeof parsed.widths === 'object') {
      for (const [field, px] of Object.entries(parsed.widths)) {
        if (typeof px === 'number' && Number.isFinite(px) && px > 0) widths[field] = Math.round(px);
      }
    }
    return { hidden, widths };
  } catch {
    return NO_COLUMN_PREFS;
  }
}

export function usePlanColumnPrefs(
  key: string,
): [PlanColumnPrefs, (prefs: PlanColumnPrefs) => void] {
  const [prefs, setPrefs] = useState<PlanColumnPrefs>(() => read(key));
  const update = (next: PlanColumnPrefs) => {
    setPrefs(next);
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Not kept; this view still uses it.
    }
  };
  return [prefs, update];
}
