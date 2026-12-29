import {
  Alert,
  Button,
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
  jobPartsKeys,
  previewCount,
  saveCount,
  STATE_COLORS,
  STATE_LABELS,
  type CheckedCountRow,
  type CountRow,
} from '@/api/warehouse/jobParts';
import { formatNumber } from '@/lib/format';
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
import { readCountFile, type CountFile } from './countFile';

type Show = 'saved' | 'errors' | 'warnings' | 'skipped' | 'all';

const amount = (value: string | null) =>
  value === null ? '–' : formatNumber(value, { maximumFractionDigits: 3 });

/** What a row will do, in the words of the page. */
export function outcome(row: CheckedCountRow): string {
  if (row.action === 'on_hand') return `Elde ${amount(row.quantity)}`;
  if (row.action === 'used') return 'Yok (0)';
  if (row.action === 'not_counted') return 'Sayılmadı';
  return '–';
}

const COLUMNS: DataTableColumn<CheckedCountRow>[] = [
  {
    key: 'row',
    header: 'Satır',
    width: 150,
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
  {
    key: 'part',
    header: 'İş / Parça',
    accessor: (row) => `${row.job_no} ${row.description}`,
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm" fw={600}>
          {row.job_no || '–'}
          {row.kind ? ` · ${row.kind}` : ''}
        </Text>
        <Text size="xs" c="dimmed">
          {row.description || (row.ref ? `Ref ${row.ref}` : '')}
        </Text>
      </Stack>
    ),
  },
  {
    key: 'expected',
    header: 'Beklenen',
    align: 'right',
    accessor: (row) => (row.expected === null ? -1 : Number(row.expected)),
    render: (row) => amount(row.expected),
  },
  {
    key: 'before',
    header: 'Şu anki kayıt',
    sortable: false,
    render: (row) =>
      row.before
        ? row.before.state === 'on_hand'
          ? `Elde ${amount(row.before.quantity)}`
          : STATE_LABELS[row.before.state]
        : '–',
  },
  {
    key: 'outcome',
    header: 'Kaydedilecek',
    sortable: false,
    render: (row) =>
      row.action ? (
        <Stack gap={2} align="flex-start">
          <StatusBadge color={STATE_COLORS[row.action]}>{outcome(row)}</StatusBadge>
          {row.creates && row.ref === null ? (
            <Text size="xs" c="dimmed">
              Yeni parça
            </Text>
          ) : null}
        </Stack>
      ) : (
        '–'
      ),
  },
  {
    // Shown on every row, saved or not: what a person wrote is never dropped unseen.
    key: 'place',
    header: 'Yer / Not',
    sortable: false,
    maxWidth: 240,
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
    accessor: (row) => (row.errors.length ? 0 : row.warnings.length ? 1 : row.action ? 3 : 2),
    render: (row) => {
      const notes = [...row.errors, ...row.warnings, ...(row.skipped ? [row.skipped] : [])];
      const [color, label] = row.errors.length
        ? (['red', 'Hatalı'] as const)
        : !row.action
          ? (['grey', 'Atlanır'] as const)
          : row.warnings.length
            ? (['yellow', 'Uyarı'] as const)
            : (['green', 'Uygun'] as const);
      return (
        <Stack gap={2} align="flex-start">
          <StatusBadge color={color}>{label}</StatusBadge>
          {notes.map((text) => (
            <Text key={text} size="xs">
              {text}
            </Text>
          ))}
        </Stack>
      );
    },
  },
];

const SHOWN: Record<Show, (row: CheckedCountRow) => boolean> = {
  all: () => true,
  saved: (row) => row.action !== null,
  errors: (row) => row.errors.length > 0,
  warnings: (row) => row.errors.length === 0 && row.warnings.length > 0,
  skipped: (row) => row.errors.length === 0 && row.action === null,
};

