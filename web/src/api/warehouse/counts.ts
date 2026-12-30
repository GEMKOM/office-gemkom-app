import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch, isApiError } from '../client';
import { toPaginated } from '../types';
import { stockKeys, type WarehouseCode } from '../procurement/stock';
import type { LocationInventory } from './locations';
import { pieceKeys, type PieceKind, type PieceShape } from './pieces';

// Sayım (stock counts): backend /warehouse/stock-counts/. One count covers one
// warehouse and holds both stock-card lines (kg / adet / metre) and plate / bar
// lot lines.
//
// Hammadde is counted by place: stock cards shelf by shelf (a card on two
// shelves is two lines), plates on a printed Sac föyü that reserves sheet codes,
// bars on a printed Boy föyü. İş Emri is counted by job (lines carry the job no).
//
// Flow: Sayımda (draft, blind: no system quantity is sent) → Kontrolde
// (review: an approver compares counted with the system per card / sheet / bar
// group and either sends rows back for a recount or posts) → İşlendi (posted:
// each card / sheet / bar group books counted minus what the system held when
// it was counted; on a full count the stock nobody counted is booked to 0).

export type StockCountStatus = 'draft' | 'review' | 'posted' | 'cancelled';

export interface StockCountLocation {
  id: number;
  code: string;
  name: string;
}

/** One location's progress in a count (each team counts its own shelf / rack). */
export interface StockCountLocationProgress {
  /** null: the lines on no location (old lines, stock sent back to count). */
  id: number | null;
  code: string | null;
  name: string;
  inventories: LocationInventory[];
  /** Card and plate / bar lines entered on it. */
  lines: number;
  counted: number;
  recount: number;
  /** Who counted its lines. */
  counted_by: string[];
  /** The same split by kind: a rack may hold cards and plates / bars. */
  cards?: StockCountProgressTally;
  plate?: StockCountProgressTally;
  boy?: StockCountProgressTally;
}

export interface StockCountProgressTally {
  lines: number;
  counted: number;
  recount: number;
}

/**
 * İş Emri: one job's box. held_cards / held_bars are how many cards and bar
 * lengths the system has in it (how many lines, never how much: blind).
 */
export interface StockCountJobProgress {
  /** '' is the stock on no job (Atanmamış). */
  job_no: string;
  job_title: string;
  customer_name: string;
  job_closed: boolean;
  held_cards: number;
  held_bars: number;
  /** Card and bar lines of the job on the count. */
  lines: number;
  counted: number;
  recount: number;
  cards: StockCountProgressTally;
  boy: StockCountProgressTally;
  counted_by: string[];
  /** Number of its printed föy, if one was made. */
  sheet: number | null;
}

export type CountPartStatus = 'counting' | 'review' | 'approved';

/**
 * A part of a count sent to approval on its own: a shelf's cards
 * ('loc:<id>', 'loc:none'), a föy's plates / bars ('sheet:<id>') or an İş
 * Emri job box ('job:<job no>'). A part with no entry is still being counted.
 */
export interface CountPart {
  key: string;
  label: string;
  status: CountPartStatus;
  status_label: string;
  /** Why it was sent back, for its counters. */
  note: string;
  submitted_by_name: string | null;
  submitted_at: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
}

/** A part on the Sayım Onayları list, with its count. */
export interface CountPartRow extends CountPart {
  count: number;
  count_number: string;
  warehouse_code: string;
  warehouse_name: string;
  counted_on: string;
  card_lines: number;
  piece_lines: number;
}

export const shelfKey = (id: number | null) => `loc:${id ?? 'none'}`;
export const sheetKey = (id: number) => `sheet:${id}`;
export const jobKey = (jobNo: string) => `job:${jobNo}`;

export type CountSheetKind = 'plate' | 'boy' | 'job';

