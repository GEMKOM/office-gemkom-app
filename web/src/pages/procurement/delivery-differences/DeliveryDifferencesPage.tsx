import { Anchor, Group, NumberInput, SegmentedControl, Stack, Text, Textarea } from '@mantine/core';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  deliveryDifferenceKeys,
  deliveryDifferencesQueryOptions,
  deliveryRefundsQueryOptions,
  recordRefund,
  setBilledQuantity,
  type DeliveryDifference,
  type DeliveryRefund,
  type DifferenceState,
} from '@/api/procurement/deliveryDifferences';
import { purchaseOrderKeys } from '@/api/procurement/purchaseOrders';
import { purchaseRequestKeys } from '@/api/procurement/purchaseRequests';
import { countErrorMessage } from '@/api/warehouse/counts';
import { hasRouteAccess } from '@/auth/accessControl';
import { formatCurrency, formatDate, formatQuantity } from '@/lib/format';
import { differencePercent, differenceText } from '@/pages/warehouse/receipts/IrsaliyeAmount';
import {
  confirm,
  DataTable,
  FilterBar,
  FormModal,
  notify,
  PageHeader,
  StatusBadge,
  useUrlFilters,
  type DataTableColumn,
  type RowAction,
  type StatusFamily,
} from '@/ui';

const URL_DEFAULTS = { durum: 'onay', search: '', page: '1', page_size: '20' };
type Tab = 'onay' | 'farkli' | 'iade' | 'tumu';
const STATE: Record<Exclude<Tab, 'iade'>, DifferenceState> = {
  onay: 'pending',
  farkli: 'different',
  tumu: 'all',
};

const EMPTY_TEXT: Record<Tab, string> = {
  onay: 'Onay bekleyen teslimat farkı yok',
  farkli: 'Siparişten farklı gelen sac veya boy yok',
  iade: 'Tedarikçiden geri alınacak tutar yok',
  tumu: 'Teslim alınmış sac veya boy yok',
};

const unitOf = (row: DeliveryDifference) => (row.item_unit === 'metre' ? 'm' : row.item_unit);
const amount = (value: string | null, row: DeliveryDifference) =>
  value === null ? '-' : `${formatQuantity(value)} ${unitOf(row)}`;
const moneyDifference = (row: DeliveryDifference) =>
  Number(row.billed_amount) - Number(row.ordered_amount);
const signed = (value: number, currency: string) =>
  `${value > 0 ? '+' : ''}${formatCurrency(value, currency)}`;

const STATUS_COLOR: Record<DeliveryDifference['status'], StatusFamily> = {
  '': 'grey',
  auto: 'grey',
  pending: 'yellow',
  confirmed: 'green',
};

/** Short, so the row's button stays in view; the Excel has the full text. */
const STATUS_TEXT: Record<DeliveryDifference['status'], string> = {
  '': 'Girilmedi',
  auto: 'İrsaliyeden',
  pending: 'Onay bekliyor',
  confirmed: 'Onaylandı',
};

/** The order's own page for whoever may open it. */
function OrderLink({ id }: { id: number }) {
  if (!hasRouteAccess('/finance/purchase-orders')) return <>#{id}</>;
  return (
    <Anchor
      size="sm"
      href={`/finance/purchase-orders?order=${id}`}
      target="_blank"
      rel="noopener"
      onClick={(event) => event.stopPropagation()}
    >
      #{id}
    </Anchor>
  );
}

