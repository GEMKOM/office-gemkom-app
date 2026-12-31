import {
  Alert,
  Button,
  Checkbox,
  Group,
  Modal,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useMemo, useRef, useState } from 'react';
import {
  finishedGoodsKeys,
  previewList,
  saveList,
  type CheckedListRow,
  type ListRow,
} from '@/api/warehouse/finishedGoods';
import { formatDateTime, formatNumber } from '@/lib/format';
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
import { readListFile, type ListFile } from './listFile';

type Show = 'all' | 'errors' | 'warnings' | 'repeats';

const amount = (value: string | null) =>
  value === null ? '–' : formatNumber(value, { maximumFractionDigits: 3 });
const number = (value: string | null) => (value === null ? -1 : Number(value));

const COLUMNS: DataTableColumn<CheckedListRow>[] = [
  { key: 'row', header: 'Satır', width: 80, align: 'right' },
  {
    key: 'customer',
    header: 'Müşteri / Ekipman',
    maxWidth: 220,
    accessor: (row) => `${row.customer} ${row.section}`,
    render: (row) =>
      row.customer || row.section ? (
        <Stack gap={0}>
          <Text size="sm">{row.customer}</Text>
          <Text size="xs" c="dimmed">
            {row.section}
          </Text>
        </Stack>
      ) : (
        '–'
      ),
  },
  {
    key: 'job_no',
    header: 'İş no',
    render: (row) =>
      row.job_no ? (
        <Stack gap={0}>
          <Text size="sm" fw={600}>
            {row.job_no}
          </Text>
          <Text size="xs" c="dimmed">
            {row.job_known ? row.job_title : 'Uygulamada yok'}
          </Text>
        </Stack>
      ) : (
        '–'
      ),
  },
  { key: 'description', header: 'Açıklama', maxWidth: 320 },
  {
    key: 'packages',
    header: 'Paket',
    align: 'right',
    accessor: (row) => number(row.packages),
    render: (row) => amount(row.packages),
  },
  {
    key: 'quantity',
    header: 'Adet',
    align: 'right',
    accessor: (row) => number(row.quantity),
    render: (row) => amount(row.quantity),
  },
  {
    key: 'unit_weight_kg',
    header: 'Birim kg',
    align: 'right',
    accessor: (row) => number(row.unit_weight_kg),
    render: (row) => amount(row.unit_weight_kg),
  },
  {
    key: 'total_weight_kg',
    header: 'Toplam kg',
    align: 'right',
    accessor: (row) => number(row.total_weight_kg),
    render: (row) => amount(row.total_weight_kg),
  },
  {
    // Shown on every row: what a person wrote is never dropped unseen.
    key: 'place',
    header: 'Yer / Not',
    sortable: false,
    maxWidth: 260,
    render: (row) =>
      row.place || row.note ? (
        <Stack gap={0}>
          <Text size="sm">{row.place}</Text>
          <Text size="xs" c="dimmed">
            {row.note}
          </Text>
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

const SHOWN: Record<Show, (row: CheckedListRow) => boolean> = {
  all: () => true,
  errors: (row) => row.errors.length > 0,
  warnings: (row) => row.errors.length === 0 && row.warnings.length > 0,
  repeats: (row) => row.repeats > 0,
};

/**
 * Liste Yükle: read the Excel list, show every row as it will be saved, save
 * the whole list as one load. One wrong row and nothing is saved.
 */
export function ListUploadModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const today = dayjs().format('YYYY-MM-DD');
  const [file, setFile] = useState<File | null>(null);
  const [read, setRead] = useState<ListFile | null>(null);
  const rows: ListRow[] | null = read?.rows ?? null;
  // The newest pick wins, however long an older file takes to read.
  const picked = useRef(0);
  const [problem, setProblem] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [others, setOthers] = useState(false);

  const pick = async (next: File | null) => {
    picked.current += 1;
    const mine = picked.current;
    setFile(next);
    setRead(null);
    setProblem('');
    setShow('all');
    setOthers(false);
    if (!next) return;
    try {
      const found = await readListFile(next);
      if (mine === picked.current) setRead(found);
    } catch (error) {
      if (mine === picked.current) setProblem(errorMessage(error));
    }
  };

  const preview = useQuery({
    queryKey: [...finishedGoodsKeys.loads, 'preview', file?.name, file?.lastModified, file?.size],
    queryFn: ({ signal }) => previewList(rows!, signal),
    enabled: rows !== null,
    gcTime: 0,
    retry: false,
  });
  const checked = rows ? preview.data : undefined;

  const save = useMutation({
    mutationFn: () =>
      saveList({
        rows: rows!,
        counted_on: date,
        file_name: file?.name ?? '',
        note: note.trim(),
        confirm_repeats: others,
      }),
    onSuccess: (load) => {
      notify.success(`${formatNumber(load.row_count, 0)} satır yüklendi`);
      void queryClient.invalidateQueries({ queryKey: finishedGoodsKeys.all });
      void queryClient.invalidateQueries({ queryKey: finishedGoodsKeys.loads });
      onClose();
    },
    onError: (error) => notify.error(errorMessage(error)),
  });

  const visible = useMemo(() => (checked?.rows ?? []).filter(SHOWN[show]), [checked, show]);
  const count = (n: number) => formatNumber(n, 0);
  const lists = (read?.sheets ?? []).filter((sheet) => sheet.rows !== null);
  const left = (read?.sheets ?? []).filter((sheet) => sheet.rows === null);
  const unread = lists.flatMap((sheet) => sheet.unread);
  const blocked =
    !checked ||
    checked.rows_total === 0 ||
    checked.errors > 0 ||
    checked.already_loaded !== null ||
    (checked.repeats > 0 && !others);

  return (
    <Modal
      opened
      onClose={onClose}
      size="min(1280px, 95vw)"
      withCloseButton={false}
      classNames={modalClassNames}
      closeOnClickOutside={!save.isPending}
      closeOnEscape={!save.isPending}
    >
      <ModalHeader
        title="Liste Yükle"
        subtitle="Excel'deki mamul listesi. Kaydedene kadar hiçbir şey değişmez; yükleme sonradan bütün olarak geri alınabilir."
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
          <Group grow align="flex-start">
            <DateInput
              label="Sayım tarihi"
              valueFormat="DD.MM.YYYY"
              value={date}
              maxDate={today}
              onChange={(next) => next && setDate(next)}
            />
            <TextInput
              label="Not (isteğe bağlı)"
              maxLength={255}
              value={note}
              onChange={(event) => setNote(event.currentTarget.value)}
            />
          </Group>
          {problem || preview.error ? (
            <Alert color="red" variant="light" icon={<FaIcon icon="fas fa-exclamation-circle" />}>
              {problem || errorMessage(preview.error)}
            </Alert>
          ) : null}
          {read && !problem ? (
            <>
              <Text size="sm" c="dimmed">
                Okunan sayfa:{' '}
                {lists.map((sheet) => `${sheet.name} (${count(sheet.rows ?? 0)} satır)`).join(', ')}
                {left.length
                  ? `. Liste olmadığı için okunmayan sayfalar: ${left.map((sheet) => sheet.name).join(', ')}`
                  : ''}
                .
              </Text>
              {unread.length ? (
                <Alert
                  color="yellow"
                  variant="light"
                  title="Okunmayan sütun var"
                  icon={<FaIcon icon="fas fa-exclamation-triangle" />}
                >
                  {unread.join(', ')}. Bu sütunlarda yazılanlar kaydedilmez. Okunan başlıklar:
                  Müşteri, Ekipman, İş no, Açıklama, Paket, Adet, Birim kg, Toplam kg, Yer, Not,
                  Kaynak dosya, Kaynak satırı.
                </Alert>
              ) : null}
              {checked ? (
                <>
                  <Text size="sm">
                    {count(checked.rows_total)} satır, {amount(checked.pieces)} adet,{' '}
                    {amount(checked.total_weight_kg)} kg.
                    {checked.without_weight
                      ? ` ${count(checked.without_weight)} satırın toplam kg hücresi boş (yazılmamış ya da başka satırla birlikte tartılmış); 0 sayılmaz.`
                      : ''}
                    {checked.unknown_jobs
                      ? ` ${count(checked.unknown_jobs)} satırın iş no'su uygulamada yok; yazıldığı gibi saklanır.`
                      : ''}
                    {checked.without_job
                      ? ` ${count(checked.without_job)} satırda iş no yazılmamış.`
                      : ''}
                  </Text>
                  {checked.already_loaded ? (
                    <Alert
                      color="red"
                      variant="light"
                      title="Bu liste zaten yüklü"
                      icon={<FaIcon icon="fas fa-exclamation-circle" />}
                    >
                      Aynı liste {formatDateTime(checked.already_loaded.created_at)} tarihinde
                      yüklenmiş (yükleme #{checked.already_loaded.id}). Yeniden yüklemek için önce
                      Yüklemeler görünümünden o yükleme geri alınmalı.
                    </Alert>
                  ) : null}
                  {checked.errors ? (
                    <Alert
                      color="red"
                      variant="light"
                      title={`${count(checked.errors)} satırda hata var`}
                      icon={<FaIcon icon="fas fa-exclamation-circle" />}
                    >
                      Liste bütün olarak yüklenir: hatalı satırlar Excel&apos;de düzeltilmeden
                      hiçbir satır kaydedilmez. Düzeltip dosyayı yeniden seçin.
                    </Alert>
                  ) : null}
                  {checked.repeats && !checked.already_loaded && !checked.errors ? (
                    <Alert
                      color="yellow"
                      variant="light"
                      title={`${count(checked.repeats)} satır Mamul listesinde zaten var`}
                      icon={<FaIcon icon="fas fa-exclamation-triangle" />}
                    >
                      <Stack gap="xs">
                        <Text size="sm">
                          Aynı iş no, açıklama, adet ve ağırlıkla sahada duran satırlar var. Aynı
                          mal ise yüklemeyin: listede iki kez olur.
                        </Text>
                        <Checkbox
                          label="Bunlar başka paketler, yine de yükle"
                          checked={others}
                          onChange={(event) => setOthers(event.currentTarget.checked)}
                        />
                      </Stack>
                    </Alert>
                  ) : null}
                  <SegmentedControl
                    aria-label="Gösterilecek satırlar"
                    value={show}
                    onChange={(next) => setShow(next as Show)}
                    data={[
                      { value: 'all', label: `Hepsi (${count(checked.rows.length)})` },
                      { value: 'errors', label: `Hatalı (${count(checked.errors)})` },
                      {
                        value: 'warnings',
                        label: `Uyarı (${count(checked.rows.filter(SHOWN.warnings).length)})`,
                      },
                      { value: 'repeats', label: `Zaten listede (${count(checked.repeats)})` },
                    ]}
                  />
                </>
              ) : null}
              <DataTable
                data={visible}
                columns={COLUMNS}
                getRowId={(row) => String(row.row)}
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
          {checked && checked.rows_total > 0
            ? `${count(checked.rows_total)} satırı kaydet`
            : 'Kaydet'}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
