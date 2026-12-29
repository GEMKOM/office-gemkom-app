import { ActionIcon, Anchor, Button } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  DEPARTMENT_CHOICES,
  offerConsultationsQueryOptions,
  type ConsultationFile,
  type ConsultationTask,
} from '@/api/sales/offers';
import { DataTable, FaIcon, StatusBadge, type DataTableColumn } from '@/ui';
import { consultationStatus, copyConsultationNote } from '../consultation';
import { ConsultationDetailModal } from '../dialogs/ConsultationDetailModal';
import { ConsultationFormModal } from '../dialogs/ConsultationFormModal';
import { canSendConsultations, shortDate } from '../logic';
import { TabFooter, type TabProps } from '../OfferModal';
import { ErrorText } from '../parts';
import css from '../OffersPage.module.css';

interface Row {
  task: ConsultationTask;
  department: string;
  title: string;
  status: string;
  assigned: string;
  deadline: string;
  notes: string;
  response: string;
}

/**
 * Long cells end in "…" past these widths; the detail window shows them whole.
 * Together they keep the nine columns inside the offer window (96vw, at most
 * 1400px) without a sideways scroll from a 1200px screen up, also with a long
 * department, status and assignee; e2e/sales-offers.spec.ts measures it. The
 * upper bounds stop the columns growing on screens wider than the window.
 */
const TITLE_WIDTH = 'clamp(72px, 8.5vw, 130px)';
const NAME_WIDTH = 'clamp(72px, 7.5vw, 115px)';
const NOTE_WIDTH = 'clamp(72px, 7.5vw, 115px)';
const FILES_WIDTH = 'clamp(72px, 7.5vw, 108px)';

/**
 * A note on one line, cut with "…" where the column ends: the whole text is in
 * the hover text, the copy button and the detail window.
 */
function NoteCell({ value }: { value: string }) {
  const full = value.trim();
  if (!full) return <>-</>;
  return (
    <span className={css.consultCell}>
      <span className={css.consultCellText} title={full}>
        {full}
      </span>
      <ActionIcon
        variant="subtle"
        color="gray"
        size="xs"
        title="Notu panoya kopyala"
        aria-label="Notu panoya kopyala"
        onClick={(e) => {
          e.stopPropagation();
          void copyConsultationNote(full);
        }}
      >
        <FaIcon icon="fas fa-copy" />
      </ActionIcon>
    </span>
  );
}

/**
 * The first file as a link and "+N" for the rest, so a task with many files
 * stays one line; the detail window lists them all.
 */
function FileLinks({ files }: { files: ConsultationFile[] | undefined }) {
  const first = files?.[0];
  if (!files || !first) return <>-</>;
  const name = first.filename || first.name || 'Dosya';
  const more = files.length - 1;
  return (
    <span className={css.consultCell}>
      <Anchor
        href={first.file_url ?? undefined}
        target="_blank"
        rel="noopener"
        className={css.fileChip}
        title={name}
        onClick={(e) => e.stopPropagation()}
      >
        {name}
      </Anchor>
      {more > 0 ? (
        <span
          className={css.fileMore}
          title={files
            .slice(1)
            .map((f) => f.filename || f.name || 'Dosya')
            .join('\n')}
          aria-label={`ve ${more} dosya daha`}
        >
          +{more}
        </span>
      ) : null}
    </span>
  );
}

const columns: DataTableColumn<Row>[] = [
  { key: 'department', header: 'Departman', sortable: true, maxWidth: NAME_WIDTH },
  { key: 'title', header: 'Başlık', sortable: true, maxWidth: TITLE_WIDTH },
  {
    key: 'status',
    header: 'Durum',
    align: 'center',
    render: (row) => {
      const s = consultationStatus(row.status);
      return <StatusBadge color={s.family}>{s.label}</StatusBadge>;
    },
  },
  { key: 'assigned', header: 'Atanan', sortable: true, maxWidth: NAME_WIDTH },
  { key: 'deadline', header: 'Hedef Tarih', sortable: true },
  {
    key: 'notes',
    header: 'Not',
    maxWidth: NOTE_WIDTH,
    render: (row) => <NoteCell value={row.notes} />,
  },
  {
    key: 'response',
    header: 'Yanıt Notu',
    maxWidth: NOTE_WIDTH,
    render: (row) => <NoteCell value={row.response} />,
  },
  {
    key: 'shared',
    header: 'Paylaşılan dosyalar',
    maxWidth: FILES_WIDTH,
    render: (row) => <FileLinks files={row.task.shared_files} />,
  },
  {
    key: 'completion',
    header: 'Yanıt dosyaları',
    maxWidth: FILES_WIDTH,
    render: (row) => <FileLinks files={row.task.completion_files} />,
  },
];

