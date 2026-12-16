import { Button, Group, Menu, Stack, Tabs, Text } from '@mantine/core';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import {
  cancelSlip,
  DESTINATION_OPTIONS,
  destinationsQueryOptions,
  destinationText,
  deleteItem,
  formatQty,
  groupsQueryOptions,
  itemOptionsQueryOptions,
  itemsQueryOptions,
  KIND_OPTIONS,
  maintenanceStockKeys,
  movementsQueryOptions,
  negativeText,
  updateItem,
  type ItemsParams,
  type MaintenanceItem,
  type MovementRow,
  type MovementsParams,
  type SlipKind,
} from '@/api/maintenance/stock';
import { formatDate, formatDateTime } from '@/lib/format';
import {
  confirm,
  DataTable,
  errorMessage,
  FaIcon,
  FilterBar,
  fromOrdering,
  notify,
  PageHeader,
  Panel,
  StatusBadge,
  toOrdering,
  useUrlFilters,
  type DataTableColumn,
  type FilterConfig,
  type StatusFamily,
} from '@/ui';
import { CountModal } from './CountModal';
import { ItemFormModal } from './ItemFormModal';
import { SlipModal, type MoveKind } from './SlipModal';

// Bakım Deposu: the maintenance department's own small stock (bolts, cables,
// bearings...), apart from the main warehouse. No storekeeper: Giriş, Ver,
// İade and Sayım are quick dialogs, quantities may go below zero, and an
// occasional Sayım of a shelf puts them right. Malzemeler lists the items;
// Hareketler lists every entry, e.g. what went to a subcontractor this month.

const PAGE_SIZE = 50;

const ITEM_DEFAULTS = {
  search: '',
  group: '',
  state: '',
  ordering: '',
  page: '1',
  page_size: '50',
};
const MOVE_DEFAULTS = {
  tab: 'items',
  m_search: '',
  m_kind: '',
  m_dest: '',
  m_sub: '',
  m_team: '',
  m_item: '',
  m_date: { start: '', end: '' },
  m_cancelled: '',
  m_page: '1',
  m_page_size: '50',
};

const KIND_COLORS: Record<SlipKind, StatusFamily> = {
  in: 'green',
  out: 'blue',
  return: 'purple',
  count: 'grey',
};

function qtyCell(row: MaintenanceItem) {
  const n = Number(row.quantity);
  return (
    <Group gap={6} wrap="nowrap" justify="flex-end">
      {row.is_low && n >= 0 ? <StatusBadge color="orange">Az</StatusBadge> : null}
      <Text size="sm" fw={600} c={n < 0 ? 'red' : undefined}>
        {formatQty(row.quantity)} {row.unit}
      </Text>
    </Group>
  );
}

const itemColumns: DataTableColumn<MaintenanceItem>[] = [
  {
    key: 'name',
    header: 'Malzeme',
    sortable: true,
    render: (row) => (
      <Group gap={6} wrap="nowrap">
        <Text size="sm" fw={500}>
          {row.name}
        </Text>
        {row.is_active ? null : <StatusBadge color="grey">Pasif</StatusBadge>}
      </Group>
    ),
  },
  { key: 'group', header: 'Grup', sortable: true, render: (row) => row.group || '–' },
  {
    key: 'stock_item_code',
    header: 'Stok kodu',
    exportValue: (row) => row.stock_item_code ?? '',
    cellTitle: (row) => row.stock_item_name,
    render: (row) =>
      row.stock_item_code ? (
        <Text size="sm" style={{ fontFamily: 'var(--gk-font-mono)', whiteSpace: 'nowrap' }}>
          {row.stock_item_code}
        </Text>
      ) : (
        '–'
      ),
  },
  {
    key: 'quantity',
    header: 'Miktar',
    sortable: true,
    align: 'right',
    exportValue: (row) => Number(row.quantity),
    render: qtyCell,
  },
  { key: 'unit', header: 'Birim', exportOnly: true },
  {
    key: 'min_quantity',
    header: 'Asgari',
    sortable: true,
    align: 'right',
    exportValue: (row) => (row.min_quantity === null ? '' : Number(row.min_quantity)),
    render: (row) => (row.min_quantity === null ? '–' : formatQty(row.min_quantity)),
  },
  { key: 'place', header: 'Yeri', sortable: true, render: (row) => row.place || '–' },
  {
    key: 'last_counted_at',
    header: 'Son sayım',
    sortable: true,
    exportValue: (row) => (row.last_counted_at ? formatDate(row.last_counted_at) : ''),
    render: (row) => (row.last_counted_at ? formatDate(row.last_counted_at) : '–'),
  },
  {
    key: 'note',
    header: 'Not',
    hideBelow: 1400,
    render: (row) => (
      <Text size="sm" c={row.note ? undefined : 'dimmed'} lineClamp={1}>
        {row.note || '–'}
      </Text>
    ),
  },
];

