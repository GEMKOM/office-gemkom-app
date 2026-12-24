import { Stack, Text } from '@mantine/core';
import { useMemo } from 'react';
import type { WagePerson } from '@/api/human_resources/wageReport';
import { formatDate, toDate } from '@/lib/format';
import { DataTable, Panel, StatusBadge, type DataTableColumn } from '@/ui';
import { ACCENT, BarsChart, KpiGrid, KpiTile } from '@/ui/charts';
import { employeeColumns, PAGE } from './shared';
import {
  groupRows,
  money,
  monthsSinceRaise,
  percent,
  raiseRounds,
  STALE_MONTHS,
  statsOf,
  wageOf,
  type GroupRow,
} from './wageReport';

const pctColumn = (
  key: string,
  header: string,
  value: (row: GroupRow) => number | null,
): DataTableColumn<GroupRow> => ({
  key,
  header,
  align: 'right',
  accessor: value,
  render: (row) => percent(value(row)),
  exportFormat: '0.0"%"',
});

const groupColumns: DataTableColumn<GroupRow>[] = [
  { key: 'name', header: 'Bölüm', render: (row) => <strong>{row.name}</strong> },
  {
    key: 'count',
    header: 'Zam Kaydı Olan',
    align: 'right',
    accessor: (row) => row.raises.count,
    render: (row) => `${row.raises.count} / ${row.wages.count}`,
  },
  pctColumn('median', 'Medyan Son Zam', (row) => row.raises.median),
  pctColumn('min', 'En Düşük', (row) => row.raises.min),
  pctColumn('max', 'En Yüksek', (row) => row.raises.max),
];

const personColumns = (asOf: string): DataTableColumn<WagePerson>[] => [
  ...employeeColumns<WagePerson>(),
  {
    key: 'previous',
    header: 'Önceki Net Ücret',
    align: 'right',
    accessor: (row) => (row.previous_wage === null ? null : Number(row.previous_wage)),
    render: (row) => money(row.previous_wage === null ? null : Number(row.previous_wage)),
    exportFormat: '#,##0.00 "₺"',
  },
  {
    key: 'wage',
    header: 'Net Ücret',
    align: 'right',
    accessor: wageOf,
    render: (row) => money(wageOf(row)),
    exportFormat: '#,##0.00 "₺"',
  },
  {
    key: 'raise_pct',
    header: 'Son Zam',
    align: 'right',
    render: (row) =>
      row.raise_pct === null ? (
        '–'
      ) : row.raise_pct < 0 ? (
        <StatusBadge color="red">{percent(row.raise_pct)} düştü</StatusBadge>
      ) : (
        percent(row.raise_pct)
      ),
    exportFormat: '0.0"%"',
  },
  {
    key: 'raise_from',
    header: 'Zam Tarihi',
    render: (row) => (row.raise_from ? formatDate(row.raise_from) : '–'),
    exportValue: (row) => toDate(row.raise_from),
  },
  {
    key: 'months',
    header: 'Zamsız Geçen Ay',
    align: 'right',
    accessor: (row) => monthsSinceRaise(row, asOf),
    render: (row) => {
      const months = monthsSinceRaise(row, asOf);
      if (months === null) return '–';
      return months >= STALE_MONTHS ? (
        <StatusBadge color="orange">{months} ay</StatusBadge>
      ) : (
        months
      );
    },
  },
];

/** Zamlar: when the wages changed and by how much, and who has waited longest. */
export function RaisesPanel({ people, asOf }: { people: WagePerson[]; asOf: string }) {
  const paid = useMemo(() => people.filter((p) => p.wage !== null), [people]);
  const rounds = useMemo(() => raiseRounds(paid), [paid]);
  const groups = useMemo(
    () => groupRows(paid, 'department').filter((g) => g.raises.count > 0),
    [paid],
  );
  const columns = useMemo(() => personColumns(asOf), [asOf]);
  // The latest month with more than a few single raises.
  const last = rounds.filter((r) => r.people >= 5).at(-1) ?? rounds.at(-1);
  const median = statsOf(
    paid.map((p) => p.raise_pct).filter((v): v is number => v !== null),
  ).median;
  const stale = paid.filter((p) => (monthsSinceRaise(p, asOf) ?? 0) >= STALE_MONTHS).length;
  const never = paid.filter((p) => p.raise_from === null).length;
  const lower = paid.filter((p) => (p.raise_pct ?? 0) < 0).length;

  return (
    <Stack gap="md">
      <KpiGrid minWidth={200}>
        <KpiTile
          id="kpi-round"
          label="Son Zam Dönemi"
          icon="fas fa-arrow-trend-up"
          value={last ? last.label : '–'}
          hint={last ? `${last.people} kişi · medyan ${percent(last.median)}` : 'Zam kaydı yok'}
        />
        <KpiTile label="Medyan Son Zam" value={percent(median)} hint="Kişi başına son zam" />
        <KpiTile
          id="kpi-stale"
          label={`${STALE_MONTHS}+ Ay Zamsız`}
          value={stale}
          hint={`${paid.length} kişiden`}
        />
        <KpiTile label="Zam Kaydı Yok" value={never} hint="Tek ücret kaydı var" />
        <KpiTile
          id="kpi-lower"
          label="Ücreti Düşen"
          value={lower}
          hint={lower ? 'Kaydı kontrol edin' : 'Yok'}
        />
      </KpiGrid>

      <Panel title="Zam Dönemleri" icon="fas fa-chart-column">
        <BarsChart
          label="Aylara göre medyan zam"
          data={rounds}
          categoryKey="label"
          categoryLabel="Ay"
          series={[{ key: 'median', label: 'Medyan zam', color: ACCENT }]}
          format={(v) => percent(v)}
          axisFormat={(v) => `${v}%`}
          valueLabels
          tooltipNote={(row) => `${row.people} kişi`}
          empty={rounds.length ? undefined : 'Zam kaydı yok'}
          note={
            rounds.length
              ? `Kişi sayısı: ${rounds.map((r) => `${r.label} ${r.people}`).join(' · ')}`
              : undefined
          }
        />
      </Panel>

      <DataTable
        columnsKey="hr-raise-groups"
        title="Bölümlere Göre Son Zam"
        icon="fas fa-sitemap"
        data={groups}
        columns={groupColumns}
        getRowId={(row) => row.key}
        sortable
        defaultSort={{ sortBy: 'median', sortDir: 'desc' }}
        pagination={PAGE}
        emptyMessage="Zam kaydı yok"
        exportable={{ fileName: 'bolum-zamlari' }}
      />

      <DataTable
        columnsKey="hr-raise-people"
        title="Çalışan Zamları"
        icon="fas fa-users"
        data={paid}
        columns={columns}
        getRowId={(row) => String(row.id)}
        sortable
        defaultSort={{ sortBy: 'months', sortDir: 'desc' }}
        pagination={PAGE}
        emptyMessage={<Text size="sm">Ücret kaydı olan çalışan yok</Text>}
        exportable={{ fileName: 'calisan-zamlari' }}
      />
    </Stack>
  );
}
