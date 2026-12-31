import { Button, Drawer, Group, SimpleGrid, Stack, Table, Text, Title } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import type { RecipeLine, RecipeReceipt } from '@/api/planning/jobRecipe';
import { hasPerm, isAdmin } from '@/auth/authService';
import { formatDate, formatDateTime } from '@/lib/format';
import { FaIcon, SizeNote, StatusBadge } from '@/ui';
import {
  DocLink,
  pieceLabel,
  qtyText,
  recipeUrls,
  SOURCE_LABELS,
  STATUS_COLORS,
} from './recipeShared';
import { UndoDeliveryModal } from './UndoDeliveryModal';

// One material line of the reçete: its quantities, every document along the
// chain with status, quantity and date, and for plates / bars the sheets and
// lots that arrived for it and what took them.

/** Who may take a Teslim Al back (the backend checks the same, as for a Mal Kabul). */
const canUndoDelivery = () => isAdmin() || hasPerm('access_warehouse');

const day = (value: string | null) => (value ? formatDate(value) : '-');

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  if (!count) return null;
  return (
    <Stack gap={4}>
      <Title order={6}>
        {title}{' '}
        <Text span c="dimmed" size="xs">
          ({count})
        </Text>
      </Title>
      <Table withTableBorder verticalSpacing={4} fz="xs">
        <Table.Tbody>{children}</Table.Tbody>
      </Table>
    </Stack>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <Stack gap={0}>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={600}>{value}</Text>
    </Stack>
  );
}

export function RecipeLineDetail({
  row,
  onClose,
}: {
  row: RecipeLine | null;
  onClose: () => void;
}) {
  const [undoing, setUndoing] = useState<RecipeReceipt | null>(null);
  return (
    <Drawer
      opened={row !== null}
      onClose={onClose}
      closeOnEscape={undoing === null}
      position="right"
      size="xl"
      title={row ? `${row.item.code || '-'} · ${row.item.name || '-'}` : ''}
    >
      {row ? <DetailBody row={row} onUndo={setUndoing} /> : null}
      {row && undoing ? (
        <UndoDeliveryModal row={row} receipt={undoing} onClose={() => setUndoing(null)} />
      ) : null}
    </Drawer>
  );
}