/** A printed föy: Sac (reserves sheet codes), Boy (blank rows) or İş Emri. */
export interface CountSheet {
  id: number;
  /** 1, 2, … within the count. */
  number: number;
  kind: CountSheetKind;
  kind_label: string;
  location: number | null;
  location_code: string | null;
  location_name: string | null;
  job_no: string;
  /** Sac föyü: the year of its codes (S27-… for 2027). */
  code_year: number | null;
  code_first: number | null;
  code_last: number | null;
  /** Sac föyü: the reserved codes, e.g. ['S27-00001', 'S27-00002']. */
  codes: string[];
  /** How many of its codes are on a line of the count. */
  used_codes: number;
  /** Boy föyü: blank rows printed. */
  rows: number;
  note: string;
  /** Lines entered from it, and how many of them have a count. */
  line_count: number;
  counted_count: number;
  created_by_name: string | null;
  created_at: string;
}

/** One kind's review totals: rows, and how many differ / are over the limit / missing / new. */
export interface ReviewKindSummary {
  rows: number;
  differs: number;
  over_limit: number;
  missing: number;
  new: number;
}

export type ReviewKind = 'cards' | 'plate' | 'boy';

/** What a trial's İşle did to one kind of stock before it was undone. */
export interface TrialKindResult {
  /** Cards with stock / sheets / bars, before and after. */
  before: number;
  after: number;
  /** How many cards / sheets / bar lots went to 0, up, down, or were new. */
  zeroed: number;
  increased: number;
  decreased: number;
  new: number;
}

export type TrialResult = {
  seconds: number;
  at: string;
  by: string | null;
} & (
  ({ ok: true; error: '' } & Record<ReviewKind, TrialKindResult>) | { ok: false; error: string }
);

export interface StockCount {
  id: number;
  number: string;
  warehouse: number;
  warehouse_code: WarehouseCode | string;
  warehouse_name: string;
  /** Shelves picked when the count was made (İş Emri's Bakiyelerden Doldur starts from them). */
  locations: StockCountLocation[];
  status: StockCountStatus | string;
  status_label: string;
  /** Tam sayım: stock nobody counted is booked to 0 at posting (except pieces held for a cut / talep). */
  zero_uncounted: boolean;
  /** Deneme: its İşle is undone at once, so it never changes stock. Fixed when the count is made. */
  trial: boolean;
  /** The last İşle of a trial, for whoever sees the system side. */
  trial_result: TrialResult | null;
  counted_on: string;
  note: string;
  created_by_name: string | null;
  created_at: string;
  submitted_by_name: string | null;
  submitted_at: string | null;
  posted_by_name: string | null;
  posted_at: string | null;
  /**
   * Sacları İşle: the count's plates were booked into Sac Stoğu ahead of the
   * rest. From then on it takes no plate lines and its İşle leaves plates
   * alone. null: not yet; undefined: a backend that cannot do it.
   */
  plates_posted_at?: string | null;
  plates_posted_by_name?: string | null;
  line_count: number;
  counted_count: number;
  piece_line_count: number;
  piece_counted_count: number;
  /** Lines sent back to be counted again. */
  recount_count: number;
  /** Lines that differ; null while blind and on the list. */
  difference_count: number | null;
  /** Lines over the recount limit; null while blind and on the list. */
  over_limit_count: number | null;
  /** Counted plate / bar pieces and their kg — detail only. */
  piece_totals: { pieces: number; kg: string; pieces_without_weight: number } | null;
  /** Progress per location, the lines on no location last (id null) — detail only. */
  locations_progress: StockCountLocationProgress[] | null;
  /** İş Emri: progress per job box, the unassigned stock first — detail only (null on Hammadde). */
  jobs_progress: StockCountJobProgress[] | null;
  /** Parts sent to approval (the rest are still being counted) — detail only. */
  parts: CountPart[] | null;
  /** Sac / Boy / iş emri föyleri — detail only. */
  sheets: CountSheet[] | null;
  /** Review totals per kind — detail only, while the system side is visible. */
  review: Record<ReviewKind, ReviewKindSummary> | null;
  /** Whether the system side (system, difference, over-limit) is visible to this user now. */
  shows_system: boolean;
  /**
   * Sayım geçmişi is readable: an approver while the count is open, everyone
   * once it is closed (it holds the amounts a send-back emptied for a fresh count).
   */
  shows_history?: boolean;
  /** Whether this user may send lines back for a recount and post (approve_stock_count). */
  can_approve: boolean;
  /** The backend can open a part again without emptying it (reject-part `keep_amounts`). */
  reopens_parts?: boolean;
}

