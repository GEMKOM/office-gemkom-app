import { Text } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import type { Item } from '@/api/procurement/items';
import {
  itemBalancesQueryOptions,
  itemMovementsQueryOptions,
  warehouseLabel,
  type StockBalance,
  type StockMovement,
} from '@/api/procurement/stock';
import {
  cardMovementsQueryOptions,
  cardStockQueryOptions,
  placeLabel,
  sizeLabel,
  type CardMovement,
  type CardPlaceStock,
  type PieceKind,
} from '@/api/warehouse/pieces';
import { formatDateTime, formatNumber, toNumber } from '@/lib/format';
import { DataTable, DetailModal, StatusBadge, type DataTableColumn } from '@/ui';
import { kilos, metres, pieceCount, pieceStock } from './columns';

const PAGE_SIZE = 20;
const NO_BALANCES: StockBalance[] = [];
const NO_MOVEMENTS: StockMovement[] = [];

/** A quantity, red when below zero (Mikro's opening is off until the next count). */
export function Quantity({ value }: { value: number | string | null | undefined }) {
  const n = toNumber(value);
  if (n === null) return <>-</>;
  return (
    <Text span size="sm" fw={500} c={n < 0 ? 'red.8' : n > 0 ? undefined : 'dimmed'}>
      {formatNumber(value, 2)}
    </Text>
  );
}

const place = (code: string | null, job: string) =>
  code ? `${warehouseLabel(code)}${code === 'IS_EMRI' ? ` · ${job || 'atanmamış'}` : ''}` : '-';

const balanceColumns: DataTableColumn<StockBalance>[] = [
  { key: 'warehouse_code', header: 'Depo', render: (row) => warehouseLabel(row.warehouse_code) },
  {
    key: 'job_no',
    header: 'İş No',
    render: (row) =>
      row.warehouse_code === 'IS_EMRI'
        ? row.job_no || (
            <Text span size="sm" c="dimmed">
              atanmamış
            </Text>
          )
        : '-',
  },
  {
    key: 'quantity',
    header: 'Miktar',
    align: 'right',
    render: (row) => <Quantity value={row.quantity} />,
  },
];

const movementColumns: DataTableColumn<StockMovement>[] = [
  { key: 'occurred_at', header: 'Tarih', render: (row) => formatDateTime(row.occurred_at) },
  {
    key: 'movement_type',
    header: 'Hareket',
    render: (row) => <StatusBadge color="blue">{row.movement_type_label}</StatusBadge>,
  },
  {
    key: 'quantity',
    header: 'Miktar',
    align: 'right',
    render: (row) => <Quantity value={row.quantity} />,
  },
  {
    key: 'from',
    header: 'Nereden',
    render: (row) => place(row.from_warehouse_code, row.from_job_no),
  },
  { key: 'to', header: 'Nereye', render: (row) => place(row.to_warehouse_code, row.to_job_no) },
  {
    key: 'source',
    header: 'Kaynak',
    render: (row) =>
      [row.planning_request_number, row.pull_request_number].filter(Boolean).join(' · ') || '-',
  },
  { key: 'created_by_name', header: 'Kullanıcı', render: (row) => row.created_by_name || '-' },
  { key: 'note', header: 'Not', render: (row) => row.note || '-' },
];

// ---- plate / bar cards: pieces, not the ledger -----------------------------------

const NO_PLACES: CardPlaceStock[] = [];
const NO_PIECE_MOVEMENTS: CardMovement[] = [];

/** A weight, or why there is none (never "0 kg" for pieces that were not weighed). */
function PlaceWeight({ row }: { row: CardPlaceStock }) {
  const weight = toNumber(row.kg) ?? 0;
  if (row.kg_unknown && weight === 0) {
    return (
      <Text span size="sm" c="dimmed" title="Kartta kalınlık / kg/m olmadığı için hesaplanamıyor">
        ağırlık yok
      </Text>
    );
  }
  return (
    <span title={row.kg_unknown ? 'Bir kısmının ağırlığı hesaplanamıyor' : undefined}>
      {kilos(row.kg)}
      {row.kg_unknown ? ' +' : ''}
    </span>
  );
}

