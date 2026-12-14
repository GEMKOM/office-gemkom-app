import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Checkbox,
  FileButton,
  Grid,
  Group,
  NumberInput,
  Paper,
  Select,
  Stack,
  Text,
  TextInput,
  Textarea,
  Tooltip,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DepartmentRequest } from '@/api/general/departmentRequests';
import {
  planningRequestDraftKeys,
  savePlanningRequestDraft,
  type PlanningRequestDraft,
} from '@/api/planning/planningRequestDrafts';
import {
  partialUpdatePlanningRequest,
  planningRequestKeys,
  planningRequestQueryOptions,
  releasePlanningItemInventory,
  type AttachTarget,
  type PlanningRequest,
  type PlanningRequestInput,
} from '@/api/planning/planningRequests';
import {
  canManageStockCards,
  cardFromSearch,
  itemKeys,
  lookupCardsByCode,
  searchStockCards,
  type Item,
} from '@/api/procurement/items';
import { useJobOrderOptions } from '@/api/reference';
import {
  confirm,
  errorMessage,
  FaIcon,
  FileDropTarget,
  FileViewer,
  FormModal,
  ModalSection,
  notify,
  SelectRemote,
  type AttachmentFile,
} from '@/ui';
import { ItemFormModal } from '../inventory/cards/ItemFormModal';
import { UNIT_CHOICES } from '../../general/department-requests/list/constants';
import { shiftAttachTargets } from '../../general/department-requests/list/fileItemMapping';
import { ExcelImportModal } from './ExcelImportModal';
import { RowSizeEditor } from './RowSizeEditor';
import {
  attachmentsFromDepartmentRequest,
  attachmentsFromDraft,
  attachmentsFromPlanningRequest,
  buildFiles,
  buildItems,
  changedFields,
  draftRows,
  isClearProtected,
  itemRow,
  lockReason,
  nextRow,
  pieceKindOf,
  startSizeMode,
  newAttachment,
  normalizePriority,
  originalData,
  PRIORITY_OPTIONS,
  rowsFromDepartmentRequest,
  rowsFromDraft,
  rowsFromPlanningRequest,
  rowTargetLabel,
  unresolvedCardCodes,
  withResolvedCards,
  type Attachment,
  type ItemRow,
} from './logic';

const REQUIRED = 'Bu alan gereklidir';
const unitData = UNIT_CHOICES.map(({ value, label }) => ({ value, label }));

interface FormValues {
  title: string;
  description: string;
  priority: string;
  needed_date: string;
  check_inventory: boolean;
  items: ItemRow[];
}

export type PlanningRequestFormMode =
  | { kind: 'create'; departmentRequest?: DepartmentRequest; draft?: PlanningRequestDraft }
  | { kind: 'edit'; request: PlanningRequest };

export interface PlanningRequestFormModalProps {
  mode: PlanningRequestFormMode;
  onClose: () => void;
  /** Create: the checked request goes to the transfer workflow, which creates it. */
  onCreateReady?: (request: PlanningRequestInput, departmentRequestId?: number) => void;
}

const draftSavedAt = (draft: PlanningRequestDraft) =>
  new Date(draft.updated_at).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

/**
 * Port of showCreatePlanningRequestModal / showEditPlanningRequestModal: the
 * request fields, the item rows (Excel import, job order per row) and the
 * files with their targets (the request and/or item rows).
 */