const COLUMNS: DataTableColumn<DeliveryDifference>[] = [
  {
    key: 'supplier_name',
    header: 'Tedarikçi',
    exportValue: (row) => row.supplier_name,
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm" fw={500}>
          {row.supplier_name}
        </Text>
        <Text size="xs" c="dimmed">
          Sipariş <OrderLink id={row.purchase_order} /> · {row.pr_number}
        </Text>
      </Stack>
    ),
  },
  { key: 'purchase_order', header: 'Sipariş No', exportOnly: true },
  { key: 'pr_number', header: 'Talep No', exportOnly: true },
  {
    key: 'receipt_no',
    header: 'Mal Kabul',
    exportValue: (row) => row.receipt_no,
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm">{row.receipt_no}</Text>
        <Text size="xs" c="dimmed">
          {formatDate(row.received_at)} · {row.irsaliye_no || 'İrsaliyesiz'}
        </Text>
      </Stack>
    ),
  },
  { key: 'irsaliye_no', header: 'İrsaliye No', exportOnly: true },
  {
    key: 'item_code',
    header: 'Malzeme',
    exportValue: (row) => row.item_code,
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm" fw={600}>
          {row.item_code}
        </Text>
        <Text size="xs" c="dimmed">
          {row.item_name}
        </Text>
      </Stack>
    ),
  },
  { key: 'item_name', header: 'Malzeme Adı', exportOnly: true },
  {
    key: 'booked_quantity',
    header: 'Hesaplanan',
    align: 'right',
    exportValue: (row) => Number(row.booked_quantity),
    render: (row) => amount(row.booked_quantity, row),
  },
  {
    key: 'irsaliye_quantity',
    header: 'İrsaliye',
    align: 'right',
    exportValue: (row) => (row.irsaliye_quantity === null ? null : Number(row.irsaliye_quantity)),
    render: (row) => amount(row.irsaliye_quantity, row),
  },
  {
    key: 'billed_quantity',
    header: 'Faturalanan',
    align: 'right',
    exportValue: (row) => (row.status === 'pending' ? null : Number(row.billed_quantity)),
    render: (row) => {
      const percent = differencePercent(Number(row.booked_quantity), Number(row.billed_quantity));
      return (
        <Stack gap={0} align="flex-end">
          {row.status === 'pending' ? null : (
            <Text size="sm" fw={600}>
              {amount(row.billed_quantity, row)}
            </Text>
          )}
          <Text size="xs" c={percent ? 'orange.8' : 'dimmed'}>
            {differenceText(percent)}
          </Text>
        </Stack>
      );
    },
  },
  {
    key: 'difference_percent',
    header: 'Fark',
    exportOnly: true,
    exportValue: (row) => Number(row.difference_percent) / 100,
    exportFormat: '0.0%',
  },
  {
    key: 'unit_price',
    header: 'Birim Fiyat',
    align: 'right',
    hideBelow: 1500,
    exportValue: (row) => Number(row.unit_price),
    render: (row) => formatCurrency(row.unit_price, row.currency),
  },
  {
    key: 'billed_amount',
    header: 'Tutar',
    align: 'right',
    exportValue: (row) => Number(row.billed_amount),
    render: (row) => (
      <Stack gap={0} align="flex-end">
        <Text size="sm" fw={600}>
          {formatCurrency(row.billed_amount, row.currency)}
        </Text>
        {moneyDifference(row) ? (
          <Text size="xs" c="orange.8">
            {signed(moneyDifference(row), row.currency)}
          </Text>
        ) : null}
      </Stack>
    ),
  },
  { key: 'currency', header: 'Para Birimi', exportOnly: true },
  {
    key: 'status',
    header: 'Durum',
    exportValue: (row) => row.status_label,
    render: (row) => (
      <Stack gap={2}>
        <StatusBadge color={STATUS_COLOR[row.status] ?? 'grey'}>
          {STATUS_TEXT[row.status] ?? row.status_label}
        </StatusBadge>
        {row.decided_by ? (
          <Text size="xs" c="dimmed">
            {row.decided_by} · {formatDate(row.decided_at)}
          </Text>
        ) : null}
        {row.note ? <Text size="xs">{row.note}</Text> : null}
      </Stack>
    ),
  },
];

