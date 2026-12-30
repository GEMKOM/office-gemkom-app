import {
  Button,
  Checkbox,
  Group,
  NumberInput,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { useState } from 'react';
import { countErrorMessage, type StockCount } from '@/api/warehouse/counts';
import { hasPerm, isAdmin } from '@/auth/authService';
import { formatDateTime, formatQuantity, toNumber } from '@/lib/format';
import { confirm, notify, StatusBadge, type StatusFamily } from '@/ui';

// What the count detail's tabs (Kartlar, Sac, Boy, Kontrol) share.

export const STATUS_COLOR: Record<string, StatusFamily> = {
  draft: 'yellow',
  review: 'blue',
  posted: 'green',
  cancelled: 'grey',
};

export const STATUS_OPTIONS = [
  { value: 'draft', label: 'Sayımda' },
  { value: 'review', label: 'Kontrolde' },
  { value: 'posted', label: 'İşlendi' },
  { value: 'cancelled', label: 'İptal Edildi' },
];

export const mono = { fontFamily: 'var(--gk-font-mono)' };

/** Kontrol: a row's status against the system. */
export const REVIEW_STATUS_LABELS: Record<string, string> = {
  ok: 'Uygun',
  differs: 'Farklı',
  missing: 'Sayılmadı',
  new: 'Yeni',
  changed: 'Düzeltilecek',
  uncounted: 'Sayılmadı (boş)',
};

const REVIEW_STATUS_COLOR: Record<string, StatusFamily> = {
  ok: 'green',
  differs: 'red',
  missing: 'orange',
  new: 'blue',
  changed: 'purple',
  uncounted: 'grey',
};

export function ReviewStatusBadge({ status }: { status: string }) {
  return (
    <StatusBadge color={REVIEW_STATUS_COLOR[status] ?? 'grey'}>
      {REVIEW_STATUS_LABELS[status] ?? status}
    </StatusBadge>
  );
}

/**
 * Satırı kaldır, after a confirm: a line removed by mistake loses what was
 * counted on it (and who counted it). Returns whether it was removed.
 */
export async function confirmRemoveLine(
  label: string,
  counted: string | number | null,
  remove: () => Promise<unknown>,
): Promise<boolean> {
  const ok = await confirm({
    title: 'Satırı Kaldır',
    icon: 'fas fa-trash',
    message:
      counted === null || counted === undefined
        ? `${label} sayımdan kaldırılacak. Devam edilsin mi?`
        : `${label} sayımdan kaldırılacak; girilen ${formatQuantity(counted)} sayımı da silinir. Devam edilsin mi?`,
    confirmLabel: 'Evet, Kaldır',
    cancelLabel: 'Vazgeç',
    danger: true,
  });
  if (!ok) return false;
  try {
    await remove();
    notify.success(`${label} kaldırıldı`);
    return true;
  } catch (error) {
    notify.error(countErrorMessage(error, 'Satır kaldırılamadı'));
    return false;
  }
}

/**
 * Who runs a count: starts it, makes its föyler and hands it in (the backend
 * checks the same: access_warehouse, staff, superuser).
 */
export function canWriteCounts(): boolean {
  return isAdmin() || hasPerm('access_warehouse');
}

/**
 * Who enters a count's lines: the warehouse, and the people who only key a
 * count in (enter_stock_count, "Sayım veri girişi"). The backend checks the same.
 */
export function canEnterCounts(): boolean {
  return canWriteCounts() || hasPerm('enter_stock_count');
}

/** What the current user does with a count now. */
export interface CountMode {
  /** Sayımda and allowed to enter: inputs, Yok, add / remove lines, send a part to approval. */
  counting: boolean;
  /** Sayımda and the warehouse: föyler are made and removed, the count handed in. */
  managing: boolean;
  /** Kontrolde and an approver: pick lines for a recount, post. */
  reviewing: boolean;
  /** System, difference and over-limit are on the lines. */
  showsSystem: boolean;
  posted: boolean;
  perJob: boolean;
}

export function countMode(count: StockCount | undefined): CountMode {
  return {
    counting: count?.status === 'draft' && canEnterCounts(),
    managing: count?.status === 'draft' && canWriteCounts(),
    reviewing: count?.status === 'review' && count.can_approve,
    showsSystem: Boolean(count?.shows_system),
    posted: count?.status === 'posted',
    perJob: count?.warehouse_code === 'IS_EMRI',
  };
}

/** "Tam sayım" (stock nobody counted is booked to 0) or "Kısmi sayım". */
export function scopeText(count: Pick<StockCount, 'zero_uncounted' | 'trial'>): string {
  const scope = count.zero_uncounted ? 'Tam sayım' : 'Kısmi sayım';
  return count.trial ? `Deneme · ${scope}` : scope;
}

export const TRIAL_TEXT =
  'Deneme sayımı: gerçek sayım gibi ilerler ama stok hiçbir adımda değişmez. En sondaki "İşlemeyi Dene" sonucu hesaplayıp gösterir ve hemen geri alır.';

export const ZERO_UNCOUNTED_TEXT =
  'Tam sayım: sayılmayan stok işlendiğinde sıfırlanır (kesime / talebe ayrılan parçalar hariç).';

export const PARTIAL_TEXT =
  'Kısmi sayım: yalnız sayılan stok düzeltilir, sayılmayan olduğu gibi kalır.';

/** The location's code, "Konumsuz" for the lines on no location. */
export function progressLabel(p: { id: number | null; code: string | null; name: string }) {
  if (p.id === null) return 'Konumsuz';
  const code = p.code ?? `#${p.id}`;
  return p.name ? `${code} · ${p.name}` : code;
}

/** A signed difference, red below zero and green above. */
export function Diff({ value }: { value: string | number | null | undefined }) {
  const n = toNumber(value);
  if (n === null) return <>-</>;
  return (
    <Text span size="sm" fw={500} c={n < 0 ? 'red.8' : n > 0 ? 'green.8' : 'dimmed'}>
      {n > 0 ? '+' : ''}
      {formatQuantity(n)}
    </Text>
  );
}

/** The posted outcome of a line: matched, more or less than the system held. */
export function ResultBadge({ difference }: { difference: string | number | null }) {
  const n = toNumber(difference);
  if (n === null) return <>-</>;
  if (n === 0) return <StatusBadge color="green">Tutuyor</StatusBadge>;
  return n > 0 ? (
    <StatusBadge color="blue">Fazla</StatusBadge>
  ) : (
    <StatusBadge color="red">Eksik</StatusBadge>
  );
}

export function OverLimitBadge() {
  return (
    <Tooltip
      label="Fark %10'u aşıyor (ya da sistem / sayılan sıfır): tekrar saydırmayı düşünün"
      withArrow
    >
      <span>
        <StatusBadge color="orange">Limit üstü</StatusBadge>
      </span>
    </Tooltip>
  );
}

export function RecountBadge() {
  return <StatusBadge color="purple">Tekrar say</StatusBadge>;
}

/** "Ayşe · 04.12.2026 10:12", or '-'. */
export function CountedBy({ name, at }: { name: string | null; at: string | null }) {
  if (!name && !at) return <>-</>;
  return (
    <Stack gap={0}>
      <Text size="sm">{name || '-'}</Text>
      {at ? (
        <Text size="xs" c="dimmed">
          {formatDateTime(at)}
        </Text>
      ) : null}
    </Stack>
  );
}

/**
 * The counted quantity of one line while counting: saved on Enter or when the
 * field is left; "Yok" saves 0. Keyed on the saved value by its parent, so a
 * fresh value from the server remounts it instead of syncing state.
 */
export function CountedInput({
  initial,
  label,
  integer,
  onSave,
}: {
  /** The saved value as text; '' = not counted yet. */
  initial: string;
  /** Names the line for screen readers: "Sayılan <code>". */
  label: string;
  /** Lots are counted in whole pieces. */
  integer?: boolean;
  onSave: (value: string | null) => Promise<void> | void;
}) {
  const [value, setValue] = useState<string | number>(initial);
  const commit = () => {
    const next = value === '' ? null : String(value);
    if ((next ?? '') === initial) return;
    void onSave(next);
  };
  return (
    <Group gap={4} wrap="nowrap" justify="flex-end">
      <NumberInput
        size="xs"
        w={integer ? 80 : 110}
        min={0}
        {...(integer ? { allowDecimal: false } : { decimalScale: 3 })}
        hideControls
        aria-label={label}
        placeholder={integer ? 'Adet' : 'Sayılan'}
        value={value}
        onChange={setValue}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
      />
      <Tooltip label="Rafta yok: 0 olarak kaydet" withArrow>
        <Button
          size="compact-xs"
          variant="default"
          aria-label={`Yok ${label.replace(/^Sayılan /, '')}`}
          disabled={initial === '0'}
          onClick={() => {
            setValue(0);
            if (initial !== '0') void onSave('0');
          }}
        >
          Yok
        </Button>
      </Tooltip>
    </Group>
  );
}

export interface LineFilters {
  search: string;
  uncounted: boolean;
  recount: boolean;
  overLimit: boolean;
}

export const NO_FILTERS: LineFilters = {
  search: '',
  uncounted: false,
  recount: false,
  overLimit: false,
};

/** The query params of the filters a mode offers. */
export function filterParams(filters: LineFilters, mode: CountMode) {
  return {
    ...(filters.search.trim() ? { search: filters.search.trim() } : {}),
    ...(filters.uncounted ? { uncounted: 'true' as const } : {}),
    ...(filters.recount && !mode.showsSystem ? { recount: 'true' as const } : {}),
    ...(filters.overLimit && mode.showsSystem ? { over_limit: 'true' as const } : {}),
  };
}

/** Search plus the checkboxes: blind ones while counting, "Sadece limit üstü" once visible. */
export function LineFilterBar({
  value,
  onChange,
  mode,
  placeholder,
}: {
  value: LineFilters;
  onChange: (next: LineFilters) => void;
  mode: CountMode;
  placeholder: string;
}) {
  return (
    <Group gap="sm">
      <TextInput
        placeholder={placeholder}
        aria-label="Satır ara"
        w={240}
        value={value.search}
        onChange={(e) => onChange({ ...value, search: e.currentTarget.value })}
      />
      {mode.showsSystem ? (
        <Checkbox
          label="Sadece limit üstü"
          checked={value.overLimit}
          onChange={(e) => onChange({ ...value, overLimit: e.currentTarget.checked })}
        />
      ) : (
        <>
          <Checkbox
            label="Sadece sayılmamış"
            checked={value.uncounted}
            onChange={(e) => onChange({ ...value, uncounted: e.currentTarget.checked })}
          />
          <Checkbox
            label="Tekrar sayılacak"
            checked={value.recount}
            onChange={(e) => onChange({ ...value, recount: e.currentTarget.checked })}
          />
        </>
      )}
    </Group>
  );
}
