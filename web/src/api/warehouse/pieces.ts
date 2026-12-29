import { queryOptions } from '@tanstack/react-query';
import { barMetres, formatNumber } from '@/lib/format';
import { apiFetch } from '../client';
import type { CodeLookup, CodeStatus } from '../procurement/stockCodes';
import { extractResults, toPaginated, type Paginated } from '../types';

// Sac & boy stoğu (backend /warehouse/pieces/): plate and boy (profile, pipe,
// bar) material held as pieces of a stock card. Each lot is pieces of one
// size at one place: Hammadde, İş Emri on a job, Mamul, or at a supplier
// (Fasonda: held there, not consumed). Weights come from the backend; a card
// without thickness (plate) or kg/m (boy) gives no weight, never 0.
// Every plate sheet is a row of its own (quantity 1) with its own code
// (S26-00001), written on the sheet; bars stay lots of identical pieces.

export type PieceKind = 'plate' | 'boy';

/**
 * A plate piece's outline. width_mm × length_mm is always its bounding box: a rectangle's
 * en × boy, a triangle's taban × yükseklik, a circle's çap (both), an irregular piece's
 * box with its estimated area (area_m2), which its weight comes from. Bars are rectangles.
 */
export type PieceShape = 'rectangle' | 'triangle' | 'circle' | 'irregular';

export interface MaterialPiece {
  id: number;
  /** A plate sheet's own code (S26-00001), written on the sheet; null for bars. */
  code?: string | null;
  /** The code of the sheet this one was cut or split from (a remnant's sheet). */
  parent_code?: string | null;
  item: number;
  item_code: string;
  item_name: string;
  item_unit: string;
  item_is_active: boolean;
  category_code: string | null;
  kind: PieceKind | null;
  plate_thickness_mm?: string | null;
  width_mm: string | null;
  length_mm: string;
  /** Plates: the outline (width × length is its bounding box); bars are always rectangle. */
  shape?: PieceShape;
  /** Irregular plates only: the estimated area in m² ("0.4500"); else null. */
  area_m2?: string | null;
  quantity: number;
  /** Sheets CNC cuts have reserved of the lot (they leave stock when the cut is processed). */
  reserved_quantity?: number;
  available_quantity?: number;
  reservations?: { cnc_task: string; quantity: number }[];
  /** The CNC cut a remnant came back from. */
  cnc_task?: string | null;
  unit_kg: string | null;
  total_kg: string | null;
  heat_number: string;
  certificate_no: string;
  warehouse: number | null;
  warehouse_code: string | null;
  warehouse_name: string | null;
  job_no: string;
  supplier: number | null;
  supplier_name: string | null;
  /** The rack it sits on (/warehouse/locations/); null: none yet. */
  location?: number | null;
  location_code?: string | null;
  location_name?: string | null;
  origin: string;
  /** Where it first came from; a split row (origin 'split') shows its parent's source here. */
  origin_label: string;
  source_origin?: string;
  parent: number | null;
  needs_review: boolean;
  review_note: string;
  note: string;
  created_by_username: string | null;
  created_at: string;
  updated_at: string;
}

export interface PieceMovement {
  id: number;
  piece: number;
  movement_type: string;
  movement_type_label: string;
  quantity: number;
  unit_kg: string | null;
  from_warehouse_code: string | null;
  from_job_no: string;
  from_supplier: number | null;
  from_supplier_name: string | null;
  to_warehouse_code: string | null;
  to_job_no: string;
  to_supplier: number | null;
  to_supplier_name: string | null;
  related_piece: number | null;
  note: string;
  created_by_username: string | null;
  created_at: string;
}

/** An edit of a lot's details (no pieces move): heat no, certificate no, note, kontrol. */
export interface PieceChange {
  id: number;
  piece: number;
  /** field → [old, new] */
  changes: Partial<
    Record<
      | 'heat_number'
      | 'certificate_no'
      | 'note'
      | 'needs_review'
      | 'width_mm'
      | 'length_mm'
      | 'shape'
      | 'area_m2'
      | 'location',
      [unknown, unknown]
    >
  >;
  note: string;
  created_by_username: string | null;
  created_at: string;
}

