import { isApiError } from '@/api/client';
import { countErrorMessage } from '@/api/warehouse/counts';

/** How an amount is typed: both marks are the decimal comma, three decimals. */
export const AMOUNT_FIELD = {
  min: 0,
  decimalScale: 3,
  decimalSeparator: ',',
  allowedDecimalSeparators: [',', '.'],
  hideControls: true,
  // On, leaving the field turns "1.500" into 1.5 and isAmbiguousAmount misses it.
  trimLeadingZeroesOnBlur: false,
};

/**
 * "1.500" and "1,500" read two ways: one and a half, or one thousand five
 * hundred. The field takes both marks as the decimal comma, so an amount with
 * exactly three decimals is asked again instead of guessed ("0,125" is clear,
 * and so is 1,875 when at most `max` can be meant).
 */
export function isAmbiguousAmount(value: string | number, max = Infinity): boolean {
  if (Number(String(value).replace(/[.,]/, '')) > max) return false;
  return /^0*[1-9]\d{0,2}[.,]\d{3}$/.test(String(value));
}

export function ambiguousAmountMessage(name: string, value: string | number): string {
  const [whole, rest] = String(value).split(/[.,]/);
  return `${name}: miktar ${whole}${rest} mı, ${whole},${rest} mı anlaşılmıyor. Binlik için nokta koymadan yazın (${whole}${rest}); küsuratı en fazla iki hane yazın.`;
}

/** No answer (connection lost) or a broken one: it may have been booked. */
export function isUnanswered(error: unknown): boolean {
  return !isApiError(error) || error.status >= 500;
}

/**
 * The message of a save that failed. Without an answer (connection lost, server
 * down) it may have been booked all the same: say so, and what to do.
 */
export function saveErrorMessage(error: unknown, fallback: string, lost: string): string {
  if (isUnanswered(error)) return lost;
  return countErrorMessage(error, fallback);
}