const movementColumns: DataTableColumn<MovementRow>[] = [
  {
    key: 'created_at',
    header: 'Tarih',
    exportValue: (row) => formatDateTime(row.created_at),
    render: (row) => formatDateTime(row.created_at),
  },
  {
    key: 'kind',
    header: 'İşlem',
    exportValue: (row) =>
      row.status === 'cancelled' ? `${row.kind_label} (iptal)` : row.kind_label,
    render: (row) => (
      <Group gap={4} wrap="nowrap">
        <StatusBadge color={KIND_COLORS[row.kind]}>{row.kind_label}</StatusBadge>
        {row.status === 'cancelled' ? <StatusBadge color="red">İptal</StatusBadge> : null}
      </Group>
    ),
  },
  {
    key: 'item_name',
    header: 'Malzeme',
    render: (row) => (
      <Text size="sm" td={row.status === 'cancelled' ? 'line-through' : undefined}>
        {row.item_name}
      </Text>
    ),
  },
  {
    key: 'change',
    header: 'Miktar',
    align: 'right',
    exportValue: (row) => Number(row.change),
    render: (row) => {
      const n = Number(row.change);
      const text =
        row.kind === 'count'
          ? `${formatQty(row.quantity)} sayıldı (${n > 0 ? '+' : ''}${formatQty(n)})`
          : `${n > 0 ? '+' : ''}${formatQty(n)} ${row.item_unit}`;
      return (
        <Text size="sm" fw={500} c={n < 0 ? 'red' : n > 0 ? 'green' : undefined}>
          {text}
        </Text>
      );
    },
  },
  { key: 'item_unit', header: 'Birim', exportOnly: true },
  {
    key: 'destination',
    header: 'Kime / Nereden',
    exportValue: destinationText,
    render: (row) => {
      const text = destinationText(row);
      return text ? (
        <Group gap={6} wrap="nowrap">
          {row.destination_type_label && row.destination_type !== 'own_use' ? (
            <Text size="xs" c="dimmed">
              {row.destination_type_label}
            </Text>
          ) : null}
          <Text size="sm">{text}</Text>
        </Group>
      ) : (
        '–'
      );
    },
  },
  { key: 'job_no', header: 'İş Emri', render: (row) => row.job_no || '–' },
  {
    key: 'note',
    header: 'Not',
    render: (row) => (
      <Text size="sm" c={row.note ? undefined : 'dimmed'} lineClamp={1}>
        {row.note || '–'}
      </Text>
    ),
  },
  {
    key: 'created_by_name',
    header: 'Giren',
    render: (row) => row.created_by_name || row.created_by_username || '–',
  },
];