/** PATCH /warehouse/pieces/{id}/: details only (count, size and place have their own actions). */
export interface PieceEdit {
  heat_number?: string;
  certificate_no?: string;
  note?: string;
  /** Only false: marks a "kontrol edilmeli" lot as checked (change_note required). */
  needs_review?: false;
  /**
   * A size read wrong (change_note required): only while the lot has no reservation, was
   * never cut / issued, isn't at a supplier or on a draft count.
   */
  width_mm?: string | null;
  length_mm?: string;
  /** A plate's outline, corrected with its size (change_note required). */
  shape?: PieceShape;
  area_m2?: string | null;
  change_note?: string;
}

/** A plate / boy card with what it holds in pieces (GET /warehouse/pieces/cards/). */
export interface PieceCard {
  id: number;
  code: string;
  name: string;
  unit: string;
  is_active: boolean;
  category_code: string;
  category_name: string;
  kind: PieceKind;
  plate_thickness_mm: string | null;
  kg_per_m: string | null;
  density_g_cm3: string;
  /** What the card still needs for its pieces to weigh something; '' if nothing. */
  missing: string;
  pieces: number;
  lots: number;
  /** null when the card's pieces have no weight. */
  kg: string | null;
}

export interface PiecesParams {
  page?: number;
  page_size?: number;
  /**
   * One box for anything on a lot (backend warehouse.piece_search): code, name (Turkish
   * letters either way), a size typed any way (1500x3000, 3000*1500, 1500 3000, 10 mm),
   * heat / certificate / job no, place, supplier, note, origin, #old remnant or line no,
   * the cut (CNC-2280), planning request and Mal kabul / irsaliye no. Words AND together.
   */
  search?: string;
  kind?: PieceKind | '';
  warehouse?: string;
  at_supplier?: 'true';
  item?: number;
  job_no?: string;
  /** İş Emri lots with no job (atanmamış), which job_no cannot ask for. */
  unassigned?: 'true';
  origin?: string;
  include_empty?: 'true';
  ordering?: string;
  /** Plate cards of this thickness. */
  thickness_mm?: string;
  min_width_mm?: string;
  max_width_mm?: string;
  min_length_mm?: string;
  max_length_mm?: string;
  /** Lots planning has to check ("kontrol edilmeli"). */
  needs_review?: 'true';
  /** Lots with sheets no CNC cut has reserved. */
  available?: 'true';
  /** The lots received for this planning line in Mal kabul (and split off them). */
  planning_item?: number;
  /** Lots on this location (/warehouse/locations/). */
  location?: number;
  /** Lots on no location. */
  no_location?: 'true';
}

/** Sac Stoğu: the pieces of one card and size (each plate sheet with its code). */
export interface PieceGroup {
  /** item:width:length:shape */
  key: string;
  item: number;
  item_code: string;
  width_mm: string | null;
  length_mm: string;
  /** A circle and a rectangle of the same box are two groups. */
  shape?: PieceShape;
  /** Rows (one per plate sheet). */
  lots: number;
  /** Pieces in them. */
  quantity: number;
  pieces: MaterialPiece[];
}

export interface PieceCardsParams {
  page?: number;
  page_size?: number;
  search?: string;
  kind?: PieceKind | '';
  in_stock?: 'true';
}

/** Where pieces go: a warehouse (+ job in İş Emri), or a supplier. */
export interface PiecePlace {
  warehouse_code?: string;
  job_no?: string;
  supplier?: number | null;
}

export interface PieceInput extends PiecePlace {
  item: number;
  quantity: number;
  width_mm?: string | null;
  length_mm: string;
  /** Plates (default rectangle); area_m2 for an irregular one. */
  shape?: PieceShape;
  area_m2?: string | null;
  heat_number?: string;
  certificate_no?: string;
  note?: string;
  /** Found on the rack while giving stock: booked, but flagged Kontrol with why. */
  needs_review?: boolean;
  review_note?: string;
  /** A rack for this kind (Sac Stoğu / Boy Stoğu); not with a supplier. */
  location?: number | null;
}

export interface WeightPreview {
  unit_kg: string | null;
  total_kg: string | null;
  density_g_cm3: string;
  plate_thickness_mm: string | null;
  kg_per_m: string | null;
  missing: string;
}

const BASE = '/warehouse/pieces/';

