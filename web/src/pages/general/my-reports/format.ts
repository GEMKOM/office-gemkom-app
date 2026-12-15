import type { Bucket, Cell, FieldType, MeasureFn, VisualType } from '@/api/customReports';
import { formatDate, formatDateTime, formatNumber } from '@/lib/format';

const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

/** "2026-11-01" as the period it starts: "Kas 2026", "2026 Ç4", "Hf 02.11". */
export function periodLabel(value: Cell, bucket: Bucket | null | undefined): string {
  if (typeof value !== 'string') return value === null ? '(boş)' : String(value);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return value;
  const [, y, mo, d] = m;
  const month = Number(mo);
  switch (bucket) {
    case 'year':
      return y!;
    case 'quarter':
      return `${y} Ç${Math.floor((month - 1) / 3) + 1}`;
    case 'month':
      return `${MONTHS[month - 1]} ${y}`;
    case 'week':
      return `Hf ${d}.${mo}.${y!.slice(2)}`;
    default:
      return `${d}.${mo}.${y}`;
  }
}

export function formatCell(
  value: Cell,
  type: FieldType | 'period',
  bucket?: Bucket | null,
): string {
  if (value === null || value === undefined || value === '') return '–';
  if (type === 'period') return periodLabel(value, bucket);
  if (type === 'number' && typeof value === 'number') {
    return formatNumber(value, Number.isInteger(value) ? 0 : 2);
  }
  if (type === 'date') return formatDate(String(value)) || String(value);
  if (type === 'datetime') return formatDateTime(String(value)) || String(value);
  if (type === 'bool') return value ? 'Evet' : 'Hayır';
  return String(value);
}

/** Sort key for a cell: numbers stay numbers, the rest compares as text. */
export function sortValue(value: Cell): string | number {
  if (typeof value === 'number') return value;
  if (value === null || value === undefined) return '';
  return String(value);
}

/** The value as Excel should hold it: numbers and dates typed. */
export function exportValue(
  value: Cell,
  type: FieldType | 'period',
  bucket?: Bucket | null,
): unknown {
  if (value === null || value === undefined) return '';
  if (type === 'number') return typeof value === 'number' ? value : Number(value);
  if (type === 'date' && typeof value === 'string') {
    const d = new Date(`${value.slice(0, 10)}T00:00:00`);
    return Number.isNaN(d.getTime()) ? value : d;
  }
  if (type === 'datetime' && typeof value === 'string') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : formatDateTime(d);
  }
  if (type === 'period') return periodLabel(value, bucket);
  if (type === 'bool') return value ? 'Evet' : 'Hayır';
  return value;
}

export const VISUAL_META: Record<VisualType, { label: string; icon: string; hint: string }> = {
  table: { label: 'Tablo', icon: 'fas fa-table', hint: 'Kayıtları ya da özetleri satır satır' },
  bar: {
    label: 'Sütun',
    icon: 'fas fa-chart-column',
    hint: 'Grupları ya da dönemleri karşılaştırın',
  },
  hbar: { label: 'Yatay çubuk', icon: 'fas fa-chart-bar', hint: 'Uzun adlar ve sıralamalar' },
  line: { label: 'Çizgi', icon: 'fas fa-chart-line', hint: 'Zaman içindeki değişim' },
  pie: { label: 'Pasta', icon: 'fas fa-chart-pie', hint: 'Bütünün payları (en çok 6 dilim)' },
  kpi: { label: 'Gösterge', icon: 'fas fa-gauge-high', hint: 'Tek bakışta toplamlar' },
  gantt: {
    label: 'Gantt',
    icon: 'fas fa-bars-staggered',
    hint: 'Başlangıç ve bitişi olan kayıtlar',
  },
};

export const FN_LABEL: Record<MeasureFn, string> = {
  count: 'Adet',
  sum: 'Toplam',
  avg: 'Ortalama',
  min: 'En düşük',
  max: 'En yüksek',
};

export const OP_LABEL: Record<string, string> = {
  eq: 'eşittir',
  ne: 'eşit değil',
  contains: 'içerir',
  in: 'şunlardan biri',
  gt: 'büyüktür',
  gte: 'büyük/eşit',
  lt: 'küçüktür',
  lte: 'küçük/eşit',
  empty: 'boş',
  not_empty: 'dolu',
};

export const DATE_OP_LABEL: Record<string, string> = {
  eq: 'şu gün',
  ne: 'şu gün değil',
  gt: 'şu günden sonra',
  gte: 'şu günden itibaren',
  lt: 'şu günden önce',
  lte: 'şu güne kadar',
  in: 'şu günlerden biri',
  empty: 'boş',
  not_empty: 'dolu',
};

export function measureKey(fn: MeasureFn, field?: string | null): string {
  return fn === 'count' && !field ? 'count' : `${fn}_${field}`;
}

/** "2 dk önce" for the data's age. */
export function ageText(iso: string, now = Date.now()): string {
  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return '';
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 1) return 'az önce';
  if (minutes < 60) return `${minutes} dk önce`;
  return formatDateTime(iso);
}
