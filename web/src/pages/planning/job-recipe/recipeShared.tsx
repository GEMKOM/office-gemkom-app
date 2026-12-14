import { Group, Text } from '@mantine/core';
import type { MouseEvent, ReactNode } from 'react';
import type { RecipeLine, RecipePiece, RecipeSource, RecipeStatus } from '@/api/planning/jobRecipe';
import { formatQuantity, toNumber } from '@/lib/format';
import { AppLink } from '@/shell/AppLink';
import type { StatusFamily } from '@/ui';

// Links from the reçete to each document's own page, the status colours and
// the text forms the table, the detail and the Excel export share.

const enc = encodeURIComponent;

export const recipeUrls = {
  departmentRequest: (id: number) => `/general/department-requests/list?request=${id}`,
  planningRequest: (number: string) => `/planning/department-requests/?talep=${enc(number)}`,
  purchaseRequest: (number: string) =>
    `/procurement/purchase-requests/registry/?talep=${enc(number)}`,
  purchaseOrder: (id: number) => `/finance/purchase-orders/?order=${id}`,
  receipt: (id: number) => `/warehouse/goods-receipts?view=kabuller&mk=${id}`,
  pull: (number: string) => `/warehouse/pull-requests?talep=${enc(number)}`,
  piece: (piece: Pick<RecipePiece, 'id' | 'kind'>) =>
    `${piece.kind === 'boy' ? '/warehouse/bar-stock' : '/warehouse/plate-stock'}?piece=${piece.id}`,
  cncCut: (key: string) => `/planning/cnc-cutting/cuts/?cut=${enc(key)}`,
  linearSession: (key: string) => `/planning/linear-cutting/cuts/?session=${enc(key)}`,
  fasonJob: (id: number) => `/general/fason?job=${id}`,
  jobStock: (jobNo: string) => `/warehouse/job-stock?job=${enc(jobNo)}`,
};

export const STATUS_COLORS: Record<RecipeStatus, StatusFamily> = {
  request: 'grey',
  planning: 'yellow',
  purchase_request: 'orange',
  ordered: 'blue',
  partly_received: 'blue',
  received: 'green',
  from_stock: 'green',
  pull_pending: 'purple',
  partly_given: 'purple',
  given: 'green',
  partly_used: 'purple',
  used: 'green',
};

export const SOURCE_LABELS: Record<RecipeSource, string> = {
  department: 'Departman talebi',
  planning: 'Planlama',
  cut_plan: 'Kesim planı',
  order: 'Planlamasız sipariş',
  stock: 'İş Emri stoğundan',
};

/** "12 adet", "1.413 kg"; '–' for nothing. */
export function qtyText(value: string, unit: string): string {
  const n = toNumber(value);
  if (!n) return '–';
  return `${formatQuantity(n)}${unit ? ` ${unit}` : ''}`;
}

/** A link that does not also open the row it sits in. */
export function DocLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <AppLink
      to={to}
      onClick={(e: MouseEvent) => e.stopPropagation()}
      style={{ whiteSpace: 'nowrap' }}
    >
      {children}
    </AppLink>
  );
}

export function poLabel(po: { id: number; supplier: string }): string {
  return `#${po.id}${po.supplier ? ` ${po.supplier}` : ''}`;
}

export function pieceLabel(piece: RecipePiece): string {
  const size = piece.width_mm
    ? `${formatQuantity(toNumber(piece.width_mm))}×${formatQuantity(toNumber(piece.length_mm))} mm`
    : `${formatQuantity((toNumber(piece.length_mm) ?? 0) / 1000)} m`;
  const name = piece.code || `#${piece.id}`;
  return piece.kind === 'boy' ? `${name} ${size} × ${piece.quantity}` : `${name} ${size}`;
}

/** Every document of a row as text, for the Excel export. */
export const docTexts = {
  department: (r: RecipeLine) => r.department_request?.number ?? '',
  planning: (r: RecipeLine) => r.planning_request?.number ?? '',
  purchaseRequests: (r: RecipeLine) => r.purchase_requests.map((p) => p.number).join(', '),
  purchaseOrders: (r: RecipeLine) => r.purchase_orders.map(poLabel).join(', '),
  receipts: (r: RecipeLine) =>
    r.receipts
      .map((x) => (x.number ? `${x.number} (${x.quantity})` : `Teslim Al (${x.quantity})`))
      .join(', '),
  pulls: (r: RecipeLine) => r.pulls.map((p) => `${p.number} (${p.quantity})`).join(', '),
  pieces: (r: RecipeLine) => r.pieces.map(pieceLabel).join(', '),
};

/** The row's documents as short links, in the order material moves. */
export function DocChain({ row, limit = 1 }: { row: RecipeLine; limit?: number }) {
  const parts: ReactNode[] = [];
  const more = (n: number) =>
    n > limit ? (
      <Text span size="xs" c="dimmed">
        {' '}
        +{n - limit}
      </Text>
    ) : null;
  if (row.department_request) {
    parts.push(
      <DocLink key="dr" to={recipeUrls.departmentRequest(row.department_request.id)}>
        {row.department_request.number}
      </DocLink>,
    );
  }
  if (row.planning_request) {
    parts.push(
      <DocLink key="gs" to={recipeUrls.planningRequest(row.planning_request.number)}>
        {row.planning_request.number}
      </DocLink>,
    );
  }
  if (row.purchase_requests.length) {
    parts.push(
      <span key="pr">
        {row.purchase_requests.slice(0, limit).map((p) => (
          <DocLink key={p.id} to={recipeUrls.purchaseRequest(p.number)}>
            {p.number}
          </DocLink>
        ))}
        {more(row.purchase_requests.length)}
      </span>,
    );
  }
  if (row.purchase_orders.length) {
    parts.push(
      <span key="po">
        {row.purchase_orders.slice(0, limit).map((p) => (
          <DocLink key={p.id} to={recipeUrls.purchaseOrder(p.id)}>
            {`Sipariş #${p.id}`}
          </DocLink>
        ))}
        {more(row.purchase_orders.length)}
      </span>,
    );
  }
  const receipts = row.receipts.filter((x) => x.id !== null);
  if (receipts.length) {
    parts.push(
      <span key="mk">
        {receipts.slice(0, limit).map((x) => (
          <DocLink key={`${x.id}-${x.date}`} to={recipeUrls.receipt(x.id!)}>
            {x.number}
          </DocLink>
        ))}
        {more(receipts.length)}
      </span>,
    );
  }
  if (row.pulls.length) {
    parts.push(
      <span key="mpr">
        {row.pulls.slice(0, limit).map((p) => (
          <DocLink key={p.id} to={recipeUrls.pull(p.number)}>
            {p.number}
          </DocLink>
        ))}
        {more(row.pulls.length)}
      </span>,
    );
  }
  if (!parts.length) return <>-</>;
  return (
    <Group gap={4} wrap="nowrap" style={{ fontSize: 'var(--mantine-font-size-xs)' }}>
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 ? (
            <Text span c="dimmed" mr={4}>
              →
            </Text>
          ) : null}
          {part}
        </span>
      ))}
    </Group>
  );
}

/** The row's own text for the search box: card, description and every document number. */
export function searchText(row: RecipeLine): string {
  return [
    row.job_no,
    row.item.code,
    row.item.name,
    row.description,
    row.size,
    ...Object.values(docTexts).map((f) => f(row)),
  ]
    .join(' ')
    .toLocaleLowerCase('tr');
}
