import { Button, Modal, Stack, Table, Text, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  attachPlanningItemsToPurchaseRequest,
  findPurchaseRequestByNumber,
  getPlanningItemsFiles,
  getPlanningRequest,
  type AttachPlanningError,
} from '@/api/procurement/purchaseRequests';
import { formatDate, formatDateTime, formatQuantity } from '@/lib/format';
import {
  DetailModal,
  FileAttachments,
  ModalBody,
  ModalFooter,
  ModalHeader,
  modalClassNames,
  notify,
} from '@/ui';
import { toAttachment } from '../../shared/badges';
import { PRIORITY_LABELS } from '../lines/linesFilters';

// Dialogs of the planning lines on Talep Oluştur: attach lines to an existing
// purchase request, a line's files, and its planning request.

const PR_NUMBER = /^PR-\d{4}-\d+$/i;

export function AttachToPrModal({
  itemIds,
  onClose,
  onDone,
}: {
  itemIds: number[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const value = number.trim();
    if (!value) {
      notify.error('Satın alma talebi numarası gereklidir');
      return;
    }
    if (!PR_NUMBER.test(value)) {
      notify.error(
        'Geçersiz satın alma talebi numarası formatı. Format: PR-YYYY-#### (örn: PR-2025-0347)',
      );
      return;
    }
    setBusy(true);
    try {
      // Exact match: legacy took the first filter result and could attach to another PR.
      const { match } = await findPurchaseRequestByNumber(value, { page_size: 1 });
      if (!match) {
        notify.error(`Satın alma talebi bulunamadı: ${value}`);
        return;
      }
      const response = await attachPlanningItemsToPurchaseRequest(match.id, itemIds);
      notify.success(response?.detail || 'Malzemeler başarıyla eklendi');
      onDone();
    } catch (error) {
      const data = (error as AttachPlanningError).data;
      let message = data?.detail || (error as Error).message || 'Malzemeler eklenirken hata oluştu';
      if (data?.errors?.length) message += `\n\n${data.errors.join('\n')}`;
      if (data?.note) message += `\n\n${data.note}`;
      notify.error(message, { autoClose: message.includes('\n') ? 10000 : 5000 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      opened
      onClose={onClose}
      withCloseButton={false}
      classNames={modalClassNames}
      padding={0}
    >
      <ModalHeader title="Mevcut Satın Alma Talebine Ekle" icon="fas fa-link" />
      <ModalBody>
        <Stack gap="sm">
          <Text fw={600} size="sm">
            <i className="fas fa-info-circle" style={{ marginRight: 4 }} />
            Satın Alma Talebi Bilgileri
          </Text>
          <TextInput
            label="Satın Alma Talebi No"
            required
            placeholder="PR-2025-0347"
            description="Satın alma talebi numarasını girin (örn: PR-2025-0347)"
            leftSection={<i className="fas fa-hashtag" />}
            value={number}
            onChange={(e) => setNumber(e.currentTarget.value)}
          />
          <TextInput
            label="Seçilen Malzemeler"
            readOnly
            value={`${itemIds.length} malzeme seçildi`}
            leftSection={<i className="fas fa-list" />}
          />
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button variant="default" onClick={onClose}>
          İptal
        </Button>
        <Button loading={busy} onClick={() => void save()}>
          Ekle
        </Button>
      </ModalFooter>
    </Modal>
  );
}

export function PlanningItemFilesModal({
  id,
  name,
  onClose,
}: {
  id: number;
  name: string;
  onClose: () => void;
}) {
  const files = useQuery({
    queryKey: ['planningItems', 'files', id] as const,
    queryFn: () => getPlanningItemsFiles([id]),
  });
  const entry = files.data?.find((i) => i.item_id === id);
  useEffect(() => {
    if (files.isError) {
      notify.error(`Malzeme dosyaları yüklenirken hata oluştu: ${(files.error as Error).message}`);
      onClose();
    } else if (files.isSuccess && !entry?.files?.length) {
      notify.info('Bu malzeme için dosya bulunmuyor');
      onClose();
    }
    // Once per result.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files.isError, files.isSuccess]);
  if (!entry?.files?.length) return null;
  return (
    <DetailModal
      opened
      onClose={onClose}
      icon="fas fa-paperclip"
      size="lg"
      title={`${entry.item_name || name || 'Malzeme'} - Dosyalar`}
      sections={[
        {
          content: <FileAttachments readOnly layout="grid" files={entry.files.map(toAttachment)} />,
        },
      ]}
    />
  );
}

export function PlanningRequestModal({ id, onClose }: { id: number; onClose: () => void }) {
  const request = useQuery({
    queryKey: ['planningRequests', 'detail', id] as const,
    queryFn: ({ signal }) => getPlanningRequest(id, signal),
  });
  useEffect(() => {
    notify.info('Planlama talebi detayları yükleniyor...', { autoClose: 2000 });
  }, []);
  useEffect(() => {
    if (request.isError) {
      notify.error(
        `Planlama talebi detayları yüklenirken hata oluştu: ${(request.error as Error).message}`,
      );
      onClose();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request.isError]);
  const r = request.data;
  if (!r) return null;
  return (
    <DetailModal
      opened
      onClose={onClose}
      icon="fas fa-clipboard-list"
      size="xl"
      title={`Planlama Talebi - ${r.request_number || '-'}`}
      sections={[
        {
          title: 'Genel Bilgiler',
          fields: [
            { label: 'Talep No', value: r.request_number || '-' },
            { label: 'Durum', value: r.status_label || r.status || '-' },
            {
              label: 'Öncelik',
              value: (r.priority && PRIORITY_LABELS[r.priority]) || r.priority || 'Normal',
            },
            { label: 'Başlık', value: r.title, hidden: !r.title },
            { label: 'Açıklama', value: r.description, hidden: !r.description, span: 12 },
            { label: 'İhtiyaç Tarihi', value: r.needed_date ? formatDate(r.needed_date) : '-' },
            {
              label: 'Oluşturulma',
              value: r.created_at ? formatDateTime(r.created_at, { second: '2-digit' }) : '-',
            },
            {
              label: 'Oluşturan',
              value: r.created_by_full_name || r.created_by_username,
              hidden: !(r.created_by_full_name || r.created_by_username),
            },
          ],
        },
        {
          title: 'Talep Edilen Malzemeler',
          hidden: !r.items?.length,
          content: (
            <Table fz="sm">
              <Table.Thead>
                <Table.Tr>
                  {[
                    '#',
                    'Malzeme Kodu',
                    'Malzeme Adı',
                    'Malzeme Açıklaması',
                    'İş No',
                    'Miktar',
                    'Birim',
                    'Teknik Özellikler',
                  ].map((h) => (
                    <Table.Th key={h}>{h}</Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {(r.items ?? []).map((item, i) => (
                  <Table.Tr key={item.id ?? i}>
                    <Table.Td>{i + 1}</Table.Td>
                    <Table.Td>
                      <strong>{item.item_code || '-'}</strong>
                    </Table.Td>
                    <Table.Td>{item.item_name || '-'}</Table.Td>
                    <Table.Td>{item.item_description || '-'}</Table.Td>
                    <Table.Td>{item.job_no || '-'}</Table.Td>
                    <Table.Td>{item.quantity_to_purchase ? formatQuantity(item.quantity_to_purchase) : '-'}</Table.Td>
                    <Table.Td>{item.item_unit || '-'}</Table.Td>
                    <Table.Td>{item.specifications || '-'}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          ),
        },
        {
          title: 'Dosya Ekleri',
          hidden: !r.files?.length,
          content: (
            <FileAttachments readOnly layout="grid" files={(r.files ?? []).map(toAttachment)} />
          ),
        },
      ]}
    />
  );
}
