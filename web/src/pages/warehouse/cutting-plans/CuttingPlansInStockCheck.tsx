import { Alert, Anchor, Badge, Button, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  cuttingPlanHref,
  cuttingPlanQueueQueryOptions,
  type PlanRow,
} from '@/api/manufacturing/cuttingPlans';
import { formatDateTime } from '@/lib/format';
import { DataTable, FaIcon, type DataTableColumn } from '@/ui';
import { planState } from './PlanDetailModal';
import { barsText } from './planCells';

// Lineer Kesim plans planning confirmed that wait for the warehouse's stock
// check (Depo onayı, backend linear_cutting.plans.review). Their planning
// request is made only when the warehouse approves (2026-12-18), so until then
// they are not on any request list: this table shows them on planning's
// Departman Talepleri and on Depo › Stok Kontrolü, next to the ordinary stock
// checks (Birhan, 2026-12-21).

/** The plans waiting for the warehouse's stock check (the Kesim Planı Çıkışı review list). */
export function useCuttingPlansInStockCheck(enabled = true) {
  return useQuery({ ...cuttingPlanQueueQueryOptions('review'), enabled });
}

/** Where the plan opens: planning's Lineer Kesim page, or the warehouse's Kesim Planı Çıkışı. */
export type CuttingPlanLink = 'planning' | 'warehouse';

const WAREHOUSE_HREF = '/warehouse/cutting-plans';

/** A revision waits with only its changes (the counts are the approved plan's). */
function stateText(r: PlanRow) {
  return r.revision
    ? `Revizyon ${r.revision.number} depo onayında · ${r.revision.changes.length} değişiklik`
    : 'Depo stok kontrolünde';
}

function columns(link: CuttingPlanLink): DataTableColumn<PlanRow>[] {
  return [
    {
      key: 'key',
      header: 'Kesim Planı',
      render: (r) => (
        <div>
          <Anchor
            component={Link}
            to={link === 'planning' ? cuttingPlanHref(r.key) : WAREHOUSE_HREF}
            size="sm"
            fw={600}
          >
            {r.key}
          </Anchor>
          <Text size="xs" c="dimmed">
            {r.title}
          </Text>
        </div>
      ),
      exportValue: (r) => `${r.key} ${r.title}`,
    },
    {
      key: 'jobs',
      header: 'İşler',
      render: (r) => r.jobs.join(', ') || '-',
      exportValue: (r) => r.jobs.join(', '),
    },
    {
      key: 'from_stock',
      header: 'Stoktan',
      render: (r) => barsText(planState(r).fromStock),
      exportValue: (r) => planState(r).fromStock,
    },
    {
      key: 'to_buy',
      header: 'Satın alınacak',
      render: (r) => barsText(planState(r).toBuy),
      exportValue: (r) => planState(r).toBuy,
    },
    {
      key: 'state',
      header: 'Durum',
      render: (r) => (
        <Badge color="orange" variant="light" tt="none">
          {stateText(r)}
        </Badge>
      ),
      exportValue: stateText,
    },
    { key: 'confirmed_by', header: 'Planlayan', render: (r) => r.confirmed_by || '-' },
    {
      key: 'confirmed_at',
      header: 'Plan onayı',
      render: (r) => (r.confirmed_at ? formatDateTime(r.confirmed_at) : '-'),
      exportValue: (r) => r.confirmed_at ?? '',
    },
  ];
}

export function CuttingPlansInStockCheck({
  rows,
  loading,
  error,
  link,
  onRefresh,
}: {
  rows: PlanRow[];
  loading: boolean;
  error?: boolean;
  link: CuttingPlanLink;
  onRefresh?: () => void;
}) {
  if (error) return <Alert color="red">Stok kontrolündeki kesim planları yüklenemedi.</Alert>;
  return (
    <DataTable
      columnsKey={`cutting-plans-in-stock-check-${link}`}
      title="Stok Kontrolündeki Kesim Planları"
      icon="fas fa-ruler-horizontal"
      toolbar={
        link === 'warehouse' ? (
          <Button
            component={Link}
            to={WAREHOUSE_HREF}
            size="xs"
            variant="default"
            leftSection={<FaIcon icon="fas fa-check" />}
          >
            Kesim Planı Çıkışı'nda onayla
          </Button>
        ) : undefined
      }
      data={rows}
      columns={columns(link)}
      getRowId={(r) => r.key}
      loading={loading}
      exportable={{ fileName: 'stok_kontrolundeki_kesim_planlari' }}
      emptyMessage="Depo stok kontrolünde bekleyen kesim planı yok."
      onRefresh={onRefresh}
    />
  );
}
