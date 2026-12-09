import { Checkbox, Group, Select, Stack, Switch, Text, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_STALE_TIME } from '@/api/queryClient';
import {
  jobRecipeQueryOptions,
  type JobRecipe,
  type RecipeCut,
  type RecipeFasonJob,
  type RecipeLine,
  type RecipeLinearSession,
} from '@/api/planning/jobRecipe';
import { toNumber } from '@/lib/format';
import {
  DataTable,
  FaIcon,
  notify,
  PageHeader,
  Panel,
  SizeNote,
  StatusBadge,
  useUrlFilters,
  type DataTableColumn,
  type PageFigure,
  type RowGroup,
} from '@/ui';
import { SuggestField } from '@/ui/FilterBar/SuggestField';
import uiClasses from '@/ui/ui.module.css';
import { RecipeLineDetail } from './RecipeLineDetail';
import {
  DocChain,
  DocLink,
  docTexts,
  pieceLabel,
  qtyText,
  recipeUrls,
  searchText,
  SOURCE_LABELS,
  STATUS_COLORS,
} from './recipeShared';

// İş Emri Reçetesi (2026-12-04): pick a job and see every material requested
// for it and used on it, one row per material line with its documents along
// the chain (Departman Talebi → Planlama → Satın Alma → Sipariş → Mal Kabul →
// İmalata Çıkış). Sub-jobs roll up unless "Alt işleri dahil" is off; a row
// opens its whole chain, plates and bars with their sheets / lots and cuts.
// Next to it: the CNC cuts and linear-cutting sessions with parts of the job
// and its fason jobs. GET /planning/job-recipe/ builds it all.

export const JOB_RECIPE_ROUTE = '/planning/job-recipe';

const URL_DEFAULTS = { job: '', only: false, group: false, status: '', q: '' };

const EMPTY: RecipeLine[] = [];
const fileSafe = (jobNo: string) => jobNo.replace(/[^\w-]+/g, '_');
const num = (value: string) => toNumber(value) ?? 0;

function JobPicker({
  current = '',
  onPick,
}: {
  current?: string;
  onPick: (jobNo: string) => void;
}) {
  const [text, setText] = useState(current);
  return (
    <SuggestField
      source="jobOrders"
      value={text}
      applied={current}
      onType={setText}
      onApply={(value) => {
        const jobNo = value.trim();
        setText(jobNo);
        if (jobNo) onPick(jobNo);
      }}
      label="İş No"
      placeholder="İş no veya iş adı yazın…"
      ariaLabel="İş No"
      leftSection={<FaIcon icon="fas fa-search" />}
      w={320}
    />
  );
}

// ---- the material lines ----------------------------------------------------

const Code = ({ value }: { value: string }) =>
  value ? <span className={uiClasses.code}>{value}</span> : <>-</>;

function qtyColumn(
  key: keyof RecipeLine & `${string}_qty`,
  header: string,
  extra: Partial<DataTableColumn<RecipeLine>> = {},
): DataTableColumn<RecipeLine> {
  return {
    key,
    header,
    align: 'right',
    accessor: (row) => num(row[key] as string),
    // Numbers only, so the columns line up; the unit has its own column.
    render: (row) => qtyText(row[key] as string, ''),
    exportValue: (row) => num(row[key] as string),
    ...extra,
  };
}

