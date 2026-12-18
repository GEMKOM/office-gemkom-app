import { Anchor, Button, Group } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { hasPerm, isSuperuser } from '@/auth/authService';
import { useCallback, useMemo, useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import {
  cancelPurchaseRequest,
  draftUrl,
  invalidatePurchaseRequests,
  purchaseRequestListQueryOptions,
  purchaseRequestSuppliersQueryOptions,
  revisePurchaseRequest,
  statusChoicesQueryOptions,
  type PurchaseRequestDetail,
  type PurchaseRequestRow,
} from '@/api/procurement/purchaseRequests';
import { useUsers } from '@/api/reference/users';
import {
  confirm,
  DataTable,
  FaIcon,
  FilterBar,
  notify,
  PageHeader,
  useUrlFilters,
  type DataTableColumn,
  type FilterConfig,
  type RowAction,
  type SortDir,
} from '@/ui';
import { baseColumns, listOrdering } from '../shared/columns';
import { RequestDetailsModal } from '../shared/RequestDetailsModal';
import { rfqSourceFromRequest } from '../shared/rfq/rfq';
import { RfqDialog } from '../shared/rfq/RfqDialog';
import { useTalepDeepLink } from '../shared/useTalepDeepLink';
import { EvaluationModal } from './EvaluationModal';
import { ReviseLinesModal } from './ReviseLinesModal';
import {
  applyWithSearchScope,
  CLEARED_FILTERS,
  emptyListMessage,
  FALLBACK_STATUSES,
  listSummary,
  PROCUREMENT_TEAM_GROUP,
  registryCounts,
  registryParams,
  requestorOptions,
  type RegistryFilters,
} from './logic';

// Port of procurement/purchase-requests/registry/registry.js.

const EMPTY: PurchaseRequestRow[] = [];
/**
 * Below this width (a 1366 px laptop) Talep Eden and Satın Alma Emirleri start
 * hidden so the table fits the page; the Sütunlar menu shows them again.
 */
const LAPTOP_BELOW = 1440;
const REVISABLE_STATUSES = new Set(['submitted', 'approved', 'rejected', 'cancelled']);

/** Legacy canWriteProcurement. */
export function canWriteProcurement(): boolean {
  return isSuperuser() || hasPerm('access_procurement_purchase_requests_create');
}

export function RegistryPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  // The registry opens on the current user's requests (legacy default).
  const defaultRequestor = user?.id ? String(user.id) : '';
  const { values, apply } = useUrlFilters<RegistryFilters>({
    ...CLEARED_FILTERS,
    requestor: defaultRequestor,
    page: '1',
    page_size: '20',
  });
  const [sort, setSort] = useState<{ sortBy: string | null; sortDir: SortDir }>({
    sortBy: null,
    sortDir: 'asc',
  });
  const page = Math.max(1, Number.parseInt(values.page, 10) || 1);
  const pageSize = Math.max(1, Number.parseInt(values.page_size, 10) || 20);

  const params = useMemo(
    () => ({
      ...registryParams(values),
      ordering: listOrdering(sort.sortBy, sort.sortDir),
      page,
      page_size: pageSize,
    }),
    [values, sort, page, pageSize],
  );
  const list = useQuery(purchaseRequestListQueryOptions('all', params));
  const rows = list.data?.results ?? EMPTY;

  const users = useUsers({ group: PROCUREMENT_TEAM_GROUP });
  const statuses = useQuery(statusChoicesQueryOptions());
  const suppliers = useQuery(purchaseRequestSuppliersQueryOptions());
  const deepLink = useTalepDeepLink((talep, hadResults) =>
    hadResults
      ? `API arama hatası: ${talep} için tam eşleşme bulunamadı`
      : `Talep ${talep} bulunamadı`,
  );
  const [evaluating, setEvaluating] = useState<number | null>(null);
  const [quoting, setQuoting] = useState<PurchaseRequestDetail | null>(null);

  const counts = registryCounts(rows);

  const filters = useMemo<FilterConfig<keyof RegistryFilters>[]>(
    () => [
      {
        key: 'q',
        type: 'text',
        label: 'Arama',
        placeholder: 'Talep no, planlama talebi (GS) no, başlık, tedarikçi, malzeme, iş emri…',
      },
      {
        key: 'supplier',
        type: 'select',
        label: 'Tedarikçi',
        placeholder: 'Tümü',
        searchable: true,
        options: (suppliers.data ?? []).map((s) => ({
          value: String(s.id),
          label: `${s.name} (${s.count})`,
        })),
      },
      {
        key: 'job_no',
        type: 'text',
        label: 'İş Emri',
        placeholder: 'İş emri no',
        suggestions: 'jobOrders',
      },
      {
        key: 'requestor',
        type: 'select',
        label: 'Talep Eden',
        searchable: true,
        options: [
          { value: '', label: 'Tüm Kullanıcılar' },
          ...requestorOptions(users.data ?? [], user),
        ],
      },
      {
        key: 'status',
        type: 'select',
        label: 'Durum',
        options: [
          { value: '', label: 'Tüm Durumlar' },
          ...(statuses.isError ? FALLBACK_STATUSES : (statuses.data ?? [])).map((s) => ({
            value: s.value,
            label: s.label,
          })),
        ],
      },
      {
        key: 'priority',
        type: 'select',
        label: 'Öncelik',
        options: [
          { value: '', label: 'Tüm Öncelikler' },
          { value: 'normal', label: 'Normal' },
          { value: 'urgent', label: 'Acil' },
          { value: 'critical', label: 'Kritik' },
        ],
      },
      { key: 'created', type: 'dateRange', label: 'Oluşturulma Tarihi' },
    ],
    [users.data, statuses.data, statuses.isError, suppliers.data, user],
  );

  const runRevise = useCallback(
    async (row: PurchaseRequestRow, itemIds?: readonly number[]) => {
      const label = row.request_number || row.id;
      try {
        const res = await revisePurchaseRequest(row.id, itemIds);
        const draftId = res?.draft?.id;
        // Still inside the click's user activation, so the browser lets the tab open.
        const tab = draftId ? window.open(draftUrl(draftId), '_blank') : null;
        const kept = res?.partial
          ? ` Diğer kalemler ${label} üzerinde kaldı; revize edilen kalemler ${res.split_request_number ?? ''} olarak iptal edildi.`
          : '';
        if (draftId && !tab) {
          notify.success(
            <>
              Talep revize edildi.{kept}{' '}
              <Anchor href={draftUrl(draftId)} target="_blank">
                Taslağı aç
              </Anchor>
            </>,
            { autoClose: false },
          );
        } else {
          notify.success(`Talep revize edildi; taslak yeni sekmede açıldı.${kept}`, kept ? { autoClose: 10000 } : undefined);
        }
        await invalidatePurchaseRequests(queryClient);
        return true;
      } catch (error) {
        notify.error(`Talep revize edilirken hata oluştu: ${(error as Error).message}`);
        return false;
      }
    },
    [queryClient],
  );

  // An approved request has orders: pick its lines. Any other is revised whole.
  const [revising, setRevising] = useState<PurchaseRequestRow | null>(null);
  const revise = useCallback(
    async (row: PurchaseRequestRow) => {
      if (row.status === 'approved') {
        setRevising(row);
        return;
      }
      const label = row.request_number || row.id;
      const ok = await confirm({
        title: 'Revize Et',
        message:
          row.status === 'cancelled'
            ? `"${label}" numaralı talep iptal edilmiş. Revize etmek istediğinize emin misiniz? Talep iptal olarak kalacaktır ve talebin bir kopyası taslak olarak yeni sekmede açılacaktır.`
            : `"${label}" numaralı talebi revize etmek istediğinize emin misiniz? Talep iptal edilecektir ve talebin bir kopyası taslak olarak yeni sekmede açılacaktır.`,
        confirmLabel: 'Revize Et',
        cancelLabel: 'İptal',
      });
      if (ok) await runRevise(row);
    },
    [runRevise],
  );

  const cancel = useCallback(
    async (request: PurchaseRequestDetail) => {
      const ok = await confirm({
        title: 'Onay',
        message: `"${request.request_number}" numaralı talebi iptal etmek istediğinizden emin misiniz? Bu işlem geri alınamaz.`,
        confirmLabel: 'Evet',
        cancelLabel: 'İptal',
        danger: true,
      });
      if (!ok) return;
      try {
        await cancelPurchaseRequest(request.id);
        notify.success('Talep başarıyla iptal edildi');
        deepLink.close();
        await invalidatePurchaseRequests(queryClient);
      } catch (error) {
        notify.error(`Talep iptal edilirken hata oluştu: ${(error as Error).message}`);
      }
    },
    [queryClient, deepLink],
  );

  const columns = useMemo<DataTableColumn<PurchaseRequestRow>[]>(
    () => [
      ...baseColumns({ fit: true }).map((column) =>
        column.key === 'requestor_username' ? { ...column, hideBelow: LAPTOP_BELOW } : column,
      ),
      {
        key: 'supplier_names',
        header: 'Tedarikçi',
        sortable: false,
        maxWidth: 'clamp(110px, 8.5vw, 200px)',
        cellTitle: (row) => (row.supplier_names ?? []).join(', '),
        render: (row) => listSummary(row.supplier_names),
      },
      {
        key: 'job_nos',
        header: 'İş Emri',
        sortable: false,
        maxWidth: 'clamp(90px, 7vw, 160px)',
        cellTitle: (row) => (row.job_nos ?? []).join(', '),
        render: (row) => listSummary(row.job_nos),
      },
      {
        key: 'planning_request_keys',
        header: 'Planlama Talepleri',
        sortable: false,
        render: (row) =>
          Array.isArray(row.planning_request_keys) && row.planning_request_keys.length > 0 ? (
            <Group gap={4} maw={150}>
              {row.planning_request_keys.map((key) => (
                <Button
                  key={key}
                  component="a"
                  href={`/planning/department-requests/?talep=${encodeURIComponent(key)}`}
                  target="_blank"
                  size="compact-xs"
                  variant="outline"
                  color="cyan"
                  onClick={(e) => e.stopPropagation()}
                >
                  {key}
                </Button>
              ))}
            </Group>
          ) : (
            <span style={{ color: 'var(--gk-muted)' }}>-</span>
          ),
      },
      {
        key: 'purchase_orders',
        header: 'Satın Alma Emirleri',
        sortable: false,
        hideBelow: LAPTOP_BELOW,
        render: (row) =>
          Array.isArray(row.purchase_orders) && row.purchase_orders.length > 0 ? (
            <Group gap={4}>
              {row.purchase_orders.map((id) => (
                <Button
                  key={id}
                  component="a"
                  href={`/finance/purchase-orders/?order=${id}`}
                  target="_blank"
                  size="compact-xs"
                  variant="outline"
                  leftSection={<i className="fas fa-file-invoice" />}
                  onClick={(e) => e.stopPropagation()}
                >
                  {id}
                </Button>
              ))}
            </Group>
          ) : (
            <span style={{ color: 'var(--gk-muted)' }}>-</span>
          ),
      },
    ],
    [],
  );

  const rowActions = useCallback(
    (row: PurchaseRequestRow): RowAction<PurchaseRequestRow>[] => {
      const po = row.po_count || 0;
      const evaluated = row.evaluated_po_count || 0;
      return [
        {
          key: 'view',
          label: 'Detayları Görüntüle',
          icon: 'fas fa-eye',
          color: 'primary',
          onClick: (r) => deepLink.open(r),
        },
        {
          key: 'rate',
          label: 'Tedarikçi Değerlendir',
          icon: 'fas fa-star',
          color: 'warning',
          hidden: !(canWriteProcurement() && po > 0 && evaluated < po),
          onClick: (r) => setEvaluating(r.id),
        },
        {
          key: 'rated',
          label: 'Değerlendirildi',
          icon: 'fas fa-star',
          color: 'success',
          hidden: !(po > 0 && evaluated >= po),
          onClick: (r) => setEvaluating(r.id),
        },
        {
          key: 'revise',
          label: 'Revize Et',
          icon: 'fas fa-edit',
          color: 'warning',
          // The statuses the backend's revise accepts; a cancelled request (e.g. its
          // order was deleted) is revised into a new draft and stays cancelled.
          hidden: !REVISABLE_STATUSES.has(String(row.status)),
          onClick: (r) => void revise(r),
        },
      ];
    },
    [deepLink, revise],
  );

  const refresh = () => void list.refetch();

  return (
    <>
      <PageHeader
        title="Satın Alma Talepleri Kayıt Defteri"
        subtitle="Tüm satın alma taleplerinin geçmişi ve yönetimi"
        icon="archive"
        backTo="/procurement/purchase-requests/"
        stats={[
          { label: 'Tüm Talepler', value: counts.all, icon: 'fas fa-list' },
          { label: 'Bekleyen', value: counts.submitted, icon: 'fas fa-paper-plane' },
          { label: 'Tamamlanan', value: counts.completed, icon: 'fas fa-check' },
          { label: 'İptal Edilen', value: counts.cancelled, icon: 'fas fa-times' },
        ]}
        actions={
          <Button
            variant="default"
            leftSection={<FaIcon icon="fas fa-sync-alt" />}
            onClick={refresh}
          >
            Yenile
          </Button>
        }
      />
      <DataTable
        title="Tüm Satın Alma Talepleri"
        icon="fas fa-table"
        filters={
          <FilterBar
            inline
            filters={filters}
            values={values}
            onApply={(next) =>
              apply({ ...applyWithSearchScope(values, next, defaultRequestor), page: '1' })
            }
            onClear={() => apply({ ...CLEARED_FILTERS, page: '1' })}
          />
        }
        data={list.isError ? EMPTY : rows}
        columns={columns}
        columnsKey="procurement-purchase-request-registry"
        getRowId={(row) => String(row.id)}
        loading={list.isFetching}
        sortable
        sort={{
          sortBy: sort.sortBy,
          sortDir: sort.sortDir,
          onSortChange: (sortBy, sortDir) => {
            setSort({ sortBy, sortDir });
            if (page !== 1) apply({ page: '1' });
          },
        }}
        pagination={{
          page,
          pageSize,
          total: list.data?.count ?? 0,
          onPageChange: (next) => apply({ page: String(next) }),
          onPageSizeChange: (size) => apply({ page_size: String(size), page: '1' }),
          pageSizeOptions: [10, 20, 50, 100],
        }}
        rowActions={rowActions}
        emptyMessage={
          list.isError
            ? `Talepler yüklenirken hata oluştu: ${(list.error as Error).message}`
            : emptyListMessage(values.q)
        }
        onRefresh={refresh}
        toolbar={
          <Button
            size="xs"
            variant="default"
            leftSection={<FaIcon icon="fas fa-file-export" />}
            onClick={() => notify.info('Dışa aktarma özelliği yakında eklenecek')}
          >
            Dışa Aktar
          </Button>
        }
      />
      {deepLink.openId ? (
        <RequestDetailsModal
          key={deepLink.openId}
          requestId={deepLink.openId}
          onClose={deepLink.close}
          showWorkflow
          loadErrorPrefix="Talep detayları açılırken hata oluştu"
          footerActions={(request) => (
            <>
              {request.status !== 'cancelled' && (request.request_items ?? []).length ? (
                <Button
                  variant="outline"
                  leftSection={<FaIcon icon="fas fa-envelope-open-text" />}
                  onClick={() => setQuoting(request)}
                >
                  Teklif İste
                </Button>
              ) : null}
              {request.status === 'draft' || request.status === 'submitted' ? (
                <Button
                  color="red"
                  leftSection={<FaIcon icon="fas fa-times" />}
                  onClick={() => void cancel(request)}
                >
                  İptal Et
                </Button>
              ) : null}
            </>
          )}
        />
      ) : null}
      {quoting ? (
        <RfqDialog source={rfqSourceFromRequest(quoting)} onClose={() => setQuoting(null)} />
      ) : null}
      {revising ? (
        <ReviseLinesModal
          requestId={revising.id}
          requestNumber={String(revising.request_number || revising.id)}
          onClose={() => setRevising(null)}
          onRevise={async (ids) => {
            if (await runRevise(revising, ids)) setRevising(null);
          }}
        />
      ) : null}
      {evaluating !== null ? (
        <EvaluationModal
          requestId={evaluating}
          canWrite={canWriteProcurement()}
          onClose={() => setEvaluating(null)}
          onSaved={() =>
            void queryClient.invalidateQueries({ queryKey: ['purchaseRequests', 'list'] })
          }
        />
      ) : null}
    </>
  );
}
