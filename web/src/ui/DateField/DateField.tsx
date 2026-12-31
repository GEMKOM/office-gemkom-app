import { ActionIcon, Popover, TextInput, type TextInputProps } from '@mantine/core';
import { DatePicker } from '@mantine/dates';
import { useUncontrolled } from '@mantine/hooks';
import dayjs from 'dayjs';
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { FaIcon } from '../FaIcon';
import { notify } from '../notify';
import { dateEntry, dateTimeEntry, type DateEntry } from './entry';

export interface DateFieldProps extends Omit<
  TextInputProps,
  'type' | 'value' | 'defaultValue' | 'onChange' | 'rightSection' | 'placeholder'
> {
  /** `YYYY-MM-DD` ('' or null: none); `YYYY-MM-DDTHH:MM` on a DateTimeField. */
  value?: string | null;
  defaultValue?: string;
  /** The new value, '' when emptied. Never called with half a date. */
  onChange?: (value: string) => void;
  /** First and last day that can be picked or typed (`YYYY-MM-DD`). */
  minDate?: string;
  maxDate?: string;
  /** A birth date: not after today, and a short year is 19xx where 20xx is still to come. */
  birth?: boolean;
}

/**
 * The click whose press has just taken the focus out of a field with no real
 * date in it: Kaydet must not go on with the date put back, as Enter does not.
 */
function dropThisClick() {
  const stop = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  document.addEventListener('click', stop, { capture: true, once: true });
  document.addEventListener(
    'mouseup',
    () => setTimeout(() => document.removeEventListener('click', stop, { capture: true })),
    { capture: true, once: true },
  );
}

/** On a phone the focus would bring its keyboard up over the calendar. */
const byTouch = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;

const today = () => dayjs().format('YYYY-MM-DD');

