import { Button, Text } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  deletePurchaseOrder,
  purchaseOrderKeys,
  purchaseOrdersQueryOptions,
  purchaseOrderSuppliersQueryOptions,
  type PaymentSchedule,
  type PurchaseOrder,
  type PurchaseOrdersParams,
} from '@/api/procurement/purchaseOrders';
import { useAuth } from '@/auth/AuthProvider';
import { formatDate } from '@/lib/format';
import {
  confirm,
  DataTable,
  FaIcon,
  FilterBar,
  fromOrdering,
  notify,
  toOrdering,
  useUrlFilters,
  type DataTableColumn,
  type FilterConfig,
  type FilterOption,
  type RowAction,
} from '@/ui';
import { FinanceHeader } from '../FinanceOperationsPage';
import classes from '../FinanceOperations.module.css';
import { CURRENCY_OPTIONS, CurrencyBadge, money, parseMoney } from '../shared';
import { exportPurchaseOrders } from '../po/exportOrders';
import { MarkPaidModal } from '../po/MarkPaidModal';
import {
  ORDER_STATUS_OPTIONS,
  OrderStatusBadge,
  PaymentSchedules,
  PriorityBadge,
} from '../po/orderParts';
import { PurchaseOrderDetailModal } from '../po/PurchaseOrderDetailModal';

// `order` is the deep link from notification e-mails, Neo and the payment
// lists (?order=<id>): it opens the order's details.
const FILTER_DEFAULTS = {
  q: '',
  supplier: '',
  job_no: '',
  status: 'awaiting_payment',
  created: { start: '', end: '' },
  currency: '',
  amount_min: '',
  amount_max: '',
};
const URL_DEFAULTS = {
  ...FILTER_DEFAULTS,
  page: '1',
  page_size: '20',
  ordering: '',
  order: '',
};

type FilterKey = keyof typeof FILTER_DEFAULTS;

function filterConfig(supplierOptions: FilterOption[]): FilterConfig<FilterKey>[] {
  return [
    {
      type: 'text',
      key: 'q',
      label: 'Arama',
      placeholder: 'Sipariş no, tedarikçi, talep no, malzeme, iş emri…',
    },
    {
      type: 'select',
      key: 'supplier',
      label: 'Tedarikçi',
      placeholder: 'Tümü',
      searchable: true,
      options: supplierOptions,
    },
    {
      type: 'text',
      key: 'job_no',
      label: 'İş Emri',
      placeholder: 'İş emri no',
      suggestions: 'jobOrders',
    },
    {
      type: 'select',
      key: 'status',
      label: 'Durum',
      placeholder: 'Tümü',
      searchable: false,
      options: ORDER_STATUS_OPTIONS,
    },
    { type: 'dateRange', key: 'created', label: 'Sipariş Tarihi' },
    {
      type: 'select',
      key: 'currency',
      label: 'Para Birimi',
      placeholder: 'Tümü',
      searchable: false,
      options: CURRENCY_OPTIONS,
    },
    { type: 'text', key: 'amount_min', label: 'En Az Tutar', inputType: 'number' },
    { type: 'text', key: 'amount_max', label: 'En Çok Tutar', inputType: 'number' },
  ];
}

/** A typed amount as the API wants it ("1.500,50" → "1500.50"); undefined when not a number. */
function amountParam(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const normalized = trimmed.includes(',') ? trimmed.replace(/\./g, '').replace(',', '.') : trimmed;
  return Number.isFinite(Number(normalized)) ? normalized : undefined;
}

/** The jobs of a row: the first three, then "+N". */
function jobSummary(jobs: string[] | undefined): string {
  if (!jobs?.length) return '-';
  return jobs.length > 3 ? `${jobs.slice(0, 3).join(', ')} +${jobs.length - 3}` : jobs.join(', ');
}

const EMPTY: PurchaseOrder[] = [];