const REFUND_COLUMNS: DataTableColumn<DeliveryRefund>[] = [
  {
    key: 'supplier_name',
    header: 'Tedarikçi',
    exportValue: (row) => row.supplier_name,
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm" fw={500}>
          {row.supplier_name}
        </Text>
        <Text size="xs" c="dimmed">
          Sipariş <OrderLink id={row.purchase_order} /> · {row.pr_number}
        </Text>
      </Stack>
    ),
  },
  { key: 'purchase_order', header: 'Sipariş No', exportOnly: true },
  {
    key: 'ordered',
    header: 'Sipariş Tutarı',
    align: 'right',
    exportValue: (row) => Number(row.ordered),
    render: (row) => formatCurrency(row.ordered, row.currency),
  },
  {
    key: 'billed',
    header: 'Gelene Göre Tutar',
    align: 'right',
    exportValue: (row) => Number(row.billed),
    render: (row) => formatCurrency(row.billed, row.currency),
  },
  {
    key: 'refund_due',
    header: 'Geri Alınacak',
    align: 'right',
    exportValue: (row) => Number(row.refund_due),
    render: (row) =>
      Number(row.refund_due) > 0 ? (
        <Stack gap={0} align="flex-end">
          <Text size="sm" fw={700}>
            {formatCurrency(row.refund_due, row.currency)}
          </Text>
          <Text size="xs" c="dimmed">
            KDV dahil {formatCurrency(row.refund_due_gross, row.currency)}
          </Text>
        </Stack>
      ) : (
        <StatusBadge color="green">Tamamı alındı</StatusBadge>
      ),
  },
  {
    key: 'refund_received',
    header: 'Geri Alınan',
    align: 'right',
    exportValue: (row) => Number(row.refund_received),
    render: (row) =>
      Number(row.refund_received) > 0 ? (
        <Stack gap={0} align="flex-end">
          <Text size="sm">{formatCurrency(row.refund_received, row.currency)}</Text>
          <Text size="xs" c="dimmed">
            {[row.refund_received_by, formatDate(row.refund_received_at)]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </Stack>
      ) : (
        '-'
      ),
  },
  { key: 'currency', header: 'Para Birimi', exportOnly: true },
  { key: 'note', header: 'Not', maxWidth: 280 },
];

/** Refreshes everything a changed bill shows on. */
function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    for (const queryKey of [
      deliveryDifferenceKeys.all,
      purchaseOrderKeys.all,
      purchaseRequestKeys.all,
    ]) {
      void queryClient.invalidateQueries({ queryKey });
    }
  };
}

/** Confirm the irsaliye's figure, or write what the fatura says instead. */
function BilledModal({ row, onClose }: { row: DeliveryDifference; onClose: () => void }) {
  const refresh = useRefresh();
  const [quantity, setQuantity] = useState<string | number>(Number(row.billed_quantity));
  const [note, setNote] = useState(row.note);
  const save = useMutation({
    mutationFn: () => setBilledQuantity(row.id, { quantity: String(quantity), note: note.trim() }),
    onSuccess: () => {
      refresh();
      notify.success(`${row.item_code}: faturalanan ${formatQuantity(quantity)} ${unitOf(row)}`);
      onClose();
    },
    onError: (error) => notify.error(countErrorMessage(error, 'Kaydedilemedi')),
  });
  const billed = Number(quantity) || 0;
  const price = Number(row.unit_price);
  const pending = row.status === 'pending';
  return (
    <FormModal
      opened
      onClose={onClose}
      title={pending ? 'Teslimat Farkını Onayla' : 'Faturalanan Miktarı Düzelt'}
      subtitle={`${row.supplier_name} · Sipariş #${row.purchase_order} · ${row.receipt_no}`}
      icon="fas fa-scale-unbalanced"
      submitLabel={pending ? 'Onayla' : 'Kaydet'}
      submitting={save.isPending}
      onSubmit={(event) => {
        event.preventDefault();
        if (!(billed > 0)) {
          notify.warning('Faturalanan miktarı girin');
          return;
        }
        save.mutate();
      }}
    >
      <Stack gap="sm">
        <Text size="sm">
          <strong>{row.item_code}</strong> · {row.item_name}
          <br />
          Hesaplanan {amount(row.booked_quantity, row)}
          {row.irsaliye_quantity === null
            ? ' · irsaliye miktarı girilmedi'
            : ` · irsaliye ${amount(row.irsaliye_quantity, row)}`}
        </Text>
        <NumberInput
          label={`Faturalanan miktar (${unitOf(row)})`}
          description="Tedarikçinin faturaladığı kg / metre. Stok miktarı değişmez."
          withAsterisk
          min={0}
          decimalScale={3}
          decimalSeparator=","
          thousandSeparator="."
          hideControls
          value={quantity}
          onChange={setQuantity}
        />
        {billed > 0 ? (
          <Text size="sm" data-testid="billed-preview">
            {`${formatCurrency(row.ordered_amount, row.currency)} → `}
            <strong>{formatCurrency(billed * price, row.currency)}</strong>
            {` (${differenceText(differencePercent(Number(row.booked_quantity), billed))}), `}
            {`birim fiyat ${formatCurrency(price, row.currency)} aynı kalır`}
          </Text>
        ) : null}
        <Textarea
          label="Not"
          placeholder="Örn. kantar fişi, fatura no"
          maxLength={255}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
      </Stack>
    </FormModal>
  );
}

