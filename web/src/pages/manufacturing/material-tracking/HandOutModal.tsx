import { Alert, Box, Button, Group, NumberInput, Text } from '@mantine/core';
import { useQueries } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import { materialTrackingErrorMessage } from '@/api/materialTracking/errors';
import {
  jobStockQueryOptions,
  useMarkPullRequestTransferred,
  type HandOutLine,
  type MaterialPullRequest,
  type MaterialPullRequestItem,
} from '@/api/materialTracking/pullRequests';
import { barMetres } from '@/lib/format';
import { FormModal, ModalSection, notify } from '@/ui';
import uiClasses from '@/ui/ui.module.css';
import { fmtQty, qty } from './deliveryState';

// Teslim Et on an İmalata Çıkış Talebi (2026-12-18): the warehouse gives all or part of what
// is left. Each line starts at what is left; lower it (0 = not now). Bar lines with picked
// lots go by bars per lot. What is given leaves stock now; the rest stays on the request
// (Kısmi Verildi) until it is given or Kalanı Kapat closes it.

type Values = Record<string, number | string>;

interface HoldRow {
  key: string;
  hold: number;
  lengthMm?: string;
  heat?: string;
  left: number;
}

interface LineRow {
  key: string;
  line: MaterialPullRequestItem;
  id: number;
  left: number;
  holds: HoldRow[] | null;
}

/** What is still to give of a line (older backends: the whole line). */
function lineLeft(line: MaterialPullRequestItem): number {
  if (line.open_quantity != null) return qty(line.open_quantity);
  return Math.max(qty(line.quantity) - qty(line.issued_quantity), 0);
}

function rowsOf(request: MaterialPullRequest): LineRow[] {
  const rows: LineRow[] = [];
  for (const line of request.items ?? []) {
    if (line.id == null) continue;
    const left = lineLeft(line);
    if (!(left > 0)) continue;
    const picks = line.pieces ?? [];
    const holds = picks.length
      ? picks
          .filter((p) => p.id != null)
          .map((p) => ({
            key: `h${p.id}`,
            hold: p.id as number,
            lengthMm: p.length_mm,
            heat: p.heat_number,
            left: p.quantity - (p.issued ?? 0),
          }))
          .filter((h) => h.left > 0)
      : null;
    rows.push({ key: `l${line.id}`, line, id: line.id, left, holds });
  }
  return rows;
}

function fullValues(rows: LineRow[]): Values {
  const values: Values = {};
  for (const row of rows) {
    if (row.holds) for (const h of row.holds) values[h.key] = h.left;
    else values[row.key] = row.left;
  }
  return values;
}

