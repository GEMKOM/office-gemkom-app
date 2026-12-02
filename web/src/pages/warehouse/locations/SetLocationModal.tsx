import { Alert, Select, Stack, Text, Textarea } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { countErrorMessage } from '@/api/warehouse/counts';
import { inventoryKeys, type PlaceBalance } from '@/api/warehouse/inventories';
import {
  INVENTORY_LABELS,
  locationKeys,
  locationOptionsQueryOptions,
  pickableLocations,
  setBalanceLocations,
  setPieceLocations,
  type LocationInventory,
} from '@/api/warehouse/locations';
import { pieceKeys, type MaterialPiece } from '@/api/warehouse/pieces';
import { FaIcon, FormModal, notify } from '@/ui';

/** The Select value that takes the rows off their location. */
const CLEAR = '__clear__';

/**
 * A location picker for one or more inventories: only the active locations
 * that are for every one of them.
 */
export function LocationSelect({
  inventories,
  value,
  onChange,
  label = 'Konum',
  description,
}: {
  inventories: LocationInventory[];
  value: number | null;
  onChange: (next: number | null) => void;
  label?: string;
  description?: string;
}) {
  const all = useQuery(locationOptionsQueryOptions('all'));
  const options = pickableLocations(all.data ?? [], inventories);
  return (
    <Select
      label={label}
      description={description}
      placeholder={options.length || all.isLoading ? 'Konum seçin' : 'Uygun konum yok'}
      searchable
      clearable
      nothingFoundMessage="Konum bulunamadı"
      data={options.map((l) => ({
        value: String(l.id),
        label: l.name ? `${l.code} · ${l.name}` : l.code,
      }))}
      value={value === null ? null : String(value)}
      onChange={(next) => onChange(next ? Number(next) : null)}
    />
  );
}

/** The inventories a selection's locations must be for. */
export function neededInventories(
  cards: readonly PlaceBalance[],
  lots: readonly MaterialPiece[],
): LocationInventory[] {
  const needed = new Set<LocationInventory>();
  if (cards.length) needed.add('hammadde');
  for (const lot of lots) if (lot.kind) needed.add(lot.kind);
  return (['hammadde', 'plate', 'boy'] as const).filter((inv) => needed.has(inv));
}

/** Who to name in the dialog: "S26-00012", "0100 … (3 adet)", a card code. */
function rowsText(cards: readonly PlaceBalance[], lots: readonly MaterialPiece[]): string {
  const names = [
    ...cards.map((c) => c.item_code),
    ...lots.map((l) => l.code ?? `${l.item_code} (${l.quantity} adet)`),
  ];
  return names.length <= 3
    ? names.join(', ')
    : `${names.slice(0, 3).join(', ')} +${names.length - 3}`;
}

/**
 * Puts Hammadde cards and / or plate and bar lots on one location (or takes
 * them off it). The picker lists only the locations for every inventory in the
 * selection.
 */
export function SetLocationModal({
  cards = [],
  lots = [],
  onClose,
  onDone,
}: {
  cards?: readonly PlaceBalance[];
  lots?: readonly MaterialPiece[];
  onClose: () => void;
  onDone?: () => void;
}) {
  const queryClient = useQueryClient();
  const needed = neededInventories(cards, lots);
  const all = useQuery(locationOptionsQueryOptions('all'));
  const options = pickableLocations(all.data ?? [], needed);
  const single = cards.length + lots.length === 1;
  const current = single ? (cards[0]?.location ?? lots[0]?.location ?? null) : null;
  const [value, setValue] = useState<string | null>(current ? String(current) : null);
  const [note, setNote] = useState('');
  const run = useMutation({
    mutationFn: async (location: number | null) => {
      if (cards.length) {
        await setBalanceLocations({ balances: cards.map((c) => c.id), location });
      }
      if (lots.length) {
        await setPieceLocations({ pieces: lots.map((l) => l.id), location, note });
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: pieceKeys.all });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.all });
      void queryClient.invalidateQueries({ queryKey: locationKeys.all });
    },
  });

  const save = async () => {
    if (!value) return notify.warning('Konum seçin');
    const location = value === CLEAR ? null : Number(value);
    try {
      await run.mutateAsync(location);
      const picked = options.find((l) => l.id === location);
      notify.success(
        location === null
          ? 'Konum kaldırıldı'
          : `${cards.length + lots.length} satır ${picked?.code ?? ''} konumuna alındı`,
      );
      onDone?.();
      onClose();
    } catch (error) {
      notify.error(countErrorMessage(error, 'Konum kaydedilemedi'));
    }
  };

  return (
    <FormModal
      opened
      onClose={onClose}
      title="Konum Ata"
      subtitle={rowsText(cards, lots)}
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
        <Text size="xs" c="dimmed">
          Yalnız {needed.map((inv) => INVENTORY_LABELS[inv]).join(' ve ')} için tanımlı, aktif
          konumlar listelenir.
        </Text>
        {all.isSuccess && options.length === 0 ? (
          <Alert color="orange" variant="light" icon={<FaIcon icon="fas fa-map-marker-alt" />}>
            Bu seçim için uygun konum yok. Konumlar sayfasından ekleyin
            {needed.length > 1 ? ' ya da farklı türleri ayrı ayrı seçin' : ''}.
          </Alert>
        ) : null}
        <Select
          label="Konum"
          placeholder="Konum seçin"
          searchable
          data-autofocus
          nothingFoundMessage="Konum bulunamadı"
          data={[
            ...options.map((l) => ({
              value: String(l.id),
              label: l.name ? `${l.code} · ${l.name}` : l.code,
            })),
            { value: CLEAR, label: 'Konumu kaldır' },
          ]}
          value={value}
          onChange={setValue}
        />
        {lots.length ? (
          <Textarea
            label="Açıklama"
            description="Sac / boy lotunun geçmişinde görünür"
            maxLength={255}
            value={note}
            onChange={(e) => setNote(e.currentTarget.value)}
          />
        ) : null}
      </Stack>
    </FormModal>
  );
}
