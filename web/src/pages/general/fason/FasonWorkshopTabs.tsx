import {
  Box,
  Button,
  Grid,
  Group,
  NumberInput,
  Radio,
  Select,
  Stack,
  Text,
  Textarea,
} from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { materialTrackingErrorMessage } from '@/api/materialTracking/errors';
import {
  fasonGivenQueryOptions,
  fasonToGiveQueryOptions,
  useFasonHandOut,
  useInvalidateFasonWorkshop,
  type FasonGivenLine,
  type FasonToGiveLine,
} from '@/api/fason/workshop';
import { subcontractorsQueryOptions } from '@/api/subcontracting/subcontractors';
import { weldingTeamsQueryOptions } from '@/api/welding/teams';
import { useAuth } from '@/auth/AuthProvider';
import { formatDate, formatDateTime } from '@/lib/format';
import {
  DataTable,
  FaIcon,
  FilterBar,
  FormModal,
  ModalSection,
  notify,
  StatusBadge,
  type DataTableColumn,
  type FilterConfig,
  type RowAction,
} from '@/ui';
import uiClasses from '@/ui/ui.module.css';
import {
  PullRequestDetailModal,
  useHandOutPullRequestFlow,
} from '../../manufacturing/material-tracking/pullRequestShared';

/**
 * Fason Sevkiyatı's İmalata Çıkış of fason work, two tabs:
 * - Atölyeye Verilecek: the work back from the supplier, still to hand to the
 *   workshop. The warehouse hands it out from here (one row or several: one
 *   İmalata Çıkış Talebi made and handed out at once), or hands out a request
 *   manufacturing already opened (Teslim Et).
 * - Atölyeye Verilen: what was handed out: when, who, to whom, which job, how much.
 * Both are the usual İmalata Çıkış records, so they list on İmalata Çıkış Talepleri too.
 */

export type WorkshopTab = 'to_workshop' | 'workshop_given';

export const WORKSHOP_TABS: { value: WorkshopTab; label: string }[] = [
  { value: 'to_workshop', label: 'Atölyeye Verilecek' },
  { value: 'workshop_given', label: 'Atölyeye Verilen' },
];

export const isWorkshopTab = (tab: string): tab is WorkshopTab =>
  tab === 'to_workshop' || tab === 'workshop_given';

/** The URL keys the two tabs read (with the page's own `search` and `job`). */
export interface WorkshopUrlValues {
  search: string;
  page: string;
  page_size: string;
  date_from: string;
  date_to: string;
}

interface TabProps {
  values: WorkshopUrlValues;
  apply: (next: Partial<WorkshopUrlValues & { job: string }>) => void;
  /** The page's tab bar. */
  tabs: ReactNode;
}

const EMPTY_LINES: FasonToGiveLine[] = [];
const EMPTY_GIVEN: FasonGivenLine[] = [];

const qty = (value: string | number | null | undefined) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n.toLocaleString('tr-TR', { maximumFractionDigits: 2 }) : '-';
};

function positiveInt(value: string, fallback: number) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function JobCell({ job }: { job: FasonToGiveLine['job'] }) {
  return (
    <div>
      <Text size="sm" fw={600}>
        {job.number || '-'}
      </Text>
      <Text size="xs" c="dimmed">
        {job.title}
      </Text>
    </div>
  );
}

