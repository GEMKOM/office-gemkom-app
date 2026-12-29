import { Text } from '@mantine/core';
import type {
  Item,
  ItemPieceStock,
  ItemRequest,
  PiecePlaceCode,
  PiecePlaceTotal,
} from '@/api/procurement/items';
import { missingWeightText } from '@/api/warehouse/pieces';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  formatQuantity,
  round3,
  toNumber,
} from '@/lib/format';
import { StatusBadge, type DataTableColumn, type StatusFamily } from '@/ui';

const dash = (value: unknown) =>
  value === null || value === undefined || value === '' ? '-' : String(value as string | number);

function Badge({ label, color, title }: { label: string; color: StatusFamily; title?: string }) {
  return (
    <span title={title}>
      <StatusBadge color={color}>{label}</StatusBadge>
    </span>
  );
}

/** Legacy renderEuro: '-' for anything that is not a finite number. */
export function renderEuro(value: number | string | null | undefined): string {
  return toNumber(value) === null ? '-' : formatCurrency(value, 'EUR');
}

const PRICE_SOURCES: Record<string, { label: string; color: StatusFamily; title: string }> = {
  po_line: {
    label: 'PO',
    color: 'green',
    title:
      'Bu ürün için satınalma siparişi (PO) oluşturuldu. Fiyat, onaylı sipariş satırından gelir.',
  },
  recommended_offer: {
    label: 'ÖNERİLEN TEKLİF',
    color: 'blue',
    title:
      'Henüz PO yok. Tedarikçi teklifi “önerilen” olarak işaretlenmiş; fiyat bu tekliften gelir.',
  },
  any_offer: {
    label: 'TEKLİF VAR',
    color: 'yellow',
    title:
      'Henüz PO yok ve önerilen teklif yok. En az bir tedarikçi teklifi var; fiyat bu tekliflerden gelir.',
  },
  historical_po: {
    label: 'GEÇMİŞ PO',
    color: 'grey',
    title:
      'Bu ürün için PO/teklif yok. Fiyat, sistemde aynı katalog kaleminin en son PO satırından alınır.',
  },
};

function PriceSource({ value }: { value: Item['latest_unit_price_source'] }) {
  if (!value) return <Badge label="YOK" color="grey" title="Fiyat bulunamadı." />;
  const def = PRICE_SOURCES[value];
  if (!def) return <Badge label={String(value)} color="grey" title="Bilinmeyen fiyat kaynağı." />;
  return <Badge label={def.label} color={def.color} title={def.title} />;
}

// Every cell of the list is set in the table's own font and size: a row that
// mixed a monospace code, a larger name and larger quantities read as uneven.
// Numbers share one weight and equal-width digits, so they line up down a column.
const NUMBER = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const;

/** A stock-ledger quantity: red below zero, dimmed at zero, '-' when unknown. */
function StockQuantity({ value }: { value: number | string | null | undefined }) {
  const n = toNumber(value);
  if (n === null) return <>-</>;
  return (
    <Text inherit fw={500} style={NUMBER} c={n < 0 ? 'red.8' : n > 0 ? 'green.8' : 'dimmed'}>
      {formatNumber(value, 2)}
    </Text>
  );
}

// ---- plate / bar cards -------------------------------------------------------
// Their stock is pieces (Sac Stoğu / Boy Stoğu), never the ledger balance the
// three quantity columns read, which stays 0 for them. The list sends what
// the pieces add up to per warehouse: bars in metres, plates in kg.

/** The card's piece totals; undefined for a card that is not kept as pieces. */
export const pieceStock = (row: Item): ItemPieceStock | undefined => row.piece_stock ?? undefined;

const PIECE_WORD = { plate: 'sac', boy: 'boy' } as const;

/** "25 boy", "3 sac". */
export function pieceCount(kind: ItemPieceStock['kind'], pieces: number): string {
  return `${formatNumber(pieces, 0)} ${PIECE_WORD[kind]}`;
}

/** A bar total in metres: "147 m", "3,9 m". */
export const metres = (value: number | string | null | undefined) =>
  `${formatQuantity(value ?? 0)} m`;
/** A weight: "706,5 kg", "5.399,31 kg". */
export const kilos = (value: number | string | null | undefined) =>
  `${formatNumber(value ?? 0, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} kg`;

/**
 * What a place holds, in the card's measure: a bar card's total length, a
 * plate card's total weight. `unknown`: the weight cannot be worked out for
 * all of it (the card lacks its thickness), so the count stands in or beside it.
 */
