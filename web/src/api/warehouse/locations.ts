import { queryOptions } from '@tanstack/react-query';
import { hasPerm, isAdmin } from '@/auth/authService';
import { apiFetch } from '../client';
import { extractResults, toPaginated } from '../types';
import type { PlaceBalance } from './inventories';
import type { MaterialPiece, PieceKind } from './pieces';

// Stock locations (backend /warehouse/locations/): a numbered shelf, a plate
// rack, a bar rack. Planning and the warehouse keep the list; each location is
// for one or more inventories: Hammadde (normal cards, on their Hammadde
// balance row), Sac Stoğu (plate sheets) and Boy Stoğu (bar lots). A row only
// takes an active location for its own inventory. A location in use is
// deactivated, not deleted.

export type LocationInventory = 'hammadde' | PieceKind;

export const INVENTORY_LABELS: Record<LocationInventory, string> = {
  hammadde: 'Hammadde',
  plate: 'Sac Stoğu',
  boy: 'Boy Stoğu',
};

export const INVENTORY_OPTIONS = (Object.keys(INVENTORY_LABELS) as LocationInventory[]).map(
  (value) => ({ value, label: INVENTORY_LABELS[value] }),
);

export interface StockLocation {
  id: number;
  code: string;
  name: string;
  description: string;
  inventories: LocationInventory[];
  inventory_labels: string[];
  is_active: boolean;
  /** Plate / bar lots with pieces on it now. */
  piece_count: number;
  /** Hammadde cards (non-zero balance) on it now. */
  balance_count: number;
  created_by_username: string | null;
  created_at: string;
  updated_at: string;
}

export interface LocationInput {
  code?: string;
  name?: string;
  description?: string;
  inventories?: LocationInventory[];
  is_active?: boolean;
}

export interface LocationsParams {
  page?: number;
  page_size?: number;
  search?: string;
  inventory?: LocationInventory;
  is_active?: 'true' | 'false';
}

const BASE = '/warehouse/locations/';

export const locationKeys = {
  all: ['stock-locations'] as const,
  list: (params: LocationsParams) => ['stock-locations', 'list', params] as const,
  options: (inventory: LocationInventory | 'all') =>
    ['stock-locations', 'options', inventory] as const,
};

export function locationsQueryOptions(params: LocationsParams) {
  return queryOptions({
    queryKey: locationKeys.list(params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(BASE, { params: { ...params }, signal }).then((data) =>
        toPaginated<StockLocation>(data),
      ),
  });
}

/**
 * Every location of an inventory ('all': any), active or not: pickers offer the
 * active ones; an inactive one still names the rows already on it.
 */
export function locationOptionsQueryOptions(inventory: LocationInventory | 'all') {
  return queryOptions({
    queryKey: locationKeys.options(inventory),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(BASE, {
        params: { page_size: 1000, ...(inventory === 'all' ? {} : { inventory }) },
        signal,
      }).then((data) => extractResults<StockLocation>(data)),
    staleTime: 60_000,
  });
}

export function createLocation(data: LocationInput) {
  return apiFetch<StockLocation>(BASE, { method: 'POST', body: data });
}

export function updateLocation(id: number, data: LocationInput) {
  return apiFetch<StockLocation>(`${BASE}${id}/`, { method: 'PATCH', body: data });
}

export function deleteLocation(id: number) {
  return apiFetch<void>(`${BASE}${id}/`, { method: 'DELETE' });
}

/** Plate / bar lots onto one location (null clears it); kept in each lot's history. */
export function setPieceLocations(data: {
  pieces: number[];
  location: number | null;
  note?: string;
}) {
  return apiFetch<{ changed: number; pieces: MaterialPiece[] }>('/warehouse/pieces/set-location/', {
    method: 'POST',
    body: data,
  });
}

/** Hammadde cards (their Hammadde balance rows) onto one shelf (null clears it). */
export function setBalanceLocations(data: { balances: number[]; location: number | null }) {
  return apiFetch<{ changed: number; balances: PlaceBalance[] }>(
    '/warehouse/stock-balances/set-location/',
    { method: 'POST', body: data },
  );
}

/** Who keeps the list and puts stock on locations (the backend checks the same). */
export function canManageLocations(): boolean {
  return isAdmin() || hasPerm('access_warehouse') || hasPerm('access_planning');
}

/** "R-01 · Raf 1", "R-01", or '–'. */
export function locationLabel(row: {
  location_code?: string | null;
  location_name?: string | null;
}): string {
  if (!row.location_code) return '–';
  return row.location_name ? `${row.location_code} · ${row.location_name}` : row.location_code;
}

/** Locations that are active and for every one of `needed` (a mixed selection). */
export function pickableLocations(
  all: StockLocation[],
  needed: LocationInventory[],
): StockLocation[] {
  return all.filter((l) => l.is_active && needed.every((inv) => l.inventories.includes(inv)));
}

/** The Konum filter's value for rows on no location. */
export const NO_LOCATION = 'none';

/** ?location= / ?no_location= for a Konum filter value ('' any, 'none', or an id). */
export function locationParams(value: string): { location?: number; no_location?: 'true' } {
  if (!value) return {};
  if (value === NO_LOCATION) return { no_location: 'true' };
  const id = Number.parseInt(value, 10);
  return Number.isFinite(id) ? { location: id } : {};
}

/** Konum filter options: "Konumu yok" first, then the locations (inactive ones marked). */
export function locationFilterOptions(all: StockLocation[]) {
  return [
    { value: NO_LOCATION, label: 'Konumu yok' },
    ...all.map((l) => ({
      value: String(l.id),
      label: `${l.code}${l.name ? ` · ${l.name}` : ''}${l.is_active ? '' : ' (pasif)'}`,
    })),
  ];
}