function DetailBody({
  row,
  onUndo,
}: {
  row: RecipeLine;
  onUndo: (receipt: RecipeReceipt) => void;
}) {
  const unit = row.item.unit;
  const undone = row.undone_receipts ?? [];
  const mayUndo = canUndoDelivery();
  return (
    <Stack gap="md">
      <Group gap="xs">
        <StatusBadge color={STATUS_COLORS[row.status]}>{row.status_label}</StatusBadge>
        <Text size="sm">İş No: {row.job_no}</Text>
        <Text size="sm" c="dimmed">
          · {SOURCE_LABELS[row.source]}
        </Text>
        {row.is_critical ? <StatusBadge color="red">Kritik</StatusBadge> : null}
      </Group>
      {row.description ? <Text size="sm">{row.description}</Text> : null}
      <SizeNote text={row.size} />

      <SimpleGrid cols={{ base: 3, sm: 6 }}>
        <Figure label="Talep" value={qtyText(row.requested_qty, unit)} />
        <Figure label="Stoktan" value={qtyText(row.from_stock_qty, unit)} />
        <Figure label="Sipariş" value={qtyText(row.ordered_qty, unit)} />
        <Figure label="Gelen" value={qtyText(row.received_qty, unit)} />
        <Figure label="Atölyeye verilen" value={qtyText(row.given_qty, unit)} />
        <Figure label="Çıkış bekleyen" value={qtyText(row.pending_pull_qty, unit)} />
      </SimpleGrid>

      <Section title="Departman Talebi" count={row.department_request ? 1 : 0}>
        {row.department_request ? (
          <Table.Tr>
            <Table.Td>
              <DocLink to={recipeUrls.departmentRequest(row.department_request.id)}>
                {row.department_request.number}
              </DocLink>
            </Table.Td>
            <Table.Td>{row.department_request.status_label}</Table.Td>
            <Table.Td>
              {row.department_request.fason_job_id ? (
                <DocLink to={recipeUrls.fasonJob(row.department_request.fason_job_id)}>
                  Fason işi
                </DocLink>
              ) : null}
            </Table.Td>
          </Table.Tr>
        ) : null}
      </Section>

      <Section title="Planlama Talebi" count={row.planning_request ? 1 : 0}>
        {row.planning_request ? (
          <Table.Tr>
            <Table.Td>
              <DocLink to={recipeUrls.planningRequest(row.planning_request.number)}>
                {row.planning_request.number}
              </DocLink>
            </Table.Td>
            <Table.Td>{row.planning_request.status_label}</Table.Td>
            <Table.Td>{qtyText(row.requested_qty, unit)}</Table.Td>
          </Table.Tr>
        ) : null}
      </Section>

      <Section title="Satın Alma Talepleri" count={row.purchase_requests.length}>
        {row.purchase_requests.map((p) => (
          <Table.Tr key={p.id}>
            <Table.Td>
              <DocLink to={recipeUrls.purchaseRequest(p.number)}>{p.number}</DocLink>
            </Table.Td>
            <Table.Td>{p.status_label}</Table.Td>
          </Table.Tr>
        ))}
      </Section>

      <Section title="Siparişler" count={row.purchase_orders.length}>
        {row.purchase_orders.map((p) => (
          <Table.Tr key={p.id}>
            <Table.Td>
              <DocLink to={recipeUrls.purchaseOrder(p.id)}>{`#${p.id}`}</DocLink>
            </Table.Td>
            <Table.Td>{p.supplier || '-'}</Table.Td>
            <Table.Td>{p.status_label}</Table.Td>
            <Table.Td>{day(p.ordered_at)}</Table.Td>
          </Table.Tr>
        ))}
      </Section>

      <Section title="Mal Kabul" count={row.receipts.length}>
        {row.receipts.map((x, i) => (
          <Table.Tr key={`${x.id}-${i}`}>
            <Table.Td>
              {x.id !== null ? (
                <DocLink to={recipeUrls.receipt(x.id)}>{x.number}</DocLink>
              ) : (
                <>
                  Teslim Al (Mal Kabul dışı)
                  {x.by ? (
                    <Text size="xs" c="dimmed">
                      {x.by}
                    </Text>
                  ) : null}
                </>
              )}
            </Table.Td>
            <Table.Td>{qtyText(x.quantity, unit)}</Table.Td>
            <Table.Td>{day(x.date)}</Table.Td>
            {mayUndo ? (
              <Table.Td ta="right">
                {x.stock === 'pieces' ? (
                  <Text size="xs" c="dimmed">
                    Parçaları stokta, geri alınamaz
                  </Text>
                ) : x.delivery_id !== undefined && row.planning_item_id !== null ? (
                  <Button
                    size="compact-xs"
                    variant="light"
                    color="red"
                    leftSection={<FaIcon icon="fas fa-undo" />}
                    onClick={() => onUndo(x)}
                  >
                    Teslimatı Geri Al
                  </Button>
                ) : null}
              </Table.Td>
            ) : null}
          </Table.Tr>
        ))}
      </Section>

      <Section title="Geri Alınan Teslimatlar" count={undone.length}>
        {undone.map((x) => (
          <Table.Tr key={x.id}>
            <Table.Td>
              {x.reason || '-'}
              <Text size="xs" c="dimmed">
                {day(x.date)} tarihli Teslim Al
              </Text>
            </Table.Td>
            <Table.Td>{qtyText(x.quantity, unit)}</Table.Td>
            <Table.Td>
              {x.undone_at ? formatDateTime(x.undone_at) : '-'}
              {x.undone_by ? ` · ${x.undone_by}` : ''}
            </Table.Td>
          </Table.Tr>
        ))}
      </Section>

      <Section title="İmalata Çıkış" count={row.pulls.length}>
        {row.pulls.map((p) => (
          <Table.Tr key={`${p.id}-${p.quantity}`}>
            <Table.Td>
              <DocLink to={recipeUrls.pull(p.number)}>{p.number}</DocLink>
            </Table.Td>
            <Table.Td>{p.destination || '-'}</Table.Td>
            <Table.Td>{p.status_label}</Table.Td>
            <Table.Td>
              {qtyText(p.quantity, unit)}
              {Number(p.returned) > 0 ? ` (iade ${qtyText(p.returned, unit)})` : ''}
            </Table.Td>
            <Table.Td>{day(p.date)}</Table.Td>
          </Table.Tr>
        ))}
      </Section>

      {row.pieces.length ? (
        <Stack gap={4}>
          <Title order={6}>
            {row.item.kind === 'boy' ? 'Boylar' : 'Saclar'}{' '}
            <Text span c="dimmed" size="xs">
              ({row.pieces.length})
            </Text>
          </Title>
          <Table withTableBorder verticalSpacing={4} fz="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Parça</Table.Th>
                <Table.Th>Kalan</Table.Th>
                <Table.Th>Nerede</Table.Th>
                <Table.Th>Geliş</Table.Th>
                <Table.Th>Kullanım</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {row.pieces.map((p) => (
                <Table.Tr key={p.id}>
                  <Table.Td>
                    <DocLink to={recipeUrls.piece(p)}>{pieceLabel(p)}</DocLink>
                    {p.heat_number ? (
                      <Text size="xs" c="dimmed">
                        Şarj {p.heat_number}
                      </Text>
                    ) : null}
                  </Table.Td>
                  <Table.Td>{p.quantity > 0 ? `${p.quantity} adet` : 'Kullanıldı'}</Table.Td>
                  <Table.Td>
                    {p.quantity > 0 ? p.place || '-' : '-'}
                    {p.quantity > 0 && p.location ? ` · ${p.location}` : ''}
                  </Table.Td>
                  <Table.Td>{p.origin_label}</Table.Td>
                  <Table.Td>
                    {p.used.length
                      ? p.used.map((u, i) => (
                          <div key={i}>
                            {u.cnc_task ? (
                              <DocLink to={recipeUrls.cncCut(u.cnc_task)}>
                                {`${u.label} ${u.cnc_task}`}
                              </DocLink>
                            ) : (
                              u.label
                            )}{' '}
                            × {u.quantity}
                            <Text span c="dimmed">
                              {' '}
                              {day(u.date)}
                            </Text>
                          </div>
                        ))
                      : '-'}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Stack>
      ) : row.item.kind ? (
        <Text size="sm" c="dimmed">
          Bu kalem için gelen {row.item.kind === 'boy' ? 'boy' : 'sac'} kaydı yok.
        </Text>
      ) : null}
    </Stack>
  );
}