export function PlanningRequestFormModal({
  mode,
  onClose,
  onCreateReady,
}: PlanningRequestFormModalProps) {
  const queryClient = useQueryClient();
  const editing = mode.kind === 'edit' ? mode.request : null;
  const fromDepartment = mode.kind === 'create' ? mode.departmentRequest : undefined;
  // A draft (Taslak): the form as planning saved it; "Gönder" sends it on.
  const draft = mode.kind === 'create' ? mode.draft : undefined;
  // The department request it is made from: opened now, or recorded on the draft.
  const departmentRequestId = fromDepartment?.id ?? draft?.department_request ?? undefined;
  const viaDepartment = departmentRequestId !== undefined;

  const form = useForm<FormValues>({
    initialValues: editing
      ? {
          title: editing.title || '',
          description: editing.description || '',
          priority: normalizePriority(editing.priority),
          needed_date: editing.needed_date || '',
          check_inventory: editing.check_inventory || false,
          items: rowsFromPlanningRequest(editing),
        }
      : draft
        ? {
            title: draft.title || '',
            description: draft.description || '',
            priority: normalizePriority(draft.priority),
            needed_date: draft.needed_date || '',
            check_inventory: draft.check_inventory || false,
            items: rowsFromDraft(draft),
          }
        : {
            title: fromDepartment?.title || '',
            description: fromDepartment?.description || '',
            priority: normalizePriority(fromDepartment?.priority),
            needed_date: fromDepartment?.needed_date || '',
            check_inventory: false,
            items: fromDepartment ? rowsFromDepartmentRequest(fromDepartment) : [],
          },
    validate: {
      title: (value) => ((editing || !viaDepartment) && !value.trim() ? REQUIRED : null),
      needed_date: (value) => (!editing && !value.trim() ? REQUIRED : null),
    },
  });

  const [attachments, setAttachments] = useState<Attachment[]>(() =>
    editing
      ? attachmentsFromPlanningRequest(editing)
      : draft
        ? attachmentsFromDraft(draft)
        : fromDepartment
          ? attachmentsFromDepartmentRequest(fromDepartment)
          : [],
  );
  // Prefilled files are not a change: re-sending them duplicates them server side.
  const [attachmentsDirty, setAttachmentsDirty] = useState(false);
  const original = useMemo(() => (editing ? originalData(editing) : null), [editing]);
  const [saving, setSaving] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);
  const [viewing, setViewing] = useState<AttachmentFile | null>(null);
  // The row a new stock card is being opened for (planning's "Yeni kart").
  const [newCardRow, setNewCardRow] = useState<number | null>(null);
  const canOpenCards = canManageStockCards();
  const resetFileButton = useRef<() => void>(null);

  // Rows prefilled from a department request carry codes, not their cards:
  // find the cards so plate / boy lines get their size editor at once.
  useEffect(() => {
    if (!fromDepartment) return;
    const codes = unresolvedCardCodes(form.getValues().items);
    if (codes.length === 0) return;
    const controller = new AbortController();
    lookupCardsByCode(codes, controller.signal)
      .then((cards) => {
        if (controller.signal.aborted || cards.size === 0) return;
        form.setFieldValue('items', withResolvedCards(form.getValues().items, cards));
      })
      .catch(() => {
        // Not found or offline: the planner picks the cards by hand.
      });
    return () => controller.abort();
    // Once per opened department request; form is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromDepartment]);

  // Only open job orders: no Tamamlandı / Beklemede / İptal, no engineering job
  // split into phases (its lines belong on a phase, e.g. 270-06-17/P1).
  const jobOrders = useJobOrderOptions({ openOnly: true });
  useEffect(() => {
    if (jobOrders.isError) notify.error('İş emirleri yüklenirken hata oluştu');
  }, [jobOrders.isError]);
  const rows = form.values.items;
  const jobOrderOptions = useMemo(
    () =>
      (jobOrders.data ?? []).map((j) => ({ value: j.job_no, label: `${j.job_no} - ${j.title}` })),
    [jobOrders.data],
  );
  /** True when the list is loaded and does not offer this job order (closed). */
  const isClosedJob = (jobNo: string | null | undefined) =>
    Boolean(jobNo) && jobOrders.isSuccess && !jobOrderOptions.some((o) => o.value === jobNo);
  // A row's job order may be one the list no longer offers (closed): an existing
  // line still shows it, but it cannot be picked again.
  const missingJobNos = rows
    .map((row) => row.job_no)
    .filter((jobNo): jobNo is string => Boolean(jobNo))
    .filter((jobNo, i, all) => all.indexOf(jobNo) === i)
    .filter((jobNo) => !jobOrderOptions.some((o) => o.value === jobNo))
    .join('\n');
  const jobOrderData = useMemo(
    () =>
      missingJobNos
        ? [
            ...jobOrderOptions,
            ...missingJobNos
              .split('\n')
              .map((v) => ({ value: v, label: `${v} (kapalı iş emri)`, disabled: true })),
          ]
        : jobOrderOptions,
    [jobOrderOptions, missingJobNos],
  );

  const updateAttachments = (update: (prev: Attachment[]) => Attachment[], dirty = true) => {
    setAttachments(update);
    if (dirty) setAttachmentsDirty(true);
  };

  // A new row takes the İş Emri of the row above it (planning's ask); still editable.
  // A closed job order is never carried into a new row.
  const addRow = () => {
    const row = nextRow(form.getValues().items);
    form.insertListItem('items', isClosedJob(row.job_no) ? { ...row, job_no: null } : row);
  };

  /** A stock card picked (or opened) for a row: its code, name and unit fill the row. */
  const pickCard = (index: number, code: string | null, card?: Item) => {
    form.setFieldValue(`items.${index}.item_code`, code ?? '');
    const picked = card ?? (code ? cardFromSearch(code) : undefined);
    if (picked) {
      form.setFieldValue(`items.${index}.item_name`, picked.name);
      if (picked.unit) form.setFieldValue(`items.${index}.item_unit`, picked.unit.toLowerCase());
    }
    // Plate / boy cards are asked for in sizes; a new card starts over: a plate
    // on a standard size (the dropdown also offers "Özel ölçü…"), a bar on a
    // length typed in metres.
    const kind = pieceKindOf(picked?.material_class);
    form.setFieldValue(`items.${index}.kind`, kind);
    form.setFieldValue(`items.${index}.item_id`, picked?.id ?? null);
    form.setFieldValue(`items.${index}.size_mode`, startSizeMode(kind));
    form.setFieldValue(`items.${index}.piece_width`, '');
    form.setFieldValue(`items.${index}.piece_length`, '');
    form.setFieldValue(`items.${index}.piece_count`, '');
  };
  const removeRow = (index: number) => {
    form.removeListItem('items', index);
    updateAttachments((prev) =>
      prev.map((a) => ({ ...a, attachTo: shiftAttachTargets(a.attachTo, index) })),
    );
  };
  const clearRows = () => {
    const kept: ItemRow[] = [];
    const removed: number[] = [];
    rows.forEach((row, index) => {
      if (isClearProtected(row)) kept.push(row);
      else removed.push(index);
    });
    if (removed.length === 0) {
      if (rows.length > 0) {
        notify.warning(
          'Envanterden verilmiş veya satın alma talebine bağlı ürünler silinemez; önce stoğa iade edin veya bağlı talebi iptal edin.',
        );
      }
      return;
    }
    form.setFieldValue('items', kept);
    if (kept.length === 0) {
      updateAttachments(
        (prev) =>
          prev.map((a) => {
            const attachTo = a.attachTo.filter((t) => t === 'request');
            return { ...a, attachTo: attachTo.length > 0 ? attachTo : ['request'] };
          }),
        false,
      );
      notify.info('Tüm ürünler temizlendi');
      return;
    }
    updateAttachments((prev) => {
      let next = prev;
      for (const index of [...removed].sort((a, b) => b - a)) {
        next = next.map((a) => ({ ...a, attachTo: shiftAttachTargets(a.attachTo, index) }));
      }
      return next;
    });
    notify.info('Silinemeyen ürünler bırakıldı; diğerleri temizlendi');
  };

  const releaseInventory = async (row: ItemRow) => {
    if (!row.id) {
      notify.error('Kalem bulunamadı.');
      return;
    }
    const ok = await confirm({
      title: 'Envanterden Geri Al',
      icon: 'fas fa-rotate-left',
      message:
        'Bu kalem envanterden geri alınacak ve miktar stoğa iade edilecek. Devam edilsin mi?',
      confirmLabel: 'Evet, Geri Al',
    });
    if (!ok || !editing) return;
    try {
      await releasePlanningItemInventory(row.id);
      notify.success('Kalem envanterden geri alındı; stok iade edildi.');
      const fresh = await queryClient.fetchQuery({
        ...planningRequestQueryOptions(editing.id),
        staleTime: 0,
      });
      form.setFieldValue('items', rowsFromPlanningRequest(fresh));
      void queryClient.invalidateQueries({ queryKey: planningRequestKeys.all });
    } catch (error) {
      notify.error(errorMessage(error, 'Envanterden geri alma başarısız oldu.'));
    }
  };

  const addFiles = (picked: File[]) => {
    if (picked.length === 0) return;
    updateAttachments((prev) => {
      const next = [...prev];
      for (const file of picked) {
        // Legacy: same name and size is the same file.
        if (!next.some((a) => a.name === file.name && a.size === file.size)) {
          next.push(newAttachment(file));
        }
      }
      return next;
    });
    resetFileButton.current?.();
  };
  const toggleTarget = (key: number, target: AttachTarget, checked: boolean) => {
    const current = attachments.find((a) => a.key === key);
    if (!current) return;
    const has = current.attachTo.includes(target);
    if (checked === has) return;
    const attachTo = checked
      ? [...current.attachTo, target]
      : current.attachTo.filter((t) => t !== target);
    // A file keeps at least one target.
    if (attachTo.length === 0) return;
    updateAttachments((prev) => prev.map((a) => (a.key === key ? { ...a, attachTo } : a)));
  };
  const setDescription = (key: number, description: string) =>
    updateAttachments((prev) => prev.map((a) => (a.key === key ? { ...a, description } : a)));
  const removeAttachment = (key: number) =>
    updateAttachments((prev) => prev.filter((a) => a.key !== key));

  const save = async (values: FormValues) => {
    // New lines (no id yet) must go on an open job order; existing lines keep theirs.
    const closedJobs = [
      ...new Set(values.items.filter((r) => !r.id && isClosedJob(r.job_no)).map((r) => r.job_no)),
    ];
    if (closedJobs.length > 0) {
      notify.error(
        `Kapalı iş emrine (tamamlanmış, beklemede veya fazlara bölünmüş) yeni kalem açılamaz: ${closedJobs.join(', ')}. Lütfen faz iş emrini seçin.`,
      );
      return;
    }
    const items = buildItems(values.items, {
      fromDepartmentRequest: viaDepartment,
      editing: Boolean(editing),
    });
    if (!items.ok) {
      notify.error(items.error);
      return;
    }

    if (!editing) {
      const files = buildFiles(attachments, items.value.length);
      if (!files.ok) {
        notify.error(files.error);
        return;
      }
      if (items.value.length === 0) {
        notify.warning('En az bir ürün eklemeniz gerekiyor');
        return;
      }
      let sendFiles = files.value;
      if (draft) {
        // Saved first, so leaving the send steps (İptal) keeps these edits;
        // the send then refers to the draft's files by asset.
        const saved = await persistDraft(values);
        if (!saved) return;
        const built = buildFiles(attachmentsFromDraft(saved), items.value.length);
        if (!built.ok) {
          notify.error(built.error);
          return;
        }
        sendFiles = built.value;
      }
      const request: PlanningRequestInput = {
        title: values.title,
        description: values.description || '',
        priority: normalizePriority(values.priority),
        needed_date: values.needed_date,
        items: items.value,
        ...(sendFiles.length > 0 ? { files: sendFiles } : {}),
        ...(values.check_inventory ? { check_inventory: true } : {}),
        ...(departmentRequestId !== undefined
          ? { department_request_id: departmentRequestId }
          : {}),
        ...(draft ? { draft_id: draft.id } : {}),
      };
      onClose();
      onCreateReady?.(request, departmentRequestId);
      return;
    }

    let files: PlanningRequestInput['files'];
    if (attachmentsDirty) {
      const built = buildFiles(attachments, items.value.length, { sort: true });
      if (!built.ok) {
        notify.error(built.error);
        return;
      }
      files = built.value;
    }
    const changed = changedFields(original!, {
      title: values.title,
      description: values.description || '',
      priority: normalizePriority(values.priority),
      needed_date: values.needed_date || null,
      items: items.value,
      ...(files ? { files } : {}),
      check_inventory: values.check_inventory || false,
    });
    // attach_to indices point into items, so a files change sends the items too.
    if (changed.files && !changed.items && items.value.length > 0) changed.items = items.value;
    if (Object.keys(changed).length === 0) {
      notify.info('Değişiklik yapılmadı');
      return;
    }
    setSaving(true);
    try {
      await partialUpdatePlanningRequest(editing.id, changed);
      notify.success('Planlama talebi başarıyla güncellendi');
      await queryClient.invalidateQueries({ queryKey: planningRequestKeys.all });
      onClose();
    } catch (error) {
      notify.error(`Planlama talebi güncellenirken hata oluştu: ${errorMessage(error)}`);
    } finally {
      setSaving(false);
    }
  };

  /** Saves the form as the draft (new, or the one opened). Null when it failed. */
  const persistDraft = async (values: FormValues): Promise<PlanningRequestDraft | null> => {
    const files = buildFiles(attachments, values.items.length);
    if (!files.ok) {
      notify.error(files.error);
      return null;
    }
    setSavingDraft(true);
    try {
      const saved = await savePlanningRequestDraft(
        {
          title: values.title,
          description: values.description || '',
          priority: normalizePriority(values.priority),
          needed_date: values.needed_date || null,
          check_inventory: values.check_inventory || false,
          department_request_id: departmentRequestId ?? null,
          items: draftRows(values.items),
          files: files.value,
        },
        draft?.id,
      );
      void queryClient.invalidateQueries({ queryKey: planningRequestDraftKeys.all });
      return saved;
    } catch (error) {
      notify.error(`Taslak kaydedilirken hata oluştu: ${errorMessage(error)}`);
      return null;
    } finally {
      setSavingDraft(false);
    }
  };

  // "Taslak olarak kaydet": nothing is checked and nothing goes to procurement
  // or the warehouse; the draft waits in planning's Taslaklar list.
  const saveDraft = async () => {
    const saved = await persistDraft(form.getValues());
    if (!saved) return;
    notify.success('Taslak kaydedildi. Planlama Taslakları listesinden açıp devam edebilirsiniz.');
    onClose();
  };

  const title = editing
    ? 'Planlama Talebi Düzenle'
    : draft
      ? 'Taslak Planlama Talebi'
      : fromDepartment
        ? 'Planlama Talebi Oluştur (Departman Talebinden)'
        : 'Yeni Planlama Talebi Oluştur';

  return (
    <>
      <FormModal
        opened={!excelOpen && newCardRow === null}
        onClose={onClose}
        title={title}
        subtitle={
          editing
            ? `#${editing.id}${editing.title ? ` · ${editing.title}` : ''}`
            : draft
              ? `Taslak · son kayıt ${draftSavedAt(draft)}${
                  draft.updated_by_name || draft.created_by_name
                    ? ` (${draft.updated_by_name || draft.created_by_name})`
                    : ''
                }${departmentRequestId !== undefined ? ` · Departman Talebi #${departmentRequestId}` : ''}`
              : fromDepartment
                ? `Departman Talebi #${fromDepartment.id}`
                : undefined
        }
        icon={editing ? 'fas fa-edit' : draft ? 'fas fa-file-pen' : 'fas fa-plus-circle'}
        size={1400}
        submitting={saving || savingDraft}
        submitLabel={editing ? 'Kaydet' : draft ? 'Gönder' : 'Oluştur'}
        submitIcon={draft ? 'fas fa-paper-plane' : undefined}
        onSubmit={form.onSubmit(save)}
        footerActions={
          editing ? undefined : (
            <Button
              variant="light"
              color="gray"
              leftSection={<FaIcon icon="fas fa-floppy-disk" />}
              loading={savingDraft}
              disabled={saving}
              onClick={() => void saveDraft()}
            >
              Taslak olarak kaydet
            </Button>
          )
        }
      >
        <Grid gap="lg" mb="md">
          <Grid.Col span={{ base: 12, md: 6 }}>
            <ModalSection title="Temel Bilgiler" icon="fas fa-info-circle">
              <Stack gap="sm">
                <TextInput
                  label="Başlık"
                  placeholder="Planlama talebi başlığını girin"
                  description={
                    viaDepartment
                      ? 'Planlama talebinin başlığı (departman talebinden alındı)'
                      : 'Planlama talebinin başlığı (zorunlu)'
                  }
                  withAsterisk={Boolean(editing) || !viaDepartment}
                  {...form.getInputProps('title')}
                />
                <Textarea
                  label="Açıklama"
                  placeholder="Planlama talebi açıklamasını girin"
                  description="Planlama talebi hakkında detaylı açıklama (opsiyonel)"
                  rows={4}
                  {...form.getInputProps('description')}
                />
              </Stack>
            </ModalSection>
          </Grid.Col>
          <Grid.Col span={{ base: 12, md: 6 }}>
            <ModalSection title="Talep Detayları" icon="fas fa-clipboard-list">
              <Stack gap="sm">
                <Select
                  label="Öncelik"
                  description="Talebin öncelik seviyesi"
                  data={PRIORITY_OPTIONS}
                  allowDeselect={false}
                  {...form.getInputProps('priority')}
                />
                <TextInput
                  type="date"
                  label="İhtiyaç Tarihi"
                  description={
                    editing
                      ? 'Talebin ihtiyaç duyulduğu tarih (opsiyonel)'
                      : 'Talebin ihtiyaç duyulduğu tarih (zorunlu)'
                  }
                  withAsterisk={!editing}
                  {...form.getInputProps('needed_date')}
                />
                <Checkbox
                  label="Envanter Kontrolü"
                  description="Talebi envanter kontrolü için gönder"
                  {...form.getInputProps('check_inventory', { type: 'checkbox' })}
                />
              </Stack>
            </ModalSection>
          </Grid.Col>
        </Grid>

        <ModalSection title="Ürün Bilgileri" icon="fas fa-boxes">
          <Stack gap="xs">
            <Group justify="space-between">
              <Text fw={600} size="sm">
                Ürün Listesi
              </Text>
              <Group gap="xs">
                <Button
                  size="xs"
                  variant="default"
                  leftSection={<FaIcon icon="fas fa-plus" />}
                  onClick={addRow}
                >
                  Ürün Ekle
                </Button>
                <Button
                  size="xs"
                  variant="default"
                  color="green"
                  leftSection={<FaIcon icon="fas fa-file-excel" />}
                  onClick={() => setExcelOpen(true)}
                >
                  Excel&apos;den İçe Aktar
                </Button>
                <Button
                  size="xs"
                  variant="default"
                  color="red"
                  leftSection={<FaIcon icon="fas fa-trash-alt" />}
                  onClick={clearRows}
                >
                  Tümünü Temizle
                </Button>
              </Group>
            </Group>

            <Grid columns={24} gap="xs" visibleFrom="md">
              {(
                [
                  ['Stok Kodu *', 5],
                  ['Ürün Adı', 3],
                  ['Ürün Açıklaması', 2],
                  ['İş No', 4],
                  ['Miktar', 6],
                  ['Özellikler', 2],
                  ['İşlem', 2],
                ] as const
              ).map(([label, span]) => (
                <Grid.Col key={label} span={span}>
                  <Text size="xs" c="dimmed" fw={600}>
                    {label}
                  </Text>
                </Grid.Col>
              ))}
            </Grid>

            {rows.map((row, index) => {
              const locked = Boolean(row.converted);
              return (
                <Grid
                  key={row.key}
                  columns={24}
                  gap="xs"
                  data-testid="item-row"
                  style={locked ? { opacity: 0.8 } : undefined}
                >
                  <Grid.Col span={{ base: 12, md: 5 }}>
                    <Group gap={4} wrap="nowrap">
                      <Box style={{ flex: 1, minWidth: 0 }}>
                        <SelectRemote
                          size="xs"
                          aria-label={`Ürün kodu ${index + 1}`}
                          placeholder="Kod veya ad ile ara…"
                          minSearchLength={2}
                          queryKey={itemKeys.search}
                          search={searchStockCards}
                          disabled={locked}
                          initialOptions={
                            row.item_code ? [{ value: row.item_code, label: row.item_code }] : []
                          }
                          comboboxProps={{ width: 560, position: 'bottom-start' }}
                          value={row.item_code || null}
                          onChange={(value) => pickCard(index, value)}
                          error={form.errors[`items.${index}.item_code`]}
                        />
                      </Box>
                      {canOpenCards && !locked ? (
                        <Tooltip label="Yeni stok kartı aç" withArrow>
                          <ActionIcon
                            size="sm"
                            variant="default"
                            aria-label={`Yeni stok kartı ${index + 1}`}
                            onClick={() => setNewCardRow(index)}
                          >
                            <FaIcon icon="fas fa-plus" />
                          </ActionIcon>
                        </Tooltip>
                      ) : null}
                    </Group>
                  </Grid.Col>
                  <Grid.Col span={{ base: 12, md: 3 }}>
                    <TextInput
                      size="xs"
                      placeholder={row.item_code ? 'Ürün adı' : 'Kart seçilince dolar'}
                      aria-label={`Ürün adı ${index + 1}`}
                      // The card's name; a department request's own wording until a card is picked.
                      readOnly
                      disabled={locked}
                      {...form.getInputProps(`items.${index}.item_name`)}
                    />
                  </Grid.Col>
                  <Grid.Col span={{ base: 12, md: 2 }}>
                    <TextInput
                      size="xs"
                      placeholder="Ürün açıklaması"
                      aria-label={`Ürün açıklaması ${index + 1}`}
                      disabled={locked}
                      {...form.getInputProps(`items.${index}.item_description`)}
                    />
                  </Grid.Col>
                  <Grid.Col span={{ base: 12, md: 4 }}>
                    <Select
                      size="xs"
                      placeholder="İş emri seçin"
                      aria-label={`İş no ${index + 1}`}
                      searchable
                      clearable
                      limit={100}
                      disabled={locked}
                      data={jobOrderData}
                      {...form.getInputProps(`items.${index}.job_no`)}
                    />
                  </Grid.Col>
                  <Grid.Col span={{ base: 24, md: 6 }}>
                    {row.kind ? (
                      // A plate / boy line: size × count on the line itself; its
                      // quantity in the card's unit follows and is never typed.
                      <>
                        <RowSizeEditor
                          row={row}
                          itemId={row.item_id ?? cardFromSearch(row.item_code)?.id ?? null}
                          index={index}
                          disabled={locked}
                          onChange={(patch) => {
                            for (const [field, value] of Object.entries(patch)) {
                              form.setFieldValue(`items.${index}.${field}`, value);
                            }
                          }}
                          onQuantity={(quantity) =>
                            form.setFieldValue(`items.${index}.quantity`, quantity)
                          }
                        />
                        {row.import_note &&
                        !(Number(row.piece_length) > 0 && Number(row.piece_count) >= 1) ? (
                          <Text
                            size="xs"
                            c="orange.8"
                            mt={2}
                            data-testid={`import-note-${index + 1}`}
                          >
                            <FaIcon icon="fas fa-exclamation-triangle" /> {row.import_note}: boy (m)
                            ve adet seçin
                          </Text>
                        ) : null}
                      </>
                    ) : (
                      <Group gap={6} wrap="nowrap">
                        <NumberInput
                          size="xs"
                          style={{ flex: 1, minWidth: 0 }}
                          placeholder="Miktar"
                          aria-label={`Miktar ${index + 1}`}
                          min={0.001}
                          step={0.001}
                          decimalScale={3}
                          disabled={locked}
                          {...form.getInputProps(`items.${index}.quantity`)}
                        />
                        <Select
                          size="xs"
                          w={96}
                          aria-label={`Birim ${index + 1}`}
                          allowDeselect={false}
                          disabled={locked}
                          data={
                            unitData.some((u) => u.value === row.item_unit)
                              ? unitData
                              : [...unitData, { value: row.item_unit, label: row.item_unit }]
                          }
                          {...form.getInputProps(`items.${index}.item_unit`)}
                        />
                      </Group>
                    )}
                  </Grid.Col>
                  <Grid.Col span={{ base: 12, md: 2 }}>
                    <TextInput
                      size="xs"
                      placeholder="Özellikler"
                      aria-label={`Özellikler ${index + 1}`}
                      disabled={locked}
                      {...form.getInputProps(`items.${index}.specifications`)}
                    />
                  </Grid.Col>
                  <Grid.Col span={{ base: 8, md: 2 }}>
                    {row.inventoryLocked ? (
                      <Tooltip label="Envanterden geri al (stoğa iade et)" withArrow>
                        <ActionIcon
                          variant="default"
                          aria-label="Envanterden geri al (stoğa iade et)"
                          onClick={() => void releaseInventory(row)}
                        >
                          <FaIcon icon="fas fa-rotate-left" />
                        </ActionIcon>
                      </Tooltip>
                    ) : (
                      <Tooltip label={lockReason(row)} withArrow>
                        <ActionIcon
                          variant="default"
                          color="red"
                          aria-label={lockReason(row)}
                          disabled={row.deletable === false}
                          onClick={() => removeRow(index)}
                        >
                          <FaIcon icon="fas fa-trash" />
                        </ActionIcon>
                      </Tooltip>
                    )}
                  </Grid.Col>
                </Grid>
              );
            })}
            {rows.length > 0 ? (
              // Long requests: add a row here without going back up to Ürün Ekle.
              <Group justify="flex-end">
                <Button
                  size="xs"
                  variant="light"
                  leftSection={<FaIcon icon="fas fa-plus" />}
                  onClick={addRow}
                >
                  Satır Ekle
                </Button>
              </Group>
            ) : null}
          </Stack>
        </ModalSection>

        <ModalSection title="Dosya Ekleri" icon="fas fa-paperclip">
          <FileDropTarget multiple onFiles={addFiles}>
            <Stack gap="sm">
              <Group gap="sm">
                <FileButton onChange={addFiles} multiple resetRef={resetFileButton}>
                  {(props) => (
                    <Button
                      {...props}
                      size="xs"
                      variant="default"
                      leftSection={<FaIcon icon="fas fa-file" />}
                    >
                      Dosya Seç
                    </Button>
                  )}
                </FileButton>
                <Text size="xs" c="dimmed">
                  Birden fazla dosya seçebilir veya buraya sürükleyebilirsiniz
                </Text>
              </Group>
              {attachments.length === 0 ? (
                <Text size="sm" c="dimmed">
                  Henüz dosya eklenmedi
                </Text>
              ) : (
                attachments.map((attachment) => (
                  <Paper
                    key={attachment.key}
                    withBorder
                    p="sm"
                    data-testid="attachment"
                    style={
                      attachment.isExisting
                        ? { borderColor: 'var(--mantine-color-cyan-4)' }
                        : undefined
                    }
                  >
                    <Group justify="space-between" align="flex-start" wrap="nowrap" mb="xs">
                      <Box style={{ minWidth: 0 }}>
                        <Text fw={600} size="sm">
                          <FaIcon icon="fas fa-file" /> {attachment.description || attachment.name}
                          {attachment.isExisting && fromDepartment ? (
                            <Badge ml="xs" color="cyan" variant="light">
                              Departman Talebinden
                            </Badge>
                          ) : null}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {attachment.isExisting ? (
                            <Badge size="xs" color="cyan" variant="light">
                              Mevcut Dosya
                            </Badge>
                          ) : (
                            `${(attachment.size / 1024).toFixed(2)} KB`
                          )}{' '}
                          - {attachment.name}
                        </Text>
                      </Box>
                      <Group gap={4} wrap="nowrap">
                        {attachment.isExisting && attachment.url ? (
                          <ActionIcon
                            variant="default"
                            aria-label={`${attachment.name} görüntüle`}
                            onClick={() =>
                              setViewing({ url: attachment.url!, name: attachment.name })
                            }
                          >
                            <FaIcon icon="fas fa-eye" />
                          </ActionIcon>
                        ) : null}
                        <ActionIcon
                          variant="default"
                          color="red"
                          aria-label={`${attachment.name} kaldır`}
                          onClick={() => removeAttachment(attachment.key)}
                        >
                          <FaIcon icon="fas fa-trash" />
                        </ActionIcon>
                      </Group>
                    </Group>
                    <TextInput
                      size="xs"
                      label="Açıklama"
                      placeholder="Dosya açıklaması (opsiyonel)"
                      value={attachment.description}
                      onChange={(e) => setDescription(attachment.key, e.currentTarget.value)}
                      mb="xs"
                    />
                    <Text size="xs" c="dimmed" mb={4}>
                      <FaIcon icon="fas fa-link" /> Bu dosyayı ekle:
                    </Text>
                    <Group gap="md">
                      <Checkbox
                        size="xs"
                        label="Talep"
                        checked={attachment.attachTo.includes('request')}
                        onChange={(e) =>
                          toggleTarget(attachment.key, 'request', e.currentTarget.checked)
                        }
                      />
                      {rows.map((row, itemIndex) => (
                        <Checkbox
                          key={row.key}
                          size="xs"
                          label={rowTargetLabel(row, itemIndex)}
                          checked={attachment.attachTo.includes(itemIndex)}
                          onChange={(e) =>
                            toggleTarget(attachment.key, itemIndex, e.currentTarget.checked)
                          }
                        />
                      ))}
                    </Group>
                  </Paper>
                ))
              )}
            </Stack>
          </FileDropTarget>
        </ModalSection>
      </FormModal>

      {newCardRow !== null ? (
        <ItemFormModal
          initial={{
            name: rows[newCardRow]?.item_name ?? '',
            unit: rows[newCardRow]?.item_unit ?? 'adet',
          }}
          onClose={() => setNewCardRow(null)}
          onSaved={(card) => pickCard(newCardRow, card.code, card)}
        />
      ) : null}

      {excelOpen ? (
        <ExcelImportModal
          onClose={() => setExcelOpen(false)}
          onImport={(imported) => {
            for (const item of imported) {
              const base = {
                item_code: item.item_code,
                item_name: item.item_name,
                item_description: item.item_description,
                job_no: item.job_no || null,
                specifications: item.specifications,
              };
              // A bar card: a sized line whose length (m) and count the planner
              // picks; the file's quantity can't tell mm from m, so it is only noted.
              const bar = item.card && pieceKindOf(item.card.material_class) === 'boy';
              form.insertListItem(
                'items',
                bar
                  ? itemRow({
                      ...base,
                      item_id: item.card!.id,
                      kind: 'boy',
                      size_mode: 'custom',
                      piece_length: '',
                      piece_count: '',
                      quantity: '',
                      item_unit: item.card!.unit?.toLowerCase() || item.unit,
                      import_note: `Excel'de ${item.quantity} ${item.unit}`.trim(),
                    })
                  : itemRow({ ...base, quantity: item.quantity, item_unit: item.unit }),
              );
            }
          }}
        />
      ) : null}

      <FileViewer
        files={viewing ? [viewing] : []}
        index={viewing ? 0 : null}
        onIndexChange={() => {}}
        onClose={() => setViewing(null)}
      />
    </>
  );
}
