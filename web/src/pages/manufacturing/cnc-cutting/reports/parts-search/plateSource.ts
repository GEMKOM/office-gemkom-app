import type { CncPartSearchRow } from '@/api/manufacturing/cncParts';
import { formatQuantity } from '@/lib/format';
import type { StatusFamily } from '@/ui';

/** The plate fields a parts-search row and a CNC cut (cuts table) both carry. */
export type PlateSourceRow = { id?: unknown } & Pick<
  CncPartSearchRow,
  | 'material'
  | 'thickness_mm'
  | 'planning_request_item'
  | 'plate_item_name'
  | 'plate_item_code'
  | 'plate_item_quantity'
  | 'plate_item_delivered_quantity'
  | 'plate_item_is_delivered'
  | 'has_remnant_plate'
  | 'has_piece'
> & {
    /** Cuts table only: Talep Edilen Sac sheets still waiting for Mal kabul. */
    sheets_waiting?: number | null;
    plate_mismatch?: unknown[] | null;
  };

/**
 * Combined "N mm MATERIAL" text from the part's cut fields. Derived materials
 * already start with "N mm ..."; don't prepend twice.
 */
export function plateInfoText(row: PlateSourceRow): string {
  const material = (row.material || '').trim();
  const raw = row.thickness_mm;
  const thickness =
    raw !== null && raw !== undefined && raw !== '' ? parseFloat(String(raw)) : null;
  if (material && /^\s*\d+([.,]\d+)?\s*mm/i.test(material)) return material;
  const parts: string[] = [];
  if (thickness) parts.push(`${thickness} mm`);
  if (material) parts.push(material);
  return parts.join(' ');
}

export interface PlateSource {
  name: string;
  badge?: { label: string; color: StatusFamily };
  tooltip?: string;
}

/** The plate source cell (same as the cuts table): name plus delivery state. */
export function plateSource(row: PlateSourceRow): PlateSource {
  const waiting = Number(row.sheets_waiting || 0);
  if (row.planning_request_item && waiting > 0) {
    const name = row.plate_item_name || plateInfoText(row) || row.plate_item_code || '-';
    if (row.plate_mismatch && row.plate_mismatch.length > 0) {
      return {
        name,
        badge: { label: 'Farklı ölçüde geldi', color: 'red' },
        tooltip: `${waiting} sac bekleniyor; bu kaleme farklı ölçüde sac geldi. Kesimi düzenleyip o sacı ayırın ya da doğru ölçüyü bekleyin.`,
      };
    }
    return {
      name,
      badge: { label: 'Sac bekleniyor', color: 'orange' },
      tooltip: `${waiting} sac henüz Mal Kabul'den geçmedi; sac gelince kesim başlatılabilir.`,
    };
  }
  if (row.planning_request_item) {
    const delivered = row.plate_item_is_delivered === true;
    const partial = !delivered && Number(row.plate_item_delivered_quantity || 0) > 0;
    const name = row.plate_item_name || plateInfoText(row) || row.plate_item_code || '-';
    const badge: PlateSource['badge'] = delivered
      ? { label: 'Teslim', color: 'green' }
      : partial
        ? { label: 'Kısmi Teslim', color: 'purple' }
        : { label: 'Malzeme Bekliyor', color: 'orange' };
    const tooltip = partial
      ? `Kısmi teslim: ${formatQuantity(row.plate_item_delivered_quantity)} / ${formatQuantity(row.plate_item_quantity)} alındı`
      : `${name}${row.plate_item_code ? ` (${row.plate_item_code})` : ''}`;
    return { name, badge, tooltip };
  }
  if (row.has_piece) {
    return {
      name: plateInfoText(row),
      badge: { label: 'Stok Sac', color: 'blue' },
      tooltip: 'Sac stoğundan ayrılan sac kullanılıyor',
    };
  }
  if (row.has_remnant_plate) {
    return {
      name: plateInfoText(row),
      badge: { label: 'Fire Plaka', color: 'grey' },
      tooltip: 'Fire plaka kullanılıyor',
    };
  }
  return { name: plateInfoText(row) || '-' };
}

/** Plain-text plate source for the export. */
export function plateSourceText(row: PlateSourceRow): string {
  const source = plateSource(row);
  if (!source.badge) return source.name;
  if (row.has_piece && !row.planning_request_item) {
    return source.name ? `${source.name} (Stok Sac)` : 'Stok Sac';
  }
  if (row.has_remnant_plate && !row.planning_request_item) {
    return source.name ? `${source.name} (Fire Plaka)` : 'Fire Plaka';
  }
  return `${source.name} (${source.badge.label})`;
}
