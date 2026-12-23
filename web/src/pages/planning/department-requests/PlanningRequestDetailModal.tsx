import {
  Anchor,
  Badge,
  Box,
  Button,
  Group,
  Stack,
  Table,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { cutPartsText, cuttingPlanHref } from '@/api/manufacturing/cuttingPlans';
import {
  markReadyForProcurement,
  planningRequestKeys,
  type PlanningRequest,
  type PlanningRequestItem,
  type PurchaseRequestInfo,
} from '@/api/planning/planningRequests';
import type { SizeParts } from '@/api/types';
import { clip, formatQuantity } from '@/lib/format';
import { shareSizeParts, wholeBarParts } from '@/lib/sizeParts';
import {
  DetailModal,
  errorMessage,
  FaIcon,
  FileAttachments,
  FormModal,
  notify,
  SizedQuantity,
  SizeNote,
  StatusBadge,
  type DetailSection,
} from '@/ui';
import { NeoAskButton } from '@/neo';
import {
  OpenQuestionBadge,
  RequestQuestions,
  useRequestQuestions,
} from '../../shared/planning-questions/PlanningQuestions';
import { PlanningStatusBadge, PriorityBadge } from './columns';
import { toAttachmentFiles } from './DepartmentRequestDetailModal';
import { downloadItemsCsv } from './exportCsv';
import { purchaseRequestFamily } from './logic';
import {
  StockFillsMark,
  StockSwitchButton,
  StockSwitchModal,
  SWITCHABLE_STATUSES,
} from './StockSwitch';

function PurchaseRequests({ info }: { info: PurchaseRequestInfo[] | null | undefined }) {
  if (!info || info.length === 0) return <>-</>;
  return (
    <Group gap={4}>
      {info.map((pr, index) => (
        <StatusBadge key={index} color={purchaseRequestFamily(pr.status)}>
          {pr.request_number || '-'}
        </StatusBadge>
      ))}
    </Group>
  );
}

/** Ürün Adı stops here with "…"; the full name is in the hover (as in Malzeme Maliyeti Satırları). */
export const ITEM_NAME_LIMIT = 40;

/**
 * The name, clipped, with the line's Açıklama and Özellikler in the hover:
 * they used to be columns of their own and pushed the table past a laptop
 * screen. A note icon marks a line that has either.
 */
function ItemNameCell({ item }: { item: PlanningRequestItem }) {
  if (item.linear_session) return <CuttingPlanNameCell item={item} plan={item.linear_session} />;
  const name = (item.item_name || '').trim();
  const description = (item.item_description || '').trim();
  const specs = (item.specifications || '').trim();
  const shown = name || description;
  const hover = [
    shown.length > ITEM_NAME_LIMIT ? shown : '',
    name && description ? `Açıklama: ${description}` : '',
    specs ? `Özellikler: ${specs}` : '',
  ].filter(Boolean);
  const hasNote = Boolean((name && description) || specs);
  return (
    <Tooltip
      label={hover.join('\n')}
      disabled={hover.length === 0}
      multiline
      maw={360}
      withArrow
      openDelay={200}
      style={{ whiteSpace: 'pre-line' }}
    >
      <Box component="span" style={{ whiteSpace: 'nowrap' }} data-testid="item-name">
        {shown ? clip(shown, ITEM_NAME_LIMIT) : '-'}
        {hasNote ? (
          <>
            {' '}
            <FaIcon icon="fas fa-comment-dots" color="var(--mantine-color-dimmed)" />
          </>
        ) : null}
      </Box>
    </Tooltip>
  );
}

/**
 * A line a Lineer Kesim cutting plan made (whole bars): under the name, a link to the plan and
 * the parts its bars are cut into, instead of the note icon.
 */
function CuttingPlanNameCell({ item, plan }: { item: PlanningRequestItem; plan: string }) {
  const name = (item.item_name || item.item_description || '').trim();
  const parts = cutPartsText(item.specifications);
  return (
    <Box data-testid="item-name">
      <Tooltip label={name} disabled={name.length <= ITEM_NAME_LIMIT} maw={360} withArrow>
        <Box component="span" style={{ whiteSpace: 'nowrap' }}>
          {name ? clip(name, ITEM_NAME_LIMIT) : '-'}
        </Box>
      </Tooltip>
      <Text size="xs" c="dimmed">
        <Anchor
          href={cuttingPlanHref(plan)}
          target="_blank"
          rel="noopener"
          size="xs"
          title="Kesim planını yeni sekmede aç"
          style={{ whiteSpace: 'nowrap' }}
        >
          Kesim planı {plan}
        </Anchor>
        {parts ? ` · ${parts}` : null}
      </Text>
    </Box>
  );
}

/** A share of the line (from stock / to buy): pieces first for plate / boy, else "12 adet". */
function Share({
  parts,
  quantity,
  unit,
  bold,
}: {
  parts: SizeParts | null;
  quantity: PlanningRequestItem['quantity'];
  unit: string;
  bold?: boolean;
}) {
  if (parts) return <SizedQuantity sizeParts={parts} />;
  return (
    <Text span size="sm" fw={bold ? 700 : undefined} style={{ whiteSpace: 'nowrap' }}>
      {formatQuantity(quantity || 0)}{' '}
      <Text span size="xs" c="dimmed">
        {unit}
      </Text>
    </Text>
  );
}

const nowrap = { whiteSpace: 'nowrap' } as const;

function ItemsTable({
  request,
  onFillFromStock,
}: {
  request: PlanningRequest;
  onFillFromStock: (item: PlanningRequestItem) => void;
}) {
  // Stoktan Karşıla only while the request is with procurement.
  const canSwitch = SWITCHABLE_STATUSES.has(request.status ?? '');
  return (
    <Table.ScrollContainer minWidth={880}>
      <Table
        striped
        withTableBorder
        verticalSpacing={4}
        horizontalSpacing="xs"
        fz="sm"
        data-testid="planning-items-table"
      >
        <Table.Thead>
          <Table.Tr>
            <Table.Th w={28}>#</Table.Th>
            <Table.Th style={nowrap}>Ürün Kodu</Table.Th>
            <Table.Th>Ürün Adı</Table.Th>
            <Table.Th style={nowrap}>İş No</Table.Th>
            <Table.Th ta="right">Envanterden</Table.Th>
            <Table.Th ta="right" style={nowrap}>
              Satın Alınacak
            </Table.Th>
            <Table.Th>Öncelik</Table.Th>
            <Table.Th style={nowrap}>Satın Alma Talebi</Table.Th>
            <Table.Th ta="center" w={48}>
              <Tooltip label="Dosyalar" withArrow>
                <span aria-label="Dosyalar">
                  <FaIcon icon="fas fa-paperclip" />
                </span>
              </Tooltip>
            </Table.Th>
            {canSwitch ? (
              <Table.Th w={40} aria-label="Stoktan Karşıla">
                <Tooltip label="Stoktan Karşıla" withArrow>
                  <span>
                    <FaIcon icon="fas fa-dolly" />
                  </span>
                </Tooltip>
              </Table.Th>
            ) : null}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {(request.items ?? []).map((item, index) => {
            const files = item.files?.length ?? 0;
            // A plate / boy line: each share in pieces first ("3 adet × 0,05 m").
            const unit = item.item_unit || 'adet';
            // A cutting plan's line buys whole bars: "3 boy × 6 m".
            const bars = item.linear_session ? wholeBarParts : (parts: SizeParts | null) => parts;
            const fromStock = bars(
              shareSizeParts(item, item.quantity_from_inventory, {
                lineQuantity: item.quantity,
                unit,
              }),
            );
            const toBuy = bars(
              shareSizeParts(item, item.quantity_to_purchase, {
                lineQuantity: item.quantity,
                unit,
              }),
            );
            return (
              <Table.Tr key={item.id ?? index}>
                <Table.Td c="dimmed">{index + 1}</Table.Td>
                <Table.Td fw={700} style={nowrap}>
                  {item.item_code || '-'}
                </Table.Td>
                <Table.Td>
                  <ItemNameCell item={item} />
                  {item.open_question ? (
                    <div>
                      <OpenQuestionBadge question={item.open_question} />
                    </div>
                  ) : null}
                  {item.on_plan_revision ? (
                    <span title="Kesim planı revize ediliyor; revizyon bitene kadar satın alınamaz">
                      <StatusBadge color="orange">Kesim planı revize ediliyor</StatusBadge>
                    </span>
                  ) : null}
                </Table.Td>
                <Table.Td style={nowrap}>{item.job_no || '-'}</Table.Td>
                <Table.Td ta="right">
                  <Share parts={fromStock} quantity={item.quantity_from_inventory} unit={unit} />
                  <StockFillsMark item={item} />
                </Table.Td>
                <Table.Td ta="right">
                  <Share parts={toBuy} quantity={item.quantity_to_purchase} unit={unit} bold />
                  {/* The pieces its quantity comes from, unless a share already shows them. */}
                  {fromStock || toBuy ? null : (
                    <SizeNote text={item.size_summary || item.size_label} />
                  )}
                </Table.Td>
                <Table.Td>
                  <PriorityBadge priority={item.priority || 'normal'} />
                </Table.Td>
                <Table.Td>
                  <PurchaseRequests info={item.purchase_request_info} />
                </Table.Td>
                <Table.Td ta="center">
                  {files > 0 ? (
                    <Badge color="cyan" variant="light" size="sm" title={`${files} dosya`}>
                      {files}
                    </Badge>
                  ) : (
                    <Text span c="dimmed">
                      -
                    </Text>
                  )}
                </Table.Td>
                {canSwitch ? (
                  <Table.Td ta="center">
                    <StockSwitchButton item={item} onOpen={onFillFromStock} />
                  </Table.Td>
                ) : null}
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

function ItemFiles({ request }: { request: PlanningRequest }) {
  return (
    <Stack gap="md">
      {(request.items ?? []).map((item, index) =>
        item.files && item.files.length > 0 ? (
          <Box key={item.id ?? index}>
            <Text size="sm" c="dimmed" fw={600} mb={4}>
              <FaIcon icon="fas fa-box" /> {item.item_code || item.item_name || `Ürün ${index + 1}`}
              {item.item_name && item.item_code ? ` - ${item.item_name}` : ''}
            </Text>
            <FileAttachments files={toAttachmentFiles(item.files)} layout="grid" readOnly />
          </Box>
        ) : null,
      )}
    </Stack>
  );
}

/** Legacy showErpCodeModal: the ERP code marks the request ready for procurement. */
function ErpCodeModal({
  request,
  onClose,
  onDone,
}: {
  request: PlanningRequest;
  onClose: () => void;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm({
    initialValues: { erp_code: request.erp_code || '' },
    validate: { erp_code: (value) => (value.trim() ? null : 'ERP kodu gereklidir') },
  });
  const mark = useMutation({
    mutationFn: (code: string) => markReadyForProcurement(request.id, code),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: planningRequestKeys.all }),
  });
  return (
    <FormModal
      opened
      onClose={onClose}
      title="ERP Kodu Gir"
      icon="fas fa-code"
      size="md"
      submitLabel="Kaydet"
      submitting={mark.isPending}
      onSubmit={form.onSubmit(async ({ erp_code }) => {
        try {
          await mark.mutateAsync(erp_code);
          notify.success('Planlama talebi satın alma için hazır olarak işaretlendi');
          onDone();
        } catch (error) {
          notify.error(errorMessage(error));
        }
      })}
    >
      <TextInput
        label="ERP Kodu"
        placeholder="ERP sistem kodunu girin"
        description="Planlama talebini satın alma için hazır olarak işaretlemek için ERP kodu gereklidir."
        withAsterisk
        data-autofocus
        {...form.getInputProps('erp_code')}
      />
    </FormModal>
  );
}

export interface PlanningRequestDetailModalProps {
  request: PlanningRequest | undefined;
  loading: boolean;
  onClose: () => void;
}

/** Port of showPlanningRequestDetailsModal (department-requests.js). */
export function PlanningRequestDetailModal({
  request: r,
  loading,
  onClose,
}: PlanningRequestDetailModalProps) {
  const [erpOpen, setErpOpen] = useState(false);
  const [fillItem, setFillItem] = useState<PlanningRequestItem | null>(null);
  const items = r?.items ?? [];
  const { questions, openCount } = useRequestQuestions(r?.id);
  const questionSection: DetailSection = {
    title: openCount
      ? `Satın Alma Soruları (${openCount} yanıt bekliyor)`
      : 'Satın Alma Soruları',
    icon: 'fas fa-comments',
    hidden: questions.length === 0,
    content: <RequestQuestions questions={questions} />,
  };
  const sections: DetailSection[] = r
    ? [
        // An unanswered question holds lines from purchasing: show it first.
        ...(openCount ? [questionSection] : []),
        {
          title: 'Genel Bilgiler',
          icon: 'fas fa-info-circle',
          fields: [
            { label: 'Talep No', value: `#${r.id}`, span: 3 },
            {
              label: 'Talep Numarası',
              value: r.request_number,
              span: 3,
              hidden: !r.request_number,
            },
            {
              label: 'Oluşturan',
              value: r.created_by_full_name || r.created_by_username || 'Bilinmiyor',
              span: 3,
            },
            { label: 'Durum', render: <PlanningStatusBadge row={r} />, span: 3 },
            { label: 'Oluşturulma', value: r.created_at, type: 'datetime', span: 3 },
            { label: 'Son Güncelleme', value: r.updated_at, type: 'datetime', span: 3 },
            {
              label: 'Hazır Olma Tarihi',
              value: r.ready_at,
              type: 'datetime',
              span: 3,
              hidden: !r.ready_at,
            },
            {
              label: 'Dönüştürülme Tarihi',
              value: r.converted_at,
              type: 'datetime',
              span: 3,
              hidden: !r.converted_at,
            },
            {
              label: 'Departman Talebi',
              value: `#${r.department_request}`,
              span: 3,
              hidden: !r.department_request,
            },
          ],
        },
        {
          title: 'Talep Bilgileri',
          icon: 'fas fa-clipboard-list',
          fields: [
            { label: 'Başlık', value: r.title, span: 6, hidden: !r.title },
            { label: 'Öncelik', render: <PriorityBadge priority={r.priority} />, span: 3 },
            { label: 'İhtiyaç Tarihi', value: r.needed_date, type: 'date', span: 3 },
            {
              label: 'Açıklama',
              render: (
                <Text size="sm" style={{ whiteSpace: 'pre-wrap', wordWrap: 'break-word' }}>
                  {r.description || '-'}
                </Text>
              ),
              span: 9,
            },
            { label: 'Ürün Sayısı', value: `${items.length} ürün`, span: 3 },
          ],
        },
        {
          title: 'Talep Edilen Ürünler',
          icon: 'fas fa-boxes',
          hidden: items.length === 0,
          content: <ItemsTable request={r} onFillFromStock={setFillItem} />,
        },
        ...(openCount ? [] : [questionSection]),
        {
          title: 'Talep Dosyaları',
          icon: 'fas fa-paperclip',
          hidden: !r.files || r.files.length === 0,
          content: (
            <FileAttachments
              title="Ekler"
              files={toAttachmentFiles(r.files)}
              layout="grid"
              readOnly
            />
          ),
        },
        {
          title: 'Ürün Dosyaları',
          icon: 'fas fa-file-alt',
          hidden: !items.some((item) => item.files && item.files.length > 0),
          content: <ItemFiles request={r} />,
        },
      ]
    : [];

  return (
    <>
      <DetailModal
        opened
        onClose={onClose}
        title="Planlama Talebi Detayları"
        subtitle={r?.request_number || r?.title || undefined}
        icon="fas fa-clipboard-list"
        // Wide enough for the lines table on a laptop (same as Malzeme Maliyeti Satırları).
        size={1140}
        loading={loading}
        sections={sections}
        headerActions={
          <NeoAskButton
            page={
              r?.request_number
                ? {
                    type: 'planning_request',
                    id: String(r.request_number),
                    label: r.title ? String(r.title) : undefined,
                  }
                : null
            }
          />
        }
        footerActions={
          r ? (
            <>
              {r.status === 'pending_erp_entry' ? (
                <Button
                  leftSection={<FaIcon icon="fas fa-check-circle" />}
                  onClick={() => setErpOpen(true)}
                >
                  Satın Alma İçin Hazır İşaretle
                </Button>
              ) : null}
              {items.length > 0 ? (
                <Button
                  color="green"
                  leftSection={<FaIcon icon="fas fa-file-csv" />}
                  onClick={() => downloadItemsCsv(items, r.needed_date)}
                >
                  CSV Dışa Aktar
                </Button>
              ) : null}
            </>
          ) : null
        }
      />
      {fillItem ? <StockSwitchModal item={fillItem} onClose={() => setFillItem(null)} /> : null}
      {erpOpen && r ? (
        <ErpCodeModal
          request={r}
          onClose={() => setErpOpen(false)}
          onDone={() => {
            setErpOpen(false);
            onClose();
          }}
        />
      ) : null}
    </>
  );
}
