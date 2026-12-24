import { SegmentedControl, Stack } from '@mantine/core';
import { useMemo, useState } from 'react';
import type { WagePerson } from '@/api/human_resources/wageReport';
import { formatDate, toDate } from '@/lib/format';
import { DataTable, Panel, type DataTableColumn } from '@/ui';
import { ACCENT, BarsChart, KpiGrid, KpiTile } from '@/ui/charts';
import { employeeColumns, PAGE } from './shared';
import { groupRows, money, statsOf, wageOf, type GroupBy, type GroupRow } from './wageReport';

const wageColumn = (
  key: string,
  header: string,
  value: (row: GroupRow) => number | null,
): DataTableColumn<GroupRow> => ({
  key,
  header,
  align: 'right',
  accessor: value,
  render: (row) => money(value(row)),
  exportFormat: '#,##0 "₺"',
});

const groupColumns = (by: GroupBy): DataTableColumn<GroupRow>[] => [
  {
    key: 'name',
    header: by === 'department' ? 'Bölüm' : 'Pozisyon',
    render: (row) => <strong>{row.name}</strong>,
  },
  {
    key: 'count',
    header: 'Ücreti Kayıtlı',
    align: 'right',
    accessor: (row) => row.wages.count,
    render: (row) => `${row.wages.count} / ${row.people}`,
  },
  wageColumn('total', 'Aylık Toplam', (row) => row.wages.total),
  wageColumn('average', 'Ortalama', (row) => row.wages.average),
  wageColumn('median', 'Medyan', (row) => row.wages.median),
  wageColumn('min', 'En Düşük', (row) => row.wages.min),
  wageColumn('max', 'En Yüksek', (row) => row.wages.max),
];

const personColumns: DataTableColumn<WagePerson>[] = [
  ...employeeColumns<WagePerson>(),
  {
    key: 'personel_kodu',
    header: 'Personel Kodu',
    hideBelow: 1500,
    render: (row) => row.personel_kodu || '–',
  },
  {
    key: 'wage',
    header: 'Net Aylık Ücret',
    align: 'right',
    accessor: wageOf,
    render: (row) =>
      row.wage !== null && wageOf(row) === null
        ? `${Number(row.wage).toLocaleString('tr-TR')} ${row.currency}`
        : money(wageOf(row)),
    exportFormat: '#,##0.00 "₺"',
  },
  {
    key: 'wage_from',
    header: 'Geçerlilik',
    render: (row) => (row.wage_from ? formatDate(row.wage_from) : '–'),
    exportValue: (row) => toDate(row.wage_from),
  },
];

/** Ücretler: the net wages in force, by department or position, and per person. */
export function WagesPanel({ people }: { people: WagePerson[] }) {
  const [by, setBy] = useState<GroupBy>('department');
  const stats = useMemo(
    () => statsOf(people.map(wageOf).filter((v): v is number => v !== null)),
    [people],
  );
  const groups = useMemo(
    () => groupRows(people, by).filter((g) => g.wages.count > 0),
    [people, by],
  );
  const columns = useMemo(() => groupColumns(by), [by]);
  const chart = useMemo(
    () =>
      groups
        .map((g) => ({ name: g.name, median: g.wages.median ?? 0, count: g.wages.count }))
        .sort((a, b) => b.median - a.median)
        .slice(0, 15),
    [groups],
  );

  return (
    <Stack gap="md">
      <KpiGrid minWidth={170}>
        <KpiTile
          id="kpi-total"
          label="Aylık Net Toplam"
          icon="fas fa-coins"
          value={money(stats.count ? stats.total : null)}
          hint={`${stats.count} kişi`}
        />
        <KpiTile label="Ortalama" value={money(stats.average)} />
        <KpiTile
          id="kpi-median"
          label="Medyan"
          value={money(stats.median)}
          hint="Yarısı bunun altında"
        />
        <KpiTile label="En Düşük" value={money(stats.min)} />
        <KpiTile label="En Yüksek" value={money(stats.max)} />
      </KpiGrid>

      <Panel
        title="Medyan Net Ücret"
        icon="fas fa-chart-bar"
        actions={
          <SegmentedControl
            size="xs"
            aria-label="Dağılım"
            value={by}
            onChange={(value) => setBy(value as GroupBy)}
            data={[
              { value: 'department', label: 'Bölüm' },
              { value: 'position', label: 'Pozisyon' },
            ]}
          />
        }
      >
        <BarsChart
          label="Medyan net ücret"
          data={chart}
          categoryKey="name"
          categoryLabel={by === 'department' ? 'Bölüm' : 'Pozisyon'}
          series={[{ key: 'median', label: 'Medyan', color: ACCENT }]}
          horizontal
          categoryWidth={190}
          height={Math.max(140, chart.length * 34 + 40)}
          format={money}
          valueLabels
          tooltipNote={(row) => `${row.count} kişi`}
          note={
            groups.length > chart.length
              ? `En yüksek ${chart.length} grup; tamamı tabloda`
              : undefined
          }
        />
      </Panel>

      <DataTable
        columnsKey="hr-wage-groups"
        title={by === 'department' ? 'Bölümlere Göre' : 'Pozisyonlara Göre'}
        icon="fas fa-sitemap"
        data={groups}
        columns={columns}
        getRowId={(row) => row.key}
        sortable
        defaultSort={{ sortBy: 'total', sortDir: 'desc' }}
        pagination={PAGE}
        emptyMessage="Ücret kaydı yok"
        exportable={{ fileName: 'ucret-dagilimi' }}
      />

      <DataTable
        columnsKey="hr-wage-people"
        title="Çalışan Ücretleri"
        icon="fas fa-users"
        data={people}
        columns={personColumns}
        getRowId={(row) => String(row.id)}
        sortable
        pagination={PAGE}
        emptyMessage="Çalışan bulunamadı"
        exportable={{ fileName: 'calisan-ucretleri' }}
      />
    </Stack>
  );
}
