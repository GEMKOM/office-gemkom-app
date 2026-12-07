import { formatPlanDate, formatWeek, isoWeek, weeksSpanned } from './planDates';

describe('offer plan dates', () => {
  it('numbers ISO weeks across year ends', () => {
    expect(isoWeek('2027-01-04')).toEqual({ week: 1, year: 2027 });
    expect(isoWeek('2027-01-01')).toEqual({ week: 53, year: 2026 });
    expect(isoWeek('2029-12-31')).toEqual({ week: 1, year: 2030 });
    expect(isoWeek('2027-08-12')).toEqual({ week: 32, year: 2027 });
  });

  it('writes a week short or long in either language', () => {
    expect(formatWeek('2027-08-12', 'en')).toBe("W32 '27");
    expect(formatWeek('2027-08-12', 'tr')).toBe("H32 '27");
    expect(formatWeek('2027-08-12', 'en', true)).toBe('Week 32, 2027');
    expect(formatWeek('2027-08-12', 'tr', true)).toBe('2027, 32. hafta');
  });

  it('keeps days in day mode', () => {
    expect(formatPlanDate('2027-08-12', 'day', 'en')).toBe('12.08.2027');
    expect(formatPlanDate(null, 'week', 'en')).toBe('—');
  });

  it('counts the calendar weeks a span touches', () => {
    expect(weeksSpanned('2027-08-09', '2027-08-13')).toBe(1);
    expect(weeksSpanned('2027-08-13', '2027-08-16')).toBe(2);
    expect(weeksSpanned('2027-08-09', '2027-11-12')).toBe(14);
  });
});