export function pieceAmount(
  kind: ItemPieceStock['kind'],
  total: PiecePlaceTotal | undefined,
): { text: string; unknown: boolean; value: number | null } {
  if (!total || total.pieces === 0) {
    return { text: kind === 'boy' ? '0 m' : '0 kg', unknown: false, value: 0 };
  }
  if (kind === 'boy') {
    return { text: metres(total.length_m), unknown: false, value: toNumber(total.length_m) };
  }
  const weight = toNumber(total.kg) ?? 0;
  // No sheet has a weight: say how many there are instead of "0 kg".
  if (total.kg_unknown && weight === 0) {
    return { text: pieceCount(kind, total.pieces), unknown: true, value: null };
  }
  return { text: kilos(total.kg), unknown: total.kg_unknown, value: weight };
}

/** The hover text of a place's amount: the count, and the other measure. */
function pieceAmountTitle(kind: ItemPieceStock['kind'], total: PiecePlaceTotal): string {
  const parts = [pieceCount(kind, total.pieces)];
  if (kind === 'boy') parts.push(metres(total.length_m));
  const weight = toNumber(total.kg) ?? 0;
  if (weight > 0) parts.push(kilos(total.kg));
  if (total.kg_unknown) {
    parts.push(
      weight > 0
        ? 'bir kısmının ağırlığı hesaplanamıyor'
        : `ağırlık hesaplanamıyor (${missingWeightText(kind).toLocaleLowerCase('tr-TR')})`,
    );
  }
  return parts.join(' · ');
}

/** What a piece card holds somewhere, in its measure, with a mark when a weight is missing. */
function PieceTotal({
  kind,
  total,
}: {
  kind: ItemPieceStock['kind'];
  total: PiecePlaceTotal | undefined;
}) {
  const amount = pieceAmount(kind, total);
  if (!total || total.pieces === 0) {
    return (
      <Text inherit fw={500} c="dimmed" style={NUMBER}>
        {amount.text}
      </Text>
    );
  }
  return (
    <Text inherit fw={500} c="green.8" style={NUMBER} title={pieceAmountTitle(kind, total)}>
      {amount.text}
      {amount.unknown ? (
        <Text span inherit c="yellow.8" ml={4} aria-label="Ağırlığı eksik">
          <i className="fas fa-exclamation-triangle" aria-hidden />
        </Text>
      ) : null}
    </Text>
  );
}

/** One of the three quantity columns: the ledger balance, or a piece card's total there. */
function PlaceQuantity({
  row,
  place,
  ledger,
}: {
  row: Item;
  place: PiecePlaceCode;
  ledger: number | string | null | undefined;
}) {
  const stock = pieceStock(row);
  if (!stock) return <StockQuantity value={ledger} />;
  return <PieceTotal kind={stock.kind} total={stock.places[place]} />;
}

/** Two places of a piece card added up; undefined when neither holds anything. */
export function addPlaces(
  a: PiecePlaceTotal | undefined,
  b: PiecePlaceTotal | undefined,
): PiecePlaceTotal | undefined {
  if (!a || !b) return a ?? b;
  const length = a.length_m === null && b.length_m === null;
  return {
    lots: a.lots + b.lots,
    pieces: a.pieces + b.pieces,
    length_m: length ? null : round3((toNumber(a.length_m) ?? 0) + (toNumber(b.length_m) ?? 0)),
    kg: round3((toNumber(a.kg) ?? 0) + (toNumber(b.kg) ?? 0)),
    kg_unknown: a.kg_unknown || b.kg_unknown,
  };
}

/** Toplam of a piece card: what it holds in Hammadde and İş Emri together. */
const pieceTotal = (stock: ItemPieceStock) =>
  addPlaces(stock.places.HAMMADDE, stock.places.IS_EMRI);

/** Toplam of any other card: its two ledger balances added; null when neither is known. */
function ledgerTotal(row: Item): number | null {
  const free = toNumber(row.stock_quantity);
  const jobs = toNumber(row.job_area_quantity);
  return free === null && jobs === null ? null : round3((free ?? 0) + (jobs ?? 0));
}

/** Toplam: Hammadde + İş Emri, in the measure the two columns are in. */
function TotalQuantity({ row }: { row: Item }) {
  const stock = pieceStock(row);
  if (!stock) return <StockQuantity value={ledgerTotal(row)} />;
  return <PieceTotal kind={stock.kind} total={pieceTotal(stock)} />;
}

function totalExport(row: Item) {
  const stock = pieceStock(row);
  if (!stock) return ledgerTotal(row) ?? '';
  return pieceAmount(stock.kind, pieceTotal(stock)).value ?? '';
}