function positiveInt(value: string, fallback: number): number {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Satın Alma Siparişleri: orders waiting for payment, their instalments and details. */
export function PurchaseOrdersTab() {
  const queryClient = useQueryClient();
  const { isAdmin } = useAuth();
  const { values, apply, reset } = useUrlFilters(URL_DEFAULTS);
  const page = positiveInt(values.page, 1);
  const pageSize = positiveInt(values.page_size, 20);
  const sort = fromOrdering(values.ordering);
  const ordering = toOrdering(sort.sortBy, sort.sortDir);

  // Everything but paging: the list and Dışa Aktar ask the same.
  const filterParams: Omit<PurchaseOrdersParams, 'page' | 'page_size'> = {
    q: values.q.trim() || undefined,
    supplier: values.supplier || undefined,
    job_no: values.job_no.trim() || undefined,
    status: values.status || undefined,
    created_after: values.created.start || undefined,
    created_before: values.created.end || undefined,
    currency: values.currency || undefined,
    amount_min: amountParam(values.amount_min),
    amount_max: amountParam(values.amount_max),
    ordering: ordering || undefined,
  };
  const params: PurchaseOrdersParams = { ...filterParams, page, page_size: pageSize };
  const list = useQuery(purchaseOrdersQueryOptions(params));
  const suppliers = useQuery(purchaseOrderSuppliersQueryOptions());
  const filters = useMemo(
    () =>
      filterConfig(
        (suppliers.data ?? []).map((s) => ({
          value: String(s.id),
          label: `${s.name} (${s.count})`,
        })),
      ),
    [suppliers.data],
  );
  const filtered = (Object.keys(FILTER_DEFAULTS) as FilterKey[]).some(
    (key) => JSON.stringify(values[key]) !== JSON.stringify(FILTER_DEFAULTS[key]),
  );
  const rows = list.data?.results ?? EMPTY;

  useEffect(() => {
    if (list.isError) notify.error('Satın alma siparişleri yüklenirken hata oluştu.');
  }, [list.isError, list.errorUpdatedAt]);

  // ---- mark paid (from the table or the detail modal) ----
  const [paying, setPaying] = useState<{ orderId: number; schedule: PaymentSchedule } | null>(null);
  const openMarkPaid = useCallback(
    (order: PurchaseOrder, schedule: PaymentSchedule) => setPaying({ orderId: order.id, schedule }),
    [],
  );

  // ---- details ----
  const detailId = positiveInt(values.order, 0);
  const openDetails = (id: number) => apply({ order: String(id) });
  const closeDetails = useCallback(() => apply({ order: '' }), [apply]);

  // ---- delete (admin) ----
  const remove = async (order: PurchaseOrder) => {
    const ok = await confirm({
      message: 'Bu satın alma siparişini silmek istediğinize emin misiniz? Bu işlem geri alınamaz.',
      confirmLabel: 'Evet',
      danger: true,
    });
    if (!ok) return;
    try {
      await deletePurchaseOrder(order.id);
      if (detailId === order.id) closeDetails();
      notify.success('Satın alma siparişi silindi.');
      void queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
    } catch (error) {
      notify.error(error, { fallback: 'Sipariş silinirken hata oluştu.' });
    }
  };

  const rowActions = (order: PurchaseOrder): RowAction<PurchaseOrder>[] => [
    {
      key: 'view',
      label: 'Detayları Görüntüle',
      icon: 'fas fa-eye',
      color: 'primary',
      onClick: () => openDetails(order.id),
    },
    {
      key: 'delete',
      label: 'Sil',
      icon: 'fas fa-trash',
      color: 'danger',
      hidden: !isAdmin,
      onClick: (row) => void remove(row),
    },
  ];

  const columns = useMemo<DataTableColumn<PurchaseOrder>[]>(
    () => [
      { key: 'id', header: 'Sipariş No', sortable: true, render: (o) => <strong>{o.id}</strong> },
      {
        key: 'supplier_name',
        header: 'Tedarikçi',
        sortable: true,
        sortKey: 'supplier__name',
        render: (o) => o.supplier_name || '-',
      },
      {
        key: 'purchase_request_number',
        header: 'Talep',
        maxWidth: 'clamp(160px, 16vw, 280px)',
        cellTitle: (o) =>
          [o.purchase_request_number, o.purchase_request_title].filter(Boolean).join(' — '),
        render: (o) =>
          o.purchase_request_number ? (
            <span className={classes.nowrap}>
              {o.purchase_request_number}
              {o.purchase_request_title ? (
                <Text span c="dimmed" size="xs">
                  {' '}
                  {o.purchase_request_title}
                </Text>
              ) : null}
            </span>
          ) : (
            '-'
          ),
      },
      {
        key: 'job_nos',
        header: 'İş Emri',
        cellTitle: (o) => (o.job_nos ?? []).join(', '),
        render: (o) => <span className={classes.nowrap}>{jobSummary(o.job_nos)}</span>,
      },
      { key: 'status', header: 'Durum', render: (o) => <OrderStatusBadge order={o} /> },
      {
        key: 'total_amount',
        header: 'Toplam Tutar',
        sortable: true,
        render: (o) => (
          <div className={classes.money}>
            {money(o.total_amount, o.currency)}
            {parseMoney(o.tax_outstanding) > 0 ? (
              <span className={classes.taxDue}>+ {money(o.tax_outstanding, o.currency)} (KDV)</span>
            ) : null}
          </div>
        ),
      },
      {
        key: 'currency',
        header: 'Para Birimi',
        sortable: true,
        render: (o) => <CurrencyBadge currency={o.currency || 'TRY'} />,
      },
      {
        key: 'priority',
        header: 'Öncelik',
        render: (o) => <PriorityBadge priority={o.priority} />,
      },
      {
        key: 'created_at',
        header: 'Oluşturulma Tarihi',
        sortable: true,
        render: (o) => <span className={classes.nowrap}>{formatDate(o.created_at)}</span>,
      },
      {
        key: 'payment_schedules',
        header: 'Ödeme Planı',
        render: (o) => <PaymentSchedules order={o} onMarkPaid={(s) => openMarkPaid(o, s)} />,
      },
    ],
    [openMarkPaid],
  );

  // ---- export ----
  const [exporting, setExporting] = useState(false);
  const runExport = async () => {
    setExporting(true);
    try {
      const count = await exportPurchaseOrders(filterParams);
      if (count === 0) notify.warning('Dışa aktarılacak sipariş bulunamadı.');
    } catch (error) {
      console.error('Error exporting purchase orders:', error);
      notify.error('Dışa aktarma sırasında hata oluştu.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <FinanceHeader
        tab="po"
        actions={
          <Button
            variant="default"
            loading={exporting}
            leftSection={<FaIcon icon="fas fa-download" />}
            onClick={() => void runExport()}
          >
            Dışa Aktar
          </Button>
        }
      />
      <DataTable
        columnsKey="finance-purchase-orders"
        title="Satın Alma Siparişleri"
        icon="fas fa-shopping-cart"
        filters={
          <FilterBar
            inline
            filters={filters}
            values={{
              q: values.q,
              supplier: values.supplier,
              job_no: values.job_no,
              status: values.status,
              created: values.created,
              currency: values.currency,
              amount_min: values.amount_min,
              amount_max: values.amount_max,
            }}
            onApply={(next) => apply({ ...next, page: '1' })}
            onClear={() => reset()}
          />
        }
        data={rows}
        columns={columns}
        columnsKey="finance-purchase-orders"
        getRowId={(o) => String(o.id)}
        loading={list.isFetching}
        sort={{
          sortBy: sort.sortBy,
          sortDir: sort.sortDir,
          onSortChange: (sortBy, sortDir) =>
            apply({ ordering: toOrdering(sortBy, sortDir) ?? '', page: '1' }),
        }}
        pagination={{
          page,
          pageSize,
          total: list.data?.count ?? 0,
          onPageChange: (next) => apply({ page: String(next) }),
          onPageSizeChange: (size) => apply({ page_size: String(size), page: '1' }),
        }}
        rowActions={rowActions}
        extraData={isAdmin}
        emptyMessage={
          <Text c="dimmed">
            <FaIcon icon="fas fa-inbox" />{' '}
            {filtered
              ? 'Filtrelere uyan sipariş bulunamadı.'
              : 'Henüz satın alma siparişi bulunmamaktadır.'}
          </Text>
        }
        onRefresh={() => void list.refetch()}
      />

      {detailId ? (
        <PurchaseOrderDetailModal
          key={detailId}
          orderId={detailId}
          onClose={closeDetails}
          onMarkPaid={openMarkPaid}
        />
      ) : null}
      {paying ? (
        <MarkPaidModal
          orderId={paying.orderId}
          schedule={paying.schedule}
          onClose={() => setPaying(null)}
        />
      ) : null}
    </>
  );
}
