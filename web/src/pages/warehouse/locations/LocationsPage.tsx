import { Button, Checkbox, Group, Stack, Switch, Text, TextInput, Textarea } from '@mantine/core';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { countErrorMessage } from '@/api/warehouse/counts';
import {
  canManageLocations,
  createLocation,
  deleteLocation,
  INVENTORY_LABELS,
  INVENTORY_OPTIONS,
  locationKeys,
  locationsQueryOptions,
  updateLocation,
  type LocationInput,
  type LocationInventory,
  type StockLocation,
} from '@/api/warehouse/locations';
import {
  confirm,
  DataTable,
  FaIcon,
  FilterBar,
  FormModal,
  notify,
  PageHeader,
  StatusBadge,
  useUrlFilters,
  type DataTableColumn,
  type FilterConfig,
  type StatusFamily,
} from '@/ui';

// Konumlar: the shelves and racks stock sits on. Planning and the warehouse
// add them, say which inventories each is for (Hammadde, Sac Stoğu, Boy
// Stoğu), and deactivate one that is no longer used. The stock pages then put
// cards, sheets and bar lots on them.

const PAGE_SIZE = 50;
const URL_DEFAULTS = { search: '', inventory: '', active: 'true', page: '1', page_size: '50' };
type FilterKeys = 'search' | 'inventory' | 'active';

const FILTERS: FilterConfig<FilterKeys>[] = [
  { type: 'text', key: 'search', label: 'Arama', placeholder: 'Kod, ad, açıklama…' },
  {
    type: 'select',
    key: 'inventory',
    label: 'Stok',
    placeholder: 'Tümü',
    searchable: false,
    options: INVENTORY_OPTIONS,
  },
  {
    type: 'select',
    key: 'active',
    label: 'Durum',
    placeholder: 'Tümü',
    searchable: false,
    options: [
      { value: 'true', label: 'Aktif' },
      { value: 'false', label: 'Pasif' },
    ],
  },
];

const INVENTORY_COLORS: Record<LocationInventory, StatusFamily> = {
  hammadde: 'green',
  plate: 'blue',
  boy: 'purple',
};

function usageText(row: StockLocation): string {
  const parts = [
    row.balance_count ? `${row.balance_count} kart` : '',
    row.piece_count ? `${row.piece_count} lot` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : '–';
}

const columns: DataTableColumn<StockLocation>[] = [
  {
    key: 'code',
    header: 'Kod',
    render: (row) => (
      <Text size="sm" fw={600} style={{ fontFamily: 'var(--gk-font-mono)' }}>
        {row.code}
      </Text>
    ),
  },
  { key: 'name', header: 'Ad', render: (row) => row.name || '–' },
  {
    key: 'inventories',
    header: 'Stoklar',
    exportValue: (row) => row.inventory_labels.join(', '),
    render: (row) => (
      <Group gap={4}>
        {row.inventories.map((inv) => (
          <StatusBadge key={inv} color={INVENTORY_COLORS[inv]}>
            {INVENTORY_LABELS[inv]}
          </StatusBadge>
        ))}
      </Group>
    ),
  },
  {
    key: 'usage',
    header: 'Üzerindeki stok',
    exportValue: usageText,
    render: usageText,
  },
  {
    key: 'description',
    header: 'Açıklama',
    render: (row) => (
      <Text size="sm" c={row.description ? undefined : 'dimmed'} lineClamp={2}>
        {row.description || '–'}
      </Text>
    ),
  },
  {
    key: 'status',
    header: 'Durum',
    exportValue: (row) => (row.is_active ? 'Aktif' : 'Pasif'),
    render: (row) =>
      row.is_active ? (
        <StatusBadge color="green">Aktif</StatusBadge>
      ) : (
        <StatusBadge color="grey">Pasif</StatusBadge>
      ),
  },
];

function LocationFormModal({
  location,
  onClose,
}: {
  /** null: a new location. */
  location: StockLocation | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState(location?.code ?? '');
  const [name, setName] = useState(location?.name ?? '');
  const [description, setDescription] = useState(location?.description ?? '');
  const [inventories, setInventories] = useState<string[]>(location?.inventories ?? []);
  const [active, setActive] = useState(location?.is_active ?? true);
  const run = useMutation({
    mutationFn: (data: LocationInput) =>
      location ? updateLocation(location.id, data) : createLocation(data),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: locationKeys.all }),
  });
  const save = async () => {
    if (!code.trim()) return notify.warning('Konum kodu girin');
    if (!inventories.length) return notify.warning('En az bir stok seçin');
    try {
      const saved = await run.mutateAsync({
        code: code.trim(),
        name: name.trim(),
        description: description.trim(),
        inventories: inventories as LocationInventory[],
        is_active: active,
      });
      notify.success(`${saved.code} kaydedildi`);
      onClose();
    } catch (error) {
      notify.error(countErrorMessage(error, 'Konum kaydedilemedi'));
    }
  };
  return (
    <FormModal
      opened
      onClose={onClose}
      title={location ? 'Konumu Düzenle' : 'Konum Ekle'}
      subtitle={location ? location.code : undefined}
      icon="fas fa-map-marker-alt"
      size="md"
      submitLabel="Kaydet"
      submitting={run.isPending}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Stack gap="sm">
        <Group grow align="flex-start">
          <TextInput
            label="Kod"
            description="Rafta yazan numara, örn. R-01"
            required
            maxLength={30}
            data-autofocus
            value={code}
            onChange={(e) => setCode(e.currentTarget.value)}
          />
          <TextInput
            label="Ad"
            description="İsteğe bağlı, örn. Raf 1"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
          />
        </Group>
        <Checkbox.Group
          label="Hangi stoklar için"
          description="Bir veya birkaç stok seçilebilir"
          required
          value={inventories}
          onChange={setInventories}
        >
          <Group mt={6}>
            {INVENTORY_OPTIONS.map((o) => (
              <Checkbox key={o.value} value={o.value} label={o.label} />
            ))}
          </Group>
        </Checkbox.Group>
        <Textarea
          label="Açıklama"
          value={description}
          onChange={(e) => setDescription(e.currentTarget.value)}
        />
        {location ? (
          <Switch
            label="Aktif"
            description="Pasif konum yeni satırlarda seçilemez; üzerindeki stok konumunu korur."
            checked={active}
            onChange={(e) => setActive(e.currentTarget.checked)}
          />
        ) : null}
      </Stack>
    </FormModal>
  );
}

