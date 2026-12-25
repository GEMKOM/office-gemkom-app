import { Group, SegmentedControl, Stack, Text, TextInput } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  countErrorMessage,
  stockCountHistoryQueryOptions,
  type CountEntry,
} from '@/api/warehouse/counts';
import { sizeLabel } from '@/api/warehouse/pieces';
import { formatDateTime, formatQuantity } from '@/lib/format';
import { DataTable, notify, StatusBadge, type DataTableColumn, type StatusFamily } from '@/ui';
import { mono } from './countShared';

const PAGE_SIZE = 50;
const EMPTY: CountEntry[] = [];

const ACTION_COLOR: Record<string, StatusFamily> = {
  entered: 'green',
  changed: 'orange',
  cleared: 'grey',
  sent_back: 'blue',
  removed: 'red',
};

type Scope = 'all' | 'corrections';
const SCOPES: { value: Scope; label: string }[] = [
  { value: 'all', label: 'Hepsi' },
  { value: 'corrections', label: 'Düzeltmeler' },
];

/**
 * "R-01 · Föy 3 · İş 123", as the line was placed when the step happened.
 * With none of them: a card on no shelf, a plate or bar on no föy.
 */
export function entryPlace(entry: CountEntry, perJob: boolean): string {
  const parts = [
    entry.location_code,
    entry.sheet_number ? `Föy ${entry.sheet_number}` : '',
    perJob ? `İş ${entry.job_no || 'atanmamış'}` : entry.job_no ? `İş ${entry.job_no}` : '',
  ].filter(Boolean);
  if (parts.length) return parts.join(' · ');
  return entry.kind === 'piece' ? 'Föysüz' : 'Konumsuz';
}

/** A plate's code and size, a bar's length; nothing for a card line. */
export function entryPiece(entry: CountEntry): string {
  if (entry.kind !== 'piece') return '';
  const size = entry.length_mm
    ? sizeLabel({ width_mm: entry.width_mm, length_mm: entry.length_mm })
    : '';
  return [entry.code, size].filter(Boolean).join(' · ');
}

function amount(entry: CountEntry, value: string | null): string {
  if (value === null) return '-';
  return `${formatQuantity(value)} ${entry.kind === 'piece' ? 'adet' : entry.item_unit}`.trim();
}

function columns(perJob: boolean): DataTableColumn<CountEntry>[] {
  return [
    { key: 'at', header: 'Zaman', render: (row) => formatDateTime(row.at) },
    { key: 'user_name', header: 'Kim', render: (row) => row.user_name || '-' },
    {
      key: 'action',
      header: 'İşlem',
      render: (row) => (
        <StatusBadge color={ACTION_COLOR[row.action] ?? 'grey'}>{row.action_label}</StatusBadge>
      ),
    },
    {
      key: 'card',
      header: 'Stok Kartı',
      render: (row) => {
        const piece = entryPiece(row);
        return (
          <Stack gap={0}>
            <Text size="sm" fw={600} style={mono}>
              {row.item_code}
            </Text>
            <Text size="xs" c="dimmed">
              {row.item_name}
            </Text>
            {piece ? <Text size="xs">{piece}</Text> : null}
          </Stack>
        );
      },
    },
    { key: 'place', header: 'Yer', render: (row) => entryPlace(row, perJob) },
    {
      key: 'old_quantity',
      header: 'Önceki',
      align: 'right',
      render: (row) => (
        <Stack gap={0} align="flex-end">
          <Text size="sm">{amount(row, row.old_quantity)}</Text>
          {row.old_user_name && row.old_user_name !== row.user_name ? (
            <Text size="xs" c="dimmed">
              {row.old_user_name}
            </Text>
          ) : null}
        </Stack>
      ),
    },
    {
      key: 'new_quantity',
      header: 'Yeni',
      align: 'right',
      render: (row) => (
        <Text size="sm" fw={600}>
          {amount(row, row.new_quantity)}
        </Text>
      ),
    },
    { key: 'note', header: 'Not', render: (row) => row.note || '' },
  ];
}

export interface CountHistoryProps {
  countId: number;
  /** İş Emri: every line belongs to a job box, so the job is always named. */
  perJob: boolean;
}

/**
 * Sayım geçmişi: who entered, corrected, emptied, sent back or removed which
 * line's amount, newest first. The lines themselves keep only the last person
 * ("Sayan"); this keeps every step, also of lines that are gone.
 */
export function CountHistory({ countId, perJob }: CountHistoryProps) {
  const [scope, setScope] = useState<Scope>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);

  const term = search.trim();
  const history = useQuery({
    ...stockCountHistoryQueryOptions(countId, {
      page,
      page_size: pageSize,
      ...(scope === 'corrections' ? { corrections: 'true' as const } : {}),
      ...(term ? { search: term } : {}),
    }),
    placeholderData: keepPreviousData,
    // Others keep entering while this is read: opening the tab asks again.
    staleTime: 0,
  });
  useEffect(() => {
    if (history.isError) {
      notify.error(countErrorMessage(history.error, 'Sayım geçmişi yüklenemedi'));
    }
  }, [history.isError, history.error]);

  return (
    <DataTable<CountEntry>
      columnsKey="warehouse-stock-count-history"
      columns={columns(perJob)}
      data={history.data?.results ?? EMPTY}
      getRowId={(row) => String(row.id)}
      loading={history.isFetching}
      pagination={{
        page,
        pageSize,
        total: history.data?.count ?? 0,
        onPageChange: setPage,
        onPageSizeChange: setPageSize,
      }}
      // A failed request must not read as "nobody changed anything".
      emptyMessage={
        history.isError
          ? 'Geçmiş yüklenemedi, kayıt olmadığı anlamına gelmez. Sayfayı yenileyip tekrar deneyin.'
          : scope === 'corrections' || term
            ? 'Bu süzgece uyan kayıt yok'
            : 'Henüz kayıt yok. Bu liste, geçmiş tutulmaya başladıktan sonra girilen miktarları gösterir.'
      }
      title="Geçmiş"
      icon="fas fa-history"
      filters={
        <Group gap="sm">
          <TextInput
            placeholder="Kod, ad, raf, iş, kişi…"
            aria-label="Geçmişte ara"
            w={220}
            value={search}
            onChange={(e) => {
              setSearch(e.currentTarget.value);
              setPage(1);
            }}
          />
          <SegmentedControl
            size="xs"
            aria-label="Geçmiş süzgeci"
            data={SCOPES}
            value={scope}
            onChange={(value) => {
              setScope(value as Scope);
              setPage(1);
            }}
          />
        </Group>
      }
    />
  );
}