function ItemsTab({
  onMove,
  onEdit,
  onShowMovements,
}: {
  onMove: (kind: MoveKind, item: MaintenanceItem) => void;
  onEdit: (item: MaintenanceItem) => void;
  onShowMovements: (item: MaintenanceItem) => void;
}) {
  const { values, apply } = useUrlFilters(ITEM_DEFAULTS);
  const queryClient = useQueryClient();
  const groups = useQuery(groupsQueryOptions());
  const page = Math.max(1, Number.parseInt(values.page, 10) || 1);
  const pageSize = Math.max(1, Number.parseInt(values.page_size, 10) || PAGE_SIZE);
  const search = values.search.trim();
  const params: ItemsParams = {
    page,
    page_size: pageSize,
    ...(search ? { search } : {}),
    ...(values.group ? { group: values.group } : {}),
    ...(values.state === 'low' ? { low: 'true' } : {}),
    ...(values.state === 'negative' ? { negative: 'true' } : {}),
    ...(values.state === 'inactive' ? { is_active: 'false' } : {}),
    ...(values.ordering ? { ordering: values.ordering } : {}),
  };
  const list = useQuery({ ...itemsQueryOptions(params), placeholderData: keepPreviousData });
  useEffect(() => {
    if (list.isError) notify.error(errorMessage(list.error, 'Malzemeler yüklenemedi'));
  }, [list.isError, list.error]);

  const filters: FilterConfig<'search' | 'group' | 'state'>[] = useMemo(
    () => [
      { type: 'text', key: 'search', label: 'Arama', placeholder: 'Ad, grup, yer, stok kodu…' },
      {
        type: 'select',
        key: 'group',
        label: 'Grup',
        placeholder: 'Tümü',
        options: (groups.data ?? []).map((g) => ({ value: g, label: g })),
      },
      {
        type: 'select',
        key: 'state',
        label: 'Durum',
        placeholder: 'Aktif',
        searchable: false,
        options: [
          { value: 'low', label: 'Azalanlar' },
          { value: 'negative', label: 'Eksiye düşenler' },
          { value: 'inactive', label: 'Pasif' },
        ],
      },
    ],
    [groups.data],
  );

  const toggle = useMutation({
    mutationFn: (row: MaintenanceItem) => updateItem(row.id, { is_active: !row.is_active }),
    onSuccess: (row) => {
      notify.success(`${row.name} ${row.is_active ? 'aktif' : 'pasif'}`);
      void queryClient.invalidateQueries({ queryKey: maintenanceStockKeys.all });
    },
    onError: (error) => notify.error(errorMessage(error, 'Kaydedilemedi')),
  });
  const remove = async (row: MaintenanceItem) => {
    const ok = await confirm({
      title: 'Malzemeyi sil',
      message: `${row.name} silinsin mi? Hareketi olan malzeme silinemez; pasife alın.`,
      confirmLabel: 'Sil',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteItem(row.id);
      notify.success(`${row.name} silindi`);
      void queryClient.invalidateQueries({ queryKey: maintenanceStockKeys.all });
    } catch (error) {
      notify.error(errorMessage(error, 'Silinemedi'));
    }
  };

  const sort = fromOrdering(values.ordering);
  return (
    <DataTable
      columnsKey="maintenance-stock-items"
      title="Malzemeler"
      icon="fas fa-boxes"
      filters={
        <FilterBar
          inline
          filters={filters}
          values={{ search: values.search, group: values.group, state: values.state }}
          onApply={(next) => apply({ ...next, page: '1' })}
          onClear={() => apply({ search: '', group: '', state: '', page: '1' })}
        />
      }
      data={list.data?.results ?? []}
      columns={itemColumns}
      getRowId={(row) => String(row.id)}
      loading={list.isFetching}
      sort={{
        sortBy: sort.sortBy,
        sortDir: sort.sortDir,
        onSortChange: (by, dir) => apply({ ordering: toOrdering(by, dir) ?? '', page: '1' }),
      }}
      onRowClick={(row) => onEdit(row)}
      rowActions={(row) => [
        {
          key: 'out',
          label: 'Ver',
          icon: 'fas fa-hand-holding',
          onClick: () => onMove('out', row),
          hidden: !row.is_active,
        },
        {
          key: 'in',
          label: 'Giriş',
          icon: 'fas fa-arrow-down',
          onClick: () => onMove('in', row),
          hidden: !row.is_active,
        },
        {
          key: 'return',
          label: 'İade',
          icon: 'fas fa-undo',
          onClick: () => onMove('return', row),
          hidden: !row.is_active,
        },
        {
          key: 'moves',
          label: 'Hareketleri',
          icon: 'fas fa-history',
          onClick: () => onShowMovements(row),
        },
        { key: 'edit', label: 'Düzenle', icon: 'fas fa-edit', onClick: () => onEdit(row) },
        {
          key: 'toggle',
          label: row.is_active ? 'Pasife Al' : 'Aktifleştir',
          icon: row.is_active ? 'fas fa-ban' : 'fas fa-check',
          onClick: () => toggle.mutate(row),
        },
        {
          key: 'delete',
          label: 'Sil',
          icon: 'fas fa-trash',
          color: 'red',
          onClick: () => void remove(row),
        },
      ]}
      pagination={{
        page,
        pageSize,
        total: list.data?.count ?? 0,
        onPageChange: (next) => apply({ page: String(next) }),
        onPageSizeChange: (size) => apply({ page_size: String(size), page: '1' }),
      }}
      exportable={{ fileName: 'Bakim_Deposu_Malzemeler' }}
      emptyMessage={
        search || values.group || values.state
          ? 'Bu filtreyle malzeme yok'
          : 'Henüz malzeme yok; Malzeme Ekle ile başlayın'
      }
    />
  );
}

function MovementsTab() {
  const { values, apply } = useUrlFilters(MOVE_DEFAULTS);
  const queryClient = useQueryClient();
  const destinations = useQuery(destinationsQueryOptions());
  const items = useQuery(itemOptionsQueryOptions());
  const page = Math.max(1, Number.parseInt(values.m_page, 10) || 1);
  const pageSize = Math.max(1, Number.parseInt(values.m_page_size, 10) || PAGE_SIZE);
  const search = values.m_search.trim();
  const params: MovementsParams = {
    page,
    page_size: pageSize,
    ...(search ? { search } : {}),
    ...(values.m_kind ? { kind: values.m_kind } : {}),
    ...(values.m_dest ? { destination_type: values.m_dest } : {}),
    ...(values.m_sub ? { subcontractor: Number(values.m_sub) } : {}),
    ...(values.m_team ? { team: Number(values.m_team) } : {}),
    ...(values.m_item ? { item: Number(values.m_item) } : {}),
    ...(values.m_date.start ? { date_from: values.m_date.start } : {}),
    ...(values.m_date.end ? { date_to: values.m_date.end } : {}),
    ...(values.m_cancelled === 'hide' ? { status: 'posted' } : {}),
  };
  const list = useQuery({ ...movementsQueryOptions(params), placeholderData: keepPreviousData });
  useEffect(() => {
    if (list.isError) notify.error(errorMessage(list.error, 'Hareketler yüklenemedi'));
  }, [list.isError, list.error]);

  type Keys =
    'm_search' | 'm_kind' | 'm_dest' | 'm_sub' | 'm_team' | 'm_item' | 'm_date' | 'm_cancelled';
  const filters: FilterConfig<Keys>[] = useMemo(
    () => [
      { type: 'text', key: 'm_search', label: 'Arama', placeholder: 'Malzeme, not, iş emri…' },
      {
        type: 'select',
        key: 'm_kind',
        label: 'İşlem',
        placeholder: 'Tümü',
        searchable: false,
        options: KIND_OPTIONS,
      },
      {
        type: 'select',
        key: 'm_dest',
        label: 'Kime',
        placeholder: 'Tümü',
        searchable: false,
        options: DESTINATION_OPTIONS,
      },
      {
        type: 'select',
        key: 'm_sub',
        label: 'Taşeron',
        placeholder: 'Tümü',
        options: (destinations.data?.subcontractors ?? []).map((s) => ({
          value: String(s.id),
          label: s.name,
        })),
      },
      {
        type: 'select',
        key: 'm_team',
        label: 'Ekip',
        placeholder: 'Tümü',
        options: (destinations.data?.teams ?? []).map((t) => ({
          value: String(t.id),
          label: t.name,
        })),
      },
      {
        type: 'select',
        key: 'm_item',
        label: 'Malzeme',
        placeholder: 'Tümü',
        options: (items.data ?? []).map((i) => ({ value: String(i.id), label: i.name })),
      },
      { type: 'dateRange', key: 'm_date', label: 'Tarih' },
      {
        type: 'select',
        key: 'm_cancelled',
        label: 'İptaller',
        placeholder: 'Göster',
        searchable: false,
        options: [{ value: 'hide', label: 'Gizle' }],
      },
    ],
    [destinations.data, items.data],
  );

  const cancel = async (row: MovementRow) => {
    const ok = await confirm({
      title: 'Kaydı iptal et',
      message: `${row.kind_label} kaydı (${formatDateTime(row.created_at)}) iptal edilsin mi? Kayıttaki tüm kalemlerin miktarı geri alınır.`,
      confirmLabel: 'İptal Et',
      danger: true,
    });
    if (!ok) return;
    try {
      const slip = await cancelSlip(row.slip);
      notify.success(`Kayıt iptal edildi (${slip.lines.length} kalem geri alındı)`);
      if (slip.went_negative.length) {
        notify.warning(`Eksiye düştü, sayımda düzeltin: ${negativeText(slip.went_negative)}`);
      }
      void queryClient.invalidateQueries({ queryKey: maintenanceStockKeys.all });
    } catch (error) {
      notify.error(errorMessage(error, 'İptal edilemedi'));
    }
  };

  const filterValues = {
    m_search: values.m_search,
    m_kind: values.m_kind,
    m_dest: values.m_dest,
    m_sub: values.m_sub,
    m_team: values.m_team,
    m_item: values.m_item,
    m_date: values.m_date,
    m_cancelled: values.m_cancelled,
  };
  return (
    <DataTable
      columnsKey="maintenance-stock-movements"
      title="Hareketler"
      icon="fas fa-history"
      filters={
        <FilterBar
          inline
          filters={filters}
          values={filterValues}
          onApply={(next) => apply({ ...next, m_page: '1' })}
          onClear={() =>
            apply({
              m_search: '',
              m_kind: '',
              m_dest: '',
              m_sub: '',
              m_team: '',
              m_item: '',
              m_date: { start: '', end: '' },
              m_cancelled: '',
              m_page: '1',
            })
          }
        />
      }
      data={list.data?.results ?? []}
      columns={movementColumns}
      getRowId={(row) => String(row.id)}
      loading={list.isFetching}
      rowStyle={(row) => (row.status === 'cancelled' ? { opacity: 0.6 } : undefined)}
      rowActions={(row) => [
        {
          key: 'cancel',
          label: 'Kaydı İptal Et',
          icon: 'fas fa-ban',
          color: 'red',
          hidden: row.status === 'cancelled',
          onClick: () => void cancel(row),
        },
      ]}
      pagination={{
        page,
        pageSize,
        total: list.data?.count ?? 0,
        onPageChange: (next) => apply({ m_page: String(next) }),
        onPageSizeChange: (size) => apply({ m_page_size: String(size), m_page: '1' }),
      }}
      exportable={{ fileName: 'Bakim_Deposu_Hareketler' }}
      emptyMessage="Bu filtreyle hareket yok"
    />
  );
}

/** Üretim › Bakım › Bakım Deposu. */
export function MaintenanceStockPage() {
  const { values, apply } = useUrlFilters(MOVE_DEFAULTS);
  const tab = values.tab === 'movements' ? 'movements' : 'items';
  const [moving, setMoving] = useState<{ kind: MoveKind; item: MaintenanceItem | null } | null>(
    null,
  );
  const [counting, setCounting] = useState(false);
  const [editing, setEditing] = useState<MaintenanceItem | 'new' | null>(null);
  const all = useQuery(itemOptionsQueryOptions());
  const active = all.data ?? [];
  const low = active.filter((i) => i.is_low && Number(i.quantity) >= 0).length;
  const negative = active.filter((i) => Number(i.quantity) < 0).length;

  return (
    <>
      <PageHeader
        title="Bakım Deposu"
        subtitle="Bakımın kendi malzemeleri: giriş, verilenler ve sayım. Ana depodan ayrıdır."
        icon="fas fa-toolbox"
        backTo="/manufacturing/maintenance"
        stats={[
          {
            id: 'items',
            label: 'Malzeme',
            value: all.isSuccess ? active.length.toLocaleString('tr-TR') : '–',
          },
          { id: 'low', label: 'Azalan', value: all.isSuccess ? String(low) : '–' },
          { id: 'negative', label: 'Eksiye düşen', value: all.isSuccess ? String(negative) : '–' },
        ]}
        actions={
          <Group gap="xs">
            <Button
              leftSection={<FaIcon icon="fas fa-hand-holding" />}
              onClick={() => setMoving({ kind: 'out', item: null })}
            >
              Ver
            </Button>
            <Button
              variant="light"
              leftSection={<FaIcon icon="fas fa-arrow-down" />}
              onClick={() => setMoving({ kind: 'in', item: null })}
            >
              Giriş
            </Button>
            <Button
              variant="light"
              leftSection={<FaIcon icon="fas fa-clipboard-check" />}
              onClick={() => setCounting(true)}
            >
              Sayım
            </Button>
            <Menu position="bottom-end">
              <Menu.Target>
                <Button variant="default" aria-label="Diğer" px="xs">
                  <FaIcon icon="fas fa-ellipsis-h" />
                </Button>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item
                  leftSection={<FaIcon icon="fas fa-undo" />}
                  onClick={() => setMoving({ kind: 'return', item: null })}
                >
                  İade
                </Menu.Item>
                <Menu.Item
                  leftSection={<FaIcon icon="fas fa-plus" />}
                  onClick={() => setEditing('new')}
                >
                  Malzeme Ekle
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        }
      />
      <Stack gap="lg">
        <Panel>
          <Tabs
            value={tab}
            onChange={(v) => apply({ tab: v === 'movements' ? 'movements' : 'items' })}
          >
            <Tabs.List aria-label="Bakım Deposu sekmeleri">
              <Tabs.Tab value="items" leftSection={<FaIcon icon="fas fa-boxes" />}>
                Malzemeler
              </Tabs.Tab>
              <Tabs.Tab value="movements" leftSection={<FaIcon icon="fas fa-history" />}>
                Hareketler
              </Tabs.Tab>
            </Tabs.List>
          </Tabs>
        </Panel>
        {tab === 'items' ? (
          <ItemsTab
            onMove={(kind, item) => setMoving({ kind, item })}
            onEdit={(item) => setEditing(item)}
            onShowMovements={(item) =>
              apply({ tab: 'movements', m_item: String(item.id), m_page: '1' })
            }
          />
        ) : (
          <MovementsTab />
        )}
      </Stack>
      {moving ? (
        <SlipModal kind={moving.kind} initialItem={moving.item} onClose={() => setMoving(null)} />
      ) : null}
      {counting ? <CountModal onClose={() => setCounting(false)} /> : null}
      {editing ? (
        <ItemFormModal item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
    </>
  );
}
