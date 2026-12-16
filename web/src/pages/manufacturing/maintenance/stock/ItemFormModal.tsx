import {
  Autocomplete,
  Group,
  NumberInput,
  Stack,
  Switch,
  TextInput,
  Textarea,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import {
  createItem,
  groupsQueryOptions,
  maintenanceStockKeys,
  searchStockCards,
  stockCardLabel,
  updateItem,
  type MaintenanceItem,
  type MaintenanceItemInput,
  type StockCardHit,
} from '@/api/maintenance/stock';
import { errorMessage, FormModal, notify, SelectRemote, type RemoteOption } from '@/ui';

const UNITS = ['adet', 'm', 'kg', 'lt', 'paket', 'kutu', 'takım', 'rulo'];

function numberText(value: string | number): string | null {
  if (value === '' || value === null || value === undefined) return null;
  return String(value);
}

/**
 * Malzeme Ekle / Düzenle. A new item can start with what is on the shelf now.
 * Stok kodu (optional) links the item to a main stock card for reference:
 * picking one fills the name, unit and group, which stay editable. The item
 * is still Bakım Deposu's own; nothing moves in the main warehouse.
 */
export function ItemFormModal({
  item,
  onClose,
  onSaved,
}: {
  /** null: a new item. */
  item: MaintenanceItem | null;
  onClose: () => void;
  onSaved?: (item: MaintenanceItem) => void;
}) {
  const queryClient = useQueryClient();
  const groups = useQuery(groupsQueryOptions());
  const [name, setName] = useState(item?.name ?? '');
  const [group, setGroup] = useState(item?.group ?? '');
  const [unit, setUnit] = useState(item?.unit ?? 'adet');
  const [place, setPlace] = useState(item?.place ?? '');
  const [minQty, setMinQty] = useState<string | number>(item?.min_quantity ?? '');
  const [initial, setInitial] = useState<string | number>('');
  const [note, setNote] = useState(item?.note ?? '');
  const [active, setActive] = useState(item?.is_active ?? true);
  const [stockItem, setStockItem] = useState<string | null>(
    item?.stock_item ? String(item.stock_item) : null,
  );
  // The cards the search has shown, by id: a picked option carries only its label.
  const seen = useRef(new Map<string, StockCardHit>());
  const search = async (term: string, signal: AbortSignal): Promise<RemoteOption[]> => {
    const cards = await searchStockCards(term, signal);
    return cards.map((card) => {
      seen.current.set(String(card.id), card);
      return { value: String(card.id), label: stockCardLabel(card, item?.id) };
    });
  };
  const pickCard = (value: string | null) => {
    if (!value) {
      setStockItem(null);
      return;
    }
    const card = seen.current.get(value);
    if (card?.maintenance_item && card.maintenance_item.id !== item?.id) {
      notify.warning(`${card.code} zaten "${card.maintenance_item.name}" malzemesine bağlı`);
      return;
    }
    setStockItem(value);
    if (card) {
      setName(card.name);
      setUnit(card.unit || 'adet');
      if (card.group) setGroup(card.group);
    }
  };
  const run = useMutation({
    mutationFn: (data: MaintenanceItemInput) =>
      item ? updateItem(item.id, data) : createItem(data),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: maintenanceStockKeys.all }),
  });
  const save = async () => {
    if (!name.trim()) return notify.warning('Malzeme adını girin');
    try {
      const saved = await run.mutateAsync({
        name: name.trim(),
        stock_item: stockItem ? Number(stockItem) : null,
        group: group.trim(),
        unit: unit.trim() || 'adet',
        place: place.trim(),
        min_quantity: numberText(minQty),
        note: note.trim(),
        ...(item ? { is_active: active } : { initial_quantity: numberText(initial) }),
      });
      notify.success(`${saved.name} kaydedildi`);
      onSaved?.(saved);
      onClose();
    } catch (error) {
      notify.error(errorMessage(error, 'Malzeme kaydedilemedi'));
    }
  };
  return (
    <FormModal
      opened
      onClose={onClose}
      title={item ? 'Malzemeyi Düzenle' : 'Malzeme Ekle'}
      subtitle={item ? item.name : 'Bakım Deposu'}
      icon="fas fa-box"
      size="md"
      submitLabel="Kaydet"
      submitting={run.isPending}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Stack gap="sm">
        <SelectRemote
          label="Stok kodu"
          description="İsteğe bağlı. Seçilirse ad, birim ve grup gelir; yalnız referanstır, ana depoda bir şey değişmez."
          placeholder="Kod, ad veya aile: civata m10x40, nyaf kablo…"
          clearable
          minSearchLength={2}
          queryKey={['maintenance-stock', 'stock-card-search']}
          search={search}
          initialOptions={
            item?.stock_item && item.stock_item_code
              ? [
                  {
                    value: String(item.stock_item),
                    label: `${item.stock_item_code} — ${item.stock_item_name ?? ''}`,
                  },
                ]
              : undefined
          }
          value={stockItem}
          onChange={(value) => pickCard(value)}
        />
        <TextInput
          label="Malzeme adı"
          description="Örn. M10x40 cıvata, 3x2,5 NYAF kablo"
          required
          maxLength={200}
          data-autofocus
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <Group grow align="flex-start">
          <Autocomplete
            label="Grup"
            description="Cıvata, Kablo, Rulman…"
            maxLength={100}
            data={groups.data ?? []}
            value={group}
            onChange={setGroup}
          />
          <Autocomplete label="Birim" maxLength={20} data={UNITS} value={unit} onChange={setUnit} />
        </Group>
        <Group grow align="flex-start">
          <TextInput
            label="Yeri"
            description="Dolap, raf, çekmece"
            maxLength={100}
            value={place}
            onChange={(e) => setPlace(e.currentTarget.value)}
          />
          <NumberInput
            label="Asgari miktar"
            description="Altına inince Azalanlar'da çıkar"
            min={0}
            decimalScale={3}
            decimalSeparator=","
            value={minQty}
            onChange={setMinQty}
          />
        </Group>
        {item ? null : (
          <NumberInput
            label="Şu an elde olan"
            description="Boş bırakılırsa 0; Sayım olarak kaydedilir"
            min={0}
            decimalScale={3}
            decimalSeparator=","
            value={initial}
            onChange={setInitial}
          />
        )}
        <Textarea label="Not" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
        {item ? (
          <Switch
            label="Aktif"
            description="Pasif malzeme Giriş, Ver ve Sayım listelerinde çıkmaz; geçmişi kalır."
            checked={active}
            onChange={(e) => setActive(e.currentTarget.checked)}
          />
        ) : null}
      </Stack>
    </FormModal>
  );
}
