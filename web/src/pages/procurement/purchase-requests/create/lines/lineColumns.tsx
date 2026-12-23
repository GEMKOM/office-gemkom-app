import { Button, Menu, Text, UnstyledButton } from '@mantine/core';
import { departmentLabel } from '@/api/human_resources/organization';
import { cutPartsText } from '@/api/manufacturing/cuttingPlans';
import { downloadLinearSessionPdf } from '@/api/manufacturing/linearCuttingSessions';
import type { ProcurementAssignee, TalepLine } from '@/api/procurement/talepLines';
import { formatDate, formatDateTime, formatQuantity, toDate } from '@/lib/format';
import { wholeBarParts } from '@/lib/sizeParts';
import {
  SizedQuantity,
  SizeNote,
  StatusBadge,
  type DataTableColumn,
  type StatusFamily,
} from '@/ui';
import { OpenQuestionBadge } from '../../../../shared/planning-questions/PlanningQuestions';
import { DueDate } from '../../../shared/dueDates';
import { truncate } from '../../shared/columns';
import { PRIORITY_LABELS } from './linesFilters';
import {
  daysWaiting,
  maxQty,
  overNeedText,
  remainingParts,
  startQty,
  toBuyParts,
} from './lineQuantities';
import classes from './TalepLines.module.css';

/** A cutting plan's line buys whole bars: "3 boy × 6 m". */
const asBought = (row: TalepLine, parts: ReturnType<typeof toBuyParts>) =>
  row.linear_session ? wholeBarParts(parts) : parts;

const PRIORITY_COLORS: Record<string, StatusFamily> = {
  normal: 'grey',
  urgent: 'orange',
  critical: 'red',
};

export interface LineColumnHandlers {
  onRequest: (id: number) => void;
  onFiles: (row: TalepLine) => void;
  /** Null: the user may not assign (not on the procurement team). */
  assignees: readonly ProcurementAssignee[] | null;
  onAssign: (row: TalepLine, assignee: number | null) => void;
}

/** Durum in words, for Excel. */
function lineStatusText(row: TalepLine): string {
  if (row.open_question) return 'Planlama yanıtı bekleniyor';
  if (row.on_plan_revision) return 'Kesim planı revize ediliyor';
  if (maxQty(row) <= 0 || row.is_converted) return 'Talepte';
  return row.is_partially_converted ? 'Kısmen talepte' : 'Bekliyor';
}

/** The priority as the table words it. */
const priorityText = (row: TalepLine): string =>
  row.request_priority
    ? row.request_priority_label || PRIORITY_LABELS[row.request_priority] || row.request_priority
    : '';

/** Teknik Özellikler in full; a cutting plan's line reads as the parts its bars are cut into. */
const specsText = (row: TalepLine) =>
  row.linear_session ? cutPartsText(row.specifications) : row.specifications;

function LineStatus({ row }: { row: TalepLine }) {
  if (row.open_question) {
    return (
      <span title="Planlamaya soruldu; yanıt gelene kadar talebe eklenemez">
        <StatusBadge color="orange">Planlama yanıtı bekleniyor</StatusBadge>
      </span>
    );
  }
  if (row.on_plan_revision) {
    return (
      <span title="Planlama kesim planını revize ediyor; revizyon bitene kadar talebe eklenemez">
        <StatusBadge color="orange">Kesim planı revize ediliyor</StatusBadge>
      </span>
    );
  }
  if (maxQty(row) <= 0 || row.is_converted) {
    return (
      <span title={row.purchase_request_number || undefined}>
        <StatusBadge color="green">Talepte</StatusBadge>
      </span>
    );
  }
  if (row.is_partially_converted) {
    return (
      <span title={row.purchase_request_number || undefined}>
        <StatusBadge color="yellow">Kısmen talepte</StatusBadge>
      </span>
    );
  }
  return <StatusBadge color="grey">Bekliyor</StatusBadge>;
}

