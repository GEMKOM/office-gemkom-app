import { dmyParts, formatDMY, maskDMY, parseDMY } from '@/lib/dateEntry';

/**
 * What a date field shows (gg/aa/yyyy, with ss:dd for a date and time) and the
 * value it stands for: `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, as a native date or
 * datetime-local input gives. '' is no date. Day first, whatever the browser.
 */
export interface DateEntry {
  placeholder: string;
  /** A value as the field's text; '' for none. */
  format: (value: string) => string;
  /** The text while it is typed: separators are put in between the digits. */
  mask: (text: string) => string;
  /** Text to value: '' when emptied, null when it is no real date. */
  parse: (text: string) => string | null;
  /** Every digit is there. Short forms (3/4/26) read as a date too, but may be on
   *  the way to another one: "3/04/2026" while 15 is typed over with 31. */
  whole: RegExp;
}

const SEP = '/';
const digits = (text: string) => text.replace(/\D/g, '');

/** A mistyped year (0026, 0206) is no date. */
function parseDay(text: string): string | null {
  const value = parseDMY(text);
  return value && value < '1900' ? null : value;
}

const ISO_START = /^\s*(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/;

export const dateEntry: DateEntry = {
  placeholder: 'gg/aa/yyyy',
  format: (value) => formatDMY(value, SEP),
  mask: (text) => maskDMY(ISO_START.exec(text)?.[1] ?? text, SEP),
  parse: parseDay,
  whole: /^\d{2}\D\d{2}\D\d{4}$/,
};

function maskTime(text: string): string {
  const typed = /^(\d*)[:.](.*)$/.exec(text.trim());
  if (typed) return `${typed[1]!.slice(0, 2)}:${digits(typed[2]!).slice(0, 2)}`;
  // No hour starts with 3 to 9: 930 is 09:30.
  const d = digits(text).replace(/^(?=[3-9])/, '0');
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2, 4)}` : d;
}

export const dateTimeEntry: DateEntry = {
  placeholder: 'gg/aa/yyyy ss:dd',
  format: (value) => {
    const iso = ISO_START.exec(value);
    return iso?.[2] ? `${formatDMY(iso[1], SEP)} ${iso[2]}` : '';
  },
  mask: (text) => {
    const iso = ISO_START.exec(text);
    if (iso) return [formatDMY(iso[1], SEP), iso[2]].filter(Boolean).join(' ');
    const [, day = '', gap = '', time = ''] = /^\s*(\S*)(\s*)(.*)$/.exec(text) ?? [];
    // Digits typed on after the year are the time.
    const spill = (dmyParts(day)[2] ?? '').slice(4);
    const rest = maskTime(spill + time);
    const masked = maskDMY(day, SEP);
    if (rest) return `${masked} ${rest}`;
    return gap && /\d{4}$/.test(masked) ? `${masked} ` : masked;
  },
  parse: (text) => {
    const trimmed = text.trim();
    if (!trimmed) return '';
    const m = /^(\S+)\s+(\d{1,2}):(\d{2})$/.exec(trimmed);
    const day = m && parseDay(m[1]!);
    if (!m || !day || Number(m[2]) > 23 || Number(m[3]) > 59) return null;
    return `${day}T${m[2]!.padStart(2, '0')}:${m[3]}`;
  },
  whole: /^\d{2}\D\d{2}\D\d{4} \d{2}:\d{2}$/,
};
