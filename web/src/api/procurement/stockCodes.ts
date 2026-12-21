/**
 * Stock codes are searched from the left, the whole typed code at once
 * ("0010 0323" finds the codes that begin with it; spaces optional, case
 * ignored). Sayım goes further: the code read off the material must be typed
 * in full, and only the one card with exactly that code can be picked.
 */

/** Why an exact-code lookup gave a card or not (the backend's `status`). */
export type CodeStatus =
  /** Exactly one card has this code. */
  | 'found'
  /** No card has it yet; longer codes start with it: type the rest. */
  | 'partial'
  /** No card has or starts with this code. */
  | 'none'
  /** The card exists but is not one of these (e.g. a plate code on Stok Kartları). */
  | 'excluded'
  /** Two cards fit the typed code (spaces read two ways). */
  | 'ambiguous';

export interface CodeLookup<T> {
  status: CodeStatus;
  /** The card when `status` is 'found', else null: nothing else can be picked. */
  card: T | null;
}

/** The typed code as looked up: spaces collapsed, trimmed, upper-case. */
export function normalizeCode(text: string): string {
  return text.split(/\s+/).filter(Boolean).join(' ').toLocaleUpperCase('en-US');
}

export const CODE_MESSAGES: Record<Exclude<CodeStatus, 'found' | 'excluded'>, string> = {
  partial: 'Kodu tam girin',
  none: 'Bu kodda malzeme yok',
  ambiguous: 'Bu kod birden fazla malzemeye uyuyor: kodu tam girin',
};
