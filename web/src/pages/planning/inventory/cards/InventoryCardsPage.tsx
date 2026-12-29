import { Button } from '@mantine/core';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEFAULT_STALE_TIME } from '@/api/queryClient';
import {
  canManageStockCards,
  getAllItems,
  ITEM_TYPE_CHOICES,
  itemCategoriesQueryOptions,
  itemErrorMessage,
  itemKeys,
  itemsQueryOptions,
  useDeleteItem,
  type Item,
  type ItemRequestsKind,
  type ItemsParams,
} from '@/api/procurement/items';
import {
  confirm,
  DataTable,
  FaIcon,
  FilterBar,
  fromOrdering,
  notify,
  PageHeader,
  toOrdering,
  useUrlFilters,
  type DataTableExport,
  type FilterConfig,
  type RowAction,
} from '@/ui';
import { exportColumns, hasFasonPieces, itemColumnsWith, pieceStock } from './columns';
import { ItemFormModal } from './ItemFormModal';
import { ItemPiecesModal, PIECES_ACTION } from './ItemPiecesModal';
import { ItemRequestsModal } from './ItemRequestsModal';
import { ItemStockModal } from './ItemStockModal';

// Legacy kept its filters in memory; here they live in the URL. A lookup
// type left at '' is "İle Başlar": stock codes are read from the left
// (spaces optional); "İçerir" has to be asked for.
const URL_DEFAULTS = {
  code: '',
  code_lookup: '',
  name: '',
  item_type: '',
  // Inactive cards (legacy plate / boy / service cards, Mikro codes nobody
  // holds stock of) are hidden unless asked for.
  is_active: 'true',
  category: '',
  warehouse: '',
  job_no: '',
  // "Stokta olanlar": only the cards that hold something, over the whole list.
  in_stock: false,
  page: '1',
  page_size: '20',
  ordering: 'code',
};

const PAGE_SIZE = 20;

type TextFilterKeys =
  'code' | 'code_lookup' | 'name' | 'item_type' | 'is_active' | 'category' | 'warehouse' | 'job_no';
type FilterKeys = TextFilterKeys | 'in_stock';
type FilterState = Record<TextFilterKeys, string> & { in_stock: boolean };

const baseFilterConfig: FilterConfig<FilterKeys>[] = [
  { type: 'text', key: 'code', label: 'Ürün Kodu', placeholder: 'Ürün kodu ara...', span: 2 },
  {
    type: 'select',
    key: 'code_lookup',
    label: 'Filtre Tipi (Kod)',
    placeholder: 'İle Başlar (varsayılan)',
    searchable: false,
    options: [
      { value: 'contains', label: 'İçerir' },
      { value: 'exact', label: 'Tam Eşleşme' },
    ],
  },
  // Names are searched by "contains" only: a "starts with" choice added little
  // over it. Codes keep theirs: a Mikro code prefix is a family / size.
  { type: 'text', key: 'name', label: 'Ürün Adı', placeholder: 'Ürün adı ara...', span: 2 },
  {
    type: 'select',
    key: 'item_type',
    label: 'Ürün Tipi',
    placeholder: 'Tümü',
    searchable: false,
    options: ITEM_TYPE_CHOICES.map(({ value, label }) => ({ value, label })),
  },
  {
    type: 'select',
    key: 'is_active',
    label: 'Durum',
    placeholder: 'Tümü',
    searchable: false,
    options: [
      { value: 'true', label: 'Aktif' },
      { value: 'false', label: 'Pasif' },
    ],
  },
  // Where the stock is: free (Hammadde), set aside for jobs (İş Emri), finished (Mamul).
  {
    type: 'select',
    key: 'warehouse',
    label: 'Depo',
    placeholder: 'Tümü',
    searchable: false,
    options: [
      { value: 'HAMMADDE', label: 'Hammadde' },
      { value: 'IS_EMRI', label: 'İş Emri' },
      { value: 'MAMUL', label: 'Mamul' },
    ],
  },
  { type: 'text', key: 'job_no', label: 'İş No', placeholder: 'Örn. 293-17' },
  // Most cards hold nothing: one press leaves the ones that do (any warehouse,
  // a negative balance too; sac / boy cards by their pieces).
  { type: 'checkbox', key: 'in_stock', label: 'Stokta olanlar' },
];

const EMPTY_FILTERS: FilterState = {
  code: '',
  code_lookup: '',
  name: '',
  item_type: '',
  is_active: '',
  category: '',
  warehouse: '',
  job_no: '',
  in_stock: false,
};
const EMPTY_ROWS: Item[] = [];

/** Filter params as legacy loadItems built them (the lookup picks the param name). */
function filterParams(values: FilterState): ItemsParams {
  const params: ItemsParams = {};
  if (values.code) {
    // '' and an old link's 'startswith' both read the code from the left (`code`).
    if (values.code_lookup === 'exact') params.code__exact = values.code;
    else if (values.code_lookup === 'contains') params.code__icontains = values.code;
    else params.code = values.code;
  }
  if (values.name) params.name = values.name;
  if (values.item_type) params.item_type = values.item_type;
  if (values.is_active === 'true' || values.is_active === 'false')
    params.is_active = values.is_active;
  if (values.category) params.category = values.category;
  if (values.warehouse) params.warehouse = values.warehouse;
  if (values.job_no.trim()) params.job_no = values.job_no.trim();
  if (values.in_stock) params.in_stock = 'true';
  return params;
}