const lineColumns: DataTableColumn<RecipeLine>[] = [
  { key: 'job_no', header: 'İş No', accessor: 'job_no', width: 110 },
  {
    key: 'item_code',
    header: 'Kod',
    accessor: (row) => row.item.code,
    render: (row) => (
      <>
        <Code value={row.item.code} />
        {row.source !== 'planning' ? (
          <Text size="xs" c="dimmed">
            {SOURCE_LABELS[row.source]}
          </Text>
        ) : null}
      </>
    ),
  },
  {
    key: 'item_name',
    header: 'Malzeme',
    accessor: (row) => row.item.name,
    maxWidth: 'clamp(180px, 22vw, 360px)',
    render: (row) => (
      <>
        {row.item.name || row.description || '-'}
        {row.is_critical ? (
          <Text span size="xs" c="red.7" fw={600}>
            {' '}
            Kritik
          </Text>
        ) : null}
        <SizeNote text={row.size} />
        {row.pieces.length ? (
          <Text size="xs" c="blue.7">
            {row.pieces.length} {row.item.kind === 'boy' ? 'boy partisi' : 'sac'}:{' '}
            {row.pieces
              .slice(0, 3)
              .map((p) => p.code || `#${p.id}`)
              .join(', ')}
            {row.pieces.length > 3 ? ` +${row.pieces.length - 3}` : ''}
          </Text>
        ) : null}
      </>
    ),
    exportValue: (row) => row.item.name || row.description,
  },
  { key: 'size', header: 'Ölçü', accessor: 'size', exportOnly: true },
  qtyColumn('requested_qty', 'Talep'),
  qtyColumn('from_stock_qty', 'Stoktan', { hideBelow: 1400 }),
  qtyColumn('ordered_qty', 'Sipariş'),
  qtyColumn('received_qty', 'Gelen'),
  qtyColumn('given_qty', 'Atölyeye Verilen'),
  {
    key: 'unit',
    header: 'Birim',
    accessor: (row) => row.item.unit,
    render: (row) => row.item.unit || '-',
  },
  qtyColumn('pending_pull_qty', 'Çıkış Bekleyen', { exportOnly: true }),
  {
    key: 'status',
    header: 'Durum',
    accessor: 'status_label',
    render: (row) => (
      <StatusBadge color={STATUS_COLORS[row.status]}>{row.status_label}</StatusBadge>
    ),
  },
  {
    key: 'docs',
    header: 'Belgeler',
    sortable: false,
    render: (row) => <DocChain row={row} />,
    exportable: false,
  },
  {
    key: 'source',
    header: 'Kaynak',
    accessor: (row) => SOURCE_LABELS[row.source],
    exportOnly: true,
  },
  { key: 'dr', header: 'Departman Talebi', accessor: docTexts.department, exportOnly: true },
  { key: 'gs', header: 'Planlama Talebi', accessor: docTexts.planning, exportOnly: true },
  {
    key: 'prs',
    header: 'Satın Alma Talepleri',
    accessor: docTexts.purchaseRequests,
    exportOnly: true,
  },
  { key: 'pos', header: 'Siparişler', accessor: docTexts.purchaseOrders, exportOnly: true },
  { key: 'mk', header: 'Mal Kabul', accessor: docTexts.receipts, exportOnly: true },
  { key: 'pulls', header: 'İmalata Çıkış', accessor: docTexts.pulls, exportOnly: true },
  { key: 'pieces', header: 'Sac / Boy', accessor: docTexts.pieces, exportOnly: true },
  { key: 'description', header: 'Açıklama', accessor: 'description', exportOnly: true },
];

function jobGroupHeader(titles: Map<string, string>) {
  return (group: RowGroup<RecipeLine>) => {
    const jobNo = String(group.value);
    const title = titles.get(jobNo);
    return (
      <Group gap="xs">
        <Text fw={600} size="sm">
          {jobNo}
        </Text>
        {title ? (
          <Text size="sm" c="dimmed">
            {title}
          </Text>
        ) : null}
        <Text size="xs" c="dimmed">
          · {group.rows.length} kalem
        </Text>
      </Group>
    );
  };
}

// ---- cuts, sessions, fason ---------------------------------------------------

const cutColumns: DataTableColumn<RecipeCut>[] = [
  {
    key: 'key',
    header: 'Kesim',
    accessor: 'key',
    render: (row) => <DocLink to={recipeUrls.cncCut(row.key)}>{row.key}</DocLink>,
  },
  { key: 'nesting_id', header: 'Nesting', accessor: 'nesting_id' },
  {
    key: 'material',
    header: 'Malzeme',
    accessor: (row) =>
      [row.material, row.thickness_mm ? `${toNumber(row.thickness_mm)} mm` : '']
        .filter(Boolean)
        .join(' · '),
  },
  { key: 'job_nos', header: 'İş No', accessor: (row) => row.job_nos.join(', ') },
  {
    key: 'parts',
    header: 'Parça (işin / tümü)',
    align: 'right',
    accessor: (row) => row.parts,
    render: (row) => `${row.parts} / ${row.all_parts}`,
    exportValue: (row) => `${row.parts} / ${row.all_parts}`,
  },
  {
    key: 'parts_kg',
    header: 'İşin Parça kg',
    align: 'right',
    accessor: (row) => num(row.parts_kg),
    render: (row) => qtyText(row.parts_kg, 'kg'),
  },
  {
    key: 'taken',
    header: 'Kullanılan Sac',
    accessor: (row) => row.taken.map(pieceLabel).join(', '),
    render: (row) =>
      row.taken.length ? (
        <Group gap={6}>
          {row.taken.map((p) => (
            <DocLink key={p.id} to={recipeUrls.piece(p)}>
              {pieceLabel(p)}
              {p.taken && p.taken > 1 ? ` × ${p.taken}` : ''}
            </DocLink>
          ))}
        </Group>
      ) : (
        <Text span size="xs" c="dimmed">
          {row.finished ? 'Sac kaydı yok' : 'Henüz kesilmedi'}
        </Text>
      ),
  },
  {
    key: 'remnants',
    header: 'Fire Sac',
    accessor: (row) => row.remnants.map(pieceLabel).join(', '),
    render: (row) =>
      row.remnants.length ? (
        <Group gap={6}>
          {row.remnants.map((p) => (
            <DocLink key={p.id} to={recipeUrls.piece(p)}>
              {pieceLabel(p)}
            </DocLink>
          ))}
        </Group>
      ) : (
        '-'
      ),
  },
  {
    key: 'planning_request',
    header: 'Planlama Talebi',
    accessor: 'planning_request',
    hideBelow: 1400,
  },
  {
    key: 'finished',
    header: 'Durum',
    accessor: (row) => (row.finished ? 'Kesildi' : 'Bekliyor'),
    render: (row) => (
      <StatusBadge color={row.finished ? 'green' : 'yellow'}>
        {row.finished ? 'Kesildi' : 'Bekliyor'}
      </StatusBadge>
    ),
  },
];

