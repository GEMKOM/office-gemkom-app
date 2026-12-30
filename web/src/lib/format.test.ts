import {
  barMetres,
  barMetresProblem,
  metresToMm,
  mmToMetres,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatQuantity,
  quantityString,
  round3,
} from './format';

// Intl output may use narrow no-break spaces; compare on plain spaces.
const plain = (s: string) => s.replace(/\s/g, ' ');

describe('format', () => {
  it('returns "-" for empty values', () => {
    for (const fn of [formatDate, formatDateTime, formatNumber, formatCurrency, formatPercent]) {
      expect(fn(null)).toBe('-');
      expect(fn(undefined)).toBe('-');
    }
  });

  it('formats dates like toLocaleDateString("tr-TR")', () => {
    expect(formatDate('2026-10-30')).toBe('30.10.2026');
    expect(formatDateTime(new Date(2026, 9, 30, 14, 5))).toBe('30.10.2026 14:05');
  });

  it('formats numbers, money and percents in tr-TR', () => {
    expect(formatNumber(1234567.5)).toBe('1.234.567,5');
    expect(formatNumber('1234.5', 2)).toBe('1.234,50');
    expect(plain(formatCurrency(1234.5))).toBe('₺1.234,50');
    expect(plain(formatCurrency('99', 'EUR'))).toBe('€99,00');
    expect(formatPercent(41.44)).toBe('41,4%');
  });

  it('keeps material quantities to 3 decimals', () => {
    expect(round3(0.045)).toBe(0.045);
    expect(round3(0.045 * 3)).toBe(0.135);
    expect(round3(1.0005)).toBe(1.001);
    expect(round3(0.0444)).toBe(0.044);
    expect(quantityString(0.045)).toBe('0.045');
    expect(quantityString(2)).toBe('2.000');
    expect(formatQuantity(0.045)).toBe('0,045');
    expect(formatQuantity('2.000')).toBe('2');
    expect(formatQuantity(1234.5)).toBe('1.234,5');
    expect(formatQuantity(0.0456)).toBe('0,046');
    expect(formatQuantity(null)).toBe('-');
  });

  it('reads bar lengths (stored in mm) in metres', () => {
    expect(barMetres(6000)).toBe('6 m');
    expect(barMetres('2500.0')).toBe('2,5 m');
    expect(barMetres(750)).toBe('0,75 m');
    expect(barMetres(12000)).toBe('12 m');
    expect(barMetres(null)).toBe('-');
    expect(mmToMetres('2500.0')).toBe(2.5);
    expect(mmToMetres('')).toBe('');
  });

  it('turns metres typed for a bar into whole mm', () => {
    expect(metresToMm(2.5)).toBe(2500);
    expect(metresToMm('2,5')).toBe(2500);
    expect(metresToMm(0.7506)).toBe(751);
    expect(metresToMm('')).toBe('');
    expect(metresToMm('abc')).toBe('');
  });
});

describe('barMetresProblem', () => {
  it('says what was probably meant when mm is typed in metres', () => {
    expect(barMetresProblem(6000)).toBe(
      'Boy 6000 m olamaz; en fazla 20 m girilebilir. Boy metre girilir: 6000 mm ise 6 yazın.',
    );
    expect(barMetresProblem('2010')).toContain('2010 mm ise 2,01 yazın');
    expect(barMetresProblem(60)).toBe('Boy 60 m olamaz; en fazla 20 m girilebilir.');
  });

  it('takes a coil on a card whose name says KANGAL, up to 200 m', () => {
    for (const name of ['8*1 BAKIR BORU (KANGAL)', '12 mm nervürlü kangal inşaat demiri']) {
      for (const v of [48, '51', 100, '100,0', 200]) {
        expect(barMetresProblem(v, name)).toBeUndefined();
      }
      expect(barMetresProblem(6000, name)).toBe(
        'Boy 6000 m olamaz; en fazla 200 m girilebilir. Boy metre girilir: 6000 mm ise 6 yazın.',
      );
      expect(barMetresProblem('200,1', name)).toContain('en fazla 200 m girilebilir');
    }
  });

  it('keeps the bar limit on any other card and says what a coil needs', () => {
    const hint = 'Kangal ise stok kartının adında "KANGAL" yazmalı.';
    expect(barMetresProblem(20, '8*1 BAKIR BORU')).toBeUndefined();
    expect(barMetresProblem(60, '8*1 BAKIR BORU')).toBe(
      `Boy 60 m olamaz; en fazla 20 m girilebilir. ${hint}`,
    );
    expect(barMetresProblem(100, '')).toBe(
      `Boy 100 m olamaz; en fazla 20 m girilebilir. Boy metre girilir: 100 mm ise 0,1 yazın. ${hint}`,
    );
    // Longer than any coil: renaming the card would not help.
    expect(barMetresProblem(6000, '8*1 BAKIR BORU')).toBe(
      'Boy 6000 m olamaz; en fazla 20 m girilebilir. Boy metre girilir: 6000 mm ise 6 yazın.',
    );
    // No card known (a cutting plan's bar): the bar limit, no hint.
    expect(barMetresProblem(100)).toBe(
      'Boy 100 m olamaz; en fazla 20 m girilebilir. Boy metre girilir: 100 mm ise 0,1 yazın.',
    );
    expect(barMetresProblem(100, null)).toBe(barMetresProblem(100));
  });

  it('takes real lengths and unfinished input', () => {
    for (const v of ['', null, undefined, '-', '2,5', 0.045, 12, 16, 20]) {
      expect(barMetresProblem(v)).toBeUndefined();
    }
  });
});
