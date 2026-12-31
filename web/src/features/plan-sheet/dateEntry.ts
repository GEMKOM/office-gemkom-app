// The sheet's cells show gg.aa.yyyy, so its editors take the same form.
export { DATE_ENTRY_PLACEHOLDER, formatDMY, maskDateInput, maskDMY, parseDMY } from '@/lib/dateEntry';

export interface SelectOption {
  value: string;
  label: string;
}

/** Keep the current value in a <select> even when it is not in the editable
 *  list (blocked on a department row). Otherwise the browser picks the first
 *  option and a blur looks like a real edit. */
export function optionsWithCurrentValue(
  options: readonly SelectOption[] | null | undefined,
  currentValue: unknown,
): SelectOption[] {
  const opts = Array.isArray(options) ? options.slice() : [];
  if (
    currentValue != null &&
    String(currentValue) !== '' &&
    !opts.some((o) => String(o.value) === String(currentValue))
  ) {
    opts.unshift({ value: String(currentValue), label: String(currentValue) });
  }
  return opts;
}
