import { screen, within } from '@testing-library/react';
import type { DepartmentRequest, PurchaseProgress } from '@/api/general/departmentRequests';
import { renderWithProviders } from '@/test/render';
import { departmentRequestColumns } from './list/columns';
import { DepartmentRequestDetailModal } from './list/DepartmentRequestDetailModal';
import { RequestStatusBadge } from './shared';

// A request planning took over says where it stands in purchasing, not only
// "Satın Almaya Aktarıldı".

const ORDERED: PurchaseProgress = {
  stage: 'ordered',
  label: 'Sipariş Verildi',
  total: 2,
  mixed: false,
  counts: [{ stage: 'ordered', label: 'Sipariş Verildi', count: 2 }],
};

const MIXED: PurchaseProgress = {
  stage: 'proforma',
  label: 'Proforma Aşamasında',
  total: 4,
  mixed: true,
  counts: [
    { stage: 'proforma', label: 'Proforma Aşamasında', count: 1 },
    { stage: 'received', label: 'Teslim Alındı', count: 2 },
    { stage: 'cancelled', label: 'Vazgeçildi', count: 1 },
  ],
};

const base: DepartmentRequest = {
  id: 21,
  request_number: 'DR-21',
  title: 'Rulman',
  status: 'transferred',
  status_label: 'Satın Almaya Aktarıldı',
};

function statusCell(row: DepartmentRequest) {
  const column = departmentRequestColumns.find((c) => c.key === 'status')!;
  return renderWithProviders(<>{column.render!(row, 0)}</>);
}

it('shows the purchase stage of a transferred request in the Durum column', () => {
  statusCell({ ...base, purchase_progress: ORDERED });
  expect(screen.getByText('Sipariş Verildi')).toBeInTheDocument();
  expect(screen.queryByText('Satın Almaya Aktarıldı')).not.toBeInTheDocument();
});

it('names the least advanced stage with its share and lists the other stages', () => {
  statusCell({ ...base, purchase_progress: MIXED });
  expect(screen.getByText('Proforma Aşamasında (1/4)')).toBeInTheDocument();
  expect(screen.getByText('2 Teslim Alındı · 1 Vazgeçildi')).toBeInTheDocument();
});

it('keeps the plain status when there is nothing to tell', () => {
  // Transferred without planning lines: the backend sends no progress.
  const { unmount } = statusCell({ ...base, purchase_progress: null });
  expect(screen.getByText('Satın Almaya Aktarıldı')).toBeInTheDocument();
  unmount();
  // A progress on a request that is not transferred is not shown.
  renderWithProviders(
    <RequestStatusBadge
      row={{ status: 'approved', status_label: 'Onaylandı', purchase_progress: ORDERED }}
    />,
  );
  expect(screen.getByText('Onaylandı')).toBeInTheDocument();
  expect(screen.queryByText('Sipariş Verildi')).not.toBeInTheDocument();
});

it('lists every line with its stage, request and order in the detail window', async () => {
  const request: DepartmentRequest = {
    ...base,
    purchase_request_keys: ['PR-2026-0100'],
    purchase_progress: {
      ...MIXED,
      total: 2,
      counts: [
        { stage: 'proforma', label: 'Proforma Aşamasında', count: 1 },
        { stage: 'received', label: 'Teslim Alındı', count: 1 },
      ],
      lines: [
        {
          id: 1,
          stage: 'proforma',
          stage_label: 'Proforma Aşamasında',
          item_code: '730.06.004',
          item_name: 'FABRİKA BAKIM ONARIM GİDERLERİ',
          item_description: 'Rulman 6204',
          item_unit: 'adet',
          quantity: '4.000',
          planning_request_number: 'BK-588',
          purchase_request_number: 'PR-2026-0100',
          order_no: 1502,
          ordered_at: '2026-12-20',
          expected_delivery: '2026-12-27',
        },
        {
          id: 2,
          stage: 'received',
          stage_label: 'Teslim Alındı',
          item_code: '730.06.004',
          item_name: 'FABRİKA BAKIM ONARIM GİDERLERİ',
          item_description: '',
          item_unit: 'adet',
          quantity: '1.000',
          planning_request_number: 'BK-588',
          purchase_request_number: null,
          order_no: null,
          ordered_at: null,
          expected_delivery: null,
        },
      ],
    },
  };
  renderWithProviders(
    <DepartmentRequestDetailModal request={request} loading={false} onClose={() => {}} />,
  );
  expect(await screen.findByText('Satın Alma Durumu')).toBeInTheDocument();
  expect(screen.getByText('Proforma Aşamasında (1/2)')).toBeInTheDocument();

  const first = screen.getByText('Rulman 6204').closest('tr')!;
  expect(within(first).getByText('Proforma Aşamasında')).toBeInTheDocument();
  expect(within(first).getByText('4 adet')).toBeInTheDocument();
  expect(within(first).getByText('BK-588')).toBeInTheDocument();
  expect(within(first).getByText('PR-2026-0100')).toBeInTheDocument();
  expect(within(first).getByText('1502')).toBeInTheDocument();
  expect(within(first).getByText('20.12.2026')).toBeInTheDocument();
  expect(within(first).getByText('27.12.2026')).toBeInTheDocument();

  // No description: the card's name stands in; nothing ordered reads "-".
  const second = screen.getAllByText('FABRİKA BAKIM ONARIM GİDERLERİ').at(-1)!.closest('tr')!;
  expect(within(second).getByText('Teslim Alındı')).toBeInTheDocument();
  expect(within(second).getAllByText('-').length).toBeGreaterThanOrEqual(4);
});

it('has no Satın Alma Durumu section without lines', async () => {
  renderWithProviders(
    <DepartmentRequestDetailModal
      request={{ ...base, purchase_progress: null }}
      loading={false}
      onClose={() => {}}
    />,
  );
  expect(await screen.findByText('Genel Bilgiler')).toBeInTheDocument();
  expect(screen.queryByText('Satın Alma Durumu')).not.toBeInTheDocument();
  expect(screen.getByText('Satın Almaya Aktarıldı')).toBeInTheDocument();
});