function num(value: number | string | undefined): number {
  if (value === '' || value == null) return 0;
  const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

/** The body for the backend, or an error text. null lines: everything that is left. */
export function handOutBody(
  rows: LineRow[],
  values: Values,
): { lines: HandOutLine[] | null } | { error: string } {
  const lines: HandOutLine[] = [];
  let all = true;
  for (const row of rows) {
    const code = row.line.item_code || '';
    if (row.holds) {
      const pieces: { hold: number; quantity: number }[] = [];
      for (const h of row.holds) {
        const n = num(values[h.key]);
        if (!Number.isInteger(n) || n < 0 || n > h.left) {
          return {
            error: `${code}: ${barMetres(h.lengthMm)} lotundan 0 ile ${h.left} arası boy girilmeli.`,
          };
        }
        if (n < h.left) all = false;
        if (n > 0) pieces.push({ hold: h.hold, quantity: n });
      }
      if (pieces.length) lines.push({ item: row.id, pieces });
    } else {
      const n = num(values[row.key]);
      if (!Number.isFinite(n) || n < 0 || n > row.left + 1e-9) {
        return {
          error: `${code}: 0 ile ${fmtQty(row.left)} ${row.line.item_unit || ''} arası girilmeli.`,
        };
      }
      if (n < row.left - 1e-9) all = false;
      if (n > 0) lines.push({ item: row.id, quantity: String(n) });
    }
  }
  if (!lines.length) return { error: 'Verilecek bir miktar girin.' };
  return { lines: all ? null : lines };
}

export interface HandOutModalProps {
  /** null: closed. Needs the detail (items). */
  request: MaterialPullRequest | null;
  onClose: () => void;
  /** After a successful hand-out. */
  onDone?: (request: MaterialPullRequest) => void;
}

export function HandOutModal({ request, onClose, onDone }: HandOutModalProps) {
  const rows = useMemo(() => (request ? rowsOf(request) : []), [request]);
  const [values, setValues] = useState<Values>(() => fullValues(rows));
  const [error, setError] = useState<string | null>(null);
  const [shownRows, setShownRows] = useState(rows);
  const handOut = useMarkPullRequestTransferred();

  // Another request (or a fresh copy of it): start again from everything that is left.
  if (shownRows !== rows) {
    setShownRows(rows);
    setValues(fullValues(rows));
    setError(null);
  }

  // İş Emri stock on hand beside each line, so the warehouse can give what is there.
  const jobs = useMemo(
    () => [...new Set(rows.map((r) => r.line.job_no).filter((j): j is string => Boolean(j)))],
    [rows],
  );
  const stock = useQueries({
    queries: jobs.map((job) => ({ ...jobStockQueryOptions(job), enabled: request !== null })),
  });
  const onHand = (line: MaterialPullRequestItem): string | null => {
    const index = jobs.indexOf(line.job_no || '');
    const cards = index >= 0 ? stock[index]?.data : undefined;
    const card = cards?.find((c) => c.item === line.item);
    return card ? card.on_hand : null;
  };

  const set = (key: string, value: number | string) =>
    setValues((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!request) return;
    const body = handOutBody(rows, values);
    if ('error' in body) {
      setError(body.error);
      return;
    }
    setError(null);
    try {
      const result = await handOut.mutateAsync({ id: request.id, lines: body.lines ?? undefined });
      notify.success(
        result.status === 'partial'
          ? `${request.number}: bir kısmı teslim edildi, kalanı talepte bekliyor`
          : `${request.number} teslim edildi`,
      );
      onDone?.(result);
      onClose();
    } catch (caught) {
      setError(
        materialTrackingErrorMessage(
          caught,
          'İmalata çıkış talebi teslim edilirken hata oluştu',
          'Talep teslim edilemedi',
        ),
      );
    }
  };

  const partial = request?.status === 'partial';
  return (
    <FormModal
      opened={request !== null}
      onClose={onClose}
      title={request ? `İmalata Teslim Et — ${request.number}` : 'İmalata Teslim Et'}
      subtitle={request?.destination_name || undefined}
      icon="fas fa-dolly"
      size="xl"
      submitLabel="Teslim Et"
      submitIcon="fas fa-dolly"
      submitting={handOut.isPending}
      error={error}
      onSubmit={(event) => void submit(event)}
      footerActions={
        <>
          <Button variant="subtle" onClick={() => setValues(fullValues(rows))}>
            Tümünü Ver
          </Button>
          <Button
            variant="subtle"
            color="gray"
            onClick={() => setValues(Object.fromEntries(Object.keys(values).map((k) => [k, 0])))}
          >
            Sıfırla
          </Button>
        </>
      }
    >
      <Alert color="blue" variant="light" mb="sm" icon={<i className="fas fa-info-circle" />}>
        Girilen miktarlar şimdi stoktan imalata çıkar. Eksik verilen kısım talepte bekler (Kısmi
        Verildi); sonra teslim edilebilir veya kalanı kapatılabilir.
      </Alert>
      <ModalSection
        title={partial ? `Kalan kalemler (${rows.length})` : `Kalemler (${rows.length})`}
        icon="fas fa-list"
      >
        {rows.length === 0 ? (
          <Text size="sm" c="dimmed">
            Verilecek kalem kalmadı.
          </Text>
        ) : null}
        {rows.map((row, index) => {
          const line = row.line;
          const unit = line.item_unit || '';
          const stockOnHand = row.holds ? null : onHand(line);
          return (
            <Box
              key={row.key}
              py="xs"
              data-testid={`handout-row-${row.id}`}
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) 170px',
                columnGap: 12,
                alignItems: 'center',
                borderBottom:
                  index < rows.length - 1 ? '1px solid var(--mantine-color-gray-2)' : undefined,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <Text size="sm" fw={500} component="label" htmlFor={`handout-${row.key}`}>
                  <span className={uiClasses.code}>{line.item_code}</span> — {line.item_name || '-'}
                </Text>
                <Text size="xs" c="dimmed">
                  {line.job_no || '-'} · Talep {fmtQty(line.quantity)} {unit}
                  {qty(line.issued_quantity) > 0
                    ? ` · verilen ${fmtQty(line.issued_quantity)} ${unit}`
                    : ''}{' '}
                  · kalan {fmtQty(row.left)} {unit}
                  {stockOnHand !== null ? ` · İş Emri stoğunda ${fmtQty(stockOnHand)} ${unit}` : ''}
                </Text>
              </div>
              {row.holds ? (
                <div>
                  {row.holds.map((h) => (
                    <Group key={h.key} gap={6} wrap="nowrap" justify="flex-end" mb={4}>
                      <Text size="xs" c="dimmed">
                        {barMetres(h.lengthMm)} ×
                      </Text>
                      <NumberInput
                        aria-label={`Boy: ${line.item_code} ${barMetres(h.lengthMm)}`}
                        w={70}
                        size="xs"
                        min={0}
                        max={h.left}
                        step={1}
                        allowDecimal={false}
                        clampBehavior="none"
                        value={values[h.key] ?? 0}
                        onChange={(value) => set(h.key, value)}
                      />
                      <Text size="xs" c="dimmed">
                        / {h.left} boy
                      </Text>
                    </Group>
                  ))}
                </div>
              ) : (
                <NumberInput
                  id={`handout-${row.key}`}
                  aria-label={`Verilecek: ${line.item_code}`}
                  min={0}
                  max={row.left}
                  step={0.001}
                  decimalScale={3}
                  clampBehavior="none"
                  hideControls
                  value={values[row.key] ?? 0}
                  onChange={(value) => set(row.key, value)}
                  rightSection={
                    <Text size="xs" c="dimmed" pr={6}>
                      {unit}
                    </Text>
                  }
                  rightSectionWidth={52}
                />
              )}
            </Box>
          );
        })}
      </ModalSection>
    </FormModal>
  );
}
