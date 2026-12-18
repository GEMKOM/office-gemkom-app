import { Button, Group, Table, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { materialTrackingErrorMessage } from '@/api/materialTracking/errors';
import {
  materialPullRequestQueryOptions,
  useCancelMaterialPullRequest,
  useClosePullRequestRemainder,
  useMarkPullRequestTransferred,
  type MaterialPullHandout,
  type MaterialPullRequest,
  type MaterialPullRequestItem,
} from '@/api/materialTracking/pullRequests';
import { hasPerm, type AuthUser } from '@/auth/authService';
import { barMetres, formatDateTime } from '@/lib/format';
import {
  confirm,
  DetailModal,
  FaIcon,
  notify,
  SizedQuantity,
  SizeNote,
  StatusBadge,
  type DetailSection,
  type StatusFamily,
} from '@/ui';
import uiClasses from '@/ui/ui.module.css';
import { DeliveryState, fmtQty, qty } from './deliveryState';
import { HandOutModal } from './HandOutModal';

// İmalata Çıkış Talebi pieces shared by Malzeme takibi and İmalata Çıkış Talepleri:
// the status pill, the destination cell, who may cancel, the cancel confirm, the
// warehouse hand-out (Teslim Et, all or part: HandOutModal), Kalanı Kapat and the detail modal.

const STATUS_LABELS: Record<string, string> = {
  pending: 'Beklemede',
  partial: 'Kısmi Verildi',
  transferred: 'Teslim Edildi',
  cancelled: 'İptal Edildi',
};
const STATUS_FAMILIES: Record<string, StatusFamily> = {
  pending: 'orange',
  partial: 'blue',
  transferred: 'green',
  cancelled: 'grey',
};

export function PullRequestStatusBadge({ status, label }: { status?: string; label?: string }) {
  const text = label || (status ? STATUS_LABELS[status] : undefined) || status || '-';
  return <StatusBadge color={(status && STATUS_FAMILIES[status]) || 'grey'}>{text}</StatusBadge>;
}

export function DestinationCell({
  request,
}: {
  request: Pick<MaterialPullRequest, 'destination_type' | 'destination_name'>;
}) {
  return (
    <Group gap={6} wrap="nowrap">
      <span>{request.destination_name || '-'}</span>
      {request.destination_type === 'subcontractor' ? (
        <StatusBadge color="purple">Taşeron</StatusBadge>
      ) : (
        <StatusBadge color="blue">Ekip</StatusBadge>
      )}
    </Group>
  );
}

/** Pending only, by an admin or by whoever asked for it (legacy canCancel). */
export function canCancelPullRequest(
  request: Pick<MaterialPullRequest, 'status' | 'requested_by'> | null | undefined,
  user: AuthUser | null | undefined,
  isAdmin: boolean,
): boolean {
  if (!request || request.status !== 'pending') return false;
  return isAdmin || (Boolean(user) && user?.id === request.requested_by);
}

/** Still waiting for the warehouse: nothing given yet, or given in part. */
export function isOpenPullRequest(request: Pick<MaterialPullRequest, 'status'> | null | undefined) {
  return request?.status === 'pending' || request?.status === 'partial';
}

/** The warehouse hands an open request out, all or part (the backend checks the same grant). */
export function canHandOutPullRequest(
  request: Pick<MaterialPullRequest, 'status'> | null | undefined,
  isAdmin: boolean,
): boolean {
  return isOpenPullRequest(request) && (isAdmin || hasPerm('access_warehouse'));
}

/**
 * Confirm, then hand out everything still left (Fason Sevkiyatı's one-click Teslim Et; the
 * detail modal lets the warehouse give part). Resolves true when the material left the warehouse.
 */
export function useHandOutPullRequestFlow() {
  const handOut = useMarkPullRequestTransferred();
  return async (request: Pick<MaterialPullRequest, 'id' | 'number' | 'destination_name'>) => {
    const ok = await confirm({
      title: 'İmalata Teslim Et',
      icon: 'fas fa-dolly',
      message:
        `${request.number} numaralı imalata çıkış talebinde kalan malzemelerin tümü ` +
        `${request.destination_name || 'hedefe'} teslim edildi mi? Stoktan imalata çıkış yapılacak.`,
      confirmLabel: 'Evet, Teslim Edildi',
      cancelLabel: 'Vazgeç',
    });
    if (!ok) return false;
    try {
      await handOut.mutateAsync({ id: request.id });
      notify.success(`${request.number} teslim edildi`);
      return true;
    } catch (error) {
      notify.error(
        materialTrackingErrorMessage(
          error,
          'İmalata çıkış talebi teslim edilirken hata oluştu',
          'Talep teslim edilemedi',
        ),
      );
      return false;
    }
  };
}

/** Kalanı Kapat: a partly given request, by whoever asked for it or the warehouse. */
export function canClosePullRequestRemainder(
  request: Pick<MaterialPullRequest, 'status' | 'requested_by'> | null | undefined,
  user: AuthUser | null | undefined,
  isAdmin: boolean,
): boolean {
  if (!request || request.status !== 'partial') return false;
  return (
    isAdmin || hasPerm('access_warehouse') || (Boolean(user) && user?.id === request.requested_by)
  );
}

/** Confirm, then close the rest; resolves true when the request ended with what was given. */
export function useClosePullRequestRemainderFlow() {
  const close = useClosePullRequestRemainder();
  return async (request: Pick<MaterialPullRequest, 'id' | 'number'>): Promise<boolean> => {
    const ok = await confirm({
      title: 'Kalanı Kapat',
      icon: 'fas fa-flag-checkered',
      message:
        `${request.number} numaralı talep verilen miktarlarla kapanacak; ` +
        'verilmeyen kalan iptal edilir ve ayrılan stok serbest kalır. Emin misiniz?',
      confirmLabel: 'Evet, Kalanı Kapat',
      cancelLabel: 'Vazgeç',
      danger: true,
    });
    if (!ok) return false;
    try {
      await close.mutateAsync(request.id);
      notify.success(`${request.number}: kalan kapatıldı`);
      return true;
    } catch (error) {
      notify.error(
        materialTrackingErrorMessage(
          error,
          'Talebin kalanı kapatılırken hata oluştu',
          'Kalan kapatılamadı',
        ),
      );
      return false;
    }
  };
}

/** Confirm, then cancel; resolves true when the request was cancelled. */
export function useCancelPullRequestFlow() {
  const cancel = useCancelMaterialPullRequest();
  return async (request: Pick<MaterialPullRequest, 'id' | 'number'>): Promise<boolean> => {
    const ok = await confirm({
      title: 'İmalata Çıkış Talebini İptal Et',
      icon: 'fas fa-ban',
      message: `${request.number} numaralı imalata çıkış talebini iptal etmek istediğinize emin misiniz?`,
      confirmLabel: 'Evet, İptal Et',
      cancelLabel: 'Vazgeç',
      danger: true,
    });
    if (!ok) return false;
    try {
      await cancel.mutateAsync(request.id);
      notify.success('İmalata çıkış talebi iptal edildi');
      return true;
    } catch (error) {
      notify.error(
        materialTrackingErrorMessage(
          error,
          'İmalata çıkış talebi iptal edilirken hata oluştu',
          'Talep iptal edilirken hata oluştu',
        ),
      );
      return false;
    }
  };
}

/**
 * A bar line's bars from the job's İş Emri stock: "6 m × 2 boy · 4 m × 1 boy"; handed out in
 * part, with the bars given so far: "6 m × 2 boy (1 verildi)".
 */
function PulledBars({ item, partial }: { item: MaterialPullRequestItem; partial: boolean }) {
  if (!item.pieces?.length) return null;
  return (
    <Text size="xs" c="dimmed" data-testid="pulled-bars">
      {item.pieces
        .map(
          (p) =>
            `${barMetres(p.length_mm)} × ${p.quantity} boy` +
            (p.heat_number ? ` (döküm ${p.heat_number})` : '') +
            (partial ? ` (${p.issued ?? 0} verildi)` : ''),
        )
        .join(' · ')}
    </Text>
  );
}

/** Kısmi Verildi or a closed rest: per line what was asked, given and is left. */
function showsGiven(request: MaterialPullRequest): boolean {
  return (
    request.status === 'partial' ||
    (request.items ?? []).some((item) => item.requested_quantity != null)
  );
}

function askedOf(item: MaterialPullRequestItem) {
  return item.requested_quantity != null ? item.requested_quantity : item.quantity;
}

function givenOf(item: MaterialPullRequestItem) {
  return item.given_quantity != null ? item.given_quantity : item.issued_quantity;
}

function GivenCells({
  request,
  item,
}: {
  request: MaterialPullRequest;
  item: MaterialPullRequestItem;
}) {
  const unit = item.item_unit || '';
  const open = qty(item.open_quantity);
  const closed = item.requested_quantity != null;
  return (
    <>
      <Table.Td ta="right" data-testid="given-cell">
        {`${fmtQty(givenOf(item))} ${unit}`.trim()}
      </Table.Td>
      <Table.Td ta="right" c={open > 0 ? 'orange.8' : 'dimmed'} data-testid="left-cell">
        {request.status === 'partial'
          ? `${fmtQty(open)} ${unit}`.trim()
          : closed
            ? 'kapatıldı'
            : '-'}
      </Table.Td>
    </>
  );
}

/** Each Teslim Et: when, who, what. */
function HandoutsList({ handouts }: { handouts: MaterialPullHandout[] }) {
  return (
    <Table verticalSpacing={4} fz="sm" data-testid="handouts">
      <Table.Tbody>
        {handouts.map((h, index) => (
          <Table.Tr key={h.id}>
            <Table.Td w={36} c="dimmed">
              {index + 1}.
            </Table.Td>
            <Table.Td w={200}>{personAt(h.given_by_name ?? undefined, h.given_at)}</Table.Td>
            <Table.Td>
              {h.lines
                .map((line) => {
                  const bars = (line.bars ?? [])
                    .map((b) => `${barMetres(b.length_mm)} × ${b.quantity}`)
                    .join(', ');
                  return (
                    `${line.item_code || '-'}: ${fmtQty(line.quantity)} ${line.item_unit || ''}`.trim() +
                    (bars ? ` (${bars} boy)` : '')
                  );
                })
                .join(' · ')}
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

/** What came back from production on İmalattan İade slips. */
function ReturnedNote({ item }: { item: MaterialPullRequestItem }) {
  if (!(qty(item.returned_quantity) > 0)) return null;
  return (
    <Text size="xs" c="blue.8" data-testid="returned-note">
      {`İmalattan iade: ${fmtQty(item.returned_quantity)} ${item.item_unit || ''}`.trim()}
    </Text>
  );
}

function personAt(name: string | undefined, at: string | null | undefined) {
  return `${name || '-'} — ${formatDateTime(at)}`;
}

function ItemsTable({ request, ledger }: { request: MaterialPullRequest; ledger: boolean }) {
  const items = request.items ?? [];
  const given = showsGiven(request);
  const partial = request.status === 'partial';
  const givenHead = given ? (
    <>
      <Table.Th ta="right">Verilen</Table.Th>
      <Table.Th ta="right">Kalan</Table.Th>
    </>
  ) : null;
  const head = ledger ? (
    <Table.Tr>
      <Table.Th>Ürün Kodu</Table.Th>
      <Table.Th>Ürün Adı</Table.Th>
      <Table.Th>İş No</Table.Th>
      <Table.Th ta="right">Bu Talep</Table.Th>
      {givenHead}
      <Table.Th>Teslim</Table.Th>
      <Table.Th ta="right" title="Planlama kalemi için depoya giren toplam">
        Teslim Alınan
      </Table.Th>
      <Table.Th ta="right" title="İptal edilmemiş tüm imalata çıkış talepleri (bu talep dahil)">
        Çıkan
      </Table.Th>
      <Table.Th ta="right" title="Depoda hâlâ imalata çıkabilecek miktar">
        Depoda Kalan
      </Table.Th>
    </Table.Tr>
  ) : (
    <Table.Tr>
      <Table.Th>Ürün Kodu</Table.Th>
      <Table.Th>Ürün Adı</Table.Th>
      <Table.Th>İş No</Table.Th>
      <Table.Th>Miktar</Table.Th>
      <Table.Th>Birim</Table.Th>
      {givenHead}
      <Table.Th>Teslim Alındı mı</Table.Th>
    </Table.Tr>
  );
  const optionalQty = (value: string | number | null | undefined) =>
    value != null ? fmtQty(value) : '-';

  return (
    <Table.ScrollContainer minWidth={(ledger ? 760 : 560) + (given ? 160 : 0)}>
      <Table verticalSpacing="xs" fz="sm">
        <Table.Thead>{head}</Table.Thead>
        <Table.Tbody>
          {items.length === 0 ? (
            <Table.Tr>
              <Table.Td colSpan={(ledger ? 8 : 6) + (given ? 2 : 0)} ta="center" c="dimmed">
                Kalem yok
              </Table.Td>
            </Table.Tr>
          ) : (
            items.map((item, index) => {
              const delivery = (
                <DeliveryState
                  row={{
                    is_delivered: item.is_delivered,
                    delivered_quantity: item.delivered_quantity,
                    quantity: item.planning_quantity,
                    item_unit: item.item_unit,
                  }}
                />
              );
              return ledger ? (
                <Table.Tr key={item.id ?? index}>
                  <Table.Td className={uiClasses.code}>{item.item_code || '-'}</Table.Td>
                  <Table.Td>
                    {item.item_name || '-'}
                    {item.size_parts ? null : <SizeNote text={item.size_summary} />}
                    <PulledBars item={item} partial={partial} />
                    <ReturnedNote item={item} />
                  </Table.Td>
                  <Table.Td>{item.job_no || '-'}</Table.Td>
                  <Table.Td ta="right" fw={600}>
                    {item.size_parts && !given ? (
                      <SizedQuantity sizeParts={item.size_parts} />
                    ) : (
                      `${fmtQty(askedOf(item))} ${item.item_unit || ''}`.trim()
                    )}
                  </Table.Td>
                  {given ? <GivenCells request={request} item={item} /> : null}
                  <Table.Td>{delivery}</Table.Td>
                  <Table.Td ta="right">{optionalQty(item.delivered_quantity)}</Table.Td>
                  <Table.Td ta="right">{optionalQty(item.pulled_quantity)}</Table.Td>
                  <Table.Td
                    ta="right"
                    c={qty(item.quantity_available_to_pull) > 0 ? 'green.7' : 'dimmed'}
                  >
                    {optionalQty(item.quantity_available_to_pull)}
                  </Table.Td>
                </Table.Tr>
              ) : (
                <Table.Tr key={item.id ?? index}>
                  <Table.Td className={uiClasses.code}>{item.item_code || '-'}</Table.Td>
                  <Table.Td>
                    {item.item_name || '-'}
                    {item.size_parts ? null : <SizeNote text={item.size_summary} />}
                    <PulledBars item={item} partial={partial} />
                    <ReturnedNote item={item} />
                  </Table.Td>
                  <Table.Td>{item.job_no || '-'}</Table.Td>
                  <Table.Td>
                    {item.size_parts && !given ? (
                      <SizedQuantity sizeParts={item.size_parts} />
                    ) : (
                      fmtQty(askedOf(item))
                    )}
                  </Table.Td>
                  <Table.Td>{item.item_unit || '-'}</Table.Td>
                  {given ? <GivenCells request={request} item={item} /> : null}
                  <Table.Td>{delivery}</Table.Td>
                </Table.Tr>
              );
            })
          )}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

export interface PullRequestDetailModalProps {
  /** null: closed. */
  requestId: number | null;
  onClose: () => void;
  user: AuthUser | null | undefined;
  isAdmin: boolean;
  /**
   * The İmalata Çıkış Talepleri layout: the warehouse ledger columns per line,
   * usernames as a fallback and `Kalemler (n)`.
   */
  ledger?: boolean;
  /** Shows "Excel'e Aktar" in the footer. */
  onExport?: (request: MaterialPullRequest) => void;
}

/** Port of showPullRequestDetail / showDetail (DisplayModal) of both pages. */
export function PullRequestDetailModal({
  requestId,
  onClose,
  user,
  isAdmin,
  ledger = false,
  onExport,
}: PullRequestDetailModalProps) {
  const detail = useQuery({
    ...materialPullRequestQueryOptions(requestId ?? 0),
    enabled: requestId !== null,
  });
  const cancelFlow = useCancelPullRequestFlow();
  const closeFlow = useClosePullRequestRemainderFlow();
  const [handingOut, setHandingOut] = useState(false);
  const request = requestId !== null ? detail.data : undefined;

  useEffect(() => {
    if (requestId === null || !detail.isError) return;
    notify.error(
      materialTrackingErrorMessage(
        detail.error,
        'İmalata çıkış talebi yüklenirken hata oluştu',
        'Talep detayı yüklenemedi',
      ),
    );
    onClose();
  }, [requestId, detail.isError, detail.error, onClose]);

  const sections: DetailSection[] = request
    ? [
        {
          title: 'Genel Bilgiler',
          icon: 'fas fa-info-circle',
          fields: [
            {
              label: 'Talep No',
              span: 4,
              render: <span className={uiClasses.code}>{request.number || '-'}</span>,
            },
            {
              label: 'Durum',
              span: 4,
              render: (
                <PullRequestStatusBadge status={request.status} label={request.status_label} />
              ),
            },
            { label: 'Hedef', span: 4, render: <DestinationCell request={request} /> },
            {
              label: 'Talep Eden',
              span: 6,
              value: personAt(
                request.requested_by_name || (ledger ? request.requested_by_username : undefined),
                request.requested_at,
              ),
            },
            {
              label: request.status === 'partial' ? 'Son Teslim Eden' : 'Teslim Eden',
              span: 6,
              hidden: !request.confirmed_by,
              value: personAt(
                request.confirmed_by_name || (ledger ? request.confirmed_by_username : undefined),
                request.confirmed_at,
              ),
            },
            {
              label: 'İptal Eden',
              span: 6,
              hidden: !request.cancelled_by,
              value: personAt(request.cancelled_by_name, request.cancelled_at),
            },
            {
              label: 'Kalanı Kapatan',
              span: 6,
              hidden: !request.closed_by,
              value: personAt(request.closed_by_name ?? undefined, request.closed_at),
            },
            { label: 'Not', span: 12, value: request.note || '-' },
          ],
        },
        {
          title: ledger ? `Kalemler (${request.items?.length ?? 0})` : 'Kalemler',
          icon: 'fas fa-list',
          content: <ItemsTable request={request} ledger={ledger} />,
        },
        {
          title: `Teslimatlar (${request.handouts?.length ?? 0})`,
          icon: 'fas fa-truck-loading',
          // One Teslim Et for the whole request needs no list.
          hidden:
            !request.handouts?.length || (!showsGiven(request) && request.handouts.length < 2),
          content: <HandoutsList handouts={request.handouts ?? []} />,
        },
      ]
    : [];

  let footerActions: ReactNode = null;
  if (request) {
    footerActions = (
      <>
        {onExport ? (
          <Button
            variant="default"
            leftSection={<FaIcon icon="fas fa-file-excel" />}
            onClick={() => onExport(request)}
          >
            Excel&apos;e Aktar
          </Button>
        ) : null}
        {canHandOutPullRequest(request, isAdmin) ? (
          <Button
            color="green"
            leftSection={<FaIcon icon="fas fa-dolly" />}
            onClick={() => setHandingOut(true)}
          >
            {request.status === 'partial' ? 'Kalanı Teslim Et' : 'Teslim Et'}
          </Button>
        ) : null}
        {canClosePullRequestRemainder(request, user, isAdmin) ? (
          <Button
            color="orange"
            variant="light"
            leftSection={<FaIcon icon="fas fa-flag-checkered" />}
            onClick={() => void closeFlow(request)}
          >
            Kalanı Kapat
          </Button>
        ) : null}
        {canCancelPullRequest(request, user, isAdmin) ? (
          <Button
            color="red"
            variant="light"
            leftSection={<FaIcon icon="fas fa-ban" />}
            onClick={() => {
              // Legacy hides the detail before asking.
              onClose();
              void cancelFlow(request);
            }}
          >
            Talebi İptal Et
          </Button>
        ) : null}
      </>
    );
  }

  return (
    <>
      <DetailModal
        opened={requestId !== null && !detail.isError && !handingOut}
        onClose={onClose}
        title={request ? `İmalata Çıkış Talebi — ${request.number}` : 'İmalata Çıkış Talebi'}
        icon="fas fa-dolly"
        size="lg"
        loading={requestId !== null && detail.isPending}
        sections={sections}
        footerActions={footerActions}
      />
      <HandOutModal
        request={handingOut && request ? request : null}
        onClose={() => setHandingOut(false)}
      />
    </>
  );
}