/** Sayım Listesi Yükle: read the filled Excel, show what each row will do, save. */
export function CountUploadModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const today = dayjs().format('YYYY-MM-DD');
  const [file, setFile] = useState<File | null>(null);
  const [read, setRead] = useState<CountFile | null>(null);
  const rows: CountRow[] | null = read?.rows ?? null;
  // The newest pick wins, however long an older file takes to read.
  const picked = useRef(0);
  const [problem, setProblem] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [show, setShow] = useState<Show>('saved');

  const pick = async (next: File | null) => {
    picked.current += 1;
    const mine = picked.current;
    setFile(next);
    setRead(null);
    setProblem('');
    setShow('saved');
    if (!next) return;
    try {
      const found = await readCountFile(next);
      if (mine === picked.current) setRead(found);
    } catch (error) {
      if (mine === picked.current) setProblem(errorMessage(error));
    }
  };

  const preview = useQuery({
    queryKey: [...jobPartsKeys.loads, 'preview', file?.name, file?.lastModified, file?.size, date],
    queryFn: ({ signal }) => previewCount(rows!, date, signal),
    enabled: rows !== null,
    gcTime: 0,
    retry: false,
  });
  const checked = rows ? preview.data : undefined;

  const save = useMutation({
    mutationFn: () =>
      saveCount({
        rows: rows!,
        counted_on: date,
        file_name: file?.name ?? '',
        note: note.trim(),
        skip_errors: (checked?.errors ?? 0) > 0,
      }),
    onSuccess: (load) => {
      notify.success(
        `${load.saved} satır yüklendi${load.skipped ? `, ${load.skipped} hatalı satır atlandı` : ''}`,
      );
      void queryClient.invalidateQueries({ queryKey: jobPartsKeys.all });
      void queryClient.invalidateQueries({ queryKey: jobPartsKeys.loads });
      onClose();
    },
    onError: (error) => notify.error(errorMessage(error)),
  });

  const visible = useMemo(() => (checked?.rows ?? []).filter(SHOWN[show]), [checked, show]);
  const count = (n: number) => formatNumber(n, 0);
  const unread = (read?.sheets ?? []).filter((sheet) => sheet.rows === null);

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
        title="Sayım Listesi Yükle"
        subtitle="Doldurulan Excel sayım listesi. Kaydedene kadar hiçbir şey değişmez; yükleme sonradan bütün olarak geri alınabilir."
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
                Okunan sayfalar:{' '}
                {read.sheets
                  .filter((sheet) => sheet.rows !== null)
                  .map(
                    (sheet) =>
                      `${sheet.name} (${count(sheet.rows ?? 0)} satır, ${count(sheet.counted)} sayılı)`,
                  )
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
                  sayfalardaki hiçbir satır yüklenmez. Başlık satırını listedeki gibi bırakıp
                  dosyayı yeniden seçin.
                </Alert>
              ) : null}
              {checked ? (
                <>
                  <Text size="sm">
                    {count(checked.ok)} satır kaydedilecek: {count(checked.on_hand)} elde,{' '}
                    {count(checked.used)} yok (0 yazılmış), {count(checked.not_counted)} sayılmadı
                    (boş bırakılmış).
                    {checked.new_parts
                      ? ` ${count(checked.new_parts)} parça listede yoktu, elle yazılmış.`
                      : ''}{' '}
                    Boş bırakılan satır hiçbir zaman 0 sayılmaz.
                  </Text>
                  <SegmentedControl
                    aria-label="Gösterilecek satırlar"
                    value={show}
                    onChange={(next) => setShow(next as Show)}
                    data={[
                      { value: 'saved', label: `Kaydedilecek (${count(checked.ok)})` },
                      { value: 'errors', label: `Hatalı (${count(checked.errors)})` },
                      { value: 'warnings', label: `Uyarı (${count(checked.warnings)})` },
                      { value: 'skipped', label: `Atlanan (${count(checked.skipped)})` },
                      { value: 'all', label: `Hepsi (${count(checked.rows.length)})` },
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
          disabled={!checked || checked.ok === 0 || preview.isFetching}
          loading={save.isPending}
          onClick={() => save.mutate()}
        >
          {!checked
            ? 'Kaydet'
            : checked.errors
              ? `Hatalıları atla, ${count(checked.ok)} satırı kaydet`
              : `${count(checked.ok)} satırı kaydet`}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