function AssigneeCell({ row, handlers }: { row: TalepLine; handlers: LineColumnHandlers }) {
  const name = row.procurement_assignee_name;
  const title = row.procurement_assigned_at
    ? `${name ? 'Atayan' : 'Atamayı kaldıran'}: ${row.procurement_assigned_by_name || '-'} · ${formatDateTime(row.procurement_assigned_at)}`
    : undefined;
  const label = name ? (
    <span className={classes.assignee}>{name}</span>
  ) : (
    <Text size="xs" c="dimmed">
      Atanmamış
    </Text>
  );
  if (!handlers.assignees) return <span title={title}>{label}</span>;
  return (
    <Menu position="bottom-start" withinPortal shadow="md">
      <Menu.Target>
        <UnstyledButton
          className={classes.assigneeButton}
          title={title}
          aria-label={`${row.item_code ?? row.id} ata`}
          onClick={(e) => e.stopPropagation()}
        >
          {label}
          <i className="fas fa-caret-down" aria-hidden />
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown onClick={(e) => e.stopPropagation()}>
        <Menu.Label>Satın alma sorumlusu</Menu.Label>
        {handlers.assignees.map((user) => (
          <Menu.Item
            key={user.id}
            leftSection={
              <i
                className={user.id === row.procurement_assignee ? 'fas fa-check' : 'fas fa-user'}
              />
            }
            disabled={user.id === row.procurement_assignee}
            onClick={() => handlers.onAssign(row, user.id)}
          >
            {user.full_name}
          </Menu.Item>
        ))}
        {row.procurement_assignee ? (
          <>
            <Menu.Divider />
            <Menu.Item
              color="red"
              leftSection={<i className="fas fa-user-slash" />}
              onClick={() => handlers.onAssign(row, null)}
            >
              Atamayı kaldır
            </Menu.Item>
          </>
        ) : null}
      </Menu.Dropdown>
    </Menu>
  );
}

