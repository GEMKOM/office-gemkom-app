import { Grid, Text } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  decidedDepartmentRequestsQueryOptions,
  departmentRequestQueryOptions,
  pendingDepartmentRequestsQueryOptions,
  useApproveDepartmentRequest,
  useRejectDepartmentRequest,
  type DepartmentRequest,
  type DepartmentRequestKind,
} from '@/api/general/departmentRequests';
import { formatDate } from '@/lib/format';
import {
  confirm,
  DataTable,
  errorMessage,
  notify,
  PageHeader,
  useUrlFilters,
  type RowAction,
} from '@/ui';
import { itemsCount, priorityLabel } from '../shared';
import { decidedColumns, pendingColumns } from './columns';
import { PendingRequestDetailModal } from './PendingRequestDetailModal';
import { RejectDepartmentRequestModal } from './RejectDepartmentRequestModal';
import type { EmbeddableProps } from '@/pages/approvals/embedded';

// `request` is the legacy deep link (daily summary e-mails: ?request=<id>).
const URL_DEFAULTS = { request: '', approved_page: '1', approved_page_size: '20' };
const PAGE_SIZE = 20;
const EMPTY_ROWS: DepartmentRequest[] = [];

function positiveInt(value: string, fallback: number): number {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// The words of each kind: material requests (Departman Talepleri) and fason
// requests (Fason Talepleri) are approved on their own Onaylar tabs.
const WORDS: Record<
  DepartmentRequestKind,
  { title: string; one: string; lower: string; plural: string }
> = {
  material: {
    title: 'Departman Talepleri',
    one: 'Departman talebi',
    lower: 'departman talebi',
    plural: 'departman taleplerinin',
  },
  fason: {
    title: 'Fason Talepleri',
    one: 'Fason talebi',
    lower: 'fason talebi',
    plural: 'fason taleplerinin',
  },
};

/** Port of general/department-requests/pending (pending.js + modals.js). */
export function PendingDepartmentRequestsPage({
  embedded = false,
  scope = 'mine',
  kind = 'material',
}: EmbeddableProps & { kind?: DepartmentRequestKind } = {}) {
  const words = WORDS[kind];
  const { values, apply } = useUrlFilters(URL_DEFAULTS);

  const pending = useQuery(pendingDepartmentRequestsQueryOptions(kind, scope));
  const pendingRows = pending.data?.results ?? EMPTY_ROWS;

  const approvedPage = positiveInt(values.approved_page, 1);
  const approvedPageSize = positiveInt(values.approved_page_size, PAGE_SIZE);
  // What the user decided on; the page's URL keys keep their old names (approved_page).
  const decided = useQuery({
    ...decidedDepartmentRequestsQueryOptions({
      page: approvedPage,
      page_size: approvedPageSize,
      kind,
    }),
    placeholderData: keepPreviousData,
  });
  const decidedRows = decided.data?.results ?? EMPTY_ROWS;

  // ---- details ----
  const detailId = values.request;
  const detail = useQuery({
    ...departmentRequestQueryOptions(detailId || 0),
    enabled: Boolean(detailId),
  });
  const openDetail = (id: number) => apply({ request: String(id) });
  const closeDetail = () => apply({ request: '' });
  useEffect(() => {
    if (!detailId || !detail.isError) return;
    notify.error(`Talep detayları yüklenirken hata oluştu: ${errorMessage(detail.error)}`);
    apply({ request: '' });
  }, [detailId, detail.isError, detail.error, apply]);

  // ---- approve ----
  const approve = useApproveDepartmentRequest();
  const approveRequest = async (row: DepartmentRequest) => {
    // Legacy closes the details first, then asks.
    closeDetail();
    const ok = await confirm({
      title: `${words.one} onayı`,
      icon: 'fas fa-check-circle',
      message: `Bu ${words.lower}ni onaylamak istediğinizden emin misiniz?`,
      details: (
        <Grid gap={6}>
          {[
            ['Talep No', `#${row.id}`],
            ['Talep Eden', row.requestor_username || 'Bilinmiyor'],
            ['Departman', row.department_label || '-'],
            ['Ürün Sayısı', `${itemsCount(row)} ürün`],
            ['Öncelik', priorityLabel(row.priority)],
            ['Talep Tarihi', row.needed_date ? formatDate(row.needed_date) : '-'],
          ].map(([label, value]) => (
            <Grid.Col key={label} span={6}>
              <Text size="sm">
                <strong>{label}:</strong> {value}
              </Text>
            </Grid.Col>
          ))}
        </Grid>
      ),
      confirmLabel: 'Evet, Onayla',
      cancelLabel: 'İptal',
    });
    if (!ok) return;
    try {
      await approve.mutateAsync(row.id);
      notify.success(`${words.one} başarıyla onaylandı`);
    } catch (error) {
      notify.error(`${words.one} onaylanırken hata oluştu: ${errorMessage(error)}`);
    }
  };

  // ---- reject ----
  const reject = useRejectDepartmentRequest();
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const rejectRequest = async (comment: string) => {
    if (rejectingId === null) {
      notify.error('Hata: Talep ID bulunamadı');
      return;
    }
    try {
      await reject.mutateAsync({ id: rejectingId, comment });
      notify.success(`${words.one} başarıyla reddedildi`);
      setRejectingId(null);
      closeDetail();
    } catch (error) {
      notify.error(`${words.one} reddedilirken hata oluştu: ${errorMessage(error)}`);
    }
  };

  const pendingActions = (row: DepartmentRequest): RowAction<DepartmentRequest>[] => [
    {
      key: 'view',
      label: 'Detayları Görüntüle',
      icon: 'fas fa-eye',
      color: 'primary',
      onClick: () => openDetail(row.id),
    },
    {
      key: 'approve',
      label: 'Onayla',
      icon: 'fas fa-check',
      color: 'success',
      onClick: (r) => void approveRequest(r),
      hidden: row.status !== 'submitted',
    },
    {
      key: 'reject',
      label: 'Reddet',
      icon: 'fas fa-times',
      color: 'danger',
      onClick: () => setRejectingId(row.id),
      hidden: row.status !== 'submitted',
    },
  ];

  const decidedActions = (row: DepartmentRequest): RowAction<DepartmentRequest>[] => [
    {
      key: 'view',
      label: 'Detayları Görüntüle',
      icon: 'fas fa-eye',
      color: 'primary',
      onClick: () => openDetail(row.id),
    },
  ];

  const figure = (pendingQuery: boolean, value: number) =>
    pendingQuery ? '–' : value.toLocaleString('tr-TR');

  return (
    <>
      {embedded ? null : (
        <PageHeader
          title={`Onay Bekleyen ${words.title}`}
          subtitle={`Onayınızı bekleyen ${words.plural} yönetimi`}
          icon="boxes"
          backTo="/general/department-requests/list"
          stats={[
            {
              id: 'pending-requests-count',
              label: 'Onay Bekleyen',
              value: figure(pending.isPending, pending.data?.count ?? 0),
            },
            {
              id: 'decided-requests-count',
              label: 'Karar Verdiğim',
              value: figure(decided.isPending, decided.data?.count ?? 0),
            },
          ]}
        />
      )}

      <DataTable
        columnsKey={`${kind === 'fason' ? 'fason' : 'department'}-requests-pending`}
        title={`Onay Bekleyen ${words.title}`}
        icon="fas fa-clock"
        data={pendingRows}
        columns={pendingColumns}
        getRowId={(row) => String(row.id)}
        loading={pending.isFetching}
        pagination={{ pageSize: PAGE_SIZE }}
        rowActions={pendingActions}
        emptyMessage={`Onay bekleyen ${words.lower} bulunamadı.`}
        onRefresh={() => void pending.refetch()}
      />

      <div style={{ height: 'var(--mantine-spacing-lg)' }} />

      <DataTable
        columnsKey={`${kind === 'fason' ? 'fason' : 'department'}-requests-decided`}
        title={`Karar Verdiğim ${words.title}`}
        icon="fas fa-gavel"
        data={decidedRows}
        columns={decidedColumns}
        getRowId={(row) => String(row.id)}
        loading={decided.isFetching}
        pagination={{
          page: approvedPage,
          pageSize: approvedPageSize,
          total: decided.data?.count ?? 0,
          onPageChange: (next) => apply({ approved_page: String(next) }),
          onPageSizeChange: (size) =>
            apply({ approved_page_size: String(size), approved_page: '1' }),
        }}
        rowActions={decidedActions}
        emptyMessage={`Henüz karar verdiğiniz ${words.lower} yok.`}
        onRefresh={() => void decided.refetch()}
      />

      {detailId ? (
        <PendingRequestDetailModal
          request={detail.data}
          loading={detail.isFetching}
          onClose={closeDetail}
          onApprove={(r) => void approveRequest(r)}
          onReject={(r) => setRejectingId(r.id)}
        />
      ) : null}

      {rejectingId !== null ? (
        <RejectDepartmentRequestModal
          onClose={() => setRejectingId(null)}
          onReject={rejectRequest}
          submitting={reject.isPending}
        />
      ) : null}
    </>
  );
}

/** Onaylar → Fason Talepleri: the fason requests waiting for the user's approval. */
export function PendingFasonRequestsPage(props: EmbeddableProps = {}) {
  return <PendingDepartmentRequestsPage {...props} kind="fason" />;
}
