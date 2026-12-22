import { Stack } from '@mantine/core';
import { useMemo } from 'react';
import type { Leaver, WagePerson } from '@/api/human_resources/wageReport';
import { formatDate, formatNumber, toDate } from '@/lib/format';
import { DataTable, Panel, type DataTableColumn } from '@/ui';
import { ACCENT, BarsChart, DashCell, DashGrid, GRAPHITE, KpiGrid, KpiTile } from '@/ui/charts';
import { employeeColumns, PAGE } from './shared';
import {
  AGE_BANDS,
  bands,
  departmentKey,
  departmentName,
  inLastYear,
  movementByYear,
  statsOf,
  TENURE_BANDS,
  yearsSince,
} from './wageReport';

const years = (value: number | null, decimals = 1) =>
  value === null ? '–' : `${formatNumber(value, decimals)} yıl`;

const dateColumn = <T,>(
  key: string,
  header: string,
  value: (row: T) => string | null,
): DataTableColumn<T> => ({
  key,
  header,
  accessor: value,
  render: (row) => (value(row) ? formatDate(value(row)) : '–'),
  exportValue: (row) => toDate(value(row)),
});

const personColumns = (asOf: string): DataTableColumn<WagePerson>[] => [
  ...employeeColumns<WagePerson>(),
  dateColumn('hire_date', 'İşe Giriş', (row) => row.hire_date),
  {
    key: 'tenure',
    header: 'Kıdem',
    align: 'right',
    accessor: (row) => yearsSince(row.hire_date, asOf),
    render: (row) => years(yearsSince(row.hire_date, asOf)),
    exportFormat: '0.0',
  },
  {
    key: 'age',
    header: 'Yaş',
    align: 'right',
    accessor: (row) => {
      const age = yearsSince(row.birth_date, asOf);
      return age === null ? null : Math.floor(age);
    },
  },
];

const leaverColumns: DataTableColumn<Leaver>[] = [
  ...employeeColumns<Leaver>(),
  dateColumn('hire_date', 'İşe Giriş', (row) => row.hire_date),
  dateColumn('leave_date', 'Ayrılış', (row) => row.leave_date),
  {
    key: 'tenure',
    header: 'Çalışma Süresi',
    align: 'right',
    accessor: (row) => yearsSince(row.hire_date, row.leave_date),
    render: (row) => years(yearsSince(row.hire_date, row.leave_date)),
    exportFormat: '0.0',
  },
];

function BandChart({
  title,
  icon,
  data,
}: {
  title: string;
  icon: string;
  data: { label: string; people: number }[];
}) {
  return (
    <Panel title={title} icon={icon}>
      <BarsChart
        label={title}
        data={data}
        categoryKey="label"
        categoryLabel="Yıl"
        series={[{ key: 'people', label: 'Kişi', color: ACCENT }]}
        height={220}
        valueLabels
      />
    </Panel>
  );
}

