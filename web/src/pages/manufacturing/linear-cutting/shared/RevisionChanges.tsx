import { Badge, Table, Text } from '@mantine/core';
import { cutPartsText, type PlanRevisionChange } from '@/api/manufacturing/cuttingPlans';

// What a cutting plan's revision changes (Planı Revize Et), one row per
// differing bar: planning sees it before sending, the warehouse approves it.

const KIND: Record<PlanRevisionChange['kind'], { label: string; color: string }> = {
  added: { label: 'Eklendi', color: 'teal' },
  removed: { label: 'Çıkarıldı', color: 'red' },
  changed: { label: 'Değişti', color: 'orange' },
};

/** "Satın alınacak", "Stoktan · Hammadde · R-03". */
function sourceText(c: PlanRevisionChange) {
  if (c.source === 'buy') return 'Satın alınacak';
  return c.place ? `Stoktan · ${c.place}` : 'Stoktan';
}

function Parts({ change }: { change: PlanRevisionChange }) {
  const before = cutPartsText(change.old_specs);
  const after = cutPartsText(change.new_specs);
  if (change.kind === 'added') return <>{after || '-'}</>;
  if (change.kind === 'removed') return <>{before || '-'}</>;
  if (before === after) return <>{after || '-'}</>;
  return (
    <>
      <Text span size="sm" c="dimmed" td="line-through" display="block">
        {before || '-'}
      </Text>
      <span>{after || '-'}</span>
    </>
  );
}

export function RevisionChanges({ changes }: { changes: readonly PlanRevisionChange[] }) {
  if (!changes.length) return <Text c="dimmed">Onaylı plandan farkı yok.</Text>;
  return (
    <Table.ScrollContainer minWidth={640}>
      <Table withTableBorder fz="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th w={96}>Değişiklik</Table.Th>
            <Table.Th>Malzeme</Table.Th>
            <Table.Th>Boy</Table.Th>
            <Table.Th>Kaynak</Table.Th>
            <Table.Th>İş No</Table.Th>
            <Table.Th ta="right">Önce</Table.Th>
            <Table.Th ta="right">Sonra</Table.Th>
            <Table.Th>Parçalar</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {changes.map((c, i) => (
            <Table.Tr key={`${c.source}-${c.item_id}-${c.length_mm}-${c.job_no}-${i}`}>
              <Table.Td>
                <Badge color={KIND[c.kind].color} variant="light" tt="none" miw="max-content">
                  {KIND[c.kind].label}
                </Badge>
              </Table.Td>
              <Table.Td>
                <Text size="sm" fw={600}>
                  {c.item_code}
                </Text>
                <Text size="xs" c="dimmed">
                  {c.item_name}
                </Text>
              </Table.Td>
              <Table.Td style={{ whiteSpace: 'nowrap' }}>{c.length_label}</Table.Td>
              <Table.Td>{sourceText(c)}</Table.Td>
              <Table.Td>{c.job_no || '-'}</Table.Td>
              <Table.Td ta="right">{c.old_count}</Table.Td>
              <Table.Td ta="right" fw={600}>
                {c.new_count}
              </Table.Td>
              <Table.Td>
                <Parts change={c} />
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
