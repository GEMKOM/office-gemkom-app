import { useMemo } from 'react';
import type { Cell, GroupsResult, RowsResult, RunResult } from '@/api/customReports';
import { DataTable, type DataTableColumn } from '@/ui';
import { exportValue, formatCell, sortValue } from './format';

type Row = Record<string, Cell>;

const NUMERIC = new Set(['number']);

/** The columns of a run, for the table and the Excel file. */
export function resultColumns(result: RunResult): DataTableColumn<Row>[] {
  if (result.mode === 'rows') {
    return result.columns.map((c) => ({
      key: c.key,
      header: c.label,
      exportHeader: c.label,
      accessor: (row: Row) => sortValue(row[c.key] ?? null),
      render: (row: Row) => formatCell(row[c.key] ?? null, c.type),
      exportValue: (row: Row) => exportValue(row[c.key] ?? null, c.type),
      align: NUMERIC.has(c.type) ? 'right' : 'left',
      maxWidth: c.type === 'text' ? 'clamp(160px, 22vw, 360px)' : undefined,
    }));
  }
  return [
    ...result.dimensions.map<DataTableColumn<Row>>((d) => ({
      key: d.key,
      header: d.label,
      exportHeader: d.label,
      accessor: (row: Row) => sortValue(row[d.key] ?? null),
      render: (row: Row) => {
        const value = row[d.key] ?? null;
        return value === null || value === '' ? '(boş)' : formatCell(value, d.type, d.bucket);
      },
      exportValue: (row: Row) => exportValue(row[d.key] ?? null, d.type, d.bucket),
      maxWidth: 'clamp(160px, 26vw, 420px)',
    })),
    ...result.measures.map<DataTableColumn<Row>>((m) => ({
      key: m.key,
      header: m.unit ? `${m.label} (${m.unit})` : m.label,
      exportHeader: m.unit ? `${m.label} (${m.unit})` : m.label,
      accessor: (row: Row) => sortValue(row[m.key] ?? null),
      render: (row: Row) =>
        formatCell(row[m.key] ?? null, m.fn === 'count' || m.type === 'number' ? 'number' : m.type),
      exportValue: (row: Row) =>
        exportValue(
          row[m.key] ?? null,
          m.fn === 'count' || m.type === 'number' ? 'number' : m.type,
        ),
      align: 'right',
    })),
  ];
}

function GroupsTable({ result }: { result: GroupsResult }) {
  const columns = useMemo(() => resultColumns(result), [result]);
  if (!result.dimensions.length) return null;
  return (
    <DataTable<Row>
      data={result.groups}
      columns={columns}
      getRowId={(_, index) => String(index)}
      sortable
      pagination={
        result.groups.length > 25 ? { pageSize: 25, pageSizeOptions: [25, 50, 100, 200] } : false
      }
      emptyMessage="Bu filtrelere uyan kayıt yok."
    />
  );
}

function RowsTable({
  result,
  page,
  onPageChange,
}: {
  result: RowsResult;
  page: number;
  /** Without it (the builder's preview) there is no pager. */
  onPageChange?: (page: number) => void;
}) {
  const columns = useMemo(() => resultColumns(result), [result]);
  // Deep pages are refused by the server (they read and discard every row):
  // the pager ends where it does.
  const reachable = Math.min(result.total_matches, result.max_page * result.page_size);
  return (
    <DataTable<Row>
      data={result.rows}
      columns={columns}
      getRowId={(row, index) => String(row._id ?? index)}
      pagination={
        onPageChange && reachable > result.page_size
          ? { page, pageSize: result.page_size, total: reachable, onPageChange }
          : false
      }
      emptyMessage="Bu filtrelere uyan kayıt yok."
    />
  );
}

export function ReportTable({
  result,
  page,
  onPageChange,
}: {
  result: RunResult;
  page: number;
  onPageChange?: (page: number) => void;
}) {
  return result.mode === 'groups' ? (
    <GroupsTable result={result} />
  ) : (
    <RowsTable result={result} page={page} onPageChange={onPageChange} />
  );
}
