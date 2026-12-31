import { fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { renderWithProviders } from '@/test/render';
import { notify } from '../notify';
import { DateField, DateTimeField, type DateFieldProps } from './DateField';
import { dateEntry, dateTimeEntry } from './entry';

const pad = (n: number) => String(n).padStart(2, '0');

describe('what is typed is the day first', () => {
  it('every day and month up to 12 keeps its place, there and back', () => {
    for (let month = 1; month <= 12; month += 1)
      for (let day = 1; day <= 12; day += 1) {
        const iso = `2026-${pad(month)}-${pad(day)}`;
        const shown = `${pad(day)}/${pad(month)}/2026`;
        expect(dateEntry.format(iso)).toBe(shown);
        expect(dateEntry.parse(shown)).toBe(iso);
        expect(dateEntry.parse(dateEntry.mask(`${pad(day)}${pad(month)}2026`))).toBe(iso);
        expect(dateTimeEntry.format(`${iso}T07:05`)).toBe(`${shown} 07:05`);
        expect(dateTimeEntry.parse(`${shown} 07:05`)).toBe(`${iso}T07:05`);
      }
  });

  it('takes other separators, a short year and a pasted ISO date', () => {
    expect(dateEntry.parse(dateEntry.mask('3.4.2026'))).toBe('2026-04-03');
    expect(dateEntry.parse(dateEntry.mask('3-4-26'))).toBe('2026-04-03');
    expect(dateEntry.mask('2026-04-03')).toBe('03/04/2026');
    expect(dateEntry.mask('2026-04-03T10:00:00Z')).toBe('03/04/2026');
  });

  it('refuses what is no date', () => {
    for (const text of ['31/04/2026', '29/02/2026', '12/25/2026', '01/02', '01/02/0026', 'abc'])
      expect(dateEntry.parse(text)).toBeNull();
    for (const text of ['01/02/2026', '01/02/2026 24:00', '01/02/2026 10:60', '01/02/2026 1'])
      expect(dateTimeEntry.parse(text)).toBeNull();
    expect(dateEntry.parse(' ')).toBe('');
  });

  it('puts the separators in while a date and time is typed', () => {
    let text = '';
    const steps = [...'030420261430'].map((key) => (text = dateTimeEntry.mask(text + key)));
    expect(steps.at(3)).toBe('03/04');
    expect(steps.at(7)).toBe('03/04/2026');
    expect(steps.at(8)).toBe('03/04/2026 1');
    expect(steps.at(-1)).toBe('03/04/2026 14:30');
    expect(dateTimeEntry.mask('03/04/2026 930')).toBe('03/04/2026 09:30');
    expect(dateTimeEntry.mask('03/04/2026 9:30')).toBe('03/04/2026 9:30');
    expect(dateTimeEntry.mask('03/04/2026 ')).toBe('03/04/2026 ');
  });
});

function Host({
  field: Field = DateField,
  start = '',
  onChange,
  ...props
}: DateFieldProps & { field?: typeof DateField; start?: string }) {
  const [value, setValue] = useState(start);
  return (
    <form
      aria-label="form"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit?.(event as never);
      }}
    >
      <Field
        label="Tarih"
        value={value}
        onChange={(next) => {
          onChange?.(next);
          setValue(next);
        }}
        {...props}
      />
      <output>{value}</output>
      <button type="button" onClick={() => setValue('2026-01-02')}>
        Dışarıdan
      </button>
    </form>
  );
}
const field = () => screen.getByLabelText('Tarih');
const typeIn = (text: string) => fireEvent.change(field(), { target: { value: text } });
const saved = () => screen.getByRole('status').textContent;

beforeEach(() => {
  vi.spyOn(notify, 'warning').mockImplementation(() => undefined as never);
});
afterEach(() => {
  vi.restoreAllMocks();
});

it('shows gg/aa/yyyy and gives the value back as YYYY-MM-DD', () => {
  renderWithProviders(<Host start="2026-04-03" />);
  expect(field()).toHaveValue('03/04/2026');
  expect(field()).toHaveAttribute('placeholder', 'gg/aa/yyyy');
  typeIn('05/06/2026');
  expect(saved()).toBe('2026-06-05');
});

