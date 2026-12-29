import { Button, Group, Text } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import type { Item, ItemPieceStock, PiecePlaceCode } from '@/api/procurement/items';
import {
  missingWeightText,
  piecesQueryOptions,
  placeLabel,
  sizeLabel,
  type MaterialPiece,
} from '@/api/warehouse/pieces';
import { hasRouteAccess } from '@/auth/accessControl';
import { barMetres, formatNumber, toNumber } from '@/lib/format';
import { BAR_STOCK_ROUTE, PLATE_STOCK_ROUTE } from '@/routes/movedRoutes';
import { useAppNavigate } from '@/shell/AppLink';
import { DataTable, DetailModal, FaIcon, type DataTableColumn } from '@/ui';
import uiClasses from '@/ui/ui.module.css';
import { kilos, metres, pieceAmount, pieceCount } from './columns';

const PAGE_SIZE = 20;
const NO_PIECES: MaterialPiece[] = [];

const PLACE_NAMES: Record<PiecePlaceCode, string> = {
  HAMMADDE: 'Hammadde',
  IS_EMRI: 'İş Emri',
  MAMUL: 'Mamul',
  FASON: 'Fasonda',
};
const PLACE_ORDER: PiecePlaceCode[] = ['HAMMADDE', 'IS_EMRI', 'MAMUL', 'FASON'];

/** What the row action and the window are called for each kind. */
export const PIECES_ACTION = {
  plate: { label: 'Sac Ölçüleri', title: 'Sac Ölçüleri', icon: 'fas fa-ruler-combined' },
  boy: { label: 'Boylar ve Adetler', title: 'Boylar ve Adetler', icon: 'fas fa-ruler-horizontal' },
} as const;

/** A lot's weight, or a dash with why (the card lacks what it is weighed with). */
function LotWeight({ row }: { row: MaterialPiece }) {
  if (row.total_kg === null) {
    return (
      <Text span size="sm" c="dimmed" title={missingWeightText(row.kind)}>
        –
      </Text>
    );
  }
  return <>{kilos(row.total_kg)}</>;
}

const where: DataTableColumn<MaterialPiece>[] = [
  { key: 'place', header: 'Yer', render: (row) => placeLabel(row) },
  { key: 'location_code', header: 'Raf', render: (row) => row.location_code || '-' },
  { key: 'heat_number', header: 'Şarj No', render: (row) => row.heat_number || '-' },
];

/** Plates: one row per sheet, with the code written on it. */
const plateColumns: DataTableColumn<MaterialPiece>[] = [
  {
    key: 'code',
    header: 'Sac Kodu',
    render: (row) => <span className={uiClasses.code}>{row.code || '-'}</span>,
  },
  { key: 'size', header: 'Ölçü', render: (row) => sizeLabel(row) },
  {
    key: 'quantity',
    header: 'Adet',
    align: 'right',
    render: (row) => formatNumber(row.quantity, 0),
  },
  { key: 'total_kg', header: 'Ağırlık', align: 'right', render: (row) => <LotWeight row={row} /> },
  ...where,
];

/** Bars: one row per lot of equal bars, with how many and what they add up to. */
const barColumns: DataTableColumn<MaterialPiece>[] = [
  {
    key: 'length_mm',
    header: 'Boy',
    align: 'right',
    render: (row) => (
      <Text span size="sm" fw={500}>
        {barMetres(row.length_mm)}
      </Text>
    ),
  },
  {
    key: 'quantity',
    header: 'Adet',
    align: 'right',
    render: (row) => formatNumber(row.quantity, 0),
  },
  {
    key: 'total_m',
    header: 'Toplam Boy',
    align: 'right',
    render: (row) => metres(((toNumber(row.length_mm) ?? 0) * row.quantity) / 1000),
  },
  { key: 'total_kg', header: 'Ağırlık', align: 'right', render: (row) => <LotWeight row={row} /> },
  ...where,
];

/** "Hammadde: 3,9 m (1 boy) · İş Emri: 147 m (25 boy)"; a card with nothing says so. */
function totalsLine(stock: ItemPieceStock): string {
  const parts = PLACE_ORDER.flatMap((place) => {
    const total = stock.places[place];
    if (!total || total.pieces === 0) return [];
    const amount = pieceAmount(stock.kind, total);
    const count = pieceCount(stock.kind, total.pieces);
    // A card without a weight shows the count alone, not twice.
    return [
      `${PLACE_NAMES[place]}: ${amount.text === count ? count : `${amount.text} (${count})`}`,
    ];
  });
  return parts.length > 0 ? parts.join(' · ') : 'Stokta parça yok';
}

export interface ItemPiecesModalProps {
  item: Item;
  stock: ItemPieceStock;
  onClose: () => void;
}

/**
 * A plate / bar card's pieces in stock: every sheet with its size, or every
 * lot of bars with its length and count. The list shows only what they add up
 * to (kg, metres); Sac Stoğu / Boy Stoğu is where they are changed.
 */
export function ItemPiecesModal({ item, stock, onClose }: ItemPiecesModalProps) {
  const navigate = useAppNavigate();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const pieces = useQuery({
    ...piecesQueryOptions({ item: item.id, page, page_size: pageSize }),
    placeholderData: keepPreviousData,
  });
  const action = PIECES_ACTION[stock.kind];
  const stockRoute = stock.kind === 'plate' ? PLATE_STOCK_ROUTE : BAR_STOCK_ROUTE;
  const stockPage = stock.kind === 'plate' ? 'Sac Stoğu' : 'Boy Stoğu';
  const summary = useMemo(() => totalsLine(stock), [stock]);

  return (
    <DetailModal
      opened
      onClose={onClose}
      title={`${action.title} - ${item.name || item.code}`}
      subtitle={`${item.code} · ${summary}`}
      icon={action.icon}
      size="xl"
      footerActions={
        hasRouteAccess(stockRoute) ? (
          <Group>
            <Button
              variant="default"
              leftSection={<FaIcon icon="fas fa-external-link-alt" />}
              onClick={() => navigate(`${stockRoute}?item=${item.id}`)}
            >
              {stockPage}'nda Aç
            </Button>
          </Group>
        ) : undefined
      }
      sections={[
        {
          title: stock.kind === 'plate' ? 'Stoktaki Saclar' : 'Stoktaki Boylar',
          icon: action.icon,
          content: (
            <DataTable
              columnsKey={`inventory-card-pieces-${stock.kind}`}
              data={pieces.data?.results ?? NO_PIECES}
              columns={stock.kind === 'plate' ? plateColumns : barColumns}
              getRowId={(row) => String(row.id)}
              loading={pieces.isFetching}
              pagination={{
                page,
                pageSize,
                total: pieces.data?.count ?? 0,
                onPageChange: setPage,
                onPageSizeChange: setPageSize,
              }}
              emptyMessage={
                pieces.isError ? 'Parçalar yüklenemedi' : 'Bu kartın stokta parçası yok'
              }
            />
          ),
        },
      ]}
    />
  );
}