function placeColumns(kind: PieceKind): DataTableColumn<CardPlaceStock>[] {
  return [
    { key: 'place', header: 'Yer', render: (row) => placeLabel(row) },
    {
      key: 'pieces',
      header: 'Adet',
      align: 'right',
      render: (row) => pieceCount(kind, row.pieces),
    },
    ...(kind === 'boy'
      ? [
          {
            key: 'length_m',
            header: 'Toplam Boy',
            align: 'right',
            render: (row) => (
              <Text span size="sm" fw={500}>
                {metres(row.length_m)}
              </Text>
            ),
          } satisfies DataTableColumn<CardPlaceStock>,
        ]
      : []),
    {
      key: 'kg',
      header: 'Ağırlık',
      align: 'right',
      render: (row) => <PlaceWeight row={row} />,
    },
  ];
}

const movementPlace = (
  code: string | null,
  job: string,
  supplier: string | null,
  has: boolean,
): string =>
  has ? placeLabel({ warehouse_code: code, job_no: job, supplier_name: supplier }) : '-';

/**
 * Pieces in (+) or out (−) of stock, signed and coloured. A move between places
 * changes no count: it shows how many pieces went, plain, with no sign.
 */
function PieceDelta({ value, moved }: { value: number; moved?: number | null }) {
  if (typeof moved === 'number') {
    return (
      <Text span size="sm" fw={500} title="Yer değiştirdi; stok adedi değişmedi">
        {formatNumber(moved, 0)}
      </Text>
    );
  }
  return (
    <Text span size="sm" fw={500} c={value < 0 ? 'red.8' : value > 0 ? 'green.8' : 'dimmed'}>
      {value > 0 ? `+${formatNumber(value, 0)}` : formatNumber(value, 0)}
    </Text>
  );
}

const pieceMovementColumns: DataTableColumn<CardMovement>[] = [
  { key: 'created_at', header: 'Tarih', render: (row) => formatDateTime(row.created_at) },
  {
    key: 'movement_type',
    header: 'Hareket',
    render: (row) => <StatusBadge color="blue">{row.movement_type_label}</StatusBadge>,
  },
  {
    key: 'piece',
    header: 'Parça',
    // Lots of one card differ in size: each line says which, a sheet by its code too.
    render: (row) => [row.piece_code, sizeLabel(row)].filter(Boolean).join(' · '),
  },
  {
    key: 'quantity',
    header: 'Adet',
    align: 'right',
    render: (row) => <PieceDelta value={row.quantity} moved={row.moved_quantity} />,
  },
  {
    key: 'from',
    header: 'Nereden',
    render: (row) =>
      movementPlace(
        row.from_warehouse_code,
        row.from_job_no,
        row.from_supplier_name,
        Boolean(row.from_warehouse_code) || row.from_supplier !== null,
      ),
  },
  {
    key: 'to',
    header: 'Nereye',
    render: (row) =>
      movementPlace(
        row.to_warehouse_code,
        row.to_job_no,
        row.to_supplier_name,
        Boolean(row.to_warehouse_code) || row.to_supplier !== null,
      ),
  },
  {
    key: 'created_by_name',
    header: 'Kullanıcı',
    render: (row) => row.created_by_name || row.created_by_username || '-',
  },
  { key: 'note', header: 'Not', render: (row) => row.note || '-' },
];