it('says nothing while a date is half typed, not even the year 2020 on the way to 2026', () => {
  const onChange = vi.fn();
  renderWithProviders(<Host onChange={onChange} />);
  for (const text of ['0', '01/0', '01/02', '01/02/2', '01/02/20', '01/02/202']) typeIn(text);
  expect(onChange).not.toHaveBeenCalled();
  typeIn('01/02/2026');
  expect(onChange.mock.calls).toEqual([['2026-02-01']]);
});

it('typing 31 over the day of a full date never passes on the 3rd', () => {
  const onChange = vi.fn();
  renderWithProviders(<Host start="2026-04-15" onChange={onChange} />);
  for (const text of ['/04/2026', '3/04/2026', '31/04/2026']) typeIn(text);
  fireEvent.blur(field());
  expect(onChange).not.toHaveBeenCalled();
  expect(field()).toHaveValue('15/04/2026');
});

it('typing 25 over the hour never passes on 02', () => {
  const onChange = vi.fn();
  renderWithProviders(<Host field={DateTimeField} start="2026-04-15T14:30" onChange={onChange} />);
  for (const text of ['15/04/2026 :30', '15/04/2026 2:30', '15/04/2026 25:30']) typeIn(text);
  fireEvent.blur(field());
  expect(onChange).not.toHaveBeenCalled();
  expect(field()).toHaveValue('15/04/2026 14:30');
});

it('a click that leaves an impossible date does not save; the next one does', () => {
  const onClick = vi.fn();
  renderWithProviders(
    <>
      <Host start="2026-12-31" />
      <button onClick={onClick}>Kaydet</button>
    </>,
  );
  const click = () => {
    const button = screen.getByText('Kaydet');
    fireEvent.mouseDown(button);
    fireEvent.blur(field());
    fireEvent.mouseUp(button);
    fireEvent.click(button);
  };
  typeIn('31/11/2026');
  click();
  expect(onClick).not.toHaveBeenCalled();
  expect(notify.warning).toHaveBeenCalled();
  click();
  expect(onClick).toHaveBeenCalledTimes(1);
});

it('a birth date takes a short year from the last century, and no day to come', () => {
  renderWithProviders(<Host birth />);
  typeIn('15/03/85');
  fireEvent.blur(field());
  expect(saved()).toBe('1985-03-15');
  typeIn('15/03/05');
  fireEvent.blur(field());
  expect(saved()).toBe('2005-03-15');
  typeIn('15/03/2085');
  fireEvent.blur(field());
  expect(saved()).toBe('2005-03-15');
});

it('completes a short year when left, and empties', () => {
  renderWithProviders(<Host start="2026-04-03" />);
  typeIn('01/02/27');
  fireEvent.blur(field());
  expect(field()).toHaveValue('01/02/2027');
  expect(saved()).toBe('2027-02-01');
  typeIn('');
  expect(saved()).toBe('');
  expect(field()).toHaveValue('');
});

it('puts the last date back, and says so, when what was typed is no date', () => {
  renderWithProviders(<Host start="2026-04-03" />);
  typeIn('31/04/2026');
  expect(saved()).toBe('2026-04-03');
  fireEvent.blur(field());
  expect(field()).toHaveValue('03/04/2026');
  expect(notify.warning).toHaveBeenCalledWith(expect.stringContaining('"31/04/2026"'));
});

it('Enter with no real date does not go on to save the form', () => {
  const onKeyDown = vi.fn();
  renderWithProviders(<Host start="2026-04-03" onKeyDown={onKeyDown} />);
  typeIn('31/04/2026');
  expect(fireEvent.keyDown(field(), { key: 'Enter' })).toBe(false);
  expect(onKeyDown).not.toHaveBeenCalled();
  typeIn('01/05/26');
  expect(fireEvent.keyDown(field(), { key: 'Enter' })).toBe(true);
  expect(saved()).toBe('2026-05-01');
});

it('a value set from outside wins over what was typed', () => {
  renderWithProviders(<Host start="2026-04-03" />);
  typeIn('05/06/2026');
  fireEvent.click(screen.getByText('Dışarıdan'));
  expect(field()).toHaveValue('02/01/2026');
});

