import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Table,
  Text,
} from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  cuttingPlanKeys,
  cuttingPlanQueueQueryOptions,
  handOutCuttingPlan,
  type PlanRow,
} from '@/api/manufacturing/cuttingPlans';
import { formatDateTime } from '@/lib/format';
import { confirm, FaIcon, notify, PageHeader, Panel } from '@/ui';

// Depo → Kesim Planı Çıkışı (backend linear_cutting/plans.py hand_out): the
// warehouse hands a Lineer Kesim cutting plan's bars to the workshop. At that
// moment the plan counts as cut: the bars leave stock, usable remnants go back
// into Hammadde and each job is charged its cut length and share of the loss.

function PlanCard({ row, onDone }: { row: PlanRow; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const readiness = row.readiness;
  const handOut = async () => {
    const ok = await confirm({
      title: 'Kesim Planını İmalata Ver',
      message:
        `${row.key} planının ${readiness?.bars ?? ''} boyu stoktan düşülecek; kullanılabilir artıklar ` +
        "Hammadde'ye girecek. Bu işlem geri alınamaz.",
      confirmLabel: 'Evet, İmalata Ver',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await handOutCuttingPlan(row.key);
      notify.success(`${row.key} imalata verildi.`);
      onDone();
    } catch (e) {
      notify.error(e, { fallback: 'Çıkış yapılamadı.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel
      title={`${row.key} · ${row.title}`}
      icon="fas fa-ruler-horizontal"
      actions={
        <Button
          size="xs"
          color="green"
          leftSection={<FaIcon icon="fas fa-dolly" />}
          disabled={!readiness?.ready}
          loading={busy}
          onClick={() => void handOut()}
        >
          İmalata Ver
        </Button>
      }
    >
      <Group gap="xs" mb="xs">
        {row.jobs.map((job) => (
          <Badge key={job} variant="light" tt="none">
            {job}
          </Badge>
        ))}
        {row.planning_request_number ? (
          <Badge variant="outline" tt="none">
            Planlama Talebi {row.planning_request_number}
          </Badge>
        ) : (
          <Badge variant="outline" color="gray" tt="none">
            Stoktan karşılandı
          </Badge>
        )}
        {readiness?.ready ? (
          <Badge color="teal" variant="light" tt="none">
            Boylar depoda
          </Badge>
        ) : (
          <Badge color="orange" variant="light" tt="none">
            Boylar bekleniyor
          </Badge>
        )}
      </Group>
      {readiness ? (
        <Table withTableBorder fz="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Malzeme</Table.Th>
              <Table.Th>Boy</Table.Th>
              <Table.Th ta="right">Gereken</Table.Th>
              <Table.Th ta="right">Depoda (ayrılmış)</Table.Th>
              <Table.Th ta="right">Bekleniyor</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {readiness.items.map((i) => (
              <Table.Tr key={`${i.item_id}-${i.length_mm}`}>
                <Table.Td>
                  <Text size="sm" fw={600}>
                    {i.item_code}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {i.item_name}
                  </Text>
                </Table.Td>
                <Table.Td>{i.length_label}</Table.Td>
                <Table.Td ta="right">{i.needed}</Table.Td>
                <Table.Td ta="right">{i.ready}</Table.Td>
                <Table.Td
                  ta="right"
                  c={i.missing ? 'orange' : undefined}
                  fw={i.missing ? 600 : undefined}
                >
                  {i.missing}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      ) : null}
    </Panel>
  );
}

function DoneTable({ rows }: { rows: PlanRow[] }) {
  if (!rows.length) return <Text c="dimmed">Henüz imalata verilen kesim planı yok.</Text>;
  return (
    <Panel title="İmalata Verilen Kesim Planları" icon="fas fa-check-double">
      <Table striped withTableBorder fz="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Plan</Table.Th>
            <Table.Th>İşler</Table.Th>
            <Table.Th>Planlama Talebi</Table.Th>
            <Table.Th>Çıkış</Table.Th>
            <Table.Th>Veren</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((r) => (
            <Table.Tr key={r.key}>
              <Table.Td>
                <Text size="sm" fw={600}>
                  {r.key}
                </Text>
                <Text size="xs" c="dimmed">
                  {r.title}
                </Text>
              </Table.Td>
              <Table.Td>{r.jobs.join(', ') || '-'}</Table.Td>
              <Table.Td>{r.planning_request_number || '-'}</Table.Td>
              <Table.Td>{r.handed_out_at ? formatDateTime(r.handed_out_at) : '-'}</Table.Td>
              <Table.Td>{r.handed_out_by || '-'}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Panel>
  );
}

export function CuttingPlanHandOutPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'waiting' | 'done'>('waiting');
  const waiting = useQuery({ ...cuttingPlanQueueQueryOptions(false), enabled: tab === 'waiting' });
  const done = useQuery({ ...cuttingPlanQueueQueryOptions(true), enabled: tab === 'done' });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: cuttingPlanKeys.all });
  const list = tab === 'waiting' ? waiting : done;
  const rows = list.data?.results ?? [];

  return (
    <>
      <PageHeader
        title="Kesim Planı Çıkışı"
        subtitle="Lineer Kesim planlarının boylarını imalata verin. Verildiği anda plan kesilmiş sayılır: boylar stoktan düşer, kullanılabilir artıklar Hammadde'ye girer."
        icon="ruler-horizontal"
        backTo="/warehouse"
      />
      <Stack gap="md">
        <Group justify="space-between">
          <SegmentedControl
            value={tab}
            onChange={(v) => setTab(v as 'waiting' | 'done')}
            data={[
              { value: 'waiting', label: 'Bekleyen' },
              { value: 'done', label: 'İmalata Verilen' },
            ]}
          />
          <Button
            size="xs"
            variant="default"
            leftSection={<FaIcon icon="fas fa-sync" />}
            loading={list.isFetching}
            onClick={refresh}
          >
            Yenile
          </Button>
        </Group>
        {list.isPending ? (
          <Group justify="center" p="xl">
            <Loader />
          </Group>
        ) : list.isError ? (
          <Alert color="red">Kesim planları yüklenemedi.</Alert>
        ) : tab === 'done' ? (
          <DoneTable rows={rows} />
        ) : rows.length ? (
          rows.map((row) => <PlanCard key={row.key} row={row} onDone={refresh} />)
        ) : (
          <Text c="dimmed">İmalata verilecek onaylı kesim planı yok.</Text>
        )}
      </Stack>
    </>
  );
}
