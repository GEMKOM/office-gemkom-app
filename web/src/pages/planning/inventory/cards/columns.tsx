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
  toNumber,
} from '@/lib/format';
import { StatusBadge, type DataTableColumn, type StatusFamily } from '@/ui';
import uiClasses from '@/ui/ui.module.css';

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

/** A stock-ledger quantity: red below zero, dimmed at zero, '-' when unknown. */
function StockQuantity({ value }: { value: number | string | null | undefined }) {
  const n = toNumber(value);
  if (n === null) return <>-</>;
  return (
    <Text size="sm" fw={500} c={n < 0 ? 'red.8' : n > 0 ? 'green.8' : 'dimmed'}>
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
  const total = stock.places[place];
  const amount = pieceAmount(stock.kind, total);
  if (!total || total.pieces === 0) {
    return (
      <Text size="sm" fw={500} c="dimmed" style={{ whiteSpace: 'nowrap' }}>
        {amount.text}
      </Text>
    );
  }
  return (
    <Text
      size="sm"
      fw={500}
      c="green.8"
      style={{ whiteSpace: 'nowrap' }}
      title={pieceAmountTitle(stock.kind, total)}
    >
      {amount.text}
      {amount.unknown ? (
        <Text span c="yellow.8" ml={4} aria-label="Ağırlığı eksik">
          <i className="fas fa-exclamation-triangle" aria-hidden />
        </Text>
      ) : null}
    </Text>
  );
}

/** For Excel: the number the cell shows (bars in m, plates in kg; '' when it has no weight). */
function placeExport(row: Item, place: PiecePlaceCode, ledger: number | string | null | undefined) {
  const stock = pieceStock(row);
  if (!stock) return toNumber(ledger) ?? '';
  return pieceAmount(stock.kind, stock.places[place]).value ?? '';
}

/** Whether a card on the page has pieces at a supplier (the Fasonda column shows then). */
export const hasFasonPieces = (rows: Item[]) =>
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
    render: (row) => <span className={uiClasses.code}>{row.code || '-'}</span>,
  },
  {
    key: 'name',
    header: 'Ürün Adı',
    sortable: true,
    // Long names end in "…" (in full on hover) so the quantities stay on screen.
    maxWidth: 'clamp(180px, 22vw, 560px)',
    cellTitle: (row) => row.name,
    render: (row) => (
      <Text fw={500} size="sm">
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
    render: (row) =>
      unitLabel(row) === '-' ? '-' : <StatusBadge color="grey">{unitLabel(row)}</StatusBadge>,
  },
  {
    key: 'item_type_label',
    header: 'Tip',
    sortable: true,
    sortKey: 'item_type',
    accessor: typeLabel,
    render: (row) =>
      typeLabel(row) === '-' ? '-' : <StatusBadge color="blue">{typeLabel(row)}</StatusBadge>,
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
    render: (row) => renderEuro(row.latest_unit_price_eur),
  },
  {
    key: 'latest_unit_price_source',
    header: nowrap('Fiyat Kaynağı'),
    exportHeader: 'Fiyat Kaynağı',
    sortable: true,
    sortKey: 'last_price_source',
    hideBelow: 1700,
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
  exportOnly: true,
  exportValue: stockMeasure,
  render: stockMeasure,
};

export interface ItemColumnOptions {
  /** Fasonda, after Mamul: only while a card on the page has pieces at a supplier. */
  fason?: boolean;
  /**
   * Columns a narrow screen hides by default that the list is being filtered
   * on (Durum, Mamul): they stay on screen whatever its width.
   */
  keep?: readonly string[];
}

const plainColumns = withMeasure(itemColumns);

function withMeasure(columns: DataTableColumn<Item>[]): DataTableColumn<Item>[] {
  const at = columns.findIndex((column) => column.key === 'latest_unit_price_eur');
  return [...columns.slice(0, at), measureColumn, ...columns.slice(at)];
}

/** The list's columns. */
export function itemColumnsWith({
  fason = false,
  keep = [],
}: ItemColumnOptions = {}): DataTableColumn<Item>[] {
  if (!fason && keep.length === 0) return plainColumns;
  const kept = itemColumns.map((column) =>
    keep.includes(column.key) ? { ...column, hideBelow: undefined } : column,
  );
  if (!fason) return withMeasure(kept);
  const at = kept.findIndex((column) => column.key === 'finished_quantity') + 1;
  return withMeasure([...kept.slice(0, at), fasonColumn, ...kept.slice(at)]);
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
        size="sm"
        c="dimmed"
        title="Kartın açılış kaydı yok: Aralık 2026'dan önce açılan kartlarda tutulmuyordu"
      >
        –
      </Text>
    );
  }
  return (
    <Text
      size="sm"
      style={{ whiteSpace: 'nowrap' }}
      title={`${formatDateTime(at)} · ${by || 'Sistem / aktarım'}`}
    >
      {formatDate(at)}
      <Text span size="xs" c="dimmed" ml={6}>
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
