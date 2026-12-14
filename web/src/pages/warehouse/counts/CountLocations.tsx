import { Alert, Paper, Progress, ScrollArea, Select, Stack, Table, Text } from '@mantine/core';
import { useSearchParams } from 'react-router';
import { shelfKey, type StockCount, type StockCountLocationProgress } from '@/api/warehouse/counts';
import { FaIcon } from '@/ui';
import { CountCardLines } from './CountCardLines';
import { CountPartBar, partMode, partStatus, PartStatusBadge } from './CountPartBar';
import { type CountMode, mono, progressLabel } from './countShared';

/** The address key of the chosen shelf: ?konum=<id>, or ?konum=none for the lines on no shelf. */
export const LOCATION_PARAM = 'konum';

const NONE = 'none';

/**
 * Hammadde shelves, and the card lines on no shelf when there are any. The
 * figures are the card lines only (a rack may also hold plates / bars).
 */
function shelves(count: StockCount): StockCountLocationProgress[] {
  return (count.locations_progress ?? [])
    .map((p) => (p.cards ? { ...p, ...p.cards } : p))
    .filter((p) => (p.id === null ? p.lines > 0 : p.inventories.includes('hammadde')));
}

const keyOf = (p: StockCountLocationProgress) => (p.id === null ? NONE : String(p.id));

/**
 * Kartlar (Hammadde): stock cards are counted shelf by shelf. The counter picks
 * the shelf (kept in the address, so each computer stays on its shelf), adds
 * the stock codes found there with what was counted, and sees how far every
 * shelf has got.
 */
export function CountLocations({ count, mode }: { count: StockCount; mode: CountMode }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const chosenKey = searchParams.get(LOCATION_PARAM) ?? '';
  const rows = shelves(count);
  const chosen = rows.find((p) => keyOf(p) === chosenKey) ?? null;
  const choose = (key: string) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (key) next.set(LOCATION_PARAM, key);
        else next.delete(LOCATION_PARAM);
        return next;
      },
      { replace: true },
    );

  return (
    <Stack gap="md">
      <Paper withBorder p="sm">
        <Stack gap="xs">
          <Select
            label="Konum"
            description="Saydığınız rafı seçin; bu bilgisayar o rafta kalır. Bir kart iki raftaysa her rafta ayrı girilir."
            placeholder="Raf seçin"
            searchable
            clearable
            w={420}
            maw="100%"
            data={rows.map((p) => ({
              value: keyOf(p),
              label: `${progressLabel(p)} · ${p.counted}/${p.lines}`,
            }))}
            value={chosen ? keyOf(chosen) : null}
            onChange={(value) => choose(value ?? '')}
          />
          {rows.length ? (
            <ScrollArea.Autosize mah={320} type="auto">
              <Table
                withTableBorder
                highlightOnHover
                verticalSpacing={4}
                fz="sm"
                aria-label="Konum ilerlemesi"
              >
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Konum</Table.Th>
                    <Table.Th ta="right">Sayılan / Satır</Table.Th>
                    <Table.Th w="30%">İlerleme</Table.Th>
                    <Table.Th ta="right">Tekrar</Table.Th>
                    <Table.Th>Sayan</Table.Th>
                    <Table.Th>Onay</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {rows.map((p) => {
                    const key = keyOf(p);
                    const done = p.lines > 0 && p.counted === p.lines;
                    return (
                      <Table.Tr
                        key={key}
                        onClick={() => choose(key === chosenKey ? '' : key)}
                        style={{ cursor: 'pointer' }}
                        bg={key === chosenKey ? 'var(--mantine-color-red-light)' : undefined}
                      >
                        <Table.Td style={p.id === null ? undefined : mono}>
                          {progressLabel(p)}
                        </Table.Td>
                        <Table.Td ta="right">
                          {p.lines ? (
                            `${p.counted} / ${p.lines}`
                          ) : (
                            <Text span size="sm" c="dimmed">
                              sayılmadı
                            </Text>
                          )}
                        </Table.Td>
                        <Table.Td>
                          {p.lines ? (
                            <Progress
                              value={(p.counted / p.lines) * 100}
                              color={done ? 'green' : undefined}
                              aria-label={`${progressLabel(p)} ilerlemesi`}
                            />
                          ) : null}
                        </Table.Td>
                        <Table.Td ta="right">{p.recount || '–'}</Table.Td>
                        <Table.Td>{p.counted_by.join(', ') || '–'}</Table.Td>
                        <Table.Td>
                          {p.lines ? (
                            <PartStatusBadge status={partStatus(count, shelfKey(p.id))} />
                          ) : null}
                        </Table.Td>
                      </Table.Tr>
                    );
                  })}
                </Table.Tbody>
              </Table>
            </ScrollArea.Autosize>
          ) : (
            <Text size="sm" c="dimmed">
              Hammadde rafı tanımlı değil: Konumlar sayfasından Hammadde için konum ekleyin.
            </Text>
          )}
        </Stack>
      </Paper>

      {chosen?.id === null && mode.counting ? (
        <Alert color="grape" icon={<FaIcon icon="fas fa-redo" />}>
          Konumsuz satırlar: eski satırlar ya da tekrar saydırılan kartlar. Kartı bir rafta
          bulduysanız o rafı seçip orada ekleyin (boş tekrar satırı kendiliğinden kalkar), yoksa
          sayılanı burada girin.
        </Alert>
      ) : null}

      {chosen ? (
        <>
          <CountPartBar
            count={count}
            partKey={shelfKey(chosen.id)}
            label={chosen.id === null ? 'Konumsuz kartlar' : `${progressLabel(chosen)} rafı`}
            lines={chosen.lines}
            counted={chosen.counted}
            mode={mode}
          />
          <CountCardLines
            key={keyOf(chosen)}
            countId={count.id}
            location={chosen.id ?? NONE}
            locationLabel={progressLabel(chosen)}
            mode={partMode(mode, partStatus(count, shelfKey(chosen.id)))}
          />
        </>
      ) : rows.length ? (
        <Text size="sm" c="dimmed">
          Satırları görmek ve kart eklemek için bir konum seçin.
        </Text>
      ) : null}
    </Stack>
  );
}
