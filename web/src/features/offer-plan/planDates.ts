// How the offer plan writes its dates: as days (12.05.2027) or, when a share
// link asks for it, only as calendar weeks (W20 '27). A week link's dates
// arrive from the server already cut to Monday / Friday, so the day itself
// never reaches the customer; this only writes them.
import { formatDMY } from '@/features/plan-sheet/dateEntry';
import type { OfferPlanDateMode, OfferPlanLang } from './types';

const DAY_MS = 86_400_000;

function utcDay(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
}

/** ISO 8601 week and its year (the week of 31.12.2029 is week 1 of 2030). */
export function isoWeek(iso: string): { week: number; year: number } {
  const date = utcDay(iso);
  const weekday = (date.getUTCDay() + 6) % 7; // Monday 0
  const thursday = new Date(date.getTime() + (3 - weekday) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(year, 0, 4));
  const firstMonday = firstThursday.getTime() - ((firstThursday.getUTCDay() + 6) % 7) * DAY_MS;
  return { week: Math.floor((thursday.getTime() - firstMonday) / (7 * DAY_MS)) + 1, year };
}

/** Short: "W20 '27" / "H20 '27"; long: "Week 20, 2027" / "2027, 20. hafta". */
export function formatWeek(iso: string, lang: OfferPlanLang, long = false): string {
  const { week, year } = isoWeek(iso);
  if (long) return lang === 'en' ? `Week ${week}, ${year}` : `${year}, ${week}. hafta`;
  return `${lang === 'en' ? 'W' : 'H'}${week} '${String(year).slice(2)}`;
}

/** A plan date as this page writes it. */
export function formatPlanDate(
  iso: string | null | undefined,
  mode: OfferPlanDateMode,
  lang: OfferPlanLang,
  long = false,
): string {
  if (!iso) return '—';
  return mode === 'week' ? formatWeek(iso, lang, long) : formatDMY(iso);
}

/** Calendar weeks a span touches, both ends counted. */
export function weeksSpanned(start: string, end: string): number {
  const monday = (iso: string) => {
    const d = utcDay(iso);
    return d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY_MS;
  };
  return Math.max(1, Math.round((monday(end) - monday(start)) / (7 * DAY_MS)) + 1);
}