export const pieceKeys = {
  all: ['pieces'] as const,
  list: (params: PiecesParams) => ['pieces', 'list', params] as const,
  groups: (params: PiecesParams) => ['pieces', 'groups', params] as const,
  cards: (params: PieceCardsParams) => ['pieces', 'cards', params] as const,
  detail: (id: number) => ['pieces', 'detail', id] as const,
  used: (params: UsedPlatesParams) => ['pieces', 'used', params] as const,
  movements: (id: number) => ['pieces', 'movements', id] as const,
  changes: (id: number) => ['pieces', 'changes', id] as const,
  cardStock: (itemId: number) => ['pieces', 'card-stock', itemId] as const,
  cardMovements: (itemId: number, page: number, pageSize: number) =>
    ['pieces', 'card-movements', itemId, page, pageSize] as const,
  cardSearch: ['pieces', 'card-search'] as const,
  supplierSearch: ['pieces', 'supplier-search'] as const,
};

export function piecesQueryOptions(params: PiecesParams) {
  return queryOptions({
    queryKey: pieceKeys.list(params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(BASE, { params: { ...params }, signal }).then((data) =>
        toPaginated<MaterialPiece>(data),
      ),
  });
}

/** The list grouped by card + size; pages count groups (GET pieces/groups/). */
export function pieceGroupsQueryOptions(params: PiecesParams) {
  return queryOptions({
    queryKey: pieceKeys.groups(params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(`${BASE}groups/`, { params: { ...params }, signal }).then((data) =>
        toPaginated<PieceGroup>(data),
      ),
  });
}

export function pieceCardsQueryOptions(params: PieceCardsParams) {
  return queryOptions({
    queryKey: pieceKeys.cards(params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(`${BASE}cards/`, { params: { ...params }, signal }).then((data) =>
        toPaginated<PieceCard>(data),
      ),
  });
}

/** One place a card holds pieces at: a warehouse (İş Emri: one job) or a supplier. */
export interface CardPlaceStock {
  /** null: at a supplier (Fasonda). */
  warehouse_code: string | null;
  /** İş Emri only; '' = no job (atanmamış). */
  job_no: string;
  supplier: number | null;
  supplier_name: string | null;
  lots: number;
  pieces: number;
  /** Bars: the total length in metres; null for plates. */
  length_m: number | string | null;
  kg: number | string;
  kg_unknown: boolean;
}

export interface CardStock {
  /** null: not a plate / bar card. */
  kind: PieceKind | null;
  /** What the card lacks for its pieces to have a weight ('' when nothing). */
  missing: string;
  places: CardPlaceStock[];
}

/** A plate / bar card's pieces per place (GET pieces/card-stock/). */
export function cardStockQueryOptions(itemId: number) {
  return queryOptions({
    queryKey: pieceKeys.cardStock(itemId),
    queryFn: ({ signal }) =>
      apiFetch<CardStock>(`${BASE}card-stock/`, { params: { item: itemId }, signal }),
  });
}

/** A line of a card's piece ledger, with the lot it is on. */
export interface CardMovement extends PieceMovement {
  /** A plate sheet's own code; null for bars. */
  piece_code: string | null;
  width_mm: string | null;
  length_mm: string;
  shape?: PieceShape;
  area_m2?: string | null;
  created_by_name: string | null;
  /**
   * A move between places (transfer, fason out / in): how many pieces went.
   * `quantity` is 0 when a whole lot moves. null on every other line; absent
   * from a backend that does not send it yet.
   */
  moved_quantity?: number | null;
}

/** The piece ledger of one card over all its lots, newest first (GET pieces/card-movements/). */
export function cardMovementsQueryOptions(itemId: number, page: number, pageSize = 20) {
  return queryOptions({
    queryKey: pieceKeys.cardMovements(itemId, page, pageSize),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(`${BASE}card-movements/`, {
        params: { item: itemId, page, page_size: pageSize },
        signal,
      }).then((data) => toPaginated<CardMovement>(data)),
  });
}

/** One lot by id, used up or not (a used sheet opened from Kullanılan Saclar). */
export function pieceQueryOptions(id: number) {
  return queryOptions({
    queryKey: pieceKeys.detail(id),
    queryFn: ({ signal }) => apiFetch<MaterialPiece>(`${BASE}${id}/`, { signal }),
  });
}

/** Why a plate sheet left stock: a CNC cut took it, or it was scrapped (Hurdaya Ayır). */
export type UsedReason = 'cut' | 'scrap';

export const USED_REASON_LABELS: Record<UsedReason, string> = { cut: 'Kesim', scrap: 'Hurda' };

/**
 * A plate sheet that left stock (GET /warehouse/pieces/used/): one ledger line. A cut a
 * reopened cut gave back is not listed; nor are sheets zeroed by the old-records update.
 */
export interface UsedPlate {
  /** The ledger line. */
  id: number;
  /** The lot (open it for its Hareketler). */
  piece: number;
  /** The sheet's code; null for a sheet taken from an old uncoded lot. */
  piece_code: string | null;
  /** What the lot still holds: above 0 only for an old lot of several sheets. */
  lot_remaining: number;
  reason: UsedReason;
  movement_type: string;
  /** Sheets that left (1 for a coded sheet). */
  quantity: number;
  unit_kg: string | null;
  total_kg: string | null;
  item: number;
  item_code: string;
  item_name: string;
  item_is_active: boolean;
  plate_thickness_mm: string | null;
  shape: PieceShape;
  width_mm: string | null;
  length_mm: string;
  area_m2: string | null;
  heat_number: string;
  origin_label: string;
  from_warehouse_code: string | null;
  from_job_no: string;
  /** The cut (CNC-2310); null for Hurda. */
  cnc_task: string | null;
  cnc_task_name: string | null;
  /** The cut's parts' jobs, else the job the sheet sat on. */
  job_nos: string[];
  note: string;
  created_by_username: string | null;
  created_by_name: string | null;
  created_at: string;
}

export interface UsedPlatesParams {
  page?: number;
  page_size?: number;
  reason?: UsedReason;
  /** YYYY-MM-DD, both days included. */
  date_from?: string;
  date_to?: string;
  item?: number;
  /** As the pieces list's search (sheet code, card, size, heat no…), or the cut's key. */
  search?: string;
  /** A part's job on the cut (prefix), or the job the sheet sat on. */
  job_no?: string;
  cnc_task?: string;
}

export interface UsedPlatesPage extends Paginated<UsedPlate> {
  /** The filtered rows: sheets and kg (null if none weighs anything). */
  summary: { sheets: number; kg: string | null };
}

export function usedPlatesQueryOptions(params: UsedPlatesParams) {
  return queryOptions({
    queryKey: pieceKeys.used(params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(`${BASE}used/`, { params: { ...params }, signal }).then(
        (data): UsedPlatesPage => {
          const summary = (data as { summary?: UsedPlatesPage['summary'] } | null)?.summary;
          return {
            ...toPaginated<UsedPlate>(data),
            summary: summary ?? { sheets: 0, kg: null },
          };
        },
      ),
  });
}

export function pieceMovementsQueryOptions(id: number) {
  return queryOptions({
    queryKey: pieceKeys.movements(id),
    queryFn: ({ signal }) => apiFetch<PieceMovement[]>(`${BASE}${id}/movements/`, { signal }),
  });
}

export function pieceChangesQueryOptions(id: number) {
  return queryOptions({
    queryKey: pieceKeys.changes(id),
    queryFn: ({ signal }) => apiFetch<PieceChange[]>(`${BASE}${id}/changes/`, { signal }),
  });
}

export function editPiece(id: number, data: PieceEdit) {
  return apiFetch<MaterialPiece>(`${BASE}${id}/`, { method: 'PATCH', body: data });
}

export function createPieces(data: PieceInput | PieceInput[]) {
  return apiFetch<MaterialPiece | MaterialPiece[]>(BASE, { method: 'POST', body: data });
}

export function movePieces(id: number, data: PiecePlace & { quantity: number; note?: string }) {
  return apiFetch<MaterialPiece>(`${BASE}${id}/move/`, { method: 'POST', body: data });
}

export function adjustPieces(id: number, data: { quantity: number; note: string }) {
  return apiFetch<MaterialPiece>(`${BASE}${id}/adjust/`, { method: 'POST', body: data });
}

export function scrapPieces(id: number, data: { quantity: number; note?: string }) {
  return apiFetch<MaterialPiece>(`${BASE}${id}/scrap/`, { method: 'POST', body: data });
}

export function previewWeight(data: {
  item: number;
  width_mm?: string | null;
  length_mm: string;
  /** Plates: the weight follows the shape's area (an irregular one's area_m2). */
  shape?: PieceShape;
  area_m2?: string | null;
  quantity?: number;
}) {
  return apiFetch<WeightPreview>(`${BASE}weight-preview/`, { method: 'POST', body: data });
}

// --- pickers -----------------------------------------------------------------------

const seenCards = new Map<string, PieceCard>();

/** A card the piece-card search returned earlier (value = its id as text). */
/** Plate cards only (a remnant goes back to a sheet card). */
export function searchPlateCards(term: string, signal?: AbortSignal) {
  return searchPieceCards(term, signal, 'plate');
}

export function pieceCardFromSearch(value: string): PieceCard | undefined {
  return seenCards.get(value);
}

/**
 * Plate / boy cards for a dropdown, inactive ones too: by the card itself
 * (code from the left, name, thickness), never by its lots' sizes ("250 mm"
 * is the 250 mm cards, not every card with a 250 mm wide remnant).
 */
export async function searchPieceCards(term: string, signal?: AbortSignal, kind?: PieceKind) {
  const params = { search: term, card_only: 'true', page_size: 30, ...(kind ? { kind } : {}) };
  const rows = extractResults<PieceCard>(
    await apiFetch<unknown>(`${BASE}cards/`, { params, signal }),
  );
  return rows.map((card) => {
    seenCards.set(String(card.id), card);
    return { value: String(card.id), label: `${card.code} — ${card.name}` };
  });
}

/**
 * Sayım's Sac / Boy föy: the one plate (or boy) card whose code is exactly
 * `code`, or none and why. Kept for pieceCardFromSearch.
 */
export async function lookupPieceCard(
  code: string,
  kind: PieceKind,
  signal?: AbortSignal,
): Promise<CodeLookup<PieceCard>> {
  const data = await apiFetch<{ status?: CodeStatus; results?: PieceCard[] } | null>(
    `${BASE}cards/`,
    { params: { code_exact: code, kind }, signal },
  );
  const status = data?.status ?? 'none';
  const card = status === 'found' ? (data?.results?.[0] ?? null) : null;
  if (card) seenCards.set(String(card.id), card);
  return { status: card ? 'found' : status === 'found' ? 'none' : status, card };
}

/** Suppliers for "Fasona gönder" (value = id as text). */
export async function searchSuppliers(term: string, signal?: AbortSignal) {
  const rows = extractResults<{ id: number; name?: string; code?: string }>(
    await apiFetch<unknown>('/procurement/suppliers/', {
      params: { search: term, page_size: 20 },
      signal,
    }),
  );
  return rows.map((s) => ({ value: String(s.id), label: s.name || s.code || `#${s.id}` }));
}

// --- labels ------------------------------------------------------------------------

export const KIND_LABELS: Record<PieceKind, string> = { plate: 'Sac', boy: 'Boy' };

/** The lot origins (MaterialPiece.ORIGIN_CHOICES), for the Kaynak filter. */
export const ORIGIN_OPTIONS = [
  { value: 'count', label: 'Sayım' },
  { value: 'receipt', label: 'Mal kabul' },
  { value: 'manual', label: 'Elle giriş' },
  { value: 'remnant', label: 'Fire sac' },
  { value: 'offcut', label: 'Boy firesi' },
  { value: 'migrated', label: 'Eski kayıttan aktarım' },
  { value: 'split', label: 'Bölünen parça' },
  { value: 'converted', label: 'Planlama kaleminden' },
];

/** What the Sac Kodu column is. */
export const SHEET_CODE_HELP =
  'Her sacın kendi kodu (S26-00001): sacın üzerine yazılır. Kodla aratınca kartı, ölçüsü ve döküm ' +
  "no'su bulunur; fire sac yeni kod alır ve kesildiği sacın döküm no'sunu taşır.";

/** What a "Lot" column counts (people read it as a lot number). */
export const LOT_HELP =
  "Lot: aynı kart, aynı ölçü, aynı yer ve aynı döküm no'lu özdeş boyların tek kaydı; her sac kendi " +
  'kodlu kaydıdır. Bu sütun kartta kaç kayıt olduğunu gösterir.';

const PLACE_NAMES: Record<string, string> = {
  HAMMADDE: 'Hammadde',
  IS_EMRI: 'İş Emri',
  MAMUL: 'Mamul',
};

/** "Hammadde", "İş Emri · 254-01", "İş Emri · atanmamış", "Fasonda · Galvaniz A.Ş." */
export function placeLabel(p: {
  warehouse_code: string | null;
  job_no: string;
  supplier_name: string | null;
}): string {
  if (!p.warehouse_code) {
    const job = p.job_no ? ` (${p.job_no})` : '';
    return `Fasonda · ${p.supplier_name ?? '?'}${job}`;
  }
  const name = PLACE_NAMES[p.warehouse_code] ?? p.warehouse_code;
  if (p.warehouse_code !== 'IS_EMRI') return name;
  return `${name} · ${p.job_no || 'atanmamış'}`;
}

/** Why a piece of this kind has no weight (the card is missing it). */
export function missingWeightText(kind: PieceKind | null): string {
  return kind === 'boy' ? 'Kartta metre ağırlığı (kg/m) yok' : 'Kartta sac kalınlığı yok';
}

export const SHAPE_LABELS: Record<PieceShape, string> = {
  rectangle: 'Dikdörtgen',
  triangle: 'Üçgen',
  circle: 'Daire',
  irregular: 'Şekilsiz',
};

/** The Şekil picker's choices, Dikdörtgen first (the default). */
export const SHAPE_OPTIONS: { value: PieceShape; label: string }[] = (
  Object.keys(SHAPE_LABELS) as PieceShape[]
).map((value) => ({ value, label: SHAPE_LABELS[value] }));

/** "Daire"; an unknown value as it came, none as "Dikdörtgen". */
export function shapeLabel(shape: string | null | undefined): string {
  if (!shape) return SHAPE_LABELS.rectangle;
  return SHAPE_LABELS[shape as PieceShape] ?? shape;
}

/** An area in m²: "0,45 m²", "3 m²" (up to 4 decimals, as stored). */
export function areaLabel(area: string | number): string {
  return `${formatNumber(area, { maximumFractionDigits: 4 })} m²`;
}

/** A plate's or bar's size, with the plate's shape when it has one. */
export interface PieceSize {
  width_mm: string | null;
  length_mm: string;
  shape?: PieceShape | string | null;
  area_m2?: string | null;
}

/**
 * A plate by its shape: "1500 × 3000 mm", "Üçgen 600 × 800 mm" (taban × yükseklik),
 * "Ø 600 mm" (çap), "Şekilsiz 800 × 900 mm · ~0,45 m²" (box and estimated area). A bar reads
 * "6 m" / "2,5 m" (bars read in metres, never mm).
 */
export function sizeLabel(p: PieceSize): string {
  if (!p.width_mm) return barMetres(p.length_mm);
  const dims = dimsLabel(p);
  switch (p.shape) {
    case 'triangle':
      return `Üçgen ${dims}`;
    case 'irregular':
      return `Şekilsiz ${dims}`;
    default:
      return dims;
  }
}

/**
 * The size without the shape's name, for a table that shows the shape in its own column:
 * "600 × 800 mm", "Ø 600 mm", "800 × 900 mm · ~0,45 m²"; a bar "6 m".
 */
export function dimsLabel(p: PieceSize): string {
  const n = (v: string) => String(Number(v));
  if (!p.width_mm) return barMetres(p.length_mm);
  const box = `${n(p.width_mm)} × ${n(p.length_mm)} mm`;
  if (p.shape === 'circle') return `Ø ${n(p.width_mm)} mm`;
  if (p.shape === 'irregular' && p.area_m2) return `${box} · ~${areaLabel(p.area_m2)}`;
  return box;
}

// --- Mikro comparison (/warehouse/pieces/mikro-comparison/) -----------------------

/** One card: the piece stock vs Mikro's balance, in the card's unit. */
export interface MikroComparisonRow {
  item: number | null;
  code: string;
  name: string;
  unit: string;
  kind: PieceKind | null;
  category_code: string;
  pieces: number;
  kg: string | number | null;
  metre: string | number;
  /** What is compared: kg, metre or adet ('' for a code with no card). */
  basis: 'kg' | 'metre' | 'adet' | '';
  stock: string | number | null;
  mikro: string | number;
  difference: string | number | null;
  missing: string;
  in_app: boolean;
}

export interface MikroComparisonParams {
  page?: number;
  page_size?: number;
  kind?: PieceKind | '';
  search?: string;
  only_diff?: 'true';
}

export function mikroComparisonQueryOptions(params: MikroComparisonParams) {
  return queryOptions({
    queryKey: ['pieces', 'mikro', params] as const,
    queryFn: ({ signal }) =>
      apiFetch<unknown>('/warehouse/pieces/mikro-comparison/', {
        params: { ...params },
        signal,
      }).then((data) => toPaginated<MikroComparisonRow>(data)),
  });
}
