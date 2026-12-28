import {
  Badge,
  Button,
  Checkbox,
  Group,
  Paper,
  Progress,
  ScrollArea,
  Stack,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  countErrorMessage,
  createCountSheet,
  fetchAllCountLines,
  fillJobBox,
  jobKey,
  useCountMutation,
  type CountSheet,
  type PieceCountLine,
  type StockCount,
  type StockCountJobProgress,
  type StockCountLine,
} from '@/api/warehouse/counts';
import { FaIcon, notify, PaperPrintCopy, usePaperPrint } from '@/ui';
import { CountCardLines } from './CountCardLines';
import { CountPartBar, partMode, partStatus, PartStatusBadge } from './CountPartBar';
import { CountPieceLines } from './CountPieceLines';
import { type CountMode, mono } from './countShared';
import { jobBoxLabel, JobSheetReport } from './SheetPrint';

/** The address key of the chosen job box: ?is=<job no>, or ?is=none for the unassigned stock. */
export const JOB_PARAM = 'is';

const NONE = 'none';
const keyOf = (jobNo: string) => jobNo || NONE;
const jobOf = (key: string) => (key === NONE ? '' : key);
/** Blank rows printed at the foot of a job föy, for what is in the box but not listed. */
const EXTRA_ROWS = 6;

/** A box the system has nothing in yet (opened by its job no). */
const emptyJob = (jobNo: string): StockCountJobProgress => ({
  job_no: jobNo,
  job_title: '',
  customer_name: '',
  job_closed: false,
  held_cards: 0,
  held_bars: 0,
  lines: 0,
  counted: 0,
  recount: 0,
  cards: { lines: 0, counted: 0, recount: 0 },
  boy: { lines: 0, counted: 0, recount: 0 },
  counted_by: [],
  sheet: null,
});

const heldText = (job: StockCountJobProgress) =>
  [job.held_cards ? `${job.held_cards} kart` : '', job.held_bars ? `${job.held_bars} boy` : '']
    .filter(Boolean)
    .join(' · ') || '–';

interface PrintData {
  sheet: CountSheet;
  cards: StockCountLine[];
  bars: PieceCountLine[];
}

/**
 * One job's box: the föy to print for it, then its cards and bar lengths
 * typed in from the föy (or counted at the box), and what else was found.
 */