/** For Excel: the number the cell shows (bars in m, plates in kg; '' when it has no weight). */
function placeExport(row: Item, place: PiecePlaceCode, ledger: number | string | null | undefined) {
  const stock = pieceStock(row);
  if (!stock) return toNumber(ledger) ?? '';
  return pieceAmount(stock.kind, stock.places[place]).value ?? '';
}

/** Whether a card on the page has pieces at a supplier (the Fasonda column shows then). */
export const hasFasonPieces = (rows: readonly Item[]) =>
  rows.some((row) => (pieceStock(row)?.places.FASON?.pieces ?? 0) > 0);

const nowrap = (text: string) => <span style={{ whiteSpace: 'nowrap' }}>{text}</span>;

const unitLabel = (row: Item) => row.unit_label || row.unit || '-';
const typeLabel = (row: Item) => row.item_type_label || row.item_type || '-';

// Module scope so DataTable rows stay memoized. Sortable set and ordering
// fields = legacy table (it sent the column field as `ordering`).
export const itemColumns: DataTableColumn<Item>[] = [
  {
    key: 'code',
    header: 'Ürün Kodu',
    sortable: true,
    // The table's own font, not the monospace of other lists; equal-width
    // digits keep the groups of the code under each other.
    render: (row) => <span style={NUMBER}>{row.code || '-'}</span>,
  },
  {
    key: 'name',
    header: 'Ürün Adı',
    sortable: true,
    // Long names end in "…" (in full on hover) so the quantities stay on screen.
    maxWidth: 'clamp(180px, 19vw, 560px)',
    cellTitle: (row) => row.name,
    render: (row) => (
      <Text inherit fw={500}>
        {row.name || '-'}
      </Text>
    ),
  },
  {
    key: 'category_code',
    header: 'Aile',
    sortable: true,
    sortKey: 'category__code',
    maxWidth: 'clamp(110px, 11vw, 220px)',
    cellTitle: (row) =>
      [row.category_group, row.category_code, row.category_name].filter(Boolean).join(' · '),
    exportValue: (row) => [row.category_code, row.category_name].filter(Boolean).join(' '),
    render: (row) =>
      row.category_code ? (
        // The code is the start of the Ürün Kodu already: the name only.
        <span
          title={[row.category_group, row.category_code, row.category_name]
            .filter(Boolean)
            .join(' · ')}
        >
          {row.category_name || row.category_code}
        </span>
      ) : (
        '-'
      ),
  },
  {
    key: 'is_active',
    header: 'Durum',
    sortable: true,
    sortKey: 'is_active',
    // The list opens on the active cards: a laptop can do without the column.
    hideBelow: 1700,
    exportValue: (row) => (row.is_active === false ? 'Pasif' : 'Aktif'),
    render: (row) =>
      row.is_active === false ? (
        <Badge
          label="Pasif"
          color="grey"
          title="Eski satırlarda kalır; yeni talep aramasında en sonda listelenir."
        />
      ) : (
        <Badge label="Aktif" color="green" />
      ),
  },
  {
    key: 'unit_label',
    header: 'Birim',
    sortable: true,
    sortKey: 'unit',
    accessor: unitLabel,
    render: unitLabel,
  },
  {
    key: 'item_type_label',
    header: 'Tip',
    sortable: true,
    sortKey: 'item_type',
    accessor: typeLabel,
    render: typeLabel,
  },
  {
    key: 'stock_quantity',
    header: 'Hammadde',
    sortable: true,
    align: 'right',
    exportValue: (row) => placeExport(row, 'HAMMADDE', row.stock_quantity),
    render: (row) => <PlaceQuantity row={row} place="HAMMADDE" ledger={row.stock_quantity} />,
  },
  {
    key: 'job_area_quantity',
    header: nowrap('İş Emri'),
    exportHeader: 'İş Emri',
    sortable: true,
    align: 'right',
    exportValue: (row) => placeExport(row, 'IS_EMRI', row.job_area_quantity),
    render: (row) => <PlaceQuantity row={row} place="IS_EMRI" ledger={row.job_area_quantity} />,
  },
  {
    key: 'total_quantity',
    // Not a balance the backend keeps: the two columns before it, added up.
    header: <span title="Hammadde + İş Emri">Toplam</span>,
    exportHeader: 'Toplam (Hammadde + İş Emri)',
    sortable: false,
    align: 'right',
    exportValue: totalExport,
    render: (row) => <TotalQuantity row={row} />,
  },
  {
    key: 'finished_quantity',
    header: 'Mamul',
    sortable: true,
    align: 'right',
    // Nothing is kept in Mamul yet: off on a laptop, where the row has to fit
    // beside the open menu (Sütunlar brings it back).
    hideBelow: 1700,
    exportValue: (row) => placeExport(row, 'MAMUL', row.finished_quantity),
    render: (row) => <PlaceQuantity row={row} place="MAMUL" ledger={row.finished_quantity} />,
  },
  {
    key: 'latest_unit_price_eur',
    header: nowrap('Son Fiyat (€)'),
    exportHeader: 'Son Birim Fiyat (€)',
    sortable: true,
    sortKey: 'last_price_eur',
    align: 'right',
    exportValue: (row) => toNumber(row.latest_unit_price_eur) ?? '',
    render: (row) => (
      <Text inherit fw={500} style={NUMBER}>
        {renderEuro(row.latest_unit_price_eur)}
      </Text>
    ),
  },
  {
    key: 'latest_unit_price_source',
    header: nowrap('Fiyat Kaynağı'),
    exportHeader: 'Fiyat Kaynağı',
    sortable: true,
    sortKey: 'last_price_source',
    hideBelow: 1700,
    exportValue: (row) =>
      row.latest_unit_price_source
        ? (PRICE_SOURCES[row.latest_unit_price_source]?.label ?? row.latest_unit_price_source)
        : '',
    render: (row) => <PriceSource value={row.latest_unit_price_source} />,
  },
  {
    key: 'created_at',
    // When the card itself was opened: not an opening stock (that is in Stok Hareketleri).
    header: nowrap('Kart Açılışı'),
    exportHeader: 'Kart Açılışı',
    sortable: true,
    exportValue: (row) =>
      row.created_at
        ? [formatDateTime(row.created_at), row.created_by_name].filter(Boolean).join(' · ')
        : '',
    render: (row) => <CreatedCell at={row.created_at} by={row.created_by_name} />,
  },
];