/** Legacy Departman Görüşleri: one row per consultation task of every department. */
export function ConsultationsTab({ offer }: TabProps) {
  const query = useQuery(offerConsultationsQueryOptions(offer.id));
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  // ?consult_task=<id> (a comment notification's link) opens that task's detail window.
  const [searchParams, setSearchParams] = useSearchParams();
  const [detail, setDetail] = useState<{ taskId: number; toComments?: boolean } | null>(() => {
    const linked = Number(searchParams.get('consult_task'));
    return Number.isInteger(linked) && linked > 0 ? { taskId: linked, toComments: true } : null;
  });
  const closeDetail = () => {
    setDetail(null);
    if (searchParams.has('consult_task')) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('consult_task');
          return next;
        },
        { replace: true },
      );
    }
  };
  const canSend = canSendConsultations(offer.status);

  const rows = useMemo<Row[]>(
    () =>
      (query.data ?? []).flatMap((c) => {
        const department =
          c.department_display ||
          DEPARTMENT_CHOICES.find((d) => d.value === c.department)?.label ||
          c.department ||
          '-';
        return (c.tasks ?? []).map((t) => {
          const deadline = t.target_completion_date ?? t.deadline ?? t.due_date;
          return {
            task: t,
            department,
            title: t.title || 'Görev',
            status: t.status ?? '',
            assigned: t.assigned_to_name || '-',
            deadline: deadline ? shortDate(deadline) : '-',
            notes: String(t.description ?? ''),
            response: String(t.notes ?? ''),
          };
        });
      }),
    [query.data],
  );

  return (
    <>
      {query.isError ? (
        <ErrorText>Departman görüşleri yüklenemedi.</ErrorText>
      ) : (
        <DataTable
          columnsKey="sales-offer-consultations"
          title="Departman Görüşleri"
          icon="fas fa-comments"
          data={rows}
          columns={columns}
          getRowId={(row) => String(row.task.id)}
          loading={query.isPending}
          onRowClick={(row) => setDetail({ taskId: row.task.id })}
          rowActions={(row) => [
            {
              key: 'view_consultation_comments',
              label: 'Detay ve Yorumlar',
              icon: 'fas fa-comments',
              onClick: () => setDetail({ taskId: row.task.id }),
            },
            {
              key: 'edit_consultation',
              label: 'Düzenle',
              icon: 'fas fa-edit',
              color: 'primary',
              hidden: !canSend,
              onClick: () => setEditing(row.task.id),
            },
          ]}
          emptyMessage='Henüz departman görüşü gönderilmemiş. "Departman Görüşü Gönder" ile departmana danışma talebi oluşturabilirsiniz.'
        />
      )}

      {sending ? <ConsultationFormModal offer={offer} onClose={() => setSending(false)} /> : null}
      {editing !== null ? (
        <ConsultationFormModal offer={offer} taskId={editing} onClose={() => setEditing(null)} />
      ) : null}
      {detail !== null ? (
        <ConsultationDetailModal
          offerId={offer.id}
          offerNo={offer.offer_no}
          taskId={detail.taskId}
          toComments={detail.toComments}
          onClose={closeDetail}
        />
      ) : null}

      <TabFooter>
        {canSend ? (
          <Button
            leftSection={<FaIcon icon="fas fa-paper-plane" />}
            onClick={() => setSending(true)}
          >
            Departman Görüşü Gönder
          </Button>
        ) : null}
      </TabFooter>
    </>
  );
}
