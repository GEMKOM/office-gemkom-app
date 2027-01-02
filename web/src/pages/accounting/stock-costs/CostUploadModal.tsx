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
  previewCosts,
  saveCosts,
  stockValueKeys,
  type CheckedRow,
  type CostRow,
} from '@/api/warehouse/stockValue';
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
import { UnitCostText } from '../stock-value/UnitCostText';
import { readCostFile } from './costFile';

type Show = 'all' | 'errors' | 'warnings';

const COLUMNS: DataTableColumn<CheckedRow>[] = [
  { key: 'row', header: 'Satır', align: 'right', width: 60 },
  {
    key: 'code',
    header: 'Stok Kartı',
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm" fw={600} style={{ fontFamily: 'var(--gk-font-mono)' }}>
          {row.code || '–'}
        </Text>
        <Text size="xs" c="dimmed">
          {row.name}
        </Text>
      </Stack>
    ),
  },
  {
    key: 'cost',
    header: 'Yeni maliyet',
    align: 'right',
    sortable: false,
    render: (row) => <UnitCostText cost={row.cost} />,
  },
  {
    key: 'current',
    header: 'Şu an kullanılan',
    align: 'right',
    sortable: false,
    render: (row) => <UnitCostText cost={row.current} showBasis />,
  },
  {
    key: 'state',
    header: 'Durum',
    accessor: (row) => (row.errors.length ? 0 : row.warnings.length ? 1 : 2),
    render: (row) =>
      row.errors.length || row.warnings.length ? (
        <Stack gap={2} align="flex-start">
          <StatusBadge color={row.errors.length ? 'red' : 'yellow'}>
            {row.errors.length ? 'Hatalı' : 'Uyarı'}
          </StatusBadge>
          {[...row.errors, ...row.warnings].map((text) => (
            <Text key={text} size="xs">
              {text}
            </Text>
          ))}
        </Stack>
      ) : (
        <StatusBadge color="green">Uygun</StatusBadge>
      ),
  },
];

/** Maliyet Yükle: read the Excel, show what each row will do, save. */
export function CostUploadModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<CostRow[] | null>(null);
  // The newest pick wins, however long an older file takes to read.
  const picked = useRef(0);
  const [problem, setProblem] = useState('');
  const [date, setDate] = useState(() => dayjs().format('YYYY-MM-DD'));
  const [note, setNote] = useState('');
  const [show, setShow] = useState<Show>('all');

  const pick = async (next: File | null) => {
    picked.current += 1;
    const mine = picked.current;
    setFile(next);
    setRows(null);
    setProblem('');
    setShow('all');
    if (!next) return;
    try {
      const found = await readCostFile(next);
      if (mine === picked.current) setRows(found);
    } catch (error) {
      if (mine === picked.current) setProblem(errorMessage(error));
    }
  };

  const preview = useQuery({
    queryKey: [
      ...stockValueKeys.uploads,
      'preview',
      file?.name,
      file?.lastModified,
      file?.size,
      date,
    ],
    queryFn: ({ signal }) => previewCosts(rows!, date, signal),
    enabled: rows !== null,
    gcTime: 0,
    retry: false,
  });
  const checked = rows ? preview.data : undefined;

  const save = useMutation({
    mutationFn: () =>
      saveCosts({
        rows: rows!,
        default_date: date,
        file_name: file?.name ?? '',
        note: note.trim(),
        skip_errors: (checked?.errors ?? 0) > 0,
      }),
    onSuccess: (upload) => {
      notify.success(
        `${upload.saved} maliyet yüklendi${upload.skipped ? `, ${upload.skipped} hatalı satır atlandı` : ''}`,
      );
      void queryClient.invalidateQueries({ queryKey: stockValueKeys.all });
      void queryClient.invalidateQueries({ queryKey: stockValueKeys.uploads });
      onClose();
    },
    onError: (error) => notify.error(errorMessage(error)),
  });

  const visible = useMemo(
    () =>
      (checked?.rows ?? []).filter(
        (row) => show === 'all' || (show === 'errors' ? row.errors : row.warnings).length > 0,
      ),
    [checked, show],
  );
  const count = (n: number) => formatNumber(n, 0);

  return (
    <Modal
      opened
      onClose={onClose}
      size="min(1100px, 95vw)"
      withCloseButton={false}
      classNames={modalClassNames}
      closeOnClickOutside={!save.isPending}
    >
      <ModalHeader
        title="Maliyet Yükle"
        subtitle="Muhasebenin doldurduğu Excel listesi. Kaydedene kadar hiçbir şey değişmez."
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
              label="Tarihi boş satırlar için maliyet tarihi"
              valueFormat="DD.MM.YYYY"
              value={date}
              maxDate={dayjs().format('YYYY-MM-DD')}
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
          {rows && !problem ? (
            <>
              {checked ? (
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
              ) : null}
              <DataTable
                data={visible}
                columns={COLUMNS}
                getRowId={(row) => `${row.sheet}-${row.row}`}
                loading={preview.isFetching}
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
              ? `Hatalıları atla, ${count(checked.ok)} maliyeti kaydet`
              : `${count(checked.ok)} maliyeti kaydet`}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