function JobBox({
  count,
  job,
  mode,
}: {
  count: StockCount;
  job: StockCountJobProgress;
  mode: CountMode;
}) {
  const label = jobBoxLabel(job.job_no, job.job_title);
  // The box's own mode: entered only while it is being counted (not sent to approval).
  const boxMode = partMode(mode, partStatus(count, jobKey(job.job_no)));
  const [printData, setPrintData] = useState<PrintData | null>(null);
  const [preparing, setPreparing] = useState(false);
  const { printing, print } = usePaperPrint(
    `Is-Emri-Foyu-${count.number}-${job.job_no || 'atanmamis'}`,
  );
  const fill = useCountMutation((jobNo: string) => fillJobBox(count.id, jobNo));
  const create = useCountMutation((jobNo: string) =>
    createCountSheet(count.id, { kind: 'job', job_no: jobNo, rows: EXTRA_ROWS }),
  );
  const existing = (count.sheets ?? []).find((s) => s.kind === 'job' && s.job_no === job.job_no);
  const held = job.held_cards + job.held_bars;

  const doFill = async () => {
    try {
      const { added } = await fill.mutateAsync(job.job_no);
      notify.success(`${added.cards} kart, ${added.bars} boy satırı eklendi`);
    } catch (error) {
      notify.error(countErrorMessage(error, 'Kutunun listesi getirilemedi'));
    }
  };

  const doPrint = async () => {
    setPreparing(true);
    try {
      let sheet = existing;
      if (!sheet || boxMode.managing) {
        // Making it (or asking again) also brings the box's list onto the count.
        const updated = await create.mutateAsync(job.job_no);
        sheet = (updated.sheets ?? []).find((s) => s.kind === 'job' && s.job_no === job.job_no);
      }
      if (!sheet) throw new Error('Föy açılamadı');
      const { cards, pieces } = await fetchAllCountLines(count.id, undefined, job.job_no);
      setPrintData({ sheet, cards, bars: pieces.filter((p) => p.kind === 'boy') });
      print();
    } catch (error) {
      notify.error(countErrorMessage(error, 'Föy hazırlanamadı'));
    } finally {
      setPreparing(false);
    }
  };

  return (
    <Stack gap="md">
      <Paper withBorder p="sm">
        <Group justify="space-between" align="flex-start">
          <Stack gap={2}>
            <Group gap="xs">
              <Text fw={700} style={mono}>
                {label}
              </Text>
              {job.job_closed ? <Badge color="gray">Kapalı iş</Badge> : null}
              {existing ? <Badge variant="outline">Föy {existing.number}</Badge> : null}
            </Group>
            <Text size="sm" c="dimmed">
              {job.customer_name ? `${job.customer_name} · ` : ''}Sistemde: {heldText(job)} ·
              Sayılan {job.counted} / {job.lines} satır
            </Text>
          </Stack>
          <Group gap="xs">
            {boxMode.counting && job.lines === 0 && held > 0 ? (
              <Button
                variant="default"
                leftSection={<FaIcon icon="fas fa-box-open" />}
                loading={fill.isPending}
                onClick={() => void doFill()}
              >
                Kutunun Listesini Getir
              </Button>
            ) : null}
            {boxMode.managing || existing ? (
              <Button
                leftSection={<FaIcon icon="fas fa-print" />}
                loading={preparing}
                onClick={() => void doPrint()}
              >
                Föy Yazdır
              </Button>
            ) : null}
          </Group>
        </Group>
      </Paper>

      <CountPartBar
        count={count}
        partKey={jobKey(job.job_no)}
        label={job.job_no ? `İş ${job.job_no} kutusu` : 'Atanmamış stok'}
        lines={job.lines}
        counted={job.counted}
        mode={mode}
      />
      <CountCardLines countId={count.id} jobNo={job.job_no} jobLabel={label} mode={boxMode} />
      <CountPieceLines countId={count.id} kind="boy" jobNo={job.job_no} mode={boxMode} />

      {printing && printData ? (
        <PaperPrintCopy>
          <div data-testid="job-sheet">
            <JobSheetReport
              count={count}
              sheet={printData.sheet}
              jobTitle={job.job_title}
              cards={printData.cards}
              bars={printData.bars}
              printedAt={new Date()}
            />
          </div>
        </PaperPrintCopy>
      ) : null}
    </Stack>
  );
}

/** A listed job the system has nothing in and nobody has entered a line for (an active job). */
const isEmpty = (job: StockCountJobProgress) =>
  job.lines === 0 && job.held_cards === 0 && job.held_bars === 0 && job.sheet == null;

/**
 * İş Kutuları (İş Emri): each job's material is in a box of its own. The list
 * shows every box the system has stock in, every active job (its box may hold
 * what the system does not know of) and how far each one's count has got; the
 * counter picks a box (kept in the address), prints its föy and types it in.
 * A job with no stock and no lines is not a box to count: it is left out of
 * "kutu sayıldı" and can be hidden.
 */