const toGiveColumns: DataTableColumn<FasonToGiveLine>[] = [
  { key: 'job', header: 'Talep', render: (row) => <JobCell job={row.job} /> },
  { key: 'item_name', header: 'İşlem', render: (row) => row.item_name || row.item_code },
  { key: 'description', header: 'Parça / Açıklama', render: (row) => row.description || '-' },
  { key: 'job_no', header: 'İş No', render: (row) => row.job_no || '-' },
  { key: 'suppliers', header: 'Tedarikçi', render: (row) => row.suppliers.join(', ') || '-' },
  {
    key: 'returned_at',
    header: 'Döndü',
    render: (row) => (row.returned_at ? formatDate(row.returned_at) : '-'),
  },
  {
    key: 'back',
    header: 'Dönen',
    align: 'right',
    render: (row) => `${qty(row.back)} / ${qty(row.quantity)} ${row.unit}`,
  },
  { key: 'given', header: 'Verilen', align: 'right', render: (row) => qty(row.given) },
  {
    key: 'pending_requests',
    header: 'Bekleyen Talep',
    render: (row) =>
      row.pending_requests.length ? (
        <Stack gap={2}>
          {row.pending_requests.map((p) => (
            <Text key={p.id} size="xs">
              <span className={uiClasses.code}>{p.number}</span> · {qty(p.quantity)} →{' '}
              {p.destination}
            </Text>
          ))}
        </Stack>
      ) : (
        '-'
      ),
  },
  {
    key: 'to_give',
    header: 'Verilecek',
    align: 'right',
    render: (row) => (
      <Text size="sm" fw={700} span>
        {qty(row.to_give)} {row.unit}
      </Text>
    ),
  },
];

const toGiveFilters: FilterConfig<'search'>[] = [
  {
    type: 'text',
    key: 'search',
    label: 'Ara',
    placeholder: 'Talep no, işlem, parça, iş no…',
    span: 3,
  },
];