export interface StockCountLine {
  id: number;
  item: number;
  item_code: string;
  item_name: string;
  item_unit: string;
  /** İş Emri only; '' = the unassigned bucket. */
  job_no: string;
  /** The shelf it was counted on (Hammadde). */
  location: number | null;
  location_code: string | null;
  counted_quantity: string | number | null;
  counted_at: string | null;
  counted_by_name: string | null;
  /** Sent back by the approver: count it again. */
  recount: boolean;
  /** Booked to 0 at posting because nobody counted it (full count). */
  auto_zero: boolean;
  /** What the system held when the line was counted; null while blind. */
  system_quantity: string | number | null;
  difference: string | number | null;
  over_limit: boolean | null;
  note: string;
}

export interface PieceCountLine {
  id: number;
  item: number;
  item_code: string;
  item_name: string;
  kind: PieceKind | null;
  /** The lot this line counts; null = pieces the system did not know. */
  piece: number | null;
  piece_code: string | null;
  /** A plate sheet's code reserved on a Sac föyü (a sheet new to the system); '' otherwise. */
  code: string;
  location: number | null;
  location_code: string | null;
  /** The föy it was typed in from. */
  sheet: number | null;
  sheet_number: number | null;
  auto_zero: boolean;
  width_mm: string | null;
  length_mm: string;
  /** Plates: the outline (width × length its bounding box). */
  shape?: PieceShape;
  /** Irregular plates only: the estimated area in m². */
  area_m2?: string | null;
  job_no: string;
  counted_quantity: number | null;
  counted_at: string | null;
  counted_by_name: string | null;
  recount: boolean;
  system_quantity: number | string | null;
  difference: number | string | null;
  over_limit: boolean | null;
  unit_kg: string | null;
  counted_kg: string | null;
  heat_number: string;
  certificate_no: string;
  note: string;
  result_piece: number | null;
}

export interface StockCountsParams {
  page?: number;
  page_size?: number;
  status?: string;
  /** Comma-separated statuses, e.g. 'draft,review'. */
  status__in?: string;
  warehouse__code?: string;
  ordering?: string;
}

export interface StockCountLinesParams {
  page?: number;
  page_size?: number;
  /** One location's lines; 'none' = the lines on no location. */
  location?: number | 'none';
  /** Lot lines only: the lines typed in from one föy. */
  sheet?: number;
  /** Lot lines only: Sac (plate) or Boy (boy), each its own tab. */
  kind?: 'plate' | 'boy';
  /** İş Emri: one job box's lines ('' = the unassigned stock). */
  job_no?: string;
  search?: string;
  uncounted?: 'true';
  recount?: 'true';
  /** Only while the system side is visible. */
  over_limit?: 'true';
}

export interface StockCountLineInput {
  item: number;
  /** A card is one line per shelf: (item, job_no, location) picks the line. */
  location?: number | null;
  job_no?: string;
  counted_quantity?: string | null;
  note?: string;
}

export interface PieceCountLineInput {
  id?: number;
  /** A plate sheet's code: its own (a sheet the system knows) or one reserved on a Sac föyü. */
  code?: string;
  item?: number;
  width_mm?: string | null;
  length_mm?: string;
  shape?: PieceShape;
  area_m2?: string | null;
  job_no?: string;
  location?: number | null;
  /** The föy it is typed in from. */
  sheet?: number | null;
  counted_quantity?: number | null;
  heat_number?: string;
  certificate_no?: string;
  note?: string;
}