/** Pieces at suppliers; on the list only while a card on the page has some. */
export const fasonColumn: DataTableColumn<Item> = {
  key: 'fason_quantity',
  header: 'Fasonda',
  sortable: false,
  align: 'right',
  exportValue: (row) => (pieceStock(row) ? placeExport(row, 'FASON', null) : ''),
  render: (row) =>
    pieceStock(row) ? <PlaceQuantity row={row} place="FASON" ledger={null} /> : '-',
};

/**
 * Excel only: what the quantity columns of the row are counted in. On screen
 * a bar card's total says "m" and a plate card's "kg" beside the number; in a
 * sheet the cells are bare numbers, and the card's own unit (Birim) can be
 * another one.
 */
export const stockMeasure = (row: Item): string => {
  const stock = pieceStock(row);
  if (!stock) return unitLabel(row) === '-' ? '' : unitLabel(row);
  return stock.kind === 'boy' ? 'm' : 'kg';
};

const measureColumn: DataTableColumn<Item> = {
  key: 'stock_measure',
  header: 'Stok Ölçüsü',
  exportValue: stockMeasure,
  render: stockMeasure,
};

/**
 * Excel only: how many sheets / bars a sac or boy card holds in Hammadde and
 * İş Emri. A sheet without a weight has an empty kg cell: the count says it is there.
 */
const pieceCountColumn: DataTableColumn<Item> = {
  key: 'piece_count',
  header: 'Parça Adedi (sac / boy)',
  exportValue: (row) => {
    const stock = pieceStock(row);
    return stock ? (pieceTotal(stock)?.pieces ?? 0) : '';
  },
  render: () => null,
};

const QUANTITY_KEYS = [
  'stock_quantity',
  'job_area_quantity',
  'total_quantity',
  'finished_quantity',
  'fason_quantity',
];

/**
 * What Dışa Aktar writes: the columns on screen, in the user's order. After
 * the last quantity among them (none shown: nothing is added) come Fasonda
 * when a card in the file has pieces at a supplier (on screen the column
 * follows the page that is open; the file must not), Stok Ölçüsü, and the
 * piece count when the file holds sac / boy cards.
 */
export function exportColumns(
  shown: readonly DataTableColumn<Item>[],
  rows: readonly Item[] = [],
): DataTableColumn<Item>[] {
  const last = shown.reduce((at, column, i) => (QUANTITY_KEYS.includes(column.key) ? i : at), -1);
  if (last < 0) return [...shown];
  const fason =
    hasFasonPieces(rows) && !shown.some((column) => column.key === fasonColumn.key)
      ? [fasonColumn]
      : [];
  const pieces = rows.some((row) => pieceStock(row)) ? [pieceCountColumn] : [];
  return [
    ...shown.slice(0, last + 1),
    ...fason,
    measureColumn,
    ...pieces,
    ...shown.slice(last + 1),
  ];
}