/** Depo › Stoklar › Konumlar. */
export function WarehouseLocationsPage() {
  return <LocationsPage backTo="/warehouse" />;
}

/** Planlama › Stok Konumları: the same page under the planning URL. */
export function PlanningLocationsPage() {
  return <LocationsPage backTo="/planning" />;
}

export function LocationsPage({ backTo }: { backTo: string }) {
  const { values, apply } = useUrlFilters(URL_DEFAULTS);
  const queryClient = useQueryClient();
  const page = Math.max(1, Number.parseInt(values.page, 10) || 1);
  const pageSize = Math.max(1, Number.parseInt(values.page_size, 10) || PAGE_SIZE);
  const search = values.search.trim();
  const canManage = canManageLocations();
  const [editing, setEditing] = useState<StockLocation | 'new' | null>(null);
  const list = useQuery({
    ...locationsQueryOptions({
      page,
      page_size: pageSize,
      ...(search ? { search } : {}),
      ...(values.inventory ? { inventory: values.inventory as LocationInventory } : {}),
      ...(values.active === 'true' || values.active === 'false'
        ? { is_active: values.active }
        : {}),
    }),
    placeholderData: keepPreviousData,
  });
  useEffect(() => {
    if (list.isError) notify.error(countErrorMessage(list.error, 'Konumlar yüklenemedi'));
  }, [list.isError, list.error]);

  const toggle = useMutation({
    mutationFn: (row: StockLocation) => updateLocation(row.id, { is_active: !row.is_active }),
    onSuccess: (row) => {
      notify.success(`${row.code} ${row.is_active ? 'aktif' : 'pasif'}`);
      void queryClient.invalidateQueries({ queryKey: locationKeys.all });
    },
    onError: (error) => notify.error(countErrorMessage(error, 'Kaydedilemedi')),
  });
  const remove = async (row: StockLocation) => {
    const ok = await confirm({
      title: 'Konumu sil',
      message: `${row.code} silinsin mi? Kullanılmış bir konum silinemez; pasife alın.`,
      confirmLabel: 'Sil',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteLocation(row.id);
      notify.success(`${row.code} silindi`);
      void queryClient.invalidateQueries({ queryKey: locationKeys.all });
    } catch (error) {
      notify.error(countErrorMessage(error, 'Silinemedi'));
    }
  };

  return (
    <>
      <PageHeader
        title="Konumlar"
        subtitle="Stokların durduğu raflar ve sehpalar: Hammadde, Sac Stoğu ve Boy Stoğu için"
        icon="fas fa-map-marker-alt"
        backTo={backTo}
        stats={[
          {
            id: 'count',
            label: 'Konum',
            value: list.isSuccess ? (list.data?.count ?? 0).toLocaleString('tr-TR') : '–',
          },
        ]}
        actions={
          canManage ? (
            <Button leftSection={<FaIcon icon="fas fa-plus" />} onClick={() => setEditing('new')}>
              Konum Ekle
            </Button>
          ) : undefined
        }
      />
      <DataTable
        columnsKey="warehouse-locations"
        title="Konumlar"
        icon="fas fa-map-marker-alt"
        filters={
          <FilterBar
            inline
            filters={FILTERS}
            values={{ search: values.search, inventory: values.inventory, active: values.active }}
            onApply={(next) => apply({ ...next, page: '1' })}
            onClear={() => apply({ search: '', inventory: '', active: '', page: '1' })}
          />
        }
        data={list.data?.results ?? []}
        columns={columns}
        getRowId={(row) => String(row.id)}
        loading={list.isFetching}
        onRowClick={canManage ? (row) => setEditing(row) : undefined}
        rowActions={
          canManage
            ? (row) => [
                {
                  key: 'edit',
                  label: 'Düzenle',
                  icon: 'fas fa-edit',
                  onClick: () => setEditing(row),
                },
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
                  hidden: row.piece_count + row.balance_count > 0,
                  onClick: () => void remove(row),
                },
              ]
            : undefined
        }
        pagination={{
          page,
          pageSize,
          total: list.data?.count ?? 0,
          onPageChange: (next) => apply({ page: String(next) }),
          onPageSizeChange: (size) => apply({ page_size: String(size), page: '1' }),
        }}
        emptyMessage={search ? 'Bu aramayla konum yok' : 'Henüz konum yok'}
      />
      {editing ? (
        <LocationFormModal
          location={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  );
}
