import { Alert, Skeleton, Stack, Tabs, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  wageReportQueryOptions,
  type ReportEmployee,
  type WagePerson,
} from '@/api/human_resources/wageReport';
import { hasRouteAccess } from '@/auth/accessControl';
import { AppLink } from '@/shell/AppLink';
import {
  errorMessage,
  FaIcon,
  FilterBar,
  PageHeader,
  Panel,
  useUrlFilters,
  type FilterConfig,
} from '@/ui';
import { issueLink, USERS } from '../../dataQuality';
import { RaisesPanel } from './RaisesPanel';
import { StaffPanel } from './StaffPanel';
import { WagesPanel } from './WagesPanel';
import { coverageOf, departmentKey, departmentName, positionName } from './wageReport';

type FilterKeys = 'q' | 'department' | 'position' | 'wage';
const DEFAULTS = { tab: 'wages', q: '', department: '', position: '', wage: '' };

const EMPTY: WagePerson[] = [];
const fold = (text: string) => text.toLocaleLowerCase('tr-TR');

const unique = (rows: readonly ReportEmployee[], pick: (row: ReportEmployee) => string) => [
  ...new Set(rows.map(pick)),
];

/**
 * Ücret ve Personel Analizi: net wages, raises and head count, for HR
 * (manage_hr). The filters above the tabs narrow every figure below them.
 */
export function WageReportPage() {
  const report = useQuery(wageReportQueryOptions());
  const { values, apply } = useUrlFilters(DEFAULTS);
  const all = report.data?.people ?? EMPTY;
  const coverage = useMemo(() => coverageOf(all), [all]);

  const filterConfig = useMemo<FilterConfig<FilterKeys>[]>(
    () => [
      { type: 'text', key: 'q', label: 'Çalışan', placeholder: 'Ad, kullanıcı adı, personel kodu' },
      {
        type: 'select',
        key: 'department',
        label: 'Bölüm',
        placeholder: 'Tümü',
        options: unique(all, departmentKey)
          .map((value) => ({ value, label: departmentName(value) }))
          .sort((a, b) => a.label.localeCompare(b.label, 'tr')),
      },
      {
        type: 'select',
        key: 'position',
        label: 'Pozisyon',
        placeholder: 'Tümü',
        options: unique(
          values.department ? all.filter((p) => departmentKey(p) === values.department) : all,
          positionName,
        )
          .sort((a, b) => a.localeCompare(b, 'tr'))
          .map((value) => ({ value, label: value })),
      },
      {
        type: 'select',
        key: 'wage',
        label: 'Ücret Kaydı',
        placeholder: 'Tümü',
        searchable: false,
        options: [
          { value: 'yes', label: 'Kayıtlı' },
          { value: 'missing', label: 'Eksik' },
          { value: 'open', label: 'Henüz girilmeyen bölümler' },
        ],
      },
    ],
    [all, values.department],
  );

  const matches = useMemo(() => {
    const q = fold(values.q.trim());
    return (row: ReportEmployee) =>
      (!q ||
        [row.full_name, row.username, row.personel_kodu].some((t) => t && fold(t).includes(q))) &&
      (!values.department || departmentKey(row) === values.department) &&
      (!values.position || positionName(row) === values.position);
  }, [values.q, values.department, values.position]);

  const people = useMemo(
    () =>
      all.filter((p) => {
        if (!matches(p)) return false;
        if (values.wage === 'yes') return p.wage !== null;
        const open = coverage.openKeys.has(departmentKey(p));
        if (values.wage === 'missing') return p.wage === null && !open;
        if (values.wage === 'open') return p.wage === null && open;
        return true;
      }),
    [all, matches, values.wage, coverage],
  );
  const leavers = useMemo(
    () => (values.wage ? [] : (report.data?.leavers ?? []).filter(matches)),
    [report.data, matches, values.wage],
  );
  const filtered = Boolean(values.q || values.department || values.position || values.wage);
  const paid = all.filter((p) => p.wage !== null).length;
  const figure = (value: number) => (report.data ? value.toLocaleString('tr-TR') : '–');

  return (
    <>
      <PageHeader
        title="Ücret ve Personel Analizi"
        subtitle="Net ücretler, zamlar ve personel yapısı"
        backTo="/human_resources"
        stats={[
          { id: 'people-count', label: 'Aktif Çalışan', value: figure(all.length) },
          { id: 'paid-count', label: 'Ücreti Kayıtlı', value: figure(paid) },
          { id: 'missing-count', label: 'Ücreti Eksik', value: figure(coverage.missing) },
        ]}
      />

      {report.isError ? (
        <Alert color="red" title="Rapor yüklenemedi" icon={<FaIcon icon="fas fa-circle-xmark" />}>
          {errorMessage(report.error)}
        </Alert>
      ) : report.isPending ? (
        <Stack gap="md" data-testid="report-loading">
          <Skeleton height={56} />
          <Skeleton height={110} />
          <Skeleton height={320} />
        </Stack>
      ) : (
        <Stack gap="md">
          <Alert
            color="gray"
            icon={<FaIcon icon="fas fa-circle-info" />}
            data-testid="wage-scope"
            title="Tutarlar net aylık ücrettir; SGK ve diğer işveren maliyetleri dahil değildir"
          >
            {coverage.open.length ? (
              <Text size="sm">
                Ofis ücretleri henüz girilmedi, toplamlar üretimi gösterir. Ücreti girilmeyen
                bölümler: {coverage.open.map((o) => `${o.name} (${o.people})`).join(', ')}.
              </Text>
            ) : null}
            {coverage.missing ? (
              <Text size="sm">
                Diğer bölümlerde {coverage.missing} kişinin ücreti eksik.{' '}
                {hasRouteAccess(USERS) ? (
                  <AppLink to={issueLink('missing_wage')}>Çalışanlar sayfasında tamamlayın</AppLink>
                ) : null}
              </Text>
            ) : null}
          </Alert>

          <Panel>
            <FilterBar
              inline
              filters={filterConfig}
              values={{
                q: values.q,
                department: values.department,
                position: values.position,
                wage: values.wage,
              }}
              onApply={(next) =>
                apply(
                  // A position belongs to one department: a new department drops it.
                  next.department !== values.department ? { ...next, position: '' } : next,
                )
              }
              onClear={() => apply({ q: '', department: '', position: '', wage: '' })}
            />
          </Panel>

          <Tabs
            value={values.tab}
            onChange={(tab) => apply({ tab: tab ?? 'wages' })}
            keepMounted={false}
          >
            <Tabs.List mb="md">
              <Tabs.Tab value="wages" leftSection={<FaIcon icon="fas fa-money-bill-wave" />}>
                Ücretler
              </Tabs.Tab>
              <Tabs.Tab value="raises" leftSection={<FaIcon icon="fas fa-arrow-trend-up" />}>
                Zamlar
              </Tabs.Tab>
              <Tabs.Tab value="staff" leftSection={<FaIcon icon="fas fa-users" />}>
                Personel
              </Tabs.Tab>
            </Tabs.List>
            <Tabs.Panel value="wages">
              <WagesPanel people={people} />
            </Tabs.Panel>
            <Tabs.Panel value="raises">
              <RaisesPanel people={people} asOf={report.data.as_of} />
            </Tabs.Panel>
            <Tabs.Panel value="staff">
              <StaffPanel
                people={people}
                leavers={leavers}
                undatedLeavers={filtered ? null : report.data.undated_leavers}
                asOf={report.data.as_of}
              />
            </Tabs.Panel>
          </Tabs>
        </Stack>
      )}
    </>
  );
}