/** Atölyeye Verilecek. */
export function ToWorkshopTab({ values, apply, tabs }: TabProps) {
  const page = positiveInt(values.page, 1);
  const pageSize = positiveInt(values.page_size, 20);
  const list = useQuery({
    ...fasonToGiveQueryOptions({ search: values.search || undefined, page, page_size: pageSize }),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.results ?? EMPTY_LINES;
  const canHandOut = Boolean(list.data?.can_hand_out);
  const [selected, setSelected] = useState<string[]>([]);
  const [handing, setHanding] = useState<FasonToGiveLine[] | null>(null);
  const handOutRequest = useHandOutPullRequestFlow();
  const invalidate = useInvalidateFasonWorkshop();

  useEffect(() => {
    if (list.isError) notify.error(list.error, { fallback: 'Atölyeye verilecekler yüklenemedi' });
  }, [list.isError, list.error, list.errorUpdatedAt]);

  // Only rows still on screen stay selected (a page or a hand-out drops the rest).
  const selectedRows = rows.filter((r) => selected.includes(String(r.id)));

  const rowActions = (row: FasonToGiveLine): RowAction<FasonToGiveLine>[] => [
    {
      key: 'hand_out',
      label: 'Atölyeye Ver',
      icon: 'fas fa-dolly',
      color: 'primary',
      hidden: !canHandOut || !(Number(row.free) > 0),
      onClick: (r) => setHanding([r]),
    },
    // A request manufacturing opened: the warehouse hands it out (the usual Teslim Et).
    ...row.pending_requests.map((p) => ({
      key: `teslim-${p.id}`,
      label: `${p.number} Teslim Et`,
      icon: 'fas fa-check',
      color: 'success' as const,
      hidden: !canHandOut,
      onClick: () =>
        void handOutRequest({ id: p.id, number: p.number, destination_name: p.destination }).then(
          (done) => {
            if (done) void invalidate();
          },
        ),
    })),
  ];

  return (
    <>
      <DataTable
        columnsKey="fason-workshop-to-give"
        title="Atölyeye Verilecek"
        icon="fas fa-dolly"
        toolbar={
          <Group gap="xs">
            {tabs}
            {canHandOut ? (
              <Button
                size="xs"
                leftSection={<FaIcon icon="fas fa-dolly" />}
                disabled={!selectedRows.length}
                onClick={() => setHanding(selectedRows)}
              >
                Seçilenleri Atölyeye Ver{selectedRows.length ? ` (${selectedRows.length})` : ''}
              </Button>
            ) : null}
          </Group>
        }
        filters={
          <FilterBar
            inline
            filters={toGiveFilters}
            values={{ search: values.search }}
            onApply={(next) => apply({ ...next, page: '1' })}
            onClear={() => apply({ search: '', page: '1' })}
          />
        }
        data={rows}
        columns={toGiveColumns}
        getRowId={(row) => String(row.id)}
        loading={list.isFetching}
        selection={
          canHandOut
            ? {
                selectedIds: selected,
                onChange: setSelected,
                isRowSelectable: (row) => Number(row.free) > 0,
              }
            : undefined
        }
        rowActions={rowActions}
        extraData={canHandOut}
        onRowClick={(row) => (row.job.id ? apply({ job: String(row.job.id) }) : undefined)}
        pagination={{
          page,
          pageSize,
          total: list.data?.count ?? 0,
          onPageChange: (next) => apply({ page: String(next) }),
          onPageSizeChange: (size) => apply({ page_size: String(size), page: '1' }),
        }}
        emptyMessage="Atölyeye verilecek fason işi yok"
      />
      {handing ? (
        <HandOutModal
          lines={handing}
          onClose={() => setHanding(null)}
          onDone={() => {
            setHanding(null);
            setSelected([]);
          }}
        />
      ) : null}
    </>
  );
}

const givenColumns: DataTableColumn<FasonGivenLine>[] = [
  {
    key: 'confirmed_at',
    header: 'Verildi',
    render: (row) => (row.confirmed_at ? formatDateTime(row.confirmed_at) : '-'),
    exportValue: (row) => (row.confirmed_at ? formatDateTime(row.confirmed_at) : ''),
  },
  {
    key: 'number',
    header: 'Çıkış Talebi',
    render: (row) => <span className={uiClasses.code}>{row.pull_request.number}</span>,
    exportValue: (row) => row.pull_request.number,
  },
  {
    key: 'job',
    header: 'Talep',
    render: (row) => <JobCell job={row.job} />,
    exportValue: (row) => `${row.job.number} ${row.job.title}`.trim(),
  },
  { key: 'item_name', header: 'İşlem', render: (row) => row.item_name || row.item_code },
  { key: 'description', header: 'Parça / Açıklama', render: (row) => row.description || '-' },
  { key: 'job_no', header: 'İş No', render: (row) => row.job_no || '-' },
  {
    key: 'quantity',
    header: 'Miktar',
    align: 'right',
    render: (row) => (
      <>
        {qty(row.quantity)} {row.unit}
        {Number(row.returned) > 0 ? (
          <Text size="xs" c="dimmed">
            {qty(row.returned)} iade
          </Text>
        ) : null}
      </>
    ),
    exportValue: (row) => Number(row.quantity),
  },
  {
    key: 'destination',
    header: 'Verilen',
    render: (row) => (
      <Group gap={6} wrap="nowrap">
        <span>{row.pull_request.destination || '-'}</span>
        {row.pull_request.destination_type === 'subcontractor' ? (
          <StatusBadge color="purple">Taşeron</StatusBadge>
        ) : null}
      </Group>
    ),
    exportValue: (row) => row.pull_request.destination,
  },
  { key: 'confirmed_by', header: 'Teslim Eden', render: (row) => row.confirmed_by ?? '-' },
  { key: 'requested_by', header: 'Talep Eden', render: (row) => row.requested_by ?? '-' },
];

type GivenFilterKeys = 'search' | 'date_from' | 'date_to';

const givenFilters: FilterConfig<GivenFilterKeys>[] = [
  {
    type: 'text',
    key: 'search',
    label: 'Ara',
    placeholder: 'Çıkış talebi, talep no, işlem, ekip…',
    span: 3,
  },
  { type: 'date', key: 'date_from', label: 'Verildi (başlangıç)' },
  { type: 'date', key: 'date_to', label: 'Verildi (bitiş)' },
];

/** Atölyeye Verilen. */
export function WorkshopGivenTab({ values, apply, tabs }: TabProps) {
  const { user, isAdmin } = useAuth();
  const page = positiveInt(values.page, 1);
  const pageSize = positiveInt(values.page_size, 20);
  const list = useQuery({
    ...fasonGivenQueryOptions({
      search: values.search || undefined,
      date_from: values.date_from || undefined,
      date_to: values.date_to || undefined,
      page,
      page_size: pageSize,
    }),
    placeholderData: keepPreviousData,
  });
  const [requestId, setRequestId] = useState<number | null>(null);

  useEffect(() => {
    if (list.isError) notify.error(list.error, { fallback: 'Atölyeye verilenler yüklenemedi' });
  }, [list.isError, list.error, list.errorUpdatedAt]);

  return (
    <>
      <DataTable
        columnsKey="fason-workshop-given"
        title="Atölyeye Verilen"
        icon="fas fa-history"
        toolbar={tabs}
        filters={
          <FilterBar
            inline
            filters={givenFilters}
            values={{ search: values.search, date_from: values.date_from, date_to: values.date_to }}
            onApply={(next) => apply({ ...next, page: '1' })}
            onClear={() => apply({ search: '', date_from: '', date_to: '', page: '1' })}
          />
        }
        data={list.data?.results ?? EMPTY_GIVEN}
        columns={givenColumns}
        getRowId={(row) => String(row.id)}
        loading={list.isFetching}
        rowActions={() => [
          {
            key: 'request',
            label: 'Çıkış Talebi',
            icon: 'fas fa-eye',
            color: 'primary',
            onClick: (r) => setRequestId(r.pull_request.id),
          },
        ]}
        onRowClick={(row) => (row.job.id ? apply({ job: String(row.job.id) }) : undefined)}
        pagination={{
          page,
          pageSize,
          total: list.data?.count ?? 0,
          onPageChange: (next) => apply({ page: String(next) }),
          onPageSizeChange: (size) => apply({ page_size: String(size), page: '1' }),
        }}
        exportable={{ fileName: `fason_atolyeye_verilen_${new Date().toISOString().slice(0, 10)}` }}
        emptyMessage="Atölyeye verilen fason işi yok"
      />
      <PullRequestDetailModal
        requestId={requestId}
        onClose={() => setRequestId(null)}
        user={user}
        isAdmin={isAdmin}
        ledger
      />
    </>
  );
}

const SUBCONTRACTOR_PARAMS = { page_size: 1000, ordering: 'name' };
const TEAM_PARAMS = { is_active: true, ordering: 'name', page_size: 1000 };

/**
 * Atölyeye Ver: a welding team or a subcontractor, how much of each line
 * (preset to what can go), a note. One İmalata Çıkış Talebi, handed out at once.
 */
export function HandOutModal({
  lines,
  onClose,
  onDone,
}: {
  lines: FasonToGiveLine[];
  onClose: () => void;
  onDone: () => void;
}) {
  const subcontractors = useQuery(subcontractorsQueryOptions(SUBCONTRACTOR_PARAMS));
  const teams = useQuery(weldingTeamsQueryOptions(TEAM_PARAMS));
  const handOut = useFasonHandOut();
  const [kind, setKind] = useState<'team' | 'subcontractor'>('team');
  const [team, setTeam] = useState<string | null>(null);
  const [subcontractor, setSubcontractor] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [quantities, setQuantities] = useState<Record<number, number | string>>(() =>
    Object.fromEntries(lines.map((l) => [l.id, Number(l.free)])),
  );

  const teamOptions = useMemo(
    () =>
      (teams.data?.results ?? []).map((t) => ({
        value: String(t.id),
        label: t.name || `#${t.id}`,
      })),
    [teams.data],
  );
  const subcontractorOptions = useMemo(
    () =>
      (subcontractors.data?.results ?? [])
        .filter((s) => s.is_active !== false)
        .map((s) => ({ value: String(s.id), label: s.name || s.short_name || `#${s.id}` })),
    [subcontractors.data],
  );

  const save = async () => {
    const destination = kind === 'team' ? team : subcontractor;
    if (!destination) {
      notify.warning(kind === 'team' ? 'Bir ekip seçin' : 'Bir taşeron seçin');
      return;
    }
    const picked = lines.map((l) => ({ line: l, qty: Number(quantities[l.id]) || 0 }));
    const empty = picked.find((p) => !(p.qty > 0));
    if (empty) {
      notify.warning(`${empty.line.item_name}: miktar girin`);
      return;
    }
    const over = picked.find((p) => p.qty > Number(p.line.free));
    if (over) {
      notify.warning(`${over.line.item_name}: en fazla ${qty(over.line.free)} ${over.line.unit}`);
      return;
    }
    try {
      const result = await handOut.mutateAsync({
        [kind]: Number(destination),
        note: note.trim(),
        lines: picked.map((p) => ({ planning_item: p.line.id, quantity: p.qty })),
      });
      notify.success(`Atölyeye verildi: ${result.number}`);
      onDone();
    } catch (error) {
      notify.error(materialTrackingErrorMessage(error, 'Atölyeye verilemedi'));
    }
  };

  return (
    <FormModal
      opened
      onClose={onClose}
      title="Atölyeye Ver"
      icon="fas fa-dolly"
      size="lg"
      submitLabel="Teslim Et"
      submitIcon="fas fa-dolly"
      submitting={handOut.isPending}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <ModalSection title="Kime" icon="fas fa-truck">
        <Grid gap="sm">
          <Grid.Col span={12}>
            <Radio.Group
              label="Hedef Tipi"
              value={kind}
              onChange={(v) => setKind(v as 'team' | 'subcontractor')}
            >
              <Group gap="lg" mt={6}>
                <Radio value="team" label="Kaynak Ekibi" />
                <Radio value="subcontractor" label="Taşeron" />
              </Group>
            </Radio.Group>
          </Grid.Col>
          <Grid.Col span={{ base: 12, sm: 6 }}>
            {kind === 'team' ? (
              <Select
                key="team"
                label="Kaynak Ekibi"
                placeholder={teams.isPending ? 'Yükleniyor...' : 'Ekip seçin...'}
                withAsterisk
                searchable
                nothingFoundMessage="Sonuç bulunamadı"
                data={teamOptions}
                value={team}
                onChange={setTeam}
              />
            ) : (
              <Select
                key="subcontractor"
                label="Taşeron"
                placeholder={subcontractors.isPending ? 'Yükleniyor...' : 'Taşeron seçin...'}
                withAsterisk
                searchable
                nothingFoundMessage="Sonuç bulunamadı"
                data={subcontractorOptions}
                value={subcontractor}
                onChange={setSubcontractor}
              />
            )}
          </Grid.Col>
        </Grid>
      </ModalSection>
      <ModalSection title={`Kalemler (${lines.length})`} icon="fas fa-list">
        {lines.map((line, index) => (
          <Box
            key={line.id}
            py="xs"
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) 130px',
              columnGap: 12,
              alignItems: 'center',
              borderBottom:
                index < lines.length - 1 ? '1px solid var(--mantine-color-gray-2)' : undefined,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <Text size="sm" fw={500}>
                {line.item_name}
                {line.description ? ` · ${line.description}` : ''}
              </Text>
              <Text size="xs" c="dimmed">
                {line.job.number} · {line.job_no || '-'} · dönen {qty(line.back)}, verilen{' '}
                {qty(line.given)}
                {Number(line.pending) > 0 ? `, bekleyen talepte ${qty(line.pending)}` : ''} ·
                verilebilir {qty(line.free)} {line.unit}
              </Text>
            </div>
            <NumberInput
              aria-label={`Miktar: ${line.item_name} ${line.description}`.trim()}
              min={1}
              max={Number(line.free)}
              allowDecimal={false}
              clampBehavior="none"
              hideControls
              rightSection={
                <Text size="xs" c="dimmed" pr={6}>
                  {line.unit}
                </Text>
              }
              rightSectionWidth={52}
              value={quantities[line.id] ?? ''}
              onChange={(value) => setQuantities((prev) => ({ ...prev, [line.id]: value }))}
            />
          </Box>
        ))}
      </ModalSection>
      <ModalSection title="Not" icon="fas fa-sticky-note">
        <Textarea
          label="Not (opsiyonel)"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
      </ModalSection>
    </FormModal>
  );
}