export interface CreateStockCountInput {
  warehouse_code: WarehouseCode;
  counted_on?: string;
  note?: string;
  location_ids?: number[];
  /** Tam sayım (default): stock nobody counted is booked to 0 at posting. */
  zero_uncounted?: boolean;
  /** Deneme: a rehearsal that never changes stock. */
  trial?: boolean;
}

export interface UpdateStockCountInput {
  counted_on?: string;
  note?: string;
  location_ids?: number[];
  zero_uncounted?: boolean;
}

export interface CountSheetInput {
  kind: CountSheetKind;
  location?: number | null;
  /** İş emri föyü: the job whose box it lists ('' = the unassigned stock). */
  job_no?: string;
  /** Sac föyü: how many sheet codes to reserve (1–500). */
  code_count?: number;
  /** Sac föyü: the year of the codes (the count date's year by default). */
  code_year?: number;
  /** Boy föyü (and the extras on an iş emri föyü): blank rows to print. */
  rows?: number;
  note?: string;
}

export interface RecountInput {
  line_ids?: number[];
  piece_line_ids?: number[];
  /** Cards nobody counted, to be counted. */
  missing_cards?: { item: number; job_no: string }[];
  /** Plate sheets nobody found (piece ids). */
  missing_pieces?: number[];
  /** Bars of a card and length nobody counted. */
  missing_bars?: { item: number; length_mm: string; job_no: string }[];
}

// --- Review (Kontrol): counted against the system ----------------------------------

/**
 * ok: matches; differs: counted ≠ system; missing: nobody counted it (or
 * booked to 0); new: a sheet the system did not know; changed: the right
 * count but card / size / rack to correct; uncounted: a line still empty.
 */
export type ReviewStatus = 'ok' | 'differs' | 'missing' | 'new' | 'changed' | 'uncounted';

export type ReviewStatusFilter = '' | 'differs' | 'missing' | 'over_limit' | 'new';

/** Where a card / bar group was counted: a shelf, how many, who. */
export interface ReviewPlace {
  code: string | null;
  quantity: string | number | null;
  counted_by: string | null;
}

interface ReviewRowBase {
  key: string;
  item: number;
  item_code: string;
  item_name: string;
  status: ReviewStatus | string;
  /** Some of its lines are to count again. */
  recount: boolean;
  /** The count lines behind it ([] for stock nobody counted). */
  line_ids: number[];
  /** Pieces held for a cut / İmalata Çıkış Talebi: not booked to 0 when missing. */
  held: number;
}

export interface CardReviewRow extends ReviewRowBase {
  kind: 'cards';
  item_unit: string;
  job_no: string;
  /** The total over its shelves; null while a line is uncounted. */
  counted: string | null;
  system: string | null;
  difference: string | null;
  over_limit: boolean;
  locations: ReviewPlace[];
}

export interface PlateReviewRow extends ReviewRowBase {
  kind: 'plate';
  line_id: number | null;
  code: string | null;
  /** The sheet in the system; null for a new one. */
  piece: number | null;
  width_mm: string | null;
  length_mm: string;
  shape: string | null;
  location_code: string | null;
  sheet_number: number | null;
  counted: number | null;
  system: number | null;
  system_item_code: string | null;
  system_width_mm: string | null;
  system_length_mm: string | null;
  system_location_code: string | null;
  /** What the föy corrects on a known sheet. */
  changes: ('card' | 'size' | 'location')[];
  counted_by: string | null;
}

export interface BarReviewRow extends ReviewRowBase {
  kind: 'boy';
  length_mm: string;
  job_no: string;
  counted: number | null;
  system: number | null;
  difference: number | null;
  over_limit: boolean;
  locations: ReviewPlace[];
}

export type ReviewRow = CardReviewRow | PlateReviewRow | BarReviewRow;

