import { Text } from '@mantine/core';
import type { PurchaseRequestRow } from '@/api/procurement/purchaseRequests';
import { formatCurrency, formatDate, formatDateTime, formatTime } from '@/lib/format';
import type { DataTableColumn } from '@/ui';
import uiClasses from '@/ui/ui.module.css';
import { PriorityBadge, RequestStatusBadge } from './badges';

// The columns pending.js and registry.js share. Ordering = the field name.

const CREATED_FORMAT: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
};

const CREATED_DATE: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' };

export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}...` : text;
}

/** Başlık width while the table fits the page; wide screens show more of it. */
export const FIT_TITLE_WIDTH = 'clamp(140px, 11vw, 240px)';

const clipped = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const;

/**
 * `fit` (the registry) keeps the table on the page: Başlık and its
 * description end in "…" (both in full on hover), the date and time take two
 * short lines, Talep Eden drops its icon, and Öncelik starts hidden below
 * 1700 px (Sütunlar shows it).
 */
export function baseColumns({ fit }: { fit: boolean }): DataTableColumn<PurchaseRequestRow>[] {
  return [
    {
      key: 'request_number',
      header: 'Talep No',
      sortable: true,
      render: (row) => <span className={uiClasses.code}>{row.request_number || '-'}</span>,
    },
    {
      key: 'title',
      header: 'Başlık',
      sortable: true,
      render: (row) => {
        const title = row.title || 'Başlıksız';
        const description = row.description || 'Açıklama yok';
        if (fit) {
          return (
            <div
              style={{ maxWidth: FIT_TITLE_WIDTH }}
              title={row.description ? `${title}\n${row.description}` : title}
            >
              <Text size="sm" fw={600} style={clipped}>
                {title}
              </Text>
              <Text size="xs" c="dimmed" style={clipped}>
                {description}
              </Text>
            </div>
          );
        }
        return (
          <div>
            <Text size="sm" fw={600}>
              {title}
            </Text>
            <Text size="xs" c="dimmed">
              {description}
            </Text>
          </div>
        );
      },
    },
    {
      key: 'requestor_username',
      header: 'Talep Eden',
      sortable: true,
      render: (row) =>
        fit ? (
          <span style={{ whiteSpace: 'nowrap' }}>{row.requestor_username || 'Bilinmiyor'}</span>
        ) : (
          <span>
            <i className="fas fa-user-circle" style={{ marginRight: 8, color: 'var(--gk-muted)' }} />
            {row.requestor_username || 'Bilinmiyor'}
          </span>
        ),
    },
    {
      key: 'status',
      header: 'Durum',
      sortable: true,
      render: (row) => <RequestStatusBadge status={row.status} label={row.status_label} />,
    },
    {
      key: 'priority',
      header: 'Öncelik',
      sortable: true,
      render: (row) => <PriorityBadge priority={row.priority} />,
      ...(fit ? { hideBelow: 1700 } : {}),
    },
    {
      key: 'total_amount_eur',
      header: 'Toplam Tutar',
      sortable: true,
      render: (row) => (row.total_amount_eur ? formatCurrency(row.total_amount_eur, 'EUR') : '-'),
    },
    {
      key: 'created_at',
      header: 'Oluşturulma',
      sortable: true,
      render: (row) => {
        if (!row.created_at) return <span style={{ color: '#6c757d', fontWeight: 500 }}>N/A</span>;
        if (fit) {
          return (
            <span style={{ color: '#6c757d', fontWeight: 500, whiteSpace: 'nowrap' }}>
              {formatDate(row.created_at, CREATED_DATE)}
              <br />
              {formatTime(row.created_at)}
            </span>
          );
        }
        return (
          <span style={{ color: '#6c757d', fontWeight: 500 }}>
            {formatDateTime(row.created_at, CREATED_FORMAT)}
          </span>
        );
      },
    },
  ];
}

/** Legacy table sort: none shown at first (list asks -request_number); first click is asc. */
export function listOrdering(sortBy: string | null, sortDir: 'asc' | 'desc'): string {
  if (!sortBy) return '-request_number';
  return `${sortDir === 'desc' ? '-' : ''}${sortBy}`;
}
