import { Grid, Select, Switch, Text, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useQuery } from '@tanstack/react-query';
import { zod4Resolver } from 'mantine-form-zod-resolver';
import { useMemo } from 'react';
import { z } from 'zod';
import {
  ITEM_TYPE_CHOICES,
  itemCategoriesQueryOptions,
  itemErrorMessage,
  UNIT_CHOICES,
  useCreateItem,
  useUpdateItem,
  type Item,
  type ItemCategory,
  type ItemInput,
} from '@/api/procurement/items';
import { isApiError } from '@/api/client';
import { formatDateTime } from '@/lib/format';
import { FaIcon, FormModal, ModalSection, notify } from '@/ui';

// The legacy EditModal shows this one message under any invalid field.
const REQUIRED = 'Bu alan gereklidir';
const NUMBER = 'Geçerli bir sayı girin';

const optionalNumber = z
  .string()
  .refine((v) => v.trim() === '' || !Number.isNaN(Number.parseFloat(v)), NUMBER);

/** "60,5" or "60.5" as the backend's decimal; '' stays empty. */
const decimal = (v: string) => v.trim().replace(',', '.');

const POSITIVE = 'Sıfırdan büyük bir sayı girin';
/** A weight figure: empty, or a positive number typed with a comma or a dot. */
const optionalPositive = z
  .string()
  .refine(
    (v) => decimal(v) === '' || (/^\d*\.?\d+$/.test(decimal(v)) && Number(decimal(v)) > 0),
    POSITIVE,
  );

export const itemSchema = z.object({
  code: z.string().trim().min(1, REQUIRED),
  name: z.string().trim().min(1, REQUIRED),
  unit: z.string().min(1, REQUIRED),
  item_type: z.string().min(1, REQUIRED),
  category: z.string(),
  is_active: z.boolean(),
  min_stock: optionalNumber,
  plate_thickness_mm: optionalPositive,
  kg_per_m: optionalPositive,
  density_g_cm3: optionalPositive,
});

/** Plate / bar cards weigh their pieces from the card: the kind the form asks about. */
export type WeightKind = 'plate' | 'boy' | null;
export const weightKind = (materialClass: string | null | undefined): WeightKind =>
  materialClass === 'plate' || materialClass === 'boy' ? materialClass : null;

const shown = (value: number | string | null | undefined) =>
  value === null || value === undefined ? '' : String(Number(value)).replace('.', ',');

export type ItemFormValues = z.infer<typeof itemSchema>;

/** The form for an existing card, or for a new one (optionally prefilled). */
export function itemFormValues(item?: Partial<Item>): ItemFormValues {
  // The API may send the unit upper-case; the choices are lower-case.
  const unit = item?.unit ? item.unit.toLowerCase() : 'adet';
  return {
    code: item?.code || '',
    name: item?.name || '',
    unit,
    item_type: item?.item_type || 'stock',
    category: item?.category ? String(item.category) : '',
    is_active: item?.is_active ?? true,
    min_stock:
      item?.min_stock === null || item?.min_stock === undefined ? '' : String(item.min_stock),
    plate_thickness_mm: shown(item?.plate_thickness_mm),
    kg_per_m: shown(item?.kg_per_m),
    density_g_cm3: shown(item?.density_g_cm3),
  };
}

/**
 * What the form sends. The weight fields go only for a plate / bar card (its
 * pieces are weighed with them), so other cards are saved as before.
 */
export function itemInput(values: ItemFormValues, kind: WeightKind = null): ItemInput {
  const orNull = (v: string) => (decimal(v) === '' ? null : decimal(v));
  const weight =
    kind === 'plate'
      ? {
          plate_thickness_mm: orNull(values.plate_thickness_mm),
          density_g_cm3: orNull(values.density_g_cm3),
        }
      : kind === 'boy'
        ? { kg_per_m: orNull(values.kg_per_m) }
        : {};
  return {
    ...weight,
    code: values.code.trim(),
    name: values.name.trim(),
    unit: values.unit,
    item_type: values.item_type,
    category: values.category ? Number(values.category) : null,
    is_active: values.is_active,
    min_stock: values.min_stock.trim() === '' ? null : values.min_stock.trim(),
  };
}

/** The backend's field errors, e.g. a code that already exists. */
function fieldErrors(error: unknown): Record<string, string> {
  if (!isApiError(error) || !error.data || typeof error.data !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(error.data as Record<string, unknown>)) {
    const message = Array.isArray(value) ? value.join(' ') : typeof value === 'string' ? value : '';
    if (message) out[key] = message;
  }
  return out;
}

