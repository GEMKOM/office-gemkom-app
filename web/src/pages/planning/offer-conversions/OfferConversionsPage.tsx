import { Modal, Stack, Tabs, Text, TextInput } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  REVIEW_STATUS_COLORS,
  reviewListQueryOptions,
  type ReviewListRow,
  type ReviewStatus,
} from '@/api/sales/conversionReviews';
import { formatDate, formatDateTime } from '@/lib/format';
import {
  CountBadge,
  DataTable,
  FaIcon,
  ModalBody,
  ModalHeader,
  modalClassNames,
  PageHeader,
  Panel,
  StatusBadge,
  useUrlFilters,
  type DataTableColumn,
} from '@/ui';
import { ReviewPanel } from './ReviewPanel';

// Teklif Dönüşüm Onayı (2026-12-15): offers sales asked to turn into İş
// Emri, waiting for planning to check their job tree. A row opens the check;
// approving it creates the job orders. ?offer=<offer_no> (the e-mail link)
// opens that offer straight away.

export const OFFER_CONVERSIONS_ROUTE = '/planning/offer-conversions';

const URL_DEFAULTS = { tab: 'pending', q: '', offer: '' };

const TABS: { id: ReviewStatus; label: string; icon: string }[] = [
  { id: 'pending', label: 'Onay Bekleyen', icon: 'fas fa-hourglass-half' },
  { id: 'changes_requested', label: 'Satışta Düzeltmede', icon: 'fas fa-reply' },
  { id: 'approved', label: 'Onaylanan', icon: 'fas fa-check' },
];

const isTab = (value: string): value is ReviewStatus => TABS.some((t) => t.id === value);

const columns: DataTableColumn<ReviewListRow>[] = [
  {
    key: 'offer_no',
    header: 'Teklif',
    render: (row) => (
      <>
        <strong>{row.offer_no}</strong>
        <Text size="xs" c="dimmed">
          {row.offer_title}
        </Text>
      </>
    ),
  },
  {
    key: 'customer_name',
    header: 'Müşteri',
    render: (row) => `${row.customer_name} (${row.customer_code})`,
  },
  {
    key: 'status',
    header: 'Durum',
    render: (row) => (
      <StatusBadge color={REVIEW_STATUS_COLORS[row.status]}>{row.status_display}</StatusBadge>
    ),
  },
  { key: 'item_count', header: 'Kalem', align: 'right', render: (row) => row.item_count },
  {
    key: 'open_comment_count',
    header: 'Açık Yorum',
    align: 'right',
    render: (row) => row.open_comment_count || '-',
  },
  {
    key: 'requested_at',
    header: 'İsteyen',
    render: (row) => (
      <>
        {row.requested_by_name || '-'}
        <Text size="xs" c="dimmed">
          {formatDateTime(row.requested_at)}
        </Text>
      </>
    ),
  },
  {
    key: 'delivery_date_requested',
    header: 'Termin',
    render: (row) => formatDate(row.delivery_date_requested),
  },
  {
    key: 'converted_job_order',
    header: 'İş Emri',
    render: (row) => row.converted_job_order || '-',
  },
];

export function OfferConversionsPage() {
  const { values, apply } = useUrlFilters(URL_DEFAULTS);
  const tab: ReviewStatus = isTab(values.tab) ? values.tab : 'pending';
  const [search, setSearch] = useState(values.q);
  const [openId, setOpenId] = useState<number | null>(null);

  const list = useQuery({
    ...reviewListQueryOptions({ status: tab, search: values.q.trim() || undefined }),
    placeholderData: keepPreviousData,
  });
  // The counts ride on every list response, whatever its tab.
  const counts = list.data?.counts ?? {};

  // The e-mail link: ?offer=OF-2026-0315 opens that offer once it is listed.
  const byLink = useQuery({
    ...reviewListQueryOptions({ search: values.offer || undefined }),
    enabled: Boolean(values.offer),
  });
  const linkedId = values.offer
    ? (byLink.data?.results.find((r) => r.offer_no === values.offer)?.offer_id ?? null)
    : null;
  const activeId = openId ?? linkedId;

  const open =
    list.data?.results.find((r) => r.offer_id === activeId) ??
    byLink.data?.results.find((r) => r.offer_id === activeId);

  return (
    <Stack gap="lg">
      <PageHeader
        title="Teklif Dönüşüm Onayı"
        subtitle="Satışın iş emrine dönüştürmek istediği teklifler: iş emri ağacını kontrol edin, gereksiz üst seviyeleri birleştirin, gerekirse satışa geri gönderin"
        icon="fas fa-sitemap"
        stats={[
          { label: 'Onay Bekleyen', value: counts.pending ?? 0 },
          { label: 'Satışta Düzeltmede', value: counts.changes_requested ?? 0 },
        ]}
      />
      <Tabs value={tab} onChange={(next) => apply({ tab: next ?? 'pending' })}>
        <Stack gap="lg">
          <Panel>
            <Tabs.List aria-label="Dönüşüm onayı sekmeleri">
              {TABS.map((t) => (
                <Tabs.Tab
                  key={t.id}
                  value={t.id}
                  leftSection={<FaIcon icon={t.icon} />}
                  rightSection={
                    t.id === 'approved' ? null : (
                      <CountBadge count={counts[t.id] ?? 0} label={t.label} />
                    )
                  }
                >
                  {t.label}
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Panel>
          <DataTable
            title={TABS.find((t) => t.id === tab)?.label}
            icon="fas fa-file-invoice"
            data={list.data?.results ?? []}
            columns={columns}
            getRowId={(row) => String(row.offer_id)}
            loading={list.isFetching}
            onRowClick={(row) => {
              setOpenId(row.offer_id);
              apply({ offer: row.offer_no });
            }}
            onRefresh={() => void list.refetch()}
            emptyMessage={
              tab === 'pending' ? 'Onay bekleyen teklif yok.' : 'Bu sekmede teklif yok.'
            }
            filters={
              <TextInput
                placeholder="Teklif no, başlık, müşteri…"
                aria-label="Ara"
                leftSection={<FaIcon icon="fas fa-search" />}
                value={search}
                onChange={(e) => setSearch(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') apply({ q: search });
                }}
                onBlur={() => search !== values.q && apply({ q: search })}
              />
            }
          />
        </Stack>
      </Tabs>

      {activeId !== null ? (
        <Modal
          opened
          onClose={() => {
            setOpenId(null);
            apply({ offer: '' });
          }}
          size="min(1400px, 96vw)"
          classNames={modalClassNames}
          withCloseButton={false}
        >
          <ModalHeader
            title={open ? `${open.offer_no} — ${open.offer_title}` : 'Teklif'}
            icon="fas fa-sitemap"
          />
          <ModalBody>
            <ReviewPanel offerId={activeId} mode="planning" />
          </ModalBody>
        </Modal>
      ) : null}
    </Stack>
  );
}