export function lineColumns(handlers: LineColumnHandlers): DataTableColumn<TalepLine>[] {
  return [
    {
      key: 'planning_request_number',
      header: 'Planlama Talebi',
      sortable: true,
      render: (row) =>
        row.planning_request_number && row.planning_request ? (
          <Button
            size="compact-xs"
            variant="subtle"
            onClick={(e) => {
              e.stopPropagation();
              handlers.onRequest(row.planning_request!);
            }}
          >
            {row.planning_request_number}
          </Button>
        ) : (
          '-'
        ),
    },
    {
      key: 'item_name',
      header: 'Malzeme',
      sortable: true,
      minWidth: 240,
      render: (row) => (
        <div className={classes.material}>
          <span className={classes.code}>{row.item_code || '-'}</span>
          <span>
            {row.open_question ? (
              <span style={{ marginRight: 4 }}>
                <OpenQuestionBadge question={row.open_question} />
              </span>
            ) : null}
            {row.on_plan_revision ? (
              // Durum is hidden by default; the row says itself why it can't be ticked.
              <span
                title="Planlama kesim planını revize ediyor; revizyon bitene kadar talebe eklenemez"
                style={{ marginRight: 4 }}
              >
                <StatusBadge color="orange">Kesim planı revize ediliyor</StatusBadge>
              </span>
            ) : null}
            {row.is_critical ? (
              <span
                title="Kritik: imalat bu kalem teslim edilmeden devam edemez"
                style={{ marginRight: 4 }}
              >
                <StatusBadge color="red">Kritik</StatusBadge>
              </span>
            ) : null}
            {row.item_name}
            {toBuyParts(row) ? null : <SizeNote text={row.size_summary} />}
            {row.linear_session ? (
              <Button
                size="compact-xs"
                variant="subtle"
                title="Bu boyların hangi parçalara kesileceği (kesim listesi PDF)"
                onClick={(e) => {
                  e.stopPropagation();
                  void downloadLinearSessionPdf(row.linear_session!);
                }}
              >
                Kesim planı {row.linear_session}
              </Button>
            ) : null}
          </span>
        </div>
      ),
    },
    {
      key: 'item_code',
      header: 'Malzeme Kodu',
      sortable: true,
      // In the Malzeme column; on its own for those who want it.
      hideBelow: 9999,
      render: (row) => <span className={classes.code}>{row.item_code || '-'}</span>,
    },
    {
      key: 'item_category_code',
      header: 'Aile',
      hideBelow: 1600,
      render: (row) =>
        row.item_category_code ? (
          <span className={classes.code} title={row.item_category_name || undefined}>
            {row.item_category_code}
          </span>
        ) : (
          '-'
        ),
    },
    { key: 'job_no', header: 'İş No', sortable: true },
    {
      key: 'needed_date',
      header: 'İhtiyaç Tarihi',
      sortable: true,
      exportValue: (row) => toDate(row.needed_date),
      render: (row) => <DueDate value={row.needed_date} lateTitle="İhtiyaç tarihi geçti" />,
    },
    {
      key: 'quantity_remaining_for_purchase',
      header: 'Kalan',
      sortable: true,
      render: (row) => {
        const parts = asBought(row, remainingParts(row));
        const need = overNeedText(row);
        return parts ? (
          <>
            <SizedQuantity sizeParts={parts} />
            {need ? (
              <Text
                size="xs"
                c="orange.8"
                title="Sac ve boy tam alınır; ihtiyacı karşılamak için yukarı yuvarlandı"
              >
                {need}
              </Text>
            ) : null}
          </>
        ) : (
          <strong>{`${formatQuantity(row.quantity_remaining_for_purchase)} ${row.item_unit || 'adet'}`}</strong>
        );
      },
    },
    {
      key: 'procurement_assignee',
      header: 'Sorumlu',
      sortKey: 'procurement_assignee_name',
      sortable: true,
      exportValue: (row) => row.procurement_assignee_name || 'Atanmamış',
      render: (row) => <AssigneeCell row={row} handlers={handlers} />,
    },
    {
      key: 'request_priority',
      header: 'Öncelik',
      exportValue: priorityText,
      render: (row) =>
        row.request_priority ? (
          <StatusBadge color={PRIORITY_COLORS[row.request_priority] ?? 'grey'}>
            {priorityText(row)}
          </StatusBadge>
        ) : (
          '-'
        ),
    },
    {
      key: 'status',
      header: 'Durum',
      hideBelow: 1600,
      exportValue: lineStatusText,
      render: (row) => <LineStatus row={row} />,
    },
    {
      key: 'department',
      header: 'Talep Eden Birim',
      hideBelow: 1700,
      exportValue: (row) => (row.department ? departmentLabel(row.department) : ''),
      render: (row) =>
        row.department ? (
          <span
            title={
              row.department_source === 'creator'
                ? 'Departman talebi yok: talebi oluşturanın birimi'
                : row.department_request_number || undefined
            }
          >
            {departmentLabel(row.department)}
          </span>
        ) : (
          '-'
        ),
    },
    {
      key: 'created_by_name',
      header: 'Talep Eden',
      hideBelow: 1800,
      exportValue: (row) => row.requestor_name || row.created_by_name,
      render: (row) => row.requestor_name || row.created_by_name || '-',
    },
    {
      key: 'request_created_at',
      header: 'Talep Tarihi',
      sortable: true,
      hideBelow: 1900,
      exportValue: (row) => toDate(row.request_created_at),
      render: (row) => (row.request_created_at ? formatDate(row.request_created_at) : '-'),
    },
    {
      key: 'ready_at',
      header: 'Satın Almaya Hazır',
      sortable: true,
      hideBelow: 1900,
      exportValue: (row) => toDate(row.ready_at),
      render: (row) => (row.ready_at ? formatDate(row.ready_at) : '-'),
    },
    {
      key: 'days_waiting',
      header: 'Bekleme',
      exportHeader: 'Bekleme (gün)',
      exportValue: (row) => daysWaiting(row),
      align: 'right',
      hideBelow: 1600,
      render: (row) => {
        const days = daysWaiting(row);
        return days === null ? '-' : `${days} gün`;
      },
    },
    {
      key: 'quantity_to_purchase',
      header: 'Toplam İhtiyaç',
      sortable: true,
      hideBelow: 1800,
      render: (row) => (
        <SizedQuantity
          sizeParts={asBought(row, toBuyParts(row))}
          quantity={row.quantity_to_purchase || 0}
          unit={row.item_unit || 'adet'}
        />
      ),
    },
    {
      key: 'specifications',
      header: 'Teknik Özellikler',
      hideBelow: 1900,
      exportValue: specsText,
      render: (row) => {
        const specs = specsText(row);
        return specs ? truncate(specs, 50) : '';
      },
    },
    {
      key: 'files_count',
      header: 'Dosyalar',
      exportHeader: 'Dosya Sayısı',
      render: (row) =>
        row.files_count ? (
          <Button
            size="compact-xs"
            variant="outline"
            leftSection={<i className="fas fa-paperclip" />}
            onClick={(e) => {
              e.stopPropagation();
              handlers.onFiles(row);
            }}
          >
            {row.files_count}
          </Button>
        ) : (
          '-'
        ),
    },
  ];
}