const unitData = UNIT_CHOICES.map(({ value, label }) => ({ value, label }));
const typeData = ITEM_TYPE_CHOICES.map(({ value, label }) => ({ value, label }));

function categoryData(categories: ItemCategory[]) {
  return categories.map((c) => ({
    value: String(c.id),
    label: `${c.code} — ${c.name}`,
  }));
}

export interface ItemFormModalProps {
  /** The card to edit; without it the modal opens a new card. */
  item?: Item;
  /** Prefill for a new card (e.g. the name a department request asked for). */
  initial?: Partial<Item>;
  onClose: () => void;
  /** Called with the saved card (create and edit). */
  onSaved?: (item: Item) => void;
}

/** Stock card create / edit (port of the edit modal in cards.js, plus create). */
export function ItemFormModal({ item, initial, onClose, onSaved }: ItemFormModalProps) {
  const editing = Boolean(item);
  const form = useForm<ItemFormValues>({
    initialValues: itemFormValues(item ?? initial),
    validate: zod4Resolver(itemSchema),
  });
  const update = useUpdateItem();
  const create = useCreateItem();
  const categories = useQuery(itemCategoriesQueryOptions());
  const categoryOptions = useMemo(() => categoryData(categories.data ?? []), [categories.data]);

  const pickCategory = (value: string | null) => {
    form.setFieldValue('category', value ?? '');
    const category = categories.data?.find((c) => String(c.id) === value);
    // A new card takes the family's usual unit until someone picks another.
    if (!editing && category?.default_unit && !form.isDirty('unit')) {
      form.setFieldValue('unit', category.default_unit);
    }
  };

  // The family picked on the form decides; until families load, the card's own class.
  const pickedCategory = categories.data?.find((c) => String(c.id) === form.values.category);
  const kind = weightKind(
    pickedCategory?.material_class ??
      (form.values.category === (item?.category ? String(item.category) : '')
        ? (item ?? initial)?.material_class
        : null),
  );

  const save = async (values: ItemFormValues) => {
    const data = itemInput(values, kind);
    try {
      const saved = item
        ? await update.mutateAsync({ id: item.id, data })
        : await create.mutateAsync(data);
      notify.success(editing ? 'Stok kartı başarıyla güncellendi' : 'Stok kartı açıldı');
      onSaved?.(saved);
      onClose();
    } catch (error) {
      const errors = fieldErrors(error);
      if (Object.keys(errors).length > 0) form.setErrors(errors);
      notify.error(
        `Stok kartı ${editing ? 'güncellenirken' : 'açılırken'} hata oluştu: ${
          errors.code ?? itemErrorMessage(error, 'Malzeme kaydedilirken hata oluştu')
        }`,
      );
    }
  };

  return (
    <FormModal
      opened
      onClose={onClose}
      title={editing ? 'Stok Kartı Düzenle' : 'Yeni Stok Kartı'}
      subtitle={
        item
          ? [
              item.code,
              item.name,
              item.created_at
                ? `Açan: ${item.created_by_name || 'Sistem / aktarım'}, ${formatDateTime(item.created_at)}`
                : null,
            ]
              .filter(Boolean)
              .join(' · ')
          : undefined
      }
      icon={editing ? 'fas fa-edit' : 'fas fa-plus-circle'}
      size="lg"
      submitting={update.isPending || create.isPending}
      submitLabel={editing ? 'Kaydet' : 'Kartı Aç'}
      onSubmit={form.onSubmit(save)}
    >
      <ModalSection title="Temel Bilgiler" icon="fas fa-info-circle">
        <Grid gap="sm">
          <Grid.Col span={{ base: 12, sm: 6 }}>
            <TextInput
              label="Ürün Kodu"
              placeholder="Örn. 0018 0012 0040 000 001"
              description={editing ? undefined : 'Mikro kod yapısında, benzersiz'}
              withAsterisk
              leftSection={<FaIcon icon="fas fa-barcode" />}
              {...form.getInputProps('code')}
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, sm: 6 }}>
            <TextInput
              label="Ürün Adı"
              placeholder="Örn. CİVATA M12x40 DIN 933 8.8"
              description={editing ? undefined : 'Tür + ölçü + standart + kalite + kaplama'}
              withAsterisk
              leftSection={<FaIcon icon="fas fa-box" />}
              {...form.getInputProps('name')}
            />
          </Grid.Col>
          <Grid.Col span={12}>
            <Select
              label="Aile"
              placeholder={categories.isPending ? 'Yükleniyor…' : 'Aile seçin (ör. 0018 Civata)'}
              searchable
              clearable
              limit={50}
              data={categoryOptions}
              leftSection={<FaIcon icon="fas fa-sitemap" />}
              {...form.getInputProps('category')}
              onChange={pickCategory}
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, sm: 6 }}>
            <Select
              label="Birim"
              placeholder="Birim seçin..."
              withAsterisk
              data={unitData}
              allowDeselect={false}
              leftSection={<FaIcon icon="fas fa-ruler" />}
              {...form.getInputProps('unit')}
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, sm: 6 }}>
            <Select
              label="Ürün Tipi"
              placeholder="Ürün tipi seçin..."
              withAsterisk
              data={typeData}
              allowDeselect={false}
              leftSection={<FaIcon icon="fas fa-tags" />}
              {...form.getInputProps('item_type')}
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, sm: 6 }}>
            <TextInput
              label="Minimum Stok"
              placeholder="Boş bırakılabilir"
              type="number"
              step="0.01"
              leftSection={<FaIcon icon="fas fa-arrow-down-short-wide" />}
              {...form.getInputProps('min_stock')}
            />
          </Grid.Col>
          {item ? (
            <Grid.Col span={{ base: 12, sm: 6 }}>
              <TextInput
                label="Hammadde Stoğu"
                description="Stok hareketlerinden gelir; elle girilmez"
                readOnly
                value={String(item.stock_quantity ?? 0)}
                leftSection={<FaIcon icon="fas fa-cubes" />}
              />
            </Grid.Col>
          ) : null}
          <Grid.Col span={12}>
            <Switch
              label="Aktif"
              description="Pasif kartlar eski satırlarda kalır, aramada en sonda listelenir"
              {...form.getInputProps('is_active', { type: 'checkbox' })}
            />
          </Grid.Col>
          {item?.mikro_code ? (
            <Grid.Col span={12}>
              <Text size="sm" c="dimmed">
                <FaIcon icon="fas fa-link" /> Mikro kodu: <strong>{item.mikro_code}</strong> (kod
                içe aktarımda düzeltildi; muhasebe Mikro&apos;da bu kodla bulur)
              </Text>
            </Grid.Col>
          ) : null}
        </Grid>
      </ModalSection>
      {kind ? (
        <ModalSection title="Ağırlık" icon="fas fa-weight-hanging">
          <Text size="xs" c="dimmed" mb="xs">
            {kind === 'plate'
              ? 'Sacın ağırlığı en × boy × kalınlık × yoğunluktan hesaplanır. Kalınlık boşsa bu karttan talep açılamaz, sacların ağırlığı çıkmaz.'
              : 'Boyun ağırlığı uzunluk × metre ağırlığından hesaplanır. Metre ağırlığı boşsa kg birimli talep açılamaz, boyların ağırlığı çıkmaz.'}
          </Text>
          <Grid gap="sm">
            {kind === 'plate' ? (
              <>
                <Grid.Col span={{ base: 12, sm: 6 }}>
                  <TextInput
                    label="Sac Kalınlığı (mm)"
                    placeholder="Örn. 10 veya 2,5"
                    inputMode="decimal"
                    leftSection={<FaIcon icon="fas fa-layer-group" />}
                    {...form.getInputProps('plate_thickness_mm')}
                  />
                </Grid.Col>
                <Grid.Col span={{ base: 12, sm: 6 }}>
                  <TextInput
                    label="Yoğunluk (g/cm³)"
                    placeholder="Boşsa ailenin yoğunluğu"
                    description="Paslanmaz, alüminyum, bakır gibi farklı malzemeler için"
                    inputMode="decimal"
                    leftSection={<FaIcon icon="fas fa-flask" />}
                    {...form.getInputProps('density_g_cm3')}
                  />
                </Grid.Col>
              </>
            ) : (
              <Grid.Col span={{ base: 12, sm: 6 }}>
                <TextInput
                  label="Metre Ağırlığı (kg/m)"
                  placeholder="Örn. 4,5"
                  inputMode="decimal"
                  leftSection={<FaIcon icon="fas fa-ruler-horizontal" />}
                  {...form.getInputProps('kg_per_m')}
                />
              </Grid.Col>
            )}
          </Grid>
        </ModalSection>
      ) : null}
    </FormModal>
  );
}