export interface ItemColumnOptions {
  /** Fasonda, after Mamul: only while a card on the page has pieces at a supplier. */
  fason?: boolean;
  /**
   * Columns a narrow screen hides by default that the list is being filtered
   * on (Durum, Mamul): they stay on screen whatever its width.
   */
  keep?: readonly string[];
}

/** The list's columns. */
export function itemColumnsWith({
  fason = false,
  keep = [],
}: ItemColumnOptions = {}): DataTableColumn<Item>[] {
  if (!fason && keep.length === 0) return itemColumns;
  const kept = itemColumns.map((column) =>
    keep.includes(column.key) ? { ...column, hideBelow: undefined } : column,
  );
  if (!fason) return kept;
  const at = kept.findIndex((column) => column.key === 'finished_quantity') + 1;
  return [...kept.slice(0, at), fasonColumn, ...kept.slice(at)];
}

/**
 * When and by whom a card was opened, on one line each so every row is as
 * tall as the next. Cards older than the record (Aralık 2026) show a dash.
 */
export function CreatedCell({ at, by }: { at?: string | null; by?: string | null }) {
  if (!at) {
    return (
      <Text
        span
        inherit
        c="dimmed"
        title="Kartın açılış kaydı yok: Aralık 2026'dan önce açılan kartlarda tutulmuyordu"
      >
        –
      </Text>
    );
  }
  return (
    <Text
      inherit
      style={{ whiteSpace: 'nowrap' }}
      title={`${formatDateTime(at)} · ${by || 'Sistem / aktarım'}`}
    >
      {formatDate(at)}
      <Text span inherit c="dimmed" ml={6}>
        {by || 'Sistem / aktarım'}
      </Text>
    </Text>
  );
}

const statusOf = (row: ItemRequest) => row.status_label || row.status || '-';
const quantityOf = (row: ItemRequest) => row.item_details?.quantity;

function requestBase(statusColor: StatusFamily): DataTableColumn<ItemRequest>[] {
  return [
    {
      key: 'request_number',
      header: 'Talep No',
      sortable: true,
      render: (row) => (
        <Text fw={600} size="sm">
          {dash(row.request_number)}
        </Text>
      ),
    },
    { key: 'title', header: 'Başlık', sortable: true, render: (row) => dash(row.title) },
    {
      key: 'status_label',
      header: 'Durum',
      sortable: true,
      accessor: statusOf,
      render: (row) =>
        statusOf(row) === '-' ? (
          '-'
        ) : (
          <StatusBadge color={statusColor}>{statusOf(row)}</StatusBadge>
        ),
    },
    { key: 'priority', header: 'Öncelik', sortable: true, render: (row) => dash(row.priority) },
    {
      key: 'requestor',
      header: 'Talep Eden',
      sortable: true,
      render: (row) => dash(row.requestor),
    },
    {
      key: 'created_at',
      header: 'Oluşturulma',
      sortable: true,
      render: (row) => (row.created_at ? formatDate(row.created_at) : '-'),
    },
  ];
}

const quantityColumn: DataTableColumn<ItemRequest> = {
  key: 'item_details.quantity',
  header: 'Miktar',
  sortable: false,
  render: (row) => formatQuantity(quantityOf(row)),
};

export const purchaseRequestColumns: DataTableColumn<ItemRequest>[] = [
  ...requestBase('blue'),
  quantityColumn,
  {
    key: 'total_amount_eur',
    header: 'Toplam Tutar',
    sortable: true,
    accessor: (row) => toNumber(row.total_amount_eur),
    render: (row) =>
      row.total_amount_eur ? (
        <Text size="sm" fw={500} c="green.8">
          {formatNumber(row.total_amount_eur, 2)} €
        </Text>
      ) : (
        '-'
      ),
  },
];

export const planningRequestColumns: DataTableColumn<ItemRequest>[] = [
  ...requestBase('green'),
  {
    key: 'needed_date',
    header: 'İhtiyaç Tarihi',
    sortable: true,
    render: (row) => (row.needed_date ? formatDate(row.needed_date) : '-'),
  },
  {
    key: 'item_details.job_no',
    header: 'İş No',
    sortable: false,
    render: (row) => row.item_details?.job_no || '-',
  },
  quantityColumn,
];