it('can be cleared to type anew where the page does not take an empty date', () => {
  const setDate = vi.fn();
  renderWithProviders(
    <DateField label="Tarih" value="2026-04-03" onChange={(next) => next && setDate(next)} />,
  );
  typeIn('');
  expect(field()).toHaveValue('');
  fireEvent.blur(field());
  expect(field()).toHaveValue('03/04/2026');
  expect(setDate).not.toHaveBeenCalled();
});

it('picks a day from the calendar, and Escape closes only the calendar', async () => {
  renderWithProviders(<Host start="2026-04-03" />);
  fireEvent.click(screen.getByRole('button', { name: 'Takvimi aç' }));
  const calendar = await screen.findByRole('dialog');
  expect(field()).toHaveAttribute('data-mantine-stop-propagation', 'true');
  fireEvent.click(within(calendar).getByLabelText('9 April 2026'));
  expect(saved()).toBe('2026-04-09');
  expect(field()).toHaveValue('09/04/2026');

  fireEvent.click(screen.getByRole('button', { name: 'Takvimi aç' }));
  expect(field()).toHaveAttribute('data-mantine-stop-propagation', 'true');
  fireEvent.keyDown(field(), { key: 'Escape' });
  expect(field()).not.toHaveAttribute('data-mantine-stop-propagation');
});

it('the calendar button closes the calendar too, and so does a press elsewhere', async () => {
  renderWithProviders(<Host start="2026-04-03" />);
  const isOpen = () => field().hasAttribute('data-mantine-stop-propagation');
  const press = (target: Element) => {
    fireEvent.touchStart(target);
    fireEvent.mouseDown(target);
    fireEvent.mouseUp(target);
    fireEvent.click(target);
  };
  const button = screen.getByRole('button', { name: 'Takvimi aç' });
  press(button.firstElementChild!);
  expect(isOpen()).toBe(true);
  press(await screen.findByRole('dialog'));
  expect(isOpen()).toBe(true);
  press(button.firstElementChild!);
  expect(isOpen()).toBe(false);
  press(button);
  press(document.body);
  expect(isOpen()).toBe(false);
});

it('emptied and then typed wrong: the date from before the typing comes back', () => {
  renderWithProviders(<Host start="2026-12-01" />);
  typeIn('');
  typeIn('31/11/2026');
  fireEvent.blur(field());
  expect(saved()).toBe('2026-12-01');
  expect(field()).toHaveValue('01/12/2026');
});

it('refuses a typed day outside the allowed ones', () => {
  renderWithProviders(<Host start="2026-04-03" maxDate="2026-04-10" />);
  typeIn('11/04/2026');
  expect(saved()).toBe('2026-04-03');
  typeIn('10/04/2026');
  expect(saved()).toBe('2026-04-10');
});

it('a date and time: the picked day keeps the time', async () => {
  renderWithProviders(<Host field={DateTimeField} start="2026-04-03T14:30" />);
  expect(field()).toHaveValue('03/04/2026 14:30');
  fireEvent.click(screen.getByRole('button', { name: 'Takvimi aç' }));
  fireEvent.click(within(await screen.findByRole('dialog')).getByLabelText('9 April 2026'));
  expect(saved()).toBe('2026-04-09T14:30');
});

it('a date and time: with no time yet, the picked day waits for it', async () => {
  renderWithProviders(<Host field={DateTimeField} />);
  fireEvent.click(screen.getByRole('button', { name: 'Takvimi aç' }));
  const buttons = within(await screen.findByRole('dialog')).getAllByLabelText(/^12 /);
  fireEvent.click(buttons[0]!);
  expect(saved()).toBe('');
  expect((field() as HTMLInputElement).value).toMatch(/^12\/\d{2}\/\d{4} $/);
});

it('read only: the date without a calendar', () => {
  renderWithProviders(<Host start="2026-04-03" readOnly />);
  expect(field()).toHaveValue('03/04/2026');
  expect(screen.queryByRole('button', { name: 'Takvimi aç' })).toBeNull();
});
