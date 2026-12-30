import { Alert, Button, Modal, SegmentedControl, Stack, Text, TextInput } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import {
  equipmentKeys,
  equipmentLoadKeys,
  previewEquipmentLoad,
  saveEquipmentLoad,
  type CheckedEquipmentRow,
  type EquipmentLoadRow,
} from '@/api/equipment/equipment';
import { formatDate, formatNumber } from '@/lib/format';
import {
  DataTable,
  errorMessage,
  FaIcon,
  FileDropInput,
  ModalBody,
  ModalFooter,
  ModalHeader,
  modalClassNames,
  notify,
  StatusBadge,
  type DataTableColumn,
} from '@/ui';
import { COLUMN_NAMES, readEquipmentFile, type EquipmentFile } from './equipmentFile';

type Show = 'all' | 'errors' | 'warnings';

const count = (n: number) => formatNumber(n, 0);

const COLUMNS: DataTableColumn<CheckedEquipmentRow>[] = [
  {
    key: 'row',
    header: 'Satır',
    width: 110,
    accessor: (row) => `${row.sheet} ${String(row.row).padStart(6, '0')}`,
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm">{row.row}</Text>
        <Text size="xs" c="dimmed">
          {row.sheet}
        </Text>
      </Stack>
    ),
  },
  { key: 'code', header: 'Kod', accessor: (row) => row.code || '–' },
  {
    key: 'name',
    header: 'Ad',
    maxWidth: 340,
    accessor: (row) => row.name,
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm" fw={600}>
          {row.name || '–'}
        </Text>
        {/* Shown on every row: what a person wrote is never dropped unseen. */}
        {row.description ? (
          <Text size="xs" c="dimmed">
            {row.description}
          </Text>
        ) : null}
      </Stack>
    ),
  },
  {
    key: 'kind',
    header: 'Tip / Kategori',
    accessor: (row) => `${row.asset_type_label} ${row.category}`,
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm">{row.asset_type_label || '–'}</Text>
        <Text size="xs" c="dimmed">
          {row.category}
        </Text>
      </Stack>
    ),
  },
  { key: 'location', header: 'Lokasyon', accessor: (row) => row.location || '–' },
  {
    key: 'quantity',
    header: 'Adet',
    align: 'right',
    accessor: (row) => row.quantity ?? -1,
    render: (row) => (row.quantity === null ? '–' : count(row.quantity)),
  },
  {
    key: 'calibration',
    header: 'Kalibrasyon',
    sortable: false,
    render: (row) =>
      row.needs_calibration || row.calibrated_on || row.calibration_due_on || row.serial_no ? (
        <Stack gap={2} align="flex-start">
          {row.needs_calibration ? (
            <StatusBadge color="orange">Kalibrasyon gerekli</StatusBadge>
          ) : null}
          {row.serial_no ? <Text size="xs">Seri no {row.serial_no}</Text> : null}
          {row.calibrated_on ? <Text size="xs">Son {formatDate(row.calibrated_on)}</Text> : null}
          {row.calibration_due_on ? (
            <Text size="xs">Sonraki {formatDate(row.calibration_due_on)}</Text>
          ) : null}
        </Stack>
      ) : (
        '–'
      ),
  },
  {
    key: 'state',
    header: 'Durum',
    accessor: (row) => (row.errors.length ? 0 : row.warnings.length ? 1 : 2),
    render: (row) => {
      const [color, label] = row.errors.length
        ? (['red', 'Hatalı'] as const)
        : row.warnings.length
          ? (['yellow', 'Uyarı'] as const)
          : (['green', 'Uygun'] as const);
      return (
        <Stack gap={2} align="flex-start">
          <StatusBadge color={color}>{label}</StatusBadge>
          {[...row.errors, ...row.warnings].map((text) => (
            <Text key={text} size="xs">
              {text}
            </Text>
          ))}
        </Stack>
      );
    },
  },
];

const SHOWN: Record<Show, (row: CheckedEquipmentRow) => boolean> = {
  all: () => true,
  errors: (row) => row.errors.length > 0,
  warnings: (row) => row.errors.length === 0 && row.warnings.length > 0,
};

/**
 * Excel'den Yükle: read a list of tools, show what each row will add, save.
 * A load only adds records; one wrong row and nothing is saved.
 */