function RefundModal({ row, onClose }: { row: DeliveryRefund; onClose: () => void }) {
  const refresh = useRefresh();
  const [value, setValue] = useState<string | number>(Number(row.refund_due));
  const [note, setNote] = useState(row.note);
  const save = useMutation({
    mutationFn: () =>
      recordRefund({
        purchase_order: row.purchase_order,
        amount: String(value),
        note: note.trim(),
      }),
    onSuccess: () => {
      refresh();
      notify.success(`Sipariş #${row.purchase_order}: geri alınan tutar kaydedildi`);
      onClose();
    },
    onError: (error) => notify.error(countErrorMessage(error, 'Kaydedilemedi')),
  });
  return (
    <FormModal
      opened
      onClose={onClose}
      title="Geri Alınan Tutarı Kaydet"
      subtitle={`${row.supplier_name} · Sipariş #${row.purchase_order}`}
      icon="fas fa-rotate-left"
      submitting={save.isPending}
      onSubmit={(event) => {
        event.preventDefault();
        const typed = Number(value) || 0;
        if (!(typed > 0) || typed > Number(row.refund_due)) {
          notify.warning(`En fazla ${formatCurrency(row.refund_due, row.currency)} girin`);
          return;
        }
        save.mutate();
      }}
    >
      <Stack gap="sm">
        <NumberInput
          label={`KDV hariç tutar (${row.currency})`}
          description={
            `Kalan ${formatCurrency(row.refund_due, row.currency)} ` +
            `(KDV dahil ${formatCurrency(row.refund_due_gross, row.currency)}). ` +
            'İade havalesi veya sonraki siparişten mahsup.'
          }
          withAsterisk
          min={0}
          decimalScale={2}
          decimalSeparator=","
          thousandSeparator="."
          hideControls
          value={value}
          onChange={setValue}
        />
        <Textarea
          label="Not"
          placeholder="Örn. havale, sonraki siparişten düşüldü"
          maxLength={255}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
      </Stack>
    </FormModal>
  );
}

/**
 * Teslimat Farkları: sheets and bars billed by another kg / metre than ordered.
 * More than 10% off waits here for procurement; orders already paid for more than
 * what came are listed until the money is back.
 */