/** Today as the user's clock has it (not UTC's, which is yesterday until 03:00 here). */
function localDay(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

function positiveInt(value: string, fallback: number): number {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function piecesAction(row: Item, open: (row: Item) => void): RowAction<Item>[] {
  const stock = pieceStock(row);
  if (!stock) return [];
  const { label, icon } = PIECES_ACTION[stock.kind];
  return [{ key: 'pieces', label, icon, color: 'teal', onClick: () => open(row) }];
}

/** Port of planning/inventory/cards (cards.js). */
export function InventoryCardsPage() {
  const queryClient = useQueryClient();
  const { values, apply } = useUrlFilters(URL_DEFAULTS);

  const filters = useMemo<FilterState>(
    () => ({
      code: values.code,
      code_lookup: values.code_lookup,
      name: values.name,
      item_type: values.item_type,
      is_active: values.is_active,
      category: values.category,
      warehouse: values.warehouse,
      job_no: values.job_no,
      in_stock: values.in_stock,
    }),
    [
      values.code,
      values.code_lookup,
      values.name,
      values.item_type,
      values.is_active,
      values.category,
      values.warehouse,
      values.job_no,
      values.in_stock,
    ],
  );
  const canManage = canManageStockCards();
  const categories = useQuery(itemCategoriesQueryOptions());
  const filterConfig = useMemo<FilterConfig<FilterKeys>[]>(
    () => [
      ...baseFilterConfig,
      {
        type: 'select',
        key: 'category',
        label: 'Aile',
        placeholder: 'Tümü',
        searchable: true,
        span: 2,
        options: (categories.data ?? []).map((c) => ({
          value: String(c.id),
          label: `${c.code} — ${c.name}`,
        })),
      },
    ],
    [categories.data],
  );
  const page = positiveInt(values.page, 1);
  const pageSize = positiveInt(values.page_size, PAGE_SIZE);
  const sort = fromOrdering(values.ordering || 'code');
  const ordering = toOrdering(sort.sortBy, sort.sortDir);

  const params: ItemsParams = { page, page_size: pageSize, ...filterParams(filters), ordering };
  const list = useQuery({
    ...itemsQueryOptions(params),
    staleTime: DEFAULT_STALE_TIME,
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.results ?? EMPTY_ROWS;
  const total = list.data?.count ?? 0;

  // Dışa Aktar: every card that matches the filters, in the list's order (not
  // only this page), with the columns on screen.
  const exportParams = useMemo(() => ({ ...filterParams(filters), ordering }), [filters, ordering]);
  const exportable = useMemo<DataTableExport<Item>>(
    () => ({
      fileName: `stok-kartlari-${localDay()}`,
      sheetName: 'Stok Kartları',
      columns: exportColumns,
      rows: () => getAllItems(exportParams),
    }),
    [exportParams],
  );

  useEffect(() => {
    if (!list.isError) return;
    console.error('Error loading items:', list.error);
    notify.error(
      `Stok kartları yüklenirken hata oluştu: ${itemErrorMessage(list.error, 'Malzemeler yüklenirken hata oluştu')}`,
    );
  }, [list.isError, list.error, list.errorUpdatedAt]);

  // ---- modals ----
  const [editing, setEditing] = useState<Item | null>(null);
  const [creating, setCreating] = useState(false);
  const [stockOf, setStockOf] = useState<Item | null>(null);
  const [piecesOf, setPiecesOf] = useState<Item | null>(null);
  // Fasonda shows only while a card on the page has pieces at a supplier. A
  // column a laptop hides by default stays when the list is filtered on it:
  // Durum once inactive cards are listed too, Mamul under Depo = Mamul.
  const keepDurum = filters.is_active !== 'true';
  const keepMamul = filters.warehouse === 'MAMUL';
  const columns = useMemo(
    () =>
      itemColumnsWith({
        fason: hasFasonPieces(rows),
        keep: [...(keepDurum ? ['is_active'] : []), ...(keepMamul ? ['finished_quantity'] : [])],
      }),
    [rows, keepDurum, keepMamul],
  );
  const [requests, setRequests] = useState<{ item: Item; kind: ItemRequestsKind } | null>(null);
  const closeRequests = useCallback(() => setRequests(null), []);

  // ---- delete ----
  const remove = useDeleteItem();
  const deleteItem = async (row: Item) => {
    const itemName = row.name || row.code || 'Bu stok kartı';
    const ok = await confirm({
      title: 'Stok Kartını Sil',
      icon: 'fas fa-trash-alt',
      message: `${itemName} adlı stok kartını silmek istediğinizden emin misiniz? Bu işlem geri alınamaz!`,
      confirmLabel: 'Evet, Sil',
      cancelLabel: 'İptal',
      danger: true,
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(row.id);
      notify.success('Stok kartı başarıyla silindi');
    } catch (error) {
      console.error('Error deleting item:', error);
      notify.error(
        `Stok kartı silinirken hata oluştu: ${itemErrorMessage(error, 'Malzeme silinirken hata oluştu')}`,
      );
    }
  };

  // The table shows two icons and puts the rest in the row's menu. A plate /
  // bar card opens with its sizes button (the list shows only the total: kg,
  // metres) and Stok Hareketleri; Düzenle is in the menu on those rows.
  const rowActions = (row: Item): RowAction<Item>[] => {
    const edit: RowAction<Item>[] = canManage
      ? [
          {
            key: 'edit',
            label: 'Düzenle',
            icon: 'fas fa-edit',
            color: 'primary',
            onClick: () => setEditing(row),
          },
        ]
      : [];
    const stock: RowAction<Item> = {
      key: 'stock',
      label: 'Stok Hareketleri',
      icon: 'fas fa-exchange-alt',
      color: 'secondary',
      onClick: () => setStockOf(row),
    };
    const pieces = piecesAction(row, setPiecesOf);
    return [
      ...(pieces.length > 0 ? [...pieces, stock, ...edit] : [...edit, stock]),
      {
        key: 'purchase-requests',
        label: 'Satın Alma Talepleri',
        icon: 'fas fa-shopping-cart',
        color: 'info',
        onClick: () => setRequests({ item: row, kind: 'purchase' }),
      },
      {
        key: 'planning-requests',
        label: 'Planlama Talepleri',
        icon: 'fas fa-calendar-alt',
        color: 'success',
        onClick: () => setRequests({ item: row, kind: 'planning' }),
      },
      ...(canManage
        ? [
            {
              key: 'delete',
              label: 'Sil',
              icon: 'fas fa-trash',
              color: 'danger',
              onClick: (r: Item) => void deleteItem(r),
            } satisfies RowAction<Item>,
          ]
        : []),
    ];
  };

  const refresh = () => {
    // Legacy Yenile reloads page 1 with the current filters and sort.
    if (page === 1) {
      void list.refetch();
    } else {
      void queryClient.invalidateQueries({ queryKey: itemKeys.all, refetchType: 'none' });
      apply({ page: '1' });
    }
  };

  return (
    <>
      <PageHeader
        title="Stok Kartları"
        subtitle="Bütün stok kartları; sac ve boy kartlarında parçaların toplamı (kg, metre)"
        icon="boxes"
        backTo="/warehouse"
        actions={
          canManage ? (
            <Button leftSection={<FaIcon icon="fas fa-plus" />} onClick={() => setCreating(true)}>
              Yeni Stok Kartı
            </Button>
          ) : undefined
        }
        stats={[
          {
            id: 'total-items-count',
            label: 'Toplam',
            value: list.isPending ? '–' : total.toLocaleString('tr-TR'),
          },
        ]}
      />

      <DataTable
        columnsKey="inventory-cards"
        title="Stok Kartları"
        icon="fas fa-boxes"
        filters={
          <FilterBar
            inline
            filters={filterConfig}
            values={filters}
            onApply={(next) => apply({ ...next, page: '1' })}
            onClear={() => apply({ ...EMPTY_FILTERS, page: '1' })}
          />
        }
        data={rows}
        columns={columns}
        getRowId={(row) => String(row.id)}
        loading={list.isFetching}
        sort={{
          sortBy: sort.sortBy,
          sortDir: sort.sortDir,
          // Legacy re-sorted the page it was on.
          onSortChange: (sortBy, sortDir) =>
            apply({ ordering: toOrdering(sortBy, sortDir) ?? 'code' }),
        }}
        pagination={{
          page,
          pageSize,
          total,
          onPageChange: (next) => apply({ page: String(next) }),
          onPageSizeChange: (size) => apply({ page_size: String(size), page: '1' }),
        }}
        rowActions={rowActions}
        onRefresh={refresh}
        exportable={exportable}
      />

      {editing ? (
        <ItemFormModal key={editing.id} item={editing} onClose={() => setEditing(null)} />
      ) : null}

      {creating ? <ItemFormModal onClose={() => setCreating(false)} /> : null}

      {stockOf ? (
        <ItemStockModal key={stockOf.id} item={stockOf} onClose={() => setStockOf(null)} />
      ) : null}

      {piecesOf && pieceStock(piecesOf) ? (
        <ItemPiecesModal
          key={piecesOf.id}
          item={piecesOf}
          kind={pieceStock(piecesOf)!.kind}
          onClose={() => setPiecesOf(null)}
        />
      ) : null}

      {requests ? (
        <ItemRequestsModal
          key={`${requests.kind}-${requests.item.id}`}
          item={requests.item}
          kind={requests.kind}
          onClose={closeRequests}
        />
      ) : null}
    </>
  );
}
