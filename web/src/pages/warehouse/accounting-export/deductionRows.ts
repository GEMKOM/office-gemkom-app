import type { AccountingExportRow } from '@/api/accounting/subcontractingStatements';

// Hakediş ve Boya Düşüşleri: the accounting export laid out as the stock-out
// lines accounting pastes into Mikro (port of blue-app
// warehouse/accounting-export). Sabit is always C, Boşluk-1 empty, Depo 5.

export interface DeductionRow {
  stock_code: string;
  sabit: 'C';
  amount: number;
  bosluk: '';
  job_no: string;
  depo: 5;
}

export const TURKISH_MONTHS = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

/** Miktar to two decimals, as the legacy file wrote it; 0 when there is no number. */
export function roundAmount(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : 0;
}

export function toDeductionRow(row: AccountingExportRow): DeductionRow {
  return {
    stock_code: text(row.stock_code),
    sabit: 'C',
    amount: roundAmount(row.amount),
    bosluk: '',
    job_no: text(row.job_no),
    depo: 5,
  };
}

export function exportFileName(year: number, month: number): string {
  return `hakedis-boya-dususleri_${year}-${String(month).padStart(2, '0')}.xlsx`;
}