const sessionColumns: DataTableColumn<RecipeLinearSession>[] = [
  {
    key: 'key',
    header: 'Kesim',
    accessor: 'key',
    render: (row) => <DocLink to={recipeUrls.linearSession(row.key)}>{row.key}</DocLink>,
  },
  { key: 'title', header: 'Başlık', accessor: 'title' },
  { key: 'items', header: 'Malzeme', accessor: (row) => row.items.join(', ') },
  { key: 'job_nos', header: 'İş No', accessor: (row) => row.job_nos.join(', ') },
  { key: 'pieces', header: 'Parça Adedi', align: 'right', accessor: 'pieces' },
  { key: 'planning_request', header: 'Planlama Talebi', accessor: 'planning_request' },
];

const fasonColumns: DataTableColumn<RecipeFasonJob>[] = [
  {
    key: 'department_request',
    header: 'Fason Talebi',
    accessor: 'department_request',
    render: (row) => <DocLink to={recipeUrls.fasonJob(row.id)}>{row.department_request}</DocLink>,
  },
  { key: 'material_note', header: 'Giden Malzeme', accessor: 'material_note' },
  { key: 'suppliers', header: 'Tedarikçi', accessor: (row) => row.suppliers.join(', ') },
  {
    key: 'step',
    header: 'Durum',
    accessor: 'step_label',
    render: (row) => (
      <StatusBadge color={row.step === 'pulled' || row.step === 'returned' ? 'green' : 'blue'}>
        {row.step_label}
      </StatusBadge>
    ),
  },
];

// ---- the page -------------------------------------------------------------------

export function JobRecipePage() {
  const { values, apply } = useUrlFilters(URL_DEFAULTS);
  const jobNo = values.job.trim();
  if (jobNo) {
    return <Recipe key={jobNo} jobNo={jobNo} filters={values} apply={apply} />;
  }
  return (
    <>
      <PageHeader
        title="İş Emri Reçetesi"
        subtitle="Bir iş seçin: o iş için istenen ve kullanılan bütün malzeme, talepten atölyeye kadar"
        icon="fas fa-list-alt"
      />
      <Panel title="İş Seçin" icon="fas fa-clipboard-list">
        <JobPicker onPick={(next) => apply({ job: next })} />
        <Text size="xs" c="dimmed" mt={6}>
          Departman talepleri, planlama talepleri, satın alma talepleri, siparişler, mal kabuller,
          imalata çıkışlar, sac / boy parçaları ve kesimler tek listede; alt işler dahil.
        </Text>
      </Panel>
    </>
  );
}

type Filters = { job: string; only: boolean; group: boolean; status: string; q: string };

