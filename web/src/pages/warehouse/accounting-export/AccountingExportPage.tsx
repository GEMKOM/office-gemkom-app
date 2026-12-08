import { Button, Group, Select, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { isApiError } from '@/api/client';
import { accountingExportQueryOptions } from '@/api/accounting/subcontractingStatements';
import { DataTable, FaIcon, PageHeader, useUrlFilters, type DataTableColumn } from '@/ui';
import { exportFileName, toDeductionRow, TURKISH_MONTHS, type DeductionRow } from './deductionRows';

// Hakediş ve Boya Düşüşleri — a temporary page while accounting still books
// subcontractor work and paint in Mikro (port of blue-app
// warehouse/accounting-export, removed when the saha app went to React).

const MONTH_OPTIONS = TURKISH_MONTHS.map((label, i) => ({ value: String(i + 1), label }));
const EMPTY_ROWS: DeductionRow[] = [];
const URL_DEFAULTS = { year: '', month: '' };
const TR_2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const COLUMNS: DataTableColumn<DeductionRow>[] = [
  { key: 'stock_code', header: 'Stok Kodu', sortable: true },
  { key: 'sabit', header: 'Sabit' },
  {
    key: 'amount',
    header: 'Miktar',
    sortable: true,
    align: 'right',
    render: (row) => TR_2.format(row.amount),
    exportFormat: '0.00',
  },
  { key: 'bosluk', header: 'Boşluk-1' },
  { key: 'job_no', header: 'İş Kodu', sortable: true },
  { key: 'depo', header: 'Depo', exportFormat: '0' },
];

function errorText(error: unknown): string {
  if (isApiError(error)) {
    const data = error.data as Record<string, unknown> | undefined;
    const detail = data && typeof data === 'object' ? data.detail || data.error : undefined;
    return detail ? String(detail) : `HTTP ${error.status}`;
  }
  return error instanceof Error ? error.message : String(error);
}

const validYear = (year: number) => Number.isInteger(year) && year >= 2000 && year <= 2100;
const validMonth = (month: number) => Number.isInteger(month) && month >= 1 && month <= 12;

export function AccountingExportPage() {
  const queryClient = useQueryClient();
  // The loaded month lives in the URL, so a reload shows it again.
  const { values, apply } = useUrlFilters(URL_DEFAULTS);
  const loadedYear = Number(values.year);
  const loadedMonth = Number(values.month);
  const hasLoad = validYear(loadedYear) && validMonth(loadedMonth);

  const now = new Date();
  const [yearInput, setYearInput] = useState(() => values.year || String(now.getFullYear()));
  const [monthInput, setMonthInput] = useState(() => values.month || String(now.getMonth() + 1));
  const [message, setMessage] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const query = useQuery({
    ...accountingExportQueryOptions(loadedYear, loadedMonth, { distribute: true }),
    enabled: hasLoad,
  });
  const rows = useMemo(
    () => (hasLoad && query.data && !query.isError ? query.data.map(toDeductionRow) : EMPTY_ROWS),
    [hasLoad, query.data, query.isError],
  );

  const loading = hasLoad && query.isFetching;
  const status =
    message ??
    (!hasLoad
      ? ''
      : query.isFetching
        ? 'Yükleniyor...'
        : query.isError
          ? errorText(query.error)
          : query.isSuccess
            ? `${rows.length} kayıt yüklendi.`
            : '');

  const load = () => {
    const year = Number(yearInput);
    const month = Number(monthInput);
    if (!validYear(year)) {
      setMessage('Geçersiz yıl');
      return;
    }
    if (!validMonth(month)) {
      setMessage('Geçersiz ay');
      return;
    }
    setMessage(null);
    if (year === loadedYear && month === loadedMonth) void query.refetch();
    else apply({ year: String(year), month: String(month) });
  };

  const download = async () => {
    if (!hasLoad || rows.length === 0) {
      setMessage('Önce verileri yükleyin.');
      return;
    }
    setDownloading(true);
    try {
      const fresh = await queryClient.fetchQuery(
        accountingExportQueryOptions(loadedYear, loadedMonth, { distribute: true }),
      );
      const { exportToExcel } = await import('@/ui/DataTable/exportExcel');
      await exportToExcel(fresh.map(toDeductionRow), COLUMNS, {
        fileName: exportFileName(loadedYear, loadedMonth),
      });
      setMessage(null);
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Hakediş ve Boya Düşüşleri"
        subtitle="Onaylı hakedişler ve ayın boyası, iş iş; Mikro'ya aktarılacak Excel"
        icon="file-excel"
        backTo="/warehouse/"
        stats={[
          {
            id: 'rows-count',
            label: 'Kayıt',
            value: hasLoad && query.isSuccess ? rows.length.toLocaleString('tr-TR') : '–',
          },
        ]}
      />

      <DataTable
        columnsKey="warehouse-accounting-export"
        title="Sonuçlar"
        icon="fas fa-table"
        filters={
          <Group gap="xs" wrap="wrap" align="center">
            <Text size="sm" c="dimmed" component="label" htmlFor="year-input">
              Yıl
            </Text>
            <TextInput
              id="year-input"
              size="xs"
              w={90}
              type="number"
              min={2000}
              max={2100}
              step={1}
              value={yearInput}
              onChange={(e) => setYearInput(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') load();
              }}
            />
            <Select
              size="xs"
              w={120}
              aria-label="Ay"
              data={MONTH_OPTIONS}
              value={monthInput}
              onChange={(next) => setMonthInput(next ?? '')}
              allowDeselect={false}
              searchable={false}
            />
            <Button
              size="xs"
              onClick={load}
              disabled={loading || downloading}
              leftSection={<FaIcon icon="fas fa-search" />}
            >
              Getir
            </Button>
            {status ? (
              <Text
                size="xs"
                c={query.isError && !message ? 'red' : 'dimmed'}
                data-testid="status-text"
              >
                {status}
              </Text>
            ) : null}
          </Group>
        }
        toolbar={
          <Button
            size="xs"
            color="green"
            onClick={() => void download()}
            loading={downloading}
            disabled={loading || rows.length === 0}
            leftSection={<FaIcon icon="fas fa-file-excel" />}
          >
            Excel Dışa Aktar
          </Button>
        }
        data={rows}
        columns={COLUMNS}
        getRowId={(_row, index) => String(index)}
        loading={loading}
        emptyMessage='Yıl ve ay seçip "Getir" ile verileri yükleyin.'
      />
    </>
  );
}