function EntryField({
  entry,
  value,
  defaultValue,
  onChange,
  minDate,
  maxDate: lastDay,
  birth,
  onBlur,
  onFocus,
  onKeyDown,
  disabled,
  readOnly,
  ...rest
}: DateFieldProps & { entry: DateEntry }) {
  const maxDate = birth ? today() : lastDay;
  const [current, setCurrent] = useUncontrolled({
    value: value === null ? '' : value,
    defaultValue,
    finalValue: '',
    onChange,
  });
  // The text being typed. A value set from outside (neither the one it stands
  // for nor the one before it) wins over it. `start` is what the field held
  // when the typing began, which comes back when it ends in no date.
  const [draft, setDraft] = useState<{
    text: string;
    value: string;
    from: string;
    start: string;
  } | null>(null);
  const [opened, setOpened] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const typing = draft && (draft.value === current || draft.from === current) ? draft : null;
  const text = typing ? typing.text : entry.format(current);

  // Whether a mouse (or finger) press is what takes the focus away.
  const pressing = useRef(false);
  const dirty = draft !== null;
  useEffect(() => {
    if (!dirty) return;
    const down = () => {
      pressing.current = true;
    };
    const up = () => {
      pressing.current = false;
    };
    document.addEventListener('mousedown', down, true);
    document.addEventListener('mouseup', up, true);
    return () => {
      up();
      document.removeEventListener('mousedown', down, true);
      document.removeEventListener('mouseup', up, true);
    };
  }, [dirty]);

  // The calendar's own click-outside would count its button as outside, close
  // on the press and have the click open it again.
  const dropdown = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!opened) return;
    const press = (event: Event) => {
      const at = event.target as Node;
      if (input.current?.parentElement?.contains(at) || dropdown.current?.contains(at)) return;
      setOpened(false);
    };
    document.addEventListener('mousedown', press, true);
    document.addEventListener('touchstart', press, true);
    return () => {
      document.removeEventListener('mousedown', press, true);
      document.removeEventListener('touchstart', press, true);
    };
  }, [opened]);

  const read = (typed: string) => {
    let next = entry.parse(typed);
    if (!next) return next;
    if (birth && next > today())
      next = entry.parse(typed.trim().replace(/(\D)(\d{2})$/, '$119$2')) ?? next;
    const day = next.slice(0, 10);
    return (minDate && day < minDate) || (maxDate && day > maxDate) ? null : next;
  };

  const type = (typed: string) => {
    const next = typed.trim() && !entry.whole.test(typed) ? null : read(typed);
    setDraft({
      text: typed,
      value: next ?? current,
      from: current,
      start: typing ? typing.start : current,
    });
    if (next !== null && next !== current) setCurrent(next);
  };

  /** Typing is over. False when the text was no date: the last one is back. */
  const settle = (): boolean => {
    if (draft) setDraft(null);
    if (!typing) return true;
    const next = read(typing.text);
    if (next === null) {
      if (typing.start !== current) setCurrent(typing.start);
      notify.warning(
        `"${typing.text.trim()}" geçerli bir tarih değil (${entry.placeholder}). Tarih değiştirilmedi.`,
      );
      return false;
    }
    if (next !== current) setCurrent(next);
    return true;
  };

  const pick = (day: string | null) => {
    if (!day) return;
    setOpened(false);
    let next = day;
    if (entry === dateTimeEntry) {
      const time = / (\d{1,2}:\d{2})$/.exec(text)?.[1];
      if (!time) {
        // The day goes in, the time is typed on.
        type(`${entry.mask(day)} `);
        input.current?.focus();
        return;
      }
      next = `${day}T${time.padStart(5, '0')}`;
    }
    setDraft(null);
    if (next !== current) setCurrent(next);
    if (!byTouch()) input.current?.focus();
  };

  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (opened && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpened(false);
      return;
    }
    if (event.altKey && event.key === 'ArrowDown' && !readOnly) {
      event.preventDefault();
      setOpened(true);
      return;
    }
    // Enter saves the form (or the table cell) with what is typed so far.
    if ((event.key === 'Enter' || event.key === 'Tab') && !settle() && event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    onKeyDown?.(event);
  };

  const day = current.slice(0, 10);
  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      closeOnClickOutside={false}
      position="bottom-end"
      shadow="md"
      trapFocus={false}
      returnFocus={false}
      withinPortal
    >
      <Popover.Target>
        <TextInput
          autoComplete="off"
          inputMode="numeric"
          {...rest}
          ref={input}
          disabled={disabled}
          readOnly={readOnly}
          placeholder={readOnly ? undefined : entry.placeholder}
          value={text}
          onChange={(event) => {
            const el = event.currentTarget;
            // Mid-text the caret would jump, so separators go in only at the end.
            const atEnd = el.selectionStart === null || el.selectionStart === el.value.length;
            type(atEnd ? entry.mask(el.value) : el.value);
          }}
          onFocus={onFocus}
          onBlur={(event: FocusEvent<HTMLInputElement>) => {
            const pressed = pressing.current;
            if (!settle() && pressed) dropThisClick();
            setOpened(false);
            onBlur?.(event);
          }}
          onKeyDown={keyDown}
          // The window around it stays open when Escape closes the calendar.
          data-mantine-stop-propagation={opened || undefined}
          rightSection={
            readOnly ? undefined : (
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                tabIndex={-1}
                disabled={disabled}
                aria-label="Takvimi aç"
                // Focus stays in the field, so opening is no blur.
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => {
                  event.stopPropagation();
                  if (!byTouch()) input.current?.focus();
                  setOpened((was) => !was);
                }}
              >
                <FaIcon icon="far fa-calendar" />
              </ActionIcon>
            )
          }
        />
      </Popover.Target>
      <Popover.Dropdown
        ref={dropdown}
        p="sm"
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => event.stopPropagation()}
      >
        <DatePicker
          value={day || null}
          defaultDate={day || undefined}
          minDate={minDate}
          maxDate={maxDate}
          onChange={pick}
        />
      </Popover.Dropdown>
    </Popover>
  );
}

/**
 * A date, typed or picked, always gg/aa/yyyy. Use it instead of
 * `<TextInput type="date">`, which follows the browser's language (an English
 * Chrome shows mm/dd/yyyy). Works with `form.getInputProps`.
 */
export function DateField(props: DateFieldProps) {
  return <EntryField entry={dateEntry} {...props} />;
}

/** A date with a time (24 hours), gg/aa/yyyy ss:dd; instead of `type="datetime-local"`. */
export function DateTimeField(props: DateFieldProps) {
  return <EntryField entry={dateTimeEntry} {...props} />;
}
