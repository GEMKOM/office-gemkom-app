import type { ReportEmployee } from '@/api/human_resources/wageReport';
import type { DataTableColumn } from '@/ui';
import { departmentKey, departmentName, positionName } from './wageReport';

export const PAGE = { pageSize: 20 };

/** Name, department and position: the first columns of every list on the page. */
export function employeeColumns<T extends ReportEmployee>(): DataTableColumn<T>[] {
  return [
    {
      key: 'full_name',
      header: 'Çalışan',
      accessor: (row) => row.full_name,
      render: (row) => <strong>{row.full_name}</strong>,
    },
    { key: 'department', header: 'Bölüm', accessor: (row) => departmentName(departmentKey(row)) },
    { key: 'position', header: 'Pozisyon', accessor: (row) => positionName(row) },
  ];
}