export function CountJobs({ count, mode }: { count: StockCount; mode: CountMode }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [other, setOther] = useState('');
  const rows = useMemo(() => count.jobs_progress ?? [], [count.jobs_progress]);
  const chosenKey = searchParams.get(JOB_PARAM);
  const chosen =
    chosenKey === null
      ? null
      : (rows.find((r) => keyOf(r.job_no) === chosenKey) ?? emptyJob(jobOf(chosenKey)));
  const choose = (key: string | null) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (key !== null) next.set(JOB_PARAM, key);
        else next.delete(JOB_PARAM);
        return next;
      },
      { replace: true },
    );
  const [hideEmpty, setHideEmpty] = useState(false);
  const term = search.trim().toLocaleLowerCase('tr');
  // A search looks in every job: a hidden empty one must still be found by its number.
  const shown = term
    ? rows.filter((r) =>
        [r.job_no, r.job_title, r.customer_name].some((v) =>
          v.toLocaleLowerCase('tr').includes(term),
        ),
      )
    : hideEmpty
      ? rows.filter((r) => !isEmpty(r))
      : rows;
  const done = rows.filter((r) => r.lines > 0 && r.counted === r.lines).length;
  // Boxes to count: those holding stock or lines. An active job with neither is only offered.
  const emptyJobs = rows.filter(isEmpty).length;
  const boxes = rows.length - emptyJobs;

  return (
    <Stack gap="md">
      <Paper withBorder p="sm">
        <Stack gap="xs">
          <Group justify="space-between" align="flex-end">
            <TextInput
              label="İş kutusu ara"
              placeholder="İş no, iş adı veya müşteri…"
              w={320}
              maw="100%"
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
            />
            <Stack gap={2}>
              <Text size="sm" c="dimmed">
                {done} / {boxes} kutu sayıldı
                {emptyJobs ? ` · ${emptyJobs} aktif işte stok yok` : ''}
              </Text>
              {emptyJobs ? (
                <Checkbox
                  size="xs"
                  label="Stoksuz işleri gizle"
                  checked={hideEmpty}
                  onChange={(e) => setHideEmpty(e.currentTarget.checked)}
                />
              ) : null}
            </Stack>
            {mode.counting ? (
              <Group gap="xs" align="flex-end">
                <TextInput
                  label="Listede olmayan iş"
                  placeholder="İş no"
                  w={160}
                  value={other}
                  onChange={(e) => setOther(e.currentTarget.value)}
                />
                <Button
                  variant="default"
                  disabled={!other.trim()}
                  onClick={() => {
                    choose(other.trim());
                    setOther('');
                  }}
                >
                  Aç
                </Button>
              </Group>
            ) : null}
          </Group>
          {rows.length ? (
            <ScrollArea.Autosize mah={360} type="auto">
              <Table
                withTableBorder
                highlightOnHover
                verticalSpacing={4}
                fz="sm"
                aria-label="İş kutuları"
              >
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>İş No</Table.Th>
                    <Table.Th>İş</Table.Th>
                    <Table.Th>Sistemde</Table.Th>
                    <Table.Th ta="right">Sayılan / Satır</Table.Th>
                    <Table.Th w="20%">İlerleme</Table.Th>
                    <Table.Th ta="right">Tekrar</Table.Th>
                    <Table.Th>Sayan</Table.Th>
                    <Table.Th>Föy</Table.Th>
                    <Table.Th>Onay</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {shown.map((r) => {
                    const key = keyOf(r.job_no);
                    const complete = r.lines > 0 && r.counted === r.lines;
                    return (
                      <Table.Tr
                        key={key}
                        onClick={() => choose(key === chosenKey ? null : key)}
                        style={{ cursor: 'pointer' }}
                        bg={key === chosenKey ? 'var(--mantine-color-red-light)' : undefined}
                      >
                        <Table.Td style={r.job_no ? mono : undefined}>
                          {r.job_no || 'Atanmamış'}
                        </Table.Td>
                        <Table.Td>
                          {r.job_title || '–'}
                          {r.customer_name ? (
                            <Text span size="xs" c="dimmed">
                              {' '}
                              · {r.customer_name}
                            </Text>
                          ) : null}
                        </Table.Td>
                        <Table.Td>
                          {isEmpty(r) ? (
                            <Text span size="sm" c="dimmed">
                              stok yok
                            </Text>
                          ) : (
                            heldText(r)
                          )}
                        </Table.Td>
                        <Table.Td ta="right">
                          {r.lines ? (
                            `${r.counted} / ${r.lines}`
                          ) : (
                            <Text span size="sm" c="dimmed">
                              açılmadı
                            </Text>
                          )}
                        </Table.Td>
                        <Table.Td>
                          {r.lines ? (
                            <Progress
                              value={(r.counted / r.lines) * 100}
                              color={complete ? 'green' : undefined}
                              aria-label={`${r.job_no || 'Atanmamış'} ilerlemesi`}
                            />
                          ) : null}
                        </Table.Td>
                        <Table.Td ta="right">{r.recount || '–'}</Table.Td>
                        <Table.Td>{r.counted_by.join(', ') || '–'}</Table.Td>
                        <Table.Td>{r.sheet ?? '–'}</Table.Td>
                        <Table.Td>
                          {r.lines ? (
                            <PartStatusBadge status={partStatus(count, jobKey(r.job_no))} />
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
              İş Emri deposunda stok yok.
            </Text>
          )}
        </Stack>
      </Paper>

      {chosen ? (
        <JobBox key={keyOf(chosen.job_no)} count={count} job={chosen} mode={mode} />
      ) : rows.length ? (
        <Text size="sm" c="dimmed">
          Saymak için bir iş kutusu seçin: föyünü yazdırıp kutuya götürün, dönünce buradan girin.
        </Text>
      ) : null}
    </Stack>
  );
}
