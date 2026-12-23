import { Alert, Stack, Table, Text } from '@mantine/core';
import type { ReviewKind, TrialResult } from '@/api/warehouse/counts';
import { formatDateTime, formatNumber } from '@/lib/format';
import { FaIcon } from '@/ui';

const KINDS: { kind: ReviewKind; label: string }[] = [
  { kind: 'cards', label: 'Stoklu kart' },
  { kind: 'plate', label: 'Sac (adet)' },
  { kind: 'boy', label: 'Boy (adet)' },
];

/** "12,4 saniye", "2 dk 5 sn". */
export function durationText(seconds: number): string {
  if (seconds < 60) return `${formatNumber(seconds, 1)} saniye`;
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)} dk ${whole % 60} sn`;
}

/** What a trial's İşle would have done to the stock, or what would have stopped it. */
export function TrialOutcome({ result }: { result: TrialResult }) {
  const when = `${formatDateTime(result.at)}${result.by ? ` · ${result.by}` : ''} · ${durationText(result.seconds)} sürdü`;
  if (!result.ok) {
    return (
      <Alert
        color="red"
        title="Son deneme: gerçek sayım işlenemezdi"
        icon={<FaIcon icon="fas fa-times-circle" />}
      >
        <Text size="sm">{result.error}</Text>
        <Text size="xs" c="dimmed">
          {when}
        </Text>
      </Alert>
    );
  }
  return (
    <Alert
      color="green"
      title="Son deneme: sayım sorunsuz işlenirdi"
      icon={<FaIcon icon="fas fa-check-circle" />}
    >
      <Stack gap="xs">
        <Text size="sm">Gerçek sayımda stok aşağıdaki gibi değişirdi. Hepsi geri alındı.</Text>
        <Table.ScrollContainer minWidth={560}>
          <Table withTableBorder aria-label="Deneme sonucu">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Stok</Table.Th>
                <Table.Th ta="right">Şimdi</Table.Th>
                <Table.Th ta="right">Sayımdan sonra</Table.Th>
                <Table.Th ta="right">Sıfırlanan</Table.Th>
                <Table.Th ta="right">Artan</Table.Th>
                <Table.Th ta="right">Azalan</Table.Th>
                <Table.Th ta="right">Yeni</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {KINDS.map(({ kind, label }) => {
                const row = result[kind];
                return (
                  <Table.Tr key={kind}>
                    <Table.Td>{label}</Table.Td>
                    {[row.before, row.after, row.zeroed, row.increased, row.decreased, row.new].map(
                      (value, i) => (
                        <Table.Td key={i} ta="right">
                          {formatNumber(value, 0)}
                        </Table.Td>
                      ),
                    )}
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        <Text size="xs" c="dimmed">
          Sıfırlanan, artan, azalan ve yeni: kart, sac ve boy kaydı sayısıdır. {when}
        </Text>
      </Stack>
    </Alert>
  );
}