/** A plate / bar card: where its pieces are, and the ledger of all its lots. */
function PieceStockModal({ item, kind, onClose }: ItemStockModalProps & { kind: PieceKind }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const stock = useQuery(cardStockQueryOptions(item.id));
  const movements = useQuery({
    ...cardMovementsQueryOptions(item.id, page, pageSize),
    placeholderData: keepPreviousData,
  });
  const columns = useMemo(() => placeColumns(kind), [kind]);

  return (
    <DetailModal
      opened
      onClose={onClose}
      title={`Stok Hareketleri - ${item.name || item.code}`}
      subtitle={
        kind === 'boy'
          ? 'Boy malzeme: stok parça parça tutulur, toplamı metredir'
          : 'Sac: stok sac sac tutulur, toplamı kg’dır'
      }
      icon="fas fa-exchange-alt"
      size="xl"
      sections={[
        {
          title: 'Bakiyeler',
          icon: 'fas fa-warehouse',
          content: (
            <DataTable
              columnsKey={`inventory-card-piece-balances-${kind}`}
              data={stock.data?.places ?? NO_PLACES}
              columns={columns}
              getRowId={(row) => `${row.warehouse_code ?? 'F'}:${row.job_no}:${row.supplier ?? ''}`}
              loading={stock.isPending}
              emptyMessage={
                stock.isError ? 'Bakiyeler yüklenemedi' : 'Bu kartın stokta parçası yok'
              }
            />
          ),
        },
        {
          title: 'Hareketler',
          icon: 'fas fa-history',
          content: (
            <DataTable
              columnsKey="inventory-card-piece-movements"
              data={movements.data?.results ?? NO_PIECE_MOVEMENTS}
              columns={pieceMovementColumns}
              getRowId={(row) => String(row.id)}
              loading={movements.isFetching}
              pagination={{
                page,
                pageSize,
                total: movements.data?.count ?? 0,
                onPageChange: setPage,
                onPageSizeChange: setPageSize,
              }}
              emptyMessage={
                movements.isError ? 'Hareketler yüklenemedi' : 'Bu kartın stok hareketi yok'
              }
            />
          ),
        },
      ]}
    />
  );
}

export interface ItemStockModalProps {
  item: Item;
  onClose: () => void;
}

/**
 * A card's balances per warehouse (İş Emri per job) and its movement history.
 * A plate / bar card keeps no ledger balance: its pieces and their ledger are shown.
 */
export function ItemStockModal({ item, onClose }: ItemStockModalProps) {
  const pieces = pieceStock(item);
  if (pieces) return <PieceStockModal item={item} kind={pieces.kind} onClose={onClose} />;
  return <LedgerStockModal item={item} onClose={onClose} />;
}

function LedgerStockModal({ item, onClose }: ItemStockModalProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const balances = useQuery(itemBalancesQueryOptions(item.id));
  const movements = useQuery({
    ...itemMovementsQueryOptions(item.id, page, pageSize),
    placeholderData: keepPreviousData,
  });

  return (
    <DetailModal
      opened
      onClose={onClose}
      title={`Stok Hareketleri - ${item.name || item.code}`}
      icon="fas fa-exchange-alt"
      size="xl"
      sections={[
        {
          title: 'Bakiyeler',
          icon: 'fas fa-warehouse',
          content: (
            <DataTable
              columnsKey="inventory-card-balances"
              data={balances.data ?? NO_BALANCES}
              columns={balanceColumns}
              getRowId={(row) => String(row.id)}
              loading={balances.isPending}
              emptyMessage={
                balances.isError ? 'Bakiyeler yüklenemedi' : 'Bu kartın hiçbir depoda bakiyesi yok'
              }
            />
          ),
        },
        {
          title: 'Hareketler',
          icon: 'fas fa-history',
          content: (
            <DataTable
              columnsKey="inventory-card-movements"
              data={movements.data?.results ?? NO_MOVEMENTS}
              columns={movementColumns}
              getRowId={(row) => String(row.id)}
              loading={movements.isFetching}
              pagination={{
                page,
                pageSize,
                total: movements.data?.count ?? 0,
                onPageChange: setPage,
                onPageSizeChange: setPageSize,
              }}
              emptyMessage={
                movements.isError ? 'Hareketler yüklenemedi' : 'Bu kartın stok hareketi yok'
              }
            />
          ),
        },
      ]}
    />
  );
}