const plain = (
  key: string,
  header: string,
  exportValue: (row: TalepLine) => unknown,
): DataTableColumn<TalepLine> => ({ key, header, exportValue });

const unitOf = (row: TalepLine) => row.item_unit || 'adet';

/** What the Malzeme cell says besides the name. */
const materialNotes = (row: TalepLine) =>
  [
    row.is_critical ? 'Kritik' : '',
    row.open_question ? 'Planlama yanıtı bekleniyor' : '',
    row.on_plan_revision ? 'Kesim planı revize ediliyor' : '',
    row.linear_session ? `Kesim planı ${row.linear_session}` : '',
  ]
    .filter(Boolean)
    .join(', ');

/**
 * Excel columns for the ones on screen, in the user's order. A cell that says several
 * things gets a column for each, so the code can be filtered and quantities summed.
 */
export function exportLineColumns(
  shown: readonly DataTableColumn<TalepLine>[],
): DataTableColumn<TalepLine>[] {
  const codeShown = shown.some((column) => column.key === 'item_code');
  return shown.flatMap((column) => {
    switch (column.key) {
      case 'item_name':
        return [
          ...(codeShown ? [] : [plain('item_code', 'Malzeme Kodu', (row) => row.item_code)]),
          plain('item_name', 'Malzeme', (row) => row.item_name),
          plain('notes', 'Not', materialNotes),
        ];
      case 'quantity_remaining_for_purchase':
        return [
          plain('left', 'Kalan', (row) =>
            // The whole pieces to buy where the cell shows them, else what is left.
            remainingParts(row) ? startQty(row) : Number(row.quantity_remaining_for_purchase) || 0,
          ),
          plain('left_unit', 'Birim', unitOf),
          plain(
            'left_pieces',
            'Kalan (parça)',
            (row) => asBought(row, remainingParts(row))?.pieces ?? row.size_summary,
          ),
        ];
      case 'quantity_to_purchase':
        return [
          plain('need', 'Toplam İhtiyaç', (row) => Number(row.quantity_to_purchase) || 0),
          plain('need_unit', 'Toplam İhtiyaç Birimi', unitOf),
          plain(
            'need_pieces',
            'Toplam İhtiyaç (parça)',
            (row) => asBought(row, toBuyParts(row))?.pieces,
          ),
        ];
      default:
        return [column];
    }
  });
}