export function DeliveryDifferencesPage() {
  const { values, apply } = useUrlFilters(URL_DEFAULTS);
  const refresh = useRefresh();
  const tab: Tab =
    (['onay', 'farkli', 'iade', 'tumu'] as const).find((t) => t === values.durum) ?? 'onay';
  const page = Math.max(1, Number.parseInt(values.page, 10) || 1);
  const pageSize = Math.max(1, Number.parseInt(values.page_size, 10) || 20);
  const [editing, setEditing] = useState<DeliveryDifference | null>(null);
  const [refunding, setRefunding] = useState<DeliveryRefund | null>(null);

  const list = useQuery({
    ...deliveryDifferencesQueryOptions({
      state: tab === 'iade' ? 'pending' : STATE[tab],
      page: tab === 'iade' ? 1 : page,
      page_size: pageSize,
      ...(tab !== 'iade' && values.search ? { search: values.search } : {}),
    }),
    placeholderData: keepPreviousData,
  });
  const refunds = useQuery({ ...deliveryRefundsQueryOptions(), enabled: tab === 'iade' });
  const failed = tab === 'iade' ? refunds.error : list.error;
  useEffect(() => {
    if (failed) notify.error(countErrorMessage(failed, 'Teslimat farkları yüklenemedi'));
  }, [failed]);

  const undo = useMutation({
    mutationFn: (row: DeliveryRefund) =>
      recordRefund({ purchase_order: row.purchase_order, undo: true }),
    onSuccess: (_data, row) => {
      refresh();
      notify.success(`Sipariş #${row.purchase_order}: iade kaydı geri alındı`);
    },
    onError: (error) => notify.error(countErrorMessage(error, 'Geri alınamadı')),
  });
  const askUndo = async (row: DeliveryRefund) => {
    const ok = await confirm({
      title: 'İade Kaydını Geri Al',
      message: `${row.supplier_name}: ${formatCurrency(row.refund_received, row.currency)} geri alındı kaydı silinsin mi?`,
      description: 'Tutar yeniden "geri alınacak" olarak görünür.',
      confirmLabel: 'Evet, Geri Al',
    });
    if (ok) undo.mutate(row);
  };

  const withCount = (label: string, count: number | undefined) =>
    count ? `${label} (${count})` : label;
  const tabs = (
    <SegmentedControl
      size="xs"
      value={tab}
      onChange={(durum) => apply({ durum, page: '1' })}
      data={[
        { value: 'onay', label: withCount('Onay Bekleyen', list.data?.pending_count) },
        { value: 'farkli', label: 'Farklı Gelenler' },
        { value: 'iade', label: withCount('Geri Alınacak', list.data?.refund_count) },
        { value: 'tumu', label: 'Tüm Teslimatlar' },
      ]}
    />
  );

  const canConfirm = list.data?.can_confirm ?? false;
  const actions = (row: DeliveryDifference): RowAction<DeliveryDifference>[] =>
    row.status === 'pending' && !canConfirm
      ? []
      : [
          {
            key: 'billed',
            label: row.status === 'pending' ? 'Onayla' : 'Düzelt',
            icon: row.status === 'pending' ? 'fas fa-check' : 'fas fa-pen',
            ...(row.status === 'pending' ? { color: 'success' as const } : {}),
            onClick: setEditing,
          },
        ];

  return (
    <>
      <PageHeader
        title="Teslimat Farkları"
        subtitle="Sac kg, boy metre üzerinden gelene göre faturalanır; %10'u aşan farkı satın alma onaylar"
        icon="scale-unbalanced"
        backTo="/procurement"
      />
      {tab === 'iade' ? (
        <DataTable
          columnsKey="delivery-refunds"
          title="Tedarikçiden Geri Alınacak"
          icon="fas fa-rotate-left"
          toolbar={tabs}
          data={refunds.data ?? []}
          columns={REFUND_COLUMNS}
          getRowId={(row) => String(row.purchase_order)}
          loading={refunds.isFetching}
          rowActions={(row) => [
            ...(Number(row.refund_due) > 0
              ? [
                  {
                    key: 'receive',
                    label: 'Geri Alındı',
                    icon: 'fas fa-check',
                    color: 'success' as const,
                    onClick: setRefunding,
                  },
                ]
              : []),
            ...(Number(row.refund_received) > 0
              ? [
                  {
                    key: 'undo',
                    label: 'Kaydı Geri Al',
                    icon: 'fas fa-undo',
                    onClick: (r: DeliveryRefund) => void askUndo(r),
                  },
                ]
              : []),
          ]}
          pagination={{ pageSize: 20 }}
          exportable={{ fileName: 'tedarikciden-geri-alinacak', sheetName: 'Geri alınacak' }}
          emptyMessage={EMPTY_TEXT.iade}
        />
      ) : (
        <DataTable
          columnsKey="delivery-differences"
          title="Teslimat Farkları"
          icon="fas fa-scale-unbalanced"
          toolbar={<Group gap="xs">{tabs}</Group>}
          filters={
            <FilterBar
              inline
              filters={[
                {
                  type: 'text',
                  key: 'search',
                  label: 'Arama',
                  placeholder: 'Tedarikçi, sipariş no, talep no, irsaliye, malzeme…',
                },
              ]}
              values={{ search: values.search }}
              onApply={(next) => apply({ ...next, page: '1' })}
              onClear={() => apply({ search: '', page: '1' })}
            />
          }
          data={list.data?.results ?? []}
          columns={COLUMNS}
          getRowId={(row) => String(row.id)}
          loading={list.isFetching}
          rowActions={actions}
          exportable={{ fileName: 'teslimat-farklari', sheetName: 'Teslimat farkları' }}
          pagination={{
            page,
            pageSize,
            total: list.data?.count ?? 0,
            onPageChange: (next) => apply({ page: String(next) }),
            onPageSizeChange: (size) => apply({ page_size: String(size), page: '1' }),
          }}
          emptyMessage={EMPTY_TEXT[tab]}
        />
      )}
      {editing ? <BilledModal row={editing} onClose={() => setEditing(null)} /> : null}
      {refunding ? <RefundModal row={refunding} onClose={() => setRefunding(null)} /> : null}
    </>
  );
}
