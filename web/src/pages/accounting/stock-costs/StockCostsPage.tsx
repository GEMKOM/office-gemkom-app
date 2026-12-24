import { Button, Modal } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  cancelCostUpload,
  costUploadQueryOptions,
  costUploadsQueryOptions,
  fetchStockValue,
  stockValueKeys,
  unitLabel,
  type CostUpload,
  type UploadedCost,
} from '@/api/warehouse/stockValue';
import { formatDate, formatDateTime, formatNumber } from '@/lib/format';
import {
  confirm,
  DataTable,
  errorMessage,
  FaIcon,
  ModalBody,
  ModalHeader,
  modalClassNames,
  notify,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
} from '@/ui';
import { unitPrice } from '../stock-value/UnitCostText';
import { CostUploadModal } from './CostUploadModal';
import { COST_LIST_COLUMNS, costListRows } from './costFile';

const COLUMNS: DataTableColumn<CostUpload>[] = [
  { key: 'created_at', header: 'Yüklendi', render: (row) => formatDateTime(row.created_at) },
  { key: 'created_by_name', header: 'Yükleyen' },
  { key: 'file_name', header: 'Dosya', maxWidth: 320 },
  { key: 'cost_count', header: 'Maliyet', align: 'right' },
  { key: 'note', header: 'Not', maxWidth: 320 },
  {
    key: 'state',
    header: 'Durum',
    render: (row) =>
      row.cancelled_at ? (
        <StatusBadge color="grey">
          {`Geri alındı · ${row.cancelled_by_name ?? ''} ${formatDate(row.cancelled_at)}`}
        </StatusBadge>
      ) : (
        <StatusBadge color="green">Kullanımda</StatusBadge>
      ),
  },
];

const COST_COLUMNS: DataTableColumn<UploadedCost>[] = [
  { key: 'code', header: 'Stok Kodu' },
  { key: 'name', header: 'Stok Adı', maxWidth: 320 },
  {
    key: 'unit_cost',
    header: 'Birim maliyet',
    align: 'right',
    accessor: (row) => Number(row.unit_cost),
    render: (row) => `${unitPrice(row.unit_cost, row.currency)} / ${unitLabel(row.unit)}`,
    exportFormat: '#,##0.00####',
  },
  { key: 'currency', header: 'Para birimi', exportOnly: true },
  { key: 'unit', header: 'Birim', exportOnly: true, exportValue: (row) => unitLabel(row.unit) },
  { key: 'cost_date', header: 'Maliyet tarihi', render: (row) => formatDate(row.cost_date) },
  { key: 'source', header: 'Kaynak' },
  { key: 'note', header: 'Not', maxWidth: 260 },
];

function UploadModal({ upload, onClose }: { upload: CostUpload; onClose: () => void }) {
  const { data, isPending, error } = useQuery(costUploadQueryOptions(upload.id));
  return (
    <Modal
      opened
      onClose={onClose}
      size="min(1100px, 95vw)"
      withCloseButton={false}
      classNames={modalClassNames}
    >
      <ModalHeader
        title={upload.file_name || 'Maliyet yüklemesi'}
        subtitle={`${formatDateTime(upload.created_at)} · ${upload.created_by_name ?? ''}`}
        icon="fas fa-coins"
      />
      <ModalBody>
        <DataTable
          data={data?.costs ?? []}
          columns={COST_COLUMNS}
          getRowId={(row) => row.code}
          loading={isPending}
          emptyMessage={error ? errorMessage(error) : 'Maliyet yok'}
          pagination={{ pageSize: 50 }}
          exportable={{ fileName: `stok-maliyetleri-${upload.id}`, sheetName: 'Maliyetler' }}
        />
      </ModalBody>
    </Modal>
  );
}

/** Stok Maliyetleri: accounting's unit costs, loaded from Excel, one upload per row. */
export function StockCostsPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [uploading, setUploading] = useState(false);
  const [listing, setListing] = useState(false);
  const [open, setOpen] = useState<CostUpload | null>(null);
  const query = useQuery(costUploadsQueryOptions(page, pageSize));
  const canManage = query.data?.can_manage ?? false;

  const downloadList = async () => {
    setListing(true);
    try {
      const [none, doubtful, { exportToExcel }] = await Promise.all([
        fetchStockValue({ basis: 'none', page_size: 'all' }),
        fetchStockValue({ problem: 'doubtful', page_size: 'all' }),
        import('@/ui/DataTable/exportExcel'),
      ]);
      const rows = costListRows([...none.results, ...doubtful.results]);
      if (rows.length === 0) {
        notify.info('Stokta maliyeti olmayan kart yok');
        return;
      }
      await exportToExcel(rows, COST_LIST_COLUMNS, {
        fileName: `maliyeti-olmayanlar-${none.date}`,
        sheetName: 'Maliyeti olmayanlar',
      });
      notify.success(`${formatNumber(rows.length, 0)} stok kodu listelendi`);
    } catch (error) {
      notify.error(errorMessage(error));
    } finally {
      setListing(false);
    }
  };

  const undo = async (upload: CostUpload) => {
    const ok = await confirm({
      title: 'Yüklemeyi Geri Al',
      message: `${formatNumber(upload.cost_count, 0)} maliyet raporlardan çıkarılsın mı?`,
      description: 'Bu kartlar önceki maliyetlerine, yoksa son sipariş fiyatına döner.',
      confirmLabel: 'Geri Al',
      danger: true,
    });
    if (!ok) return;
    try {
      await cancelCostUpload(upload.id);
      notify.success('Yükleme geri alındı');
      void queryClient.invalidateQueries({ queryKey: stockValueKeys.all });
      void queryClient.invalidateQueries({ queryKey: stockValueKeys.uploads });
    } catch (error) {
      notify.error(errorMessage(error));
    }
  };

  return (
    <>
      <PageHeader
        title="Stok Maliyetleri"
        subtitle="Muhasebenin stok kartları için verdiği birim maliyetler (KDV hariç)"
        icon="coins"
        backTo="/accounting/"
        actions={
          <>
            <Button
              variant="default"
              loading={listing}
              leftSection={<FaIcon icon="fas fa-file-download" />}
              onClick={() => void downloadList()}
            >
              Maliyeti Olmayanlar Listesi
            </Button>
            {canManage ? (
              <Button
                leftSection={<FaIcon icon="fas fa-file-upload" />}
                onClick={() => setUploading(true)}
              >
                Maliyet Yükle
              </Button>
            ) : null}
          </>
        }
      />
      <DataTable
        title="Yüklemeler"
        icon="fas fa-history"
        data={query.data?.results ?? []}
        columns={COLUMNS}
        getRowId={(row) => String(row.id)}
        loading={query.isFetching}
        sortable={false}
        emptyMessage={query.error ? errorMessage(query.error) : 'Henüz maliyet yüklenmedi'}
        onRowClick={setOpen}
        pagination={{
          page,
          pageSize,
          total: query.data?.count ?? 0,
          onPageChange: setPage,
          onPageSizeChange: setPageSize,
        }}
        rowActions={(row) => [
          {
            key: 'open',
            label: 'Maliyetleri Gör',
            icon: 'fas fa-eye',
            onClick: () => setOpen(row),
          },
          {
            key: 'undo',
            label: 'Geri Al',
            icon: 'fas fa-undo',
            color: 'red',
            hidden: !canManage || row.cancelled_at !== null,
            onClick: () => void undo(row),
          },
        ]}
      />
      {uploading ? <CostUploadModal onClose={() => setUploading(false)} /> : null}
      {open ? <UploadModal upload={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