function Recipe({
  jobNo,
  filters,
  apply,
}: {
  jobNo: string;
  filters: Filters;
  apply: (next: Partial<Filters>) => void;
}) {
  const children = !filters.only;
  const query = useQuery({
    ...jobRecipeQueryOptions(jobNo, children),
    staleTime: DEFAULT_STALE_TIME,
  });
  useEffect(() => {
    if (query.isError) notify.error(query.error, { fallback: `${jobNo} reçetesi yüklenemedi` });
  }, [query.isError, query.error, jobNo]);

  const data: JobRecipe | undefined = query.data;
  const lines = data?.lines ?? EMPTY;
  const [search, setSearch] = useState(filters.q);
  const shown = useMemo(() => {
    const words = filters.q.toLocaleLowerCase('tr').split(/\s+/).filter(Boolean);
    return lines.filter(
      (row) =>
        (!filters.status || row.status === filters.status) &&
        (!words.length || words.every((w) => searchText(row).includes(w))),
    );
  }, [lines, filters.status, filters.q]);
  const titles = useMemo(() => new Map((data?.jobs ?? []).map((j) => [j.job_no, j.title])), [data]);
  const grouping = useMemo(
    () => (filters.group ? { by: 'job_no' as const, header: jobGroupHeader(titles) } : undefined),
    [filters.group, titles],
  );
  const [openKey, setOpenKey] = useState<string | null>(null);
  const open = openKey ? (lines.find((row) => row.key === openKey) ?? null) : null;

  const statusOptions = (data?.summary.by_status ?? []).map((s) => ({
    value: s.status,
    label: `${s.label} (${s.count})`,
  }));
  const stats: PageFigure[] = data
    ? [
        { id: 'lines', label: 'Kalem', value: data.summary.lines },
        ...data.summary.by_status
          .filter((s) => ['ordered', 'partly_received', 'received', 'given'].includes(s.status))
          .map((s) => ({ id: s.status, label: s.label, value: s.count })),
        ...(data.cuts.length ? [{ id: 'cuts', label: 'CNC kesim', value: data.cuts.length }] : []),
      ]
    : [];
  const subtitle = data
    ? [
        data.title,
        data.customer,
        children && data.jobs.length > 1 ? `${data.jobs.length - 1} alt iş dahil` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : undefined;
  const fileName = `is_emri_recetesi_${fileSafe(jobNo)}`;

  return (
    <>
      <PageHeader
        title={`İş Emri Reçetesi · ${jobNo}`}
        subtitle={subtitle}
        icon="fas fa-list-alt"
        stats={stats}
      />
      <Stack gap="md">
        <Panel>
          <Group gap="md" align="flex-end" wrap="wrap">
            <JobPicker current={jobNo} onPick={(next) => apply({ job: next, status: '', q: '' })} />
            <TextInput
              label="Ara"
              placeholder="Kod, malzeme, belge no…"
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') apply({ q: search.trim() });
              }}
              onBlur={() => search.trim() !== filters.q && apply({ q: search.trim() })}
              leftSection={<FaIcon icon="fas fa-search" />}
              w={260}
            />
            <Select
              label="Durum"
              placeholder="Hepsi"
              data={statusOptions}
              value={filters.status || null}
              onChange={(value) => apply({ status: value ?? '' })}
              clearable
              w={240}
            />
            <Checkbox
              label="Alt işleri dahil"
              checked={children}
              onChange={(e) => apply({ only: !e.currentTarget.checked })}
              mb={8}
            />
            <Switch
              label="Alt işe göre grupla"
              checked={filters.group}
              onChange={(e) => apply({ group: e.currentTarget.checked })}
              disabled={!children}
              mb={8}
            />
          </Group>
        </Panel>

        <DataTable
          columnsKey="planning-job-recipe-lines"
          title="Malzemeler"
          icon="fas fa-boxes"
          data={shown}
          columns={lineColumns}
          getRowId={(row) => row.key}
          loading={query.isFetching}
          sortable
          grouping={children ? grouping : undefined}
          onRowClick={(row) => setOpenKey(row.key)}
          onRefresh={() => void query.refetch()}
          stickyHeader
          virtualize={shown.length > 300 && !grouping}
          exportable={{ fileName, sheetName: 'Malzemeler' }}
          toolbar={
            <DocLink to={recipeUrls.jobStock(jobNo)}>
              <FaIcon icon="fas fa-clipboard-list" /> İş Emri stoğu
            </DocLink>
          }
          emptyMessage={
            lines.length
              ? 'Filtreye uyan kalem yok.'
              : `${jobNo} için talep edilmiş ya da kullanılmış malzeme yok.`
          }
        />

        {data?.cuts.length ? (
          <DataTable
            columnsKey="planning-job-recipe-cuts"
            title="CNC Kesimler"
            icon="fas fa-cut"
            data={data.cuts}
            columns={cutColumns}
            getRowId={(row) => row.key}
            sortable
            exportable={{ fileName: `${fileName}_kesimler`, sheetName: 'CNC Kesimler' }}
          />
        ) : null}

        {data?.linear_sessions.length ? (
          <DataTable
            columnsKey="planning-job-recipe-linear"
            title="Profil Kesimleri"
            icon="fas fa-ruler-horizontal"
            data={data.linear_sessions}
            columns={sessionColumns}
            getRowId={(row) => row.key}
            exportable={{ fileName: `${fileName}_profil_kesimleri`, sheetName: 'Profil Kesimleri' }}
          />
        ) : null}

        {data?.fason_jobs.length ? (
          <DataTable
            columnsKey="planning-job-recipe-fason"
            title="Fason İşleri"
            icon="fas fa-people-carry"
            data={data.fason_jobs}
            columns={fasonColumns}
            getRowId={(row) => String(row.id)}
          />
        ) : null}
      </Stack>
      <RecipeLineDetail row={open} onClose={() => setOpenKey(null)} />
    </>
  );
}