export function EquipmentUploadModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [read, setRead] = useState<EquipmentFile | null>(null);
  const rows: EquipmentLoadRow[] | null = read?.rows ?? null;
  // The newest pick wins, however long an older file takes to read.
  const picked = useRef(0);
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [show, setShow] = useState<Show>('all');

  const pick = async (next: File | null) => {
    picked.current += 1;
    const mine = picked.current;
    setFile(next);
    setRead(null);
    setProblem('');
    setShow('all');
    if (!next) return;
    try {
      const found = await readEquipmentFile(next);
      if (mine === picked.current) setRead(found);
    } catch (error) {
      if (mine === picked.current) setProblem(errorMessage(error));
    }
  };

  const preview = useQuery({
    queryKey: [...equipmentLoadKeys.all, 'preview', file?.name, file?.lastModified, file?.size],
    queryFn: ({ signal }) => previewEquipmentLoad(rows!, signal),
    enabled: rows !== null,
    gcTime: 0,
    retry: false,
  });
  const checked = rows ? preview.data : undefined;

  const save = useMutation({
    mutationFn: () =>
      saveEquipmentLoad({ rows: rows!, file_name: file?.name ?? '', note: note.trim() }),
    onSuccess: (load) => {
      notify.success(`${count(load.item_count)} kayıt eklendi`);
      void queryClient.invalidateQueries({ queryKey: equipmentKeys.all });
      void queryClient.invalidateQueries({ queryKey: equipmentLoadKeys.all });
      onClose();
    },
    onError: (error) => notify.error(errorMessage(error)),
  });

  const visible = useMemo(() => (checked?.rows ?? []).filter(SHOWN[show]), [checked, show]);
  const unread = (read?.sheets ?? []).filter((sheet) => sheet.rows === null);
  const blocked = !checked || checked.errors > 0 || checked.ok === 0;

  return (
    <Modal
      opened
      onClose={onClose}
      size="min(1200px, 95vw)"
      withCloseButton={false}
      classNames={modalClassNames}
      closeOnClickOutside={!save.isPending}
    >
      <ModalHeader
        title="Excel'den Yükle"
        subtitle="Ekipman listesi. Kaydedene kadar hiçbir şey değişmez; yükleme yalnızca yeni kayıt ekler ve sonradan bütün olarak geri alınabilir."
        icon="fas fa-file-excel"
      />
      <ModalBody>
        <Stack gap="sm">
          <FileDropInput
            label="Excel dosyası"
            placeholder="Dosya seçin veya buraya bırakın"
            accept=".xlsx,.xls"
            value={file}
            onChange={(next: File | null) => void pick(next)}
          />
          <Text size="xs" c="dimmed">
            Başlık satırı: {Object.values(COLUMN_NAMES).join(', ')}. Kod, Ad ve Adet zorunludur;
            diğer sütunlar boş bırakılabilir ya da hiç olmayabilir.
          </Text>
          <TextInput
            label="Not (isteğe bağlı)"
            maxLength={255}
            value={note}
            onChange={(event) => setNote(event.currentTarget.value)}
          />
          {problem || preview.error ? (
            <Alert color="red" variant="light" icon={<FaIcon icon="fas fa-exclamation-circle" />}>
              {problem || errorMessage(preview.error)}
            </Alert>
          ) : null}
          {read && !problem ? (
            <>
              <Text size="sm" c="dimmed">
                Okunan sayfalar:{' '}
                {read.sheets
                  .filter((sheet) => sheet.rows !== null)
                  .map((sheet) => `${sheet.name} (${count(sheet.rows ?? 0)} satır)`)
                  .join(' · ')}
              </Text>
              {unread.length ? (
                <Alert
                  color="yellow"
                  variant="light"
                  title="Okunmayan sayfa var"
                  icon={<FaIcon icon="fas fa-exclamation-triangle" />}
                >
                  {unread.map((sheet) => `${sheet.name}: ${sheet.problem}`).join(' · ')}. Bu
                  sayfalardaki hiçbir satır yüklenmez. Orada da ekipman varsa başlık satırını
                  düzeltip dosyayı yeniden seçin.
                </Alert>
              ) : null}
              {checked ? (
                <>
                  <Text size="sm">
                    {count(checked.ok)} kayıt eklenecek, toplam {count(checked.pieces)} adet.
                    {checked.needs_calibration
                      ? ` ${count(checked.needs_calibration)} kayıt "Kalibrasyon gerekli" olarak işaretli.`
                      : ''}
                  </Text>
                  {checked.errors ? (
                    <Alert
                      color="red"
                      variant="light"
                      icon={<FaIcon icon="fas fa-exclamation-circle" />}
                    >
                      {count(checked.errors)} satırda hata var. Hata varken hiçbir şey kaydedilmez:
                      dosyayı düzeltip yeniden seçin.
                    </Alert>
                  ) : null}
                  <SegmentedControl
                    aria-label="Gösterilecek satırlar"
                    value={show}
                    onChange={(next) => setShow(next as Show)}
                    data={[
                      { value: 'all', label: `Hepsi (${count(checked.rows.length)})` },
                      { value: 'errors', label: `Hatalı (${count(checked.errors)})` },
                      { value: 'warnings', label: `Uyarı (${count(checked.warnings)})` },
                    ]}
                  />
                </>
              ) : null}
              <DataTable
                data={visible}
                columns={COLUMNS}
                getRowId={(row) => `${row.sheet}-${row.row}`}
                loading={preview.isFetching}
                sortable
                pagination={{ pageSize: 50 }}
                emptyMessage="Bu durumda satır yok"
              />
            </>
          ) : null}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button variant="default" onClick={onClose} disabled={save.isPending}>
          Vazgeç
        </Button>
        <Button
          leftSection={<FaIcon icon="fas fa-upload" />}
          disabled={blocked || preview.isFetching}
          loading={save.isPending}
          onClick={() => save.mutate()}
        >
          {checked && !blocked ? `${count(checked.ok)} kaydı ekle` : 'Kaydet'}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
