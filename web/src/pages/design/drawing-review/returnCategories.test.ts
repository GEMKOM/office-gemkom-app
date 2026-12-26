import { describe, expect, it } from 'vitest';
import { formatDuration, unansweredItems } from './checklist';
import {
  emptyReturnCategories,
  returnCategoryPayload,
  validateReturnCategories,
} from './returnCategories';

describe('return categories', () => {
  it('asks for cause, severity and where it was caught', () => {
    expect(validateReturnCategories(emptyReturnCategories())).toEqual({
      cause: 'Neden türü seçilmelidir',
      severity: 'Önem derecesi seçilmelidir',
      caught_at: 'Nerede fark edildiği seçilmelidir',
    });
  });

  it('asks for the error type only for a design error', () => {
    const base = { severity: 'low', caught_at: 'planning' };
    expect(
      validateReturnCategories(emptyReturnCategories({ ...base, cause: 'design_error' })),
    ).toEqual({ error_type: 'Hata türü seçilmelidir' });
    expect(
      validateReturnCategories(emptyReturnCategories({ ...base, cause: 'customer_change' })),
    ).toEqual({});
  });

  it('a revision the designer starts has no "caught at"', () => {
    const values = emptyReturnCategories({ cause: 'scope_change', severity: 'medium' });
    expect(validateReturnCategories(values, { withCaughtAt: false })).toEqual({});
    expect(
      returnCategoryPayload({ ...values, caught_at: 'site' }, { withCaughtAt: false }),
    ).toEqual({ cause: 'scope_change', severity: 'medium' });
  });

  it('sends only what was filled in, and the error type only with a design error', () => {
    expect(
      returnCategoryPayload(
        emptyReturnCategories({
          cause: 'customer_change',
          // Left over from an earlier choice of "Tasarım hatası".
          error_type: 'bom',
          severity: 'high',
          caught_at: 'manufacturing',
          estimated_cost_eur: 1250.5,
          hours_lost: '',
        }),
      ),
    ).toEqual({
      cause: 'customer_change',
      severity: 'high',
      caught_at: 'manufacturing',
      estimated_cost_eur: '1250.5',
    });
  });
});

describe('approval checklist', () => {
  it('lists the items still without an answer', () => {
    expect(unansweredItems({})).toHaveLength(6);
    expect(
      unansweredItems({
        dimensions: 'checked',
        tolerances: 'na',
        material: 'checked',
        bom: 'checked',
        weld_symbols: 'na',
      }),
    ).toEqual(['Karşı parçalarla uyum']);
  });

  it('writes the time from submission to a vote in plain units', () => {
    expect(formatDuration(null)).toBe('-');
    expect(formatDuration(0)).toBe('0 sn');
    expect(formatDuration(45)).toBe('45 sn');
    expect(formatDuration(120)).toBe('2 dk');
    expect(formatDuration(3 * 3600 + 20 * 60)).toBe('3 sa 20 dk');
    expect(formatDuration(2 * 86400 + 4 * 3600)).toBe('2 gün 4 sa');
  });
});