/** Personel: head count, length of service, age, and who joined and left. */
export function StaffPanel({
  people,
  leavers,
  undatedLeavers,
  asOf,
}: {
  people: WagePerson[];
  leavers: Leaver[];
  /** Null while a filter is on: the count is for the whole company. */
  undatedLeavers: number | null;
  asOf: string;
}) {
  const tenures = useMemo(() => people.map((p) => yearsSince(p.hire_date, asOf)), [people, asOf]);
  const ages = useMemo(() => people.map((p) => yearsSince(p.birth_date, asOf)), [people, asOf]);
  const known = (values: (number | null)[]) => statsOf(values.filter((v) => v !== null));
  const tenure = known(tenures);
  const age = known(ages);
  const joined = [...people, ...leavers].filter((p) => inLastYear(p.hire_date, asOf)).length;
  const left = leavers.filter((p) => inLastYear(p.leave_date, asOf)).length;

  const departments = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of people) counts.set(departmentKey(p), (counts.get(departmentKey(p)) ?? 0) + 1);
    return [...counts]
      .map(([key, count]) => ({ name: departmentName(key), people: count }))
      .sort((a, b) => b.people - a.people);
  }, [people]);
  const movement = useMemo(() => movementByYear(people, leavers, asOf), [people, leavers, asOf]);
  const columns = useMemo(() => personColumns(asOf), [asOf]);

  return (
    <Stack gap="md">
      <KpiGrid minWidth={190}>
        <KpiTile
          id="kpi-people"
          label="Aktif Çalışan"
          icon="fas fa-users"
          value={people.length}
          hint="Aktif hesaplar"
        />
        <KpiTile
          id="kpi-tenure"
          label="Ortalama Kıdem"
          value={years(tenure.average)}
          hint={`İşe giriş tarihi olan ${tenure.count} / ${people.length} kişi`}
        />
        <KpiTile
          label="Ortalama Yaş"
          value={age.average === null ? '–' : formatNumber(age.average, 0)}
          hint={`Doğum tarihi olan ${age.count} / ${people.length} kişi`}
        />
        <KpiTile label="İşe Giren" value={joined} hint="Son 12 ay, tarihi girilenler" />
        <KpiTile
          id="kpi-left"
          label="Ayrılan"
          value={left}
          hint={
            undatedLeavers
              ? `Son 12 ay · ${undatedLeavers} kişinin ayrılış tarihi yok`
              : 'Son 12 ay, tarihi girilenler'
          }
        />
      </KpiGrid>

      <DashGrid>
        <DashCell span={6}>
          <Panel title="Bölümlere Göre Çalışan" icon="fas fa-sitemap">
            <BarsChart
              label="Bölümlere göre çalışan sayısı"
              data={departments}
              categoryKey="name"
              categoryLabel="Bölüm"
              series={[{ key: 'people', label: 'Kişi', color: ACCENT }]}
              horizontal
              height={Math.max(160, departments.length * 30 + 40)}
              valueLabels
            />
          </Panel>
        </DashCell>
        <DashCell span={6}>
          <Panel title="Yıllara Göre Giren ve Ayrılan" icon="fas fa-right-left">
            <BarsChart
              label="Yıllara göre giren ve ayrılan"
              data={movement}
              categoryKey="year"
              categoryLabel="Yıl"
              series={[
                { key: 'joined', label: 'Giren', color: ACCENT },
                { key: 'left', label: 'Ayrılan', color: GRAPHITE },
              ]}
              height={Math.max(260, departments.length * 30 + 20)}
              note="Ayrılış tarihleri Aralık 2026'dan itibaren kaydediliyor"
            />
          </Panel>
        </DashCell>
        <DashCell span={6}>
          <BandChart
            title="Kıdem (yıl)"
            icon="fas fa-hourglass-half"
            data={bands(tenures, TENURE_BANDS)}
          />
        </DashCell>
        <DashCell span={6}>
          <BandChart title="Yaş" icon="fas fa-cake-candles" data={bands(ages, AGE_BANDS)} />
        </DashCell>
      </DashGrid>

      <DataTable
        columnsKey="hr-staff-people"
        title="Çalışanlar"
        icon="fas fa-users"
        data={people}
        columns={columns}
        getRowId={(row) => String(row.id)}
        sortable
        pagination={PAGE}
        emptyMessage="Çalışan bulunamadı"
        exportable={{ fileName: 'personel-listesi' }}
      />

      <DataTable
        columnsKey="hr-staff-leavers"
        title="Ayrılanlar"
        icon="fas fa-door-open"
        data={leavers}
        columns={leaverColumns}
        getRowId={(row) => String(row.id)}
        sortable
        pagination={PAGE}
        emptyMessage="Ayrılış tarihi girilmiş kimse yok"
        exportable={{ fileName: 'ayrilanlar' }}
      />
    </Stack>
  );
}
