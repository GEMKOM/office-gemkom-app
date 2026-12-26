import { NumberInput, Select, SimpleGrid } from '@mantine/core';
import {
  CAUGHT_AT_OPTIONS,
  CAUSE_OPTIONS,
  DESIGN_ERROR,
  ERROR_TYPE_OPTIONS,
  SEVERITY_OPTIONS,
  type ReturnCategoryErrors,
  type ReturnCategoryValues,
} from './returnCategories';

interface Props {
  values: ReturnCategoryValues;
  errors?: ReturnCategoryErrors;
  onChange: (next: ReturnCategoryValues) => void;
  /** False where nobody else caught it: a revision the designer starts. */
  withCaughtAt?: boolean;
}

// The largest amounts the API stores (12 and 8 digits, two of them decimals).
// The fields refuse more instead of sending a number the API would refuse.
const MAX_COST_EUR = 9_999_999_999.99;
const MAX_HOURS_LOST = 999_999.99;

/**
 * Why a drawing comes back: cause, error type (design errors only), severity,
 * where it was caught, and what it cost if known. Every form that sends a
 * drawing back shows these, so the returns can be counted.
 */
export function ReturnCategoryFields({
  values,
  errors = {},
  onChange,
  withCaughtAt = true,
}: Props) {
  const set = (patch: Partial<ReturnCategoryValues>) => onChange({ ...values, ...patch });
  const isDesignError = values.cause === DESIGN_ERROR;
  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
      <Select
        label="Neden Türü"
        withAsterisk
        placeholder="Seçin"
        data={CAUSE_OPTIONS}
        value={values.cause || null}
        error={errors.cause}
        allowDeselect={false}
        onChange={(cause) =>
          set({
            cause: cause ?? '',
            // The error type only describes a design error.
            error_type: cause === DESIGN_ERROR ? values.error_type : '',
          })
        }
      />
      {isDesignError ? (
        <Select
          label="Hata Türü"
          withAsterisk
          placeholder="Seçin"
          data={ERROR_TYPE_OPTIONS}
          value={values.error_type || null}
          error={errors.error_type}
          allowDeselect={false}
          onChange={(error_type) => set({ error_type: error_type ?? '' })}
        />
      ) : null}
      <Select
        label="Önem Derecesi"
        withAsterisk
        placeholder="Seçin"
        data={SEVERITY_OPTIONS}
        value={values.severity || null}
        error={errors.severity}
        allowDeselect={false}
        onChange={(severity) => set({ severity: severity ?? '' })}
      />
      {withCaughtAt ? (
        <Select
          label="Nerede Fark Edildi"
          withAsterisk
          placeholder="Seçin"
          data={CAUGHT_AT_OPTIONS}
          value={values.caught_at || null}
          error={errors.caught_at}
          allowDeselect={false}
          onChange={(caught_at) => set({ caught_at: caught_at ?? '' })}
        />
      ) : null}
      <NumberInput
        label="Tahmini Maliyet (EUR)"
        description="Opsiyonel"
        min={0}
        max={MAX_COST_EUR}
        clampBehavior="strict"
        allowNegative={false}
        decimalScale={2}
        decimalSeparator=","
        thousandSeparator="."
        hideControls
        value={values.estimated_cost_eur}
        onChange={(estimated_cost_eur) => set({ estimated_cost_eur })}
      />
      <NumberInput
        label="Kaybedilen Süre (saat)"
        description="Opsiyonel"
        min={0}
        max={MAX_HOURS_LOST}
        clampBehavior="strict"
        allowNegative={false}
        decimalScale={2}
        decimalSeparator=","
        thousandSeparator="."
        hideControls
        value={values.hours_lost}
        onChange={(hours_lost) => set({ hours_lost })}
      />
    </SimpleGrid>
  );
}