/** A sheet the system holds that nobody found on the count. */
export interface UncountedPlateRow extends PlateReviewRow {
  system: number;
  /** How many of it stay, held for a cut / talep (the rest goes to 0). */
  held: number;
  /** How and when the sheet came into stock: "Mal kabul", "Fire sac", "Elle giriş"… */
  origin_label: string;
  created_at: string;
}

/** What Sacları İşle would do now (approver only). */
export interface PlatesPreview {
  ready: boolean;
  /** Why not, when `ready` is false. */
  reason: string;
  zero_uncounted: boolean;
  /** Sheets on the count's plate lines, and how many of them are new to the system. */
  counted: number;
  new: number;
  /** Full count: sheets nobody found that go to 0, and those left because they are held. */
  to_zero: number;
  kept: number;
  uncounted: UncountedPlateRow[];
  /** Numbers of the Sac föyleri nothing was typed into: their codes cannot be used afterwards. */
  empty_sheets: number[];
  /** Goes back with the booking: a list that changed since it was read is refused. */
  token: string;
}

export interface ReviewParams {
  kind: ReviewKind;
  status?: ReviewStatusFilter;
  search?: string;
  page?: number;
  page_size?: number;
}

/** What happened to a line's amount (Sayım geçmişi). */
export type CountEntryAction = 'entered' | 'changed' | 'cleared' | 'sent_back' | 'removed';

/**
 * One step of a count line's amount: who did what and when. Kept for good,
 * also after the line was corrected, emptied or removed. Only what was
 * counted is in it, never the system's stock.
 */
export interface CountEntry {
  id: number;
  at: string;
  user_name: string | null;
  action: CountEntryAction | string;
  action_label: string;
  kind: 'card' | 'piece';
  line_id: number;
  item: number;
  item_code: string;
  item_name: string;
  item_unit: string;
  location: number | null;
  /** The shelf as it was called then ('' = no shelf). */
  location_code: string;
  sheet: number | null;
  sheet_number: number | null;
  job_no: string;
  /** Plate lines: the plate's code. */
  code: string;
  width_mm: string | null;
  length_mm: string | null;
  old_quantity: string | null;
  new_quantity: string | null;
  /** Whose amount was replaced, emptied or removed. */
  old_user_name: string | null;
  note: string;
}

export interface CountHistoryParams {
  /** Everything but a first entry: corrections, emptied, sent back, removed. */
  corrections?: 'true';
  search?: string;
  page?: number;
  page_size?: number;
}

export interface PrefillInput {
  /** Omitted: the count's own locations; []: the whole warehouse. */
  location_ids?: number[];
  category_code?: string;
  code_prefix?: string;
  job_no?: string;
  cards?: boolean;
  pieces?: boolean;
}

export interface PrefillResult {
  added: { cards: number; pieces: number };
}

const BASE = '/warehouse/stock-counts/';
const detail = (id: number) => `${BASE}${id}/`;
/** The largest page the lines endpoints serve. */
export const MAX_LINES_PAGE = 1000;

export const countKeys = {
  all: ['stockCounts'] as const,
  list: (params: StockCountsParams) => ['stockCounts', 'list', params] as const,
  detail: (id: number) => ['stockCounts', 'detail', id] as const,
  lines: (id: number, params: StockCountLinesParams) =>
    ['stockCounts', 'lines', id, params] as const,
  pieceLines: (id: number, params: StockCountLinesParams) =>
    ['stockCounts', 'piece-lines', id, params] as const,
  review: (id: number, params: ReviewParams) => ['stockCounts', 'review', id, params] as const,
  history: (id: number, params: CountHistoryParams) =>
    ['stockCounts', 'history', id, params] as const,
  parts: (status: string) => ['stockCounts', 'parts', status] as const,
  partReview: (id: number, key: string) => ['stockCounts', 'part-review', id, key] as const,
  platesPreview: (id: number) => ['stockCounts', 'plates-preview', id] as const,
};

/** The backend's `detail` message, else the fallback. */
export function countErrorMessage(error: unknown, fallback: string): string {
  if (isApiError(error)) {
    const data = error.data as { detail?: unknown } | unknown[] | undefined;
    if (data && !Array.isArray(data) && typeof data.detail === 'string') return data.detail;
    if (Array.isArray(data)) return JSON.stringify(data);
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function getStockCounts(params: StockCountsParams, signal?: AbortSignal) {
  return apiFetch<unknown>(BASE, { params: { ...params }, signal }).then((data) =>
    toPaginated<StockCount>(data),
  );
}

export function stockCountsQueryOptions(params: StockCountsParams) {
  return queryOptions({
    queryKey: countKeys.list(params),
    queryFn: ({ signal }) => getStockCounts(params, signal),
  });
}

export function stockCountQueryOptions(id: number) {
  return queryOptions({
    queryKey: countKeys.detail(id),
    queryFn: ({ signal }) => apiFetch<StockCount>(detail(id), { signal }),
  });
}

export function stockCountLinesQueryOptions(id: number, params: StockCountLinesParams) {
  return queryOptions({
    queryKey: countKeys.lines(id, params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(`${detail(id)}lines/`, { params: { ...params }, signal }).then((data) =>
        toPaginated<StockCountLine>(data),
      ),
  });
}

export function stockCountPieceLinesQueryOptions(id: number, params: StockCountLinesParams) {
  return queryOptions({
    queryKey: countKeys.pieceLines(id, params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(`${detail(id)}piece-lines/`, { params: { ...params }, signal }).then(
        (data) => toPaginated<PieceCountLine>(data),
      ),
  });
}

export function stockCountReviewQueryOptions(id: number, params: ReviewParams) {
  return queryOptions({
    queryKey: countKeys.review(id, params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(`${detail(id)}review/`, { params: reviewParams(params), signal }).then(
        (data) => toPaginated<ReviewRow>(data),
      ),
  });
}

/** Sayım geçmişi: every step of the count's lines, newest first. */
export function stockCountHistoryQueryOptions(id: number, params: CountHistoryParams) {
  return queryOptions({
    queryKey: countKeys.history(id, params),
    queryFn: ({ signal }) =>
      apiFetch<unknown>(`${detail(id)}history/`, { params: { ...params }, signal }).then((data) =>
        toPaginated<CountEntry>(data),
      ),
  });
}

/** A review row of one part: its lines in the row and what they counted (`here`). */
export type PartReviewRow = ReviewRow & { here_line_ids: number[]; here: string | number | null };
export type PartReview = Record<ReviewKind, PartReviewRow[]>;

/** Parts of open counts: waiting for approval (review) or approved. */
export function countPartsQueryOptions(status: 'review' | 'approved' | 'all') {
  return queryOptions({
    queryKey: countKeys.parts(status),
    queryFn: ({ signal }) =>
      apiFetch<CountPartRow[]>(`${BASE}parts/`, { params: { status }, signal }),
  });
}

/** One part against the system (approvers only). */
export function partReviewQueryOptions(id: number, key: string) {
  return queryOptions({
    queryKey: countKeys.partReview(id, key),
    queryFn: ({ signal }) =>
      apiFetch<PartReview>(`${detail(id)}part-review/`, { params: { key }, signal }),
  });
}

/** The review's query params: an empty status or search is left out. */
function reviewParams({ status, search, ...rest }: ReviewParams) {
  return {
    ...rest,
    ...(status ? { status } : {}),
    ...(search?.trim() ? { search: search.trim() } : {}),
  };
}

type Params = Record<string, string | number>;

/** Every row of a paginated endpoint, a page of 1000 at a time (the print sheet, Excel). */
async function fetchAll<T>(url: string, signal?: AbortSignal, params: Params = {}): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 1; ; page += 1) {
    const data = toPaginated<T>(
      await apiFetch<unknown>(url, {
        params: { ...params, page, page_size: MAX_LINES_PAGE },
        signal,
      }),
    );
    rows.push(...data.results);
    if (!data.next || data.results.length === 0 || rows.length >= data.count) return rows;
  }
}

/** The `job_no` filter of one job box: the unassigned stock ('') is sent as 'none'. */
export const jobParam = (jobNo: string) => jobNo || 'none';

/**
 * All card and lot lines of a count (or of one job box, `jobNo`), in the
 * backend's order (location, then code).
 */
export async function fetchAllCountLines(id: number, signal?: AbortSignal, jobNo?: string) {
  const params: Params = jobNo === undefined ? {} : { job_no: jobParam(jobNo) };
  const [cards, pieces] = await Promise.all([
    fetchAll<StockCountLine>(`${detail(id)}lines/`, signal, params),
    fetchAll<PieceCountLine>(`${detail(id)}piece-lines/`, signal, params),
  ]);
  return { cards, pieces };
}

/**
 * The line a card already has on one shelf (`location`) or in one job box
 * (`jobNo`), read from the server now: the list on screen is one page of it and
 * may be minutes old. Saving an amount for the same card and place writes that
 * line, so whoever adds a found card has to know it is there.
 */
export async function fetchCountCardLine(
  id: number,
  where: { item: number; code: string; location?: number; jobNo?: string },
  signal?: AbortSignal,
): Promise<StockCountLine | null> {
  const rows = await fetchAll<StockCountLine>(`${detail(id)}lines/`, signal, {
    search: where.code,
    ...(where.location !== undefined ? { location: where.location } : {}),
    ...(where.jobNo !== undefined ? { job_no: jobParam(where.jobNo) } : {}),
  });
  // The search also finds by name, job and shelf: only this card's own line counts.
  return (
    rows.find(
      (row) =>
        row.item === where.item &&
        (where.location !== undefined
          ? row.location === where.location
          : row.location === null && row.job_no === (where.jobNo ?? '')),
    ) ?? null
  );
}

/** Every review row of one kind (with the status filter / search shown), for the Excel. */
export function fetchAllReviewRows(
  id: number,
  params: Omit<ReviewParams, 'page' | 'page_size'>,
  signal?: AbortSignal,
) {
  return fetchAll<ReviewRow>(`${detail(id)}review/`, signal, reviewParams(params));
}

export function createStockCount(data: CreateStockCountInput) {
  return apiFetch<StockCount>(BASE, { method: 'POST', body: data });
}

export function updateStockCount(id: number, data: UpdateStockCountInput) {
  return apiFetch<StockCount>(detail(id), { method: 'PATCH', body: data });
}

/** Upserts card lines by (item, job_no, location); a counted_quantity records the system snapshot. */
export function setStockCountLines(id: number, lines: StockCountLineInput[]) {
  return apiFetch<StockCount>(`${detail(id)}lines/`, { method: 'POST', body: lines });
}

/** Lot lines by id, a plate sheet by its code, or new ones (bars, unknown lots) by card and size. */
export function setStockCountPieceLines(id: number, lines: PieceCountLineInput[]) {
  return apiFetch<StockCount>(`${detail(id)}piece-lines/`, { method: 'POST', body: lines });
}

export function removeStockCountLines(id: number, ids: number[]) {
  return apiFetch<{ removed: number }>(`${detail(id)}remove-lines/`, {
    method: 'POST',
    body: { ids },
  });
}

export function removeStockCountPieceLines(id: number, ids: number[]) {
  return apiFetch<{ removed: number }>(`${detail(id)}remove-piece-lines/`, {
    method: 'POST',
    body: { ids },
  });
}

/**
 * A Sac / Boy / iş emri föyü; returns the count with it in `sheets` (201). An
 * iş emri föyü also brings the job's box onto the count, and is one per job.
 */
export function createCountSheet(id: number, data: CountSheetInput) {
  return apiFetch<StockCount>(`${detail(id)}sheets/`, { method: 'POST', body: data });
}

/** A föy nothing was typed in from (its reserved codes stay unused). */
export function removeCountSheet(id: number, sheetId: number) {
  return apiFetch<StockCount>(`${detail(id)}remove-sheet/`, {
    method: 'POST',
    body: { id: sheetId },
  });
}

export function prefillStockCount(id: number, data: PrefillInput) {
  return apiFetch<PrefillResult>(`${detail(id)}prefill/`, { method: 'POST', body: data });
}

/** İş Emri: an empty line for each card and bar length the job's box holds (lines there stay). */
export function fillJobBox(id: number, jobNo: string) {
  return apiFetch<{ added: { cards: number; bars: number } }>(`${detail(id)}job-box/`, {
    method: 'POST',
    body: { job_no: jobNo },
  });
}

/** A shelf / föy / job box its counters are done with → Onayda. */
export function submitCountPart(id: number, key: string) {
  return apiFetch<StockCount>(`${detail(id)}submit-part/`, { method: 'POST', body: { key } });
}

/** Onayda → Onaylandı (approver only): locked until the count is posted. */
export function approveCountPart(id: number, key: string) {
  return apiFetch<StockCount>(`${detail(id)}approve-part/`, { method: 'POST', body: { key } });
}

export interface RejectPartInput {
  key: string;
  /** The lines to count again; none: all of the part's lines. */
  line_ids?: number[];
  piece_line_ids?: number[];
  note?: string;
  /**
   * Only open the part again, emptying no line (something was forgotten). Send
   * it only to a backend that says `reopens_parts`: an older one ignores it and
   * empties every line.
   */
  keep_amounts?: true;
}

/**
 * Back to its counters (approver only): the chosen lines (or all) emptied, or,
 * with `keep_amounts`, only opened again with every amount kept.
 */
export function rejectCountPart(id: number, data: RejectPartInput) {
  return apiFetch<StockCount>(`${detail(id)}reject-part/`, { method: 'POST', body: data });
}

/** Sayımda → Kontrolde once every part is approved; 400 with a `detail` otherwise. */
export function submitStockCount(id: number) {
  return apiFetch<StockCount>(`${detail(id)}submit/`, { method: 'POST' });
}

/**
 * Kontrolde → Sayımda with the chosen lines emptied, and stock nobody counted
 * added as lines to count (approver only).
 */
export function recountStockCount(id: number, data: RecountInput) {
  return apiFetch<StockCount>(`${detail(id)}recount/`, { method: 'POST', body: data });
}

/** Kontrolde → İşlendi (approver only); a trial stays Kontrolde and gets its trial_result. */
export function postStockCount(id: number) {
  return apiFetch<StockCount>(`${detail(id)}post/`, { method: 'POST' });
}

/** What Sacları İşle would do now: never cached, it is read just before stock changes. */
export function platesPreviewQueryOptions(id: number) {
  return queryOptions({
    queryKey: countKeys.platesPreview(id),
    queryFn: ({ signal }) => apiFetch<PlatesPreview>(`${detail(id)}plates-preview/`, { signal }),
    staleTime: 0,
    gcTime: 0,
  });
}

/**
 * Sacları İşle (approver only): the count's plates into Sac Stoğu now; the
 * count stays open for its cards and bars. Not undone. `token`: of the preview
 * that was read; only that list is booked.
 */
export function postCountPlates(id: number, token: string) {
  return apiFetch<StockCount>(`${detail(id)}post-plates/`, {
    method: 'POST',
    body: { token },
  });
}

export function cancelStockCount(id: number) {
  return apiFetch<StockCount>(`${detail(id)}cancel/`, { method: 'POST' });
}

/** Every count mutation refreshes the counts; posting also moves stock and lots. */
export function useCountMutation<TArgs, TResult>(
  fn: (args: TArgs) => Promise<TResult>,
  options: { movesStock?: boolean } = {},
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: countKeys.all });
      if (options.movesStock) {
        void queryClient.invalidateQueries({ queryKey: stockKeys.all });
        void queryClient.invalidateQueries({ queryKey: pieceKeys.all });
        void queryClient.invalidateQueries({ queryKey: ['procurementItems'] });
      }
    },
  });
}
