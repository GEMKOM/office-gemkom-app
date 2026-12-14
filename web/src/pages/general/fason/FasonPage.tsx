import {
  Alert,
  Anchor,
  Button,
  Checkbox,
  NumberInput,
  Tooltip,
  Group,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  fasonJobQueryOptions,
  fasonJobsQueryOptions,
  useFasonAction,
  type FasonActionName,
  type FasonFile,
  type FasonJob,
  type FasonJobDetail,
  type FasonSupplier,
  type FasonLineStep,
  type FasonMaterialStep,
  type FasonPurchaseStep,
  type FasonTab,
} from '@/api/fason/jobs';
import { formatDate, formatDateTime, formatQuantity } from '@/lib/format';
import {
  DataTable,
  DetailModal,
  FaIcon,
  FileAttachments,
  FilterBar,
  FormModal,
  notify,
  PageHeader,
  StatusBadge,
  useUrlFilters,
  type DataTableColumn,
  type FilterConfig,
  type StatusFamily,
} from '@/ui';
import { TopicDiscussion } from '../../shared/topic-discussion/TopicDiscussion';
import { FasonChanges } from './FasonChanges';
import { FasonRequestFormModal } from './FasonRequestFormModal';
import {
  isWorkshopTab,
  ToWorkshopTab,
  WORKSHOP_TABS,
  WorkshopGivenTab,
  type WorkshopTab,
} from './FasonWorkshopTabs';

// `new=1` opens Yeni Fason Talebi (Departman Talepleri's form links here).
// An empty tab is the view's first one. page / page_size / date_* belong to the
// Atölyeye Verilecek / Verilen tabs (lines, paged on the server).
const URL_DEFAULTS = {
  tab: '',
  search: '',
  job: '',
  new: '',
  page: '1',
  page_size: '20',
  date_from: '',
  date_to: '',
};
const EMPTY: FasonJob[] = [];

/**
 * Who reads the page: the requester (Talepler → Fason Talepleri), the
 * warehouse (Depo → Fason Sevkiyatı) or procurement (Satın Alma → Fason
 * Takibi). Same jobs and job window (discussion included); each its own tabs.
 */
export type FasonView = 'requester' | 'warehouse' | 'procurement';

interface ViewConfig {
  title: string;
  subtitle: string;
  icon: string;
  tabs: { value: FasonTab | WorkshopTab; label: string }[];
  /** Yeni Fason Talebi: the requester's page only. */
  canCreate: boolean;
}

const VIEWS: Record<FasonView, ViewConfig> = {
  requester: {
    title: 'Fason Talepleri',
    subtitle:
      'Atölyenin fason işleri: departman onayından sonra malzeme depoya, depodan tedarikçiye gider, döner',
    icon: 'people-carry',
    tabs: [
      { value: 'open', label: 'Açık' },
      { value: 'warehouse', label: 'Depoda' },
      { value: 'at_supplier', label: 'Fasonda' },
      { value: 'done', label: 'Tamamlanan' },
      { value: 'all', label: 'Tümü' },
    ],
    canCreate: true,
  },
  warehouse: {
    title: 'Fason Sevkiyatı',
    subtitle:
      'Onaylı fason işlerinin malzemesi: imalattan teslim alın, sipariş verilince tedarikçiye gönderin, dönünce teslim alıp atölyeye verin',
    icon: 'truck-loading',
    tabs: [
      { value: 'to_receive', label: 'Teslim Alınacak' },
      { value: 'to_send', label: 'Gönderilecek' },
      { value: 'at_supplier', label: 'Fasonda' },
      // İmalata Çıkış of the work back from the supplier (lines, not jobs).
      ...WORKSHOP_TABS,
      { value: 'all', label: 'Tümü' },
    ],
    canCreate: false,
  },
  procurement: {
    title: 'Fason Takibi',
    subtitle:
      'Fason işlerinin satınalma ve malzeme durumu; malzeme depoya gelince gönderimi depo ya da satınalma işaretler',
    icon: 'people-carry',
    tabs: [
      { value: 'open', label: 'Açık' },
      { value: 'to_send', label: 'Gönderilecek' },
      { value: 'at_supplier', label: 'Fasonda' },
      { value: 'done', label: 'Tamamlanan' },
      { value: 'all', label: 'Tümü' },
    ],
    canCreate: false,
  },
};

const PURCHASE_COLOR: Record<FasonPurchaseStep, StatusFamily> = {
  request: 'yellow',
  approved: 'blue',
  planning: 'blue',
  purchase_request: 'blue',
  pr_approved: 'orange',
  ordered: 'green',
  cancelled: 'red',
};

const MATERIAL_COLOR: Record<FasonMaterialStep, StatusFamily> = {
  waiting: 'yellow',
  handed_over: 'orange',
  received: 'blue',
  partly_sent: 'orange',
  sent: 'purple',
  partly_returned: 'blue',
  returned: 'green',
  pulled: 'grey',
};

const filters: FilterConfig<'search'>[] = [
  {
    type: 'text',
    key: 'search',
    label: 'Ara',
    placeholder: 'Talep no, başlık, parça, malzeme…',
    span: 3,
  },
];

const columns: DataTableColumn<FasonJob>[] = [
  {
    key: 'number',
    header: 'Talep',
    render: (row) => (
      <div>
        <Text size="sm" fw={600}>
          {row.department_request.number}
        </Text>
        <Text size="xs" c="dimmed">
          {row.department_request.title}
        </Text>
      </div>
    ),
  },
  { key: 'operations', header: 'İşlem', render: (row) => row.operations.join(', ') || '-' },
  { key: 'job_nos', header: 'İş No', render: (row) => row.job_nos.join(', ') || '-' },
  {
    key: 'requestor',
    header: 'Talep Eden',
    render: (row) => row.department_request.requestor ?? '-',
  },
  {
    key: 'purchase',
    header: 'Satınalma',
    render: (row) => (
      <StatusBadge color={PURCHASE_COLOR[row.purchase_step]}>{row.purchase_label}</StatusBadge>
    ),
  },
  {
    key: 'material',
    header: 'Malzeme',
    render: (row) => (
      <StatusBadge color={MATERIAL_COLOR[row.material_step]}>{row.material_label}</StatusBadge>
    ),
  },
  {
    key: 'suppliers',
    header: 'Tedarikçi',
    // The order's supplier; while the order waits, the one proposed on the
    // purchase request.
    render: (row) =>
      row.suppliers.length ? (
        <SupplierNames names={row.suppliers} />
      ) : row.proposed_suppliers?.length ? (
        <Text size="sm" fs="italic" title="Satınalma talebinde önerilen; sipariş bekleniyor">
          {row.proposed_suppliers.join(', ')} (önerilen)
        </Text>
      ) : (
        '-'
      ),
  },
  {
    key: 'created_at',
    header: 'Açıldı',
    render: (row) => formatDate(row.department_request.created_at),
  },
];

const LINE_COLOR: Record<FasonLineStep, StatusFamily> = {
  no_order: 'yellow',
  to_send: 'orange',
  at_supplier: 'purple',
  partly_back: 'blue',
  back: 'green',
};

/** A job's suppliers (its lines may go to several): two by name, the rest as +N. */
function SupplierNames({ names }: { names: string[] }) {
  if (names.length <= 2) return <>{names.join(', ')}</>;
  return (
    <Tooltip label={names.join(', ')} withArrow multiline maw={280}>
      <Text size="sm" span>
        {names.slice(0, 2).join(', ')} +{names.length - 2}
      </Text>
    </Tooltip>
  );
}

/**
 * Fason Talepleri: the workshop's outsourced work (büküm, işleme, galvaniz…),
 * asked for here (Yeni Fason Talebi) rather than on Departman Talepleri, which
 * is for material. Each row is one department request; purchasing and the
 * material are followed side by side. The material moves once the department
 * approved; the warehouse takes it in (one step) and the warehouse or
 * procurement marks it sent once there is an order. The warehouse and
 * procurement read the same jobs on their own pages (`view`).
 */
export function FasonPage({ view = 'requester' }: { view?: FasonView } = {}) {
  const config = VIEWS[view];
  const { values, apply } = useUrlFilters(URL_DEFAULTS);
  const tab = (
    config.tabs.some((t) => t.value === values.tab) ? values.tab : config.tabs[0]!.value
  ) as FasonTab | WorkshopTab;
  const workshop = isWorkshopTab(tab);
  const list = useQuery({
    ...fasonJobsQueryOptions({
      tab: workshop ? 'all' : tab,
      search: values.search || undefined,
    }),
    enabled: !workshop,
    placeholderData: keepPreviousData,
  });
  const openId = Number.parseInt(values.job, 10);
  const tabBar = (
    <SegmentedControl
      size="xs"
      value={tab}
      // A tab's own page and dates don't carry over.
      onChange={(next) => apply({ tab: next, page: '1', date_from: '', date_to: '' })}
      data={config.tabs}
    />
  );

  return (
    <>
      <PageHeader
        title={config.title}
        subtitle={config.subtitle}
        icon={config.icon}
        actions={
          config.canCreate ? (
            <Button leftSection={<FaIcon icon="fas fa-plus" />} onClick={() => apply({ new: '1' })}>
              Yeni Fason Talebi
            </Button>
          ) : undefined
        }
      />
      {tab === 'to_workshop' ? (
        <ToWorkshopTab values={values} apply={apply} tabs={tabBar} />
      ) : tab === 'workshop_given' ? (
        <WorkshopGivenTab values={values} apply={apply} tabs={tabBar} />
      ) : (
        <DataTable
          columnsKey={`fason-requests-${view}`}
          title={config.title}
          icon={`fas fa-${config.icon}`}
          toolbar={tabBar}
          filters={
            <FilterBar
              inline
              filters={filters}
              values={{ search: values.search }}
              onApply={(next) => apply(next)}
              onClear={() => apply({ search: '' })}
            />
          }
          data={list.data?.results ?? EMPTY}
          columns={columns}
          getRowId={(row) => String(row.id)}
          loading={list.isFetching}
          onRowClick={(row) => apply({ job: String(row.id) })}
          emptyMessage="Bu sekmede fason işi yok"
        />
      )}
      {config.canCreate && values.new ? (
        <FasonRequestFormModal
          onClose={() => apply({ new: '' })}
          onCreated={(jobId) => apply({ new: '', ...(jobId ? { job: String(jobId) } : {}) })}
        />
      ) : null}
      {Number.isFinite(openId) && openId > 0 ? (
        <FasonJobModal key={openId} jobId={openId} view={view} onClose={() => apply({ job: '' })} />
      ) : null}
    </>
  );
}

/** Depo → Fason Sevkiyatı. */
export function WarehouseFasonPage() {
  return <FasonPage view="warehouse" />;
}

/** Satın Alma → Fason Takibi. */
export function ProcurementFasonPage() {
  return <FasonPage view="procurement" />;
}

function Mark({
  label,
  at,
  by,
  done = Boolean(at),
}: {
  label: string;
  at: string | null;
  by: string | null;
  done?: boolean;
}) {
  return (
    <Group gap="xs" wrap="nowrap">
      <FaIcon
        icon={done ? 'fas fa-check-circle' : 'far fa-circle'}
        style={{ color: done ? 'var(--mantine-color-green-6)' : 'var(--mantine-color-gray-5)' }}
      />
      <Text size="sm" fw={done ? 600 : 400}>
        {label}
      </Text>
      {at ? (
        <Text size="xs" c="dimmed">
          {formatDateTime(at)}
          {by ? ` · ${by}` : ''}
        </Text>
      ) : null}
    </Group>
  );
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : 'İşlem yapılamadı');

/** One fason job: what goes out, purchasing, the material steps, sending, the discussion. */
export function FasonJobModal({
  jobId,
  onClose,
  view = 'requester',
}: {
  jobId: number;
  onClose: () => void;
  view?: FasonView;
}) {
  const job = useQuery(fasonJobQueryOptions(jobId));
  const act = useFasonAction(jobId);
  const [handing, setHanding] = useState(false);
  const [sending, setSending] = useState(false);
  const [returning, setReturning] = useState(false);
  const data = job.data;

  const run = async (body: Parameters<typeof act.mutateAsync>[0], done: string) => {
    try {
      await act.mutateAsync(body);
      notify.success(done);
      return true;
    } catch (error) {
      notify.error(errorText(error));
      return false;
    }
  };

  return (
    <>
      <DetailModal
        opened
        onClose={onClose}
        size="xl"
        icon="fas fa-people-carry"
        loading={job.isPending}
        title={data ? `Fason · ${data.department_request.number}` : 'Fason'}
        subtitle={data?.department_request.title}
        footerActions={
          data ? (
            <JobActions
              job={data}
              view={view}
              busy={act.isPending}
              run={run}
              onHand={() => setHanding(true)}
              onSend={() => setSending(true)}
              onReturn={() => setReturning(true)}
            />
          ) : undefined
        }
        sections={
          data
            ? [
                ...(data.awaiting_approval
                  ? [
                      {
                        title: 'Onay',
                        icon: 'fas fa-hourglass-half',
                        content: (
                          <Alert color="yellow" variant="light">
                            Departman onayı bekleniyor. Malzeme onaydan sonra depoya teslim edilir;
                            planlama da talebi onaydan sonra görür.
                          </Alert>
                        ),
                      },
                    ]
                  : []),
                {
                  title: 'Durum',
                  icon: 'fas fa-stream',
                  fields: [
                    {
                      label: 'Satınalma',
                      render: (
                        <StatusBadge color={PURCHASE_COLOR[data.purchase_step]}>
                          {data.purchase_label}
                        </StatusBadge>
                      ),
                    },
                    {
                      label: 'Malzeme',
                      render: (
                        <StatusBadge color={MATERIAL_COLOR[data.material_step]}>
                          {data.material_label}
                        </StatusBadge>
                      ),
                    },
                    { label: 'Talep Eden', value: data.department_request.requestor },
                    { label: 'Talep Durumu', value: data.department_request.status_label },
                    {
                      label: 'İhtiyaç Tarihi',
                      value: data.department_request.needed_date,
                      type: 'date',
                    },
                    { label: 'Gidecek Malzeme', value: data.material_note || '-', span: 12 },
                  ],
                },
                ...(data.supplier_details?.length
                  ? [
                      {
                        title: 'Tedarikçi',
                        icon: 'fas fa-industry',
                        content: <Suppliers suppliers={data.supplier_details} />,
                      },
                    ]
                  : []),
                {
                  title: 'Fason Kalemleri',
                  icon: 'fas fa-list',
                  content: <Rows job={data} />,
                },
                {
                  title: 'Malzeme Adımları',
                  icon: 'fas fa-truck-loading',
                  content: <Steps job={data} />,
                },
                ...(data.changes?.length
                  ? [
                      {
                        title: 'Değişiklikler',
                        icon: 'fas fa-history',
                        content: <FasonChanges changes={data.changes} />,
                      },
                    ]
                  : []),
                {
                  title: 'Tartışma',
                  icon: 'fas fa-comments',
                  content: data.discussion_topic_id ? (
                    <TopicDiscussion topicId={data.discussion_topic_id} showTopicBody={false} />
                  ) : (
                    <Text size="sm" c="dimmed">
                      Bu iş için tartışma konusu yok.
                    </Text>
                  ),
                },
              ]
            : []
        }
      />
      {handing && data ? (
        <HandOverModal
          job={data}
          onClose={() => setHanding(false)}
          onSave={async (note) => {
            if (await run({ action: 'hand_over', note }, 'Malzeme depoya teslim edildi'))
              setHanding(false);
          }}
        />
      ) : null}
      {sending && data ? (
        <SendModal
          job={data}
          onClose={() => setSending(false)}
          onSave={async (body) => {
            if (await run({ action: 'send', ...body }, 'Malzeme gönderildi')) setSending(false);
          }}
        />
      ) : null}
      {returning && data ? (
        <ReturnModal
          job={data}
          busy={act.isPending}
          onClose={() => setReturning(false)}
          onSave={async (body) => {
            if (await run({ action: 'receive_return', ...body }, 'Dönen iş teslim alındı'))
              setReturning(false);
          }}
        />
      ) : null}
    </>
  );
}

// The steps each page is for: their buttons show while the step is not done,
// disabled with the reason when it can't be done yet. Another step's button
// shows only when it can be done now (a warehouse user on Fason Talepleri).
const ALL_ACTIONS: FasonActionName[] = ['hand_over', 'receive', 'send', 'receive_return'];
const VIEW_ACTIONS: Record<FasonView, FasonActionName[]> = {
  requester: ['hand_over'],
  warehouse: ['receive', 'send', 'receive_return'],
  procurement: ['send'],
};

/**
 * The page's buttons for the steps still to do: each enabled when it can be
 * done now, else disabled with the reason on hover (and under the buttons).
 */
function JobActions({
  job,
  view,
  busy,
  run,
  onHand,
  onSend,
  onReturn,
}: {
  job: FasonJobDetail;
  view: FasonView;
  busy: boolean;
  run: (body: { action: 'receive' }, done: string) => Promise<boolean>;
  onHand: () => void;
  onSend: () => void;
  onReturn: () => void;
}) {
  const buttons: Record<
    FasonActionName,
    { label: string; icon: string; color?: string; onClick: () => void; can: boolean }
  > = {
    hand_over: {
      label: 'Depoya Teslim Et',
      icon: 'fas fa-hand-holding',
      onClick: onHand,
      can: job.can_hand_over,
    },
    receive: {
      label: 'Malzemeyi Teslim Al',
      icon: 'fas fa-inbox',
      onClick: () => void run({ action: 'receive' }, 'Malzeme teslim alındı; gönderime hazır'),
      can: job.can_receive,
    },
    send: {
      label: 'Tedarikçiye Gönder',
      icon: 'fas fa-truck',
      color: 'grape',
      onClick: onSend,
      can: job.can_send,
    },
    receive_return: {
      label: 'Dönen İşi Teslim Al',
      icon: 'fas fa-truck-loading',
      color: 'teal',
      onClick: onReturn,
      can: false,
    },
  };
  const own = VIEW_ACTIONS[view];
  const shown = ALL_ACTIONS.map((name) => ({ name, ...buttons[name], state: job.actions?.[name] }))
    // Without step states (an older backend) only what may be done now shows.
    .filter((b) => (!b.state ? b.can : own.includes(b.name) ? !b.state.done : b.state.enabled));
  if (!shown.length) return null;
  return (
    <Group gap="xs">
      {shown.map((b) => {
        const enabled = b.state ? b.state.enabled : b.can;
        const reason = b.state?.reason ?? '';
        const button = (
          <Button
            key={b.name}
            size="xs"
            color={b.color}
            disabled={busy || !enabled}
            onClick={b.onClick}
            leftSection={<FaIcon icon={b.icon} />}
            data-reason={reason || undefined}
          >
            {b.label}
          </Button>
        );
        return reason && !enabled ? (
          <Tooltip key={b.name} label={reason} withArrow multiline maw={260}>
            <span aria-label={`${b.label}: ${reason}`}>{button}</span>
          </Tooltip>
        ) : (
          button
        );
      })}
    </Group>
  );
}

/** Where the job goes: name, contact, phone, e-mail and address. */
function Suppliers({ suppliers }: { suppliers: FasonSupplier[] }) {
  return (
    <Stack gap="sm">
      {suppliers.map((s) => (
        <SupplierCard key={s.id} supplier={s} />
      ))}
    </Stack>
  );
}

function SupplierCard({ supplier }: { supplier: FasonSupplier }) {
  const contact = [supplier.contact_person, supplier.phone, supplier.email].filter(Boolean);
  return (
    <div data-testid="fason-supplier">
      <Group gap="xs">
        <Text size="sm" fw={600}>
          {supplier.name}
        </Text>
        {supplier.source === 'proposed' ? (
          <StatusBadge color="yellow">Önerilen · sipariş bekleniyor</StatusBadge>
        ) : null}
      </Group>
      {contact.length ? (
        <Text size="sm">
          <FaIcon icon="fas fa-user" /> {contact.join(' · ')}
        </Text>
      ) : null}
      <Text size="sm" c={supplier.address ? undefined : 'dimmed'}>
        <FaIcon icon="fas fa-map-marker-alt" /> {supplier.address || 'Adres girilmemiş'}
      </Text>
    </div>
  );
}

function Rows({ job }: { job: FasonJobDetail }) {
  return (
    <Stack gap="sm">
      <Table striped withTableBorder fz="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>İşlem</Table.Th>
            <Table.Th>Parça / Açıklama</Table.Th>
            <Table.Th>İş No</Table.Th>
            <Table.Th ta="right">Miktar</Table.Th>
            <Table.Th>Dosyalar</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {job.rows.map((row, i) => (
            <Table.Tr key={i}>
              <Table.Td>{row.item_name || row.item_code}</Table.Td>
              <Table.Td>{row.description || '-'}</Table.Td>
              <Table.Td>{row.job_no || '-'}</Table.Td>
              <Table.Td ta="right">
                {formatQuantity(row.quantity)} {row.unit}
              </Table.Td>
              <Table.Td>
                <PartFiles files={row.files ?? []} />
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {job.files?.length ? (
        <FileAttachments
          readOnly
          title="Genel Dosyalar"
          files={job.files.map((f) => ({
            id: f.id,
            url: f.file_url,
            name: f.file_name,
            uploadedAt: f.uploaded_at,
            uploadedBy: f.uploaded_by_username ?? null,
          }))}
        />
      ) : null}
      {job.lines.length ? (
        <Table withTableBorder fz="sm" aria-label="Satınalma kalemleri">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Planlama</Table.Th>
              <Table.Th>Kalem</Table.Th>
              <Table.Th>Satınalma</Table.Th>
              <Table.Th>Sipariş / Tedarikçi</Table.Th>
              <Table.Th>Malzeme</Table.Th>
              <Table.Th ta="right">Dönen / Alınan</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {job.lines.map((line) => (
              <Table.Tr key={line.id}>
                <Table.Td>{line.planning_request}</Table.Td>
                <Table.Td>
                  {line.item_name}
                  {line.description ? ` · ${line.description}` : ''}
                </Table.Td>
                <Table.Td>
                  <StatusBadge color={PURCHASE_COLOR[line.purchase_step]}>
                    {line.purchase_label}
                  </StatusBadge>
                </Table.Td>
                <Table.Td>
                  {line.orders.map((o) => `#${o.id} ${o.supplier}`).join(', ') || '-'}
                </Table.Td>
                <Table.Td>
                  {line.material_step ? (
                    <StatusBadge color={LINE_COLOR[line.material_step]}>
                      {line.material_label}
                    </StatusBadge>
                  ) : (
                    '-'
                  )}
                </Table.Td>
                <Table.Td ta="right">
                  {Number(line.delivered_quantity ?? 0)} / {Number(line.pulled_quantity ?? 0)}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      ) : null}
    </Stack>
  );
}

/** A part's own files: each a link that opens it. */
function PartFiles({ files }: { files: FasonFile[] }) {
  if (!files.length) return <Text c="dimmed">-</Text>;
  return (
    <Stack gap={2}>
      {files.map((f) => (
        <Anchor key={f.id} href={f.file_url} target="_blank" rel="noopener noreferrer" size="sm">
          <FaIcon icon="fas fa-paperclip" /> {f.file_name}
        </Anchor>
      ))}
    </Stack>
  );
}

function Steps({ job }: { job: FasonJobDetail }) {
  return (
    <Stack gap={6}>
      <Mark
        label="Departman onayladı"
        at={null}
        by={null}
        done={!job.awaiting_approval && job.purchase_step !== 'cancelled'}
      />
      <Mark label="İmalat malzemeyi depoya teslim etti" {...job.steps.handed_over} />
      <Mark label="Depo teslim aldı (gönderime hazır)" {...job.steps.received} />
      {job.shipments.length ? (
        job.shipments.map((s) => (
          <Mark
            key={s.id}
            label={`Gönderildi → ${s.supplier}${s.irsaliye_no ? ` (İrsaliye ${s.irsaliye_no})` : ''}`}
            at={s.sent_at}
            by={s.sent_by}
          />
        ))
      ) : (
        <Mark label="Tedarikçiye gönderildi" at={null} by={null} />
      )}
      <Mark
        label="Döndü (depo teslim aldı)"
        at={null}
        by={null}
        done={job.material_step === 'returned' || job.material_step === 'pulled'}
      />
      <Mark
        label="İmalat aldı (İmalata Çıkış)"
        at={null}
        by={null}
        done={job.material_step === 'pulled'}
      />
    </Stack>
  );
}

function HandOverModal({
  job,
  onClose,
  onSave,
}: {
  job: FasonJobDetail;
  onClose: () => void;
  onSave: (note: string) => Promise<void>;
}) {
  const [note, setNote] = useState(job.material_note || '');
  return (
    <FormModal
      opened
      onClose={onClose}
      title="Malzemeyi Depoya Teslim Et"
      onSubmit={() => void onSave(note)}
      submitLabel="Teslim Et"
    >
      <Textarea
        label="Giden malzeme"
        description="Parçalar, adetleri, varsa notlar (ör. P-26 × 2, P-40 × 2)"
        rows={3}
        value={note}
        onChange={(e) => setNote(e.currentTarget.value)}
      />
    </FormModal>
  );
}

function SendModal({
  job,
  onClose,
  onSave,
}: {
  job: FasonJobDetail;
  onClose: () => void;
  onSave: (body: { purchase_order: number; irsaliye_no?: string; note?: string }) => Promise<void>;
}) {
  const [po, setPo] = useState<string | null>(
    job.unsent_orders.length === 1 ? String(job.unsent_orders[0]!.id) : null,
  );
  const [irsaliye, setIrsaliye] = useState('');
  const [note, setNote] = useState('');
  const order = job.unsent_orders.find((o) => String(o.id) === po);
  const supplier = order ? job.supplier_details?.find((s) => s.name === order.supplier) : undefined;
  return (
    <FormModal
      opened
      onClose={onClose}
      title="Tedarikçiye Gönder"
      submitLabel="Gönder"
      onSubmit={() => {
        if (!po) {
          notify.warning('Sipariş seçin');
          return;
        }
        void onSave({ purchase_order: Number(po), irsaliye_no: irsaliye, note });
      }}
    >
      <Stack gap="sm">
        <Select
          label="Sipariş / Tedarikçi"
          data={job.unsent_orders.map((o) => ({
            value: String(o.id),
            label: `#${o.id} · ${o.supplier}`,
          }))}
          value={po}
          onChange={setPo}
          allowDeselect={false}
        />
        {supplier ? <SupplierCard supplier={supplier} /> : null}
        {order?.items?.length ? (
          // Each order goes out on its own: what this shipment carries.
          <div data-testid="fason-send-items">
            <Text size="sm" fw={600}>
              Bu gönderide
            </Text>
            {order.items.map((item, i) => (
              <Text key={i} size="sm">
                {item.item_name}
                {item.description ? ` · ${item.description}` : ''}
                {item.job_no ? ` · ${item.job_no}` : ''} × {Number(item.quantity)}
              </Text>
            ))}
          </div>
        ) : null}
        <TextInput
          label="İrsaliye No"
          value={irsaliye}
          onChange={(e) => setIrsaliye(e.currentTarget.value)}
        />
        <Textarea
          label="Not"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
      </Stack>
    </FormModal>
  );
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Fason Sevkiyatı's Teslim Al for the work coming back, like a Mal Kabul:
 * the order, each line's quantity (partial allowed), the irsaliye or, when
 * there is none, a note saying why. It makes the same Mal Kabul record.
 */
function ReturnModal({
  job,
  busy,
  onClose,
  onSave,
}: {
  job: FasonJobDetail;
  busy: boolean;
  onClose: () => void;
  onSave: (body: {
    purchase_order: number;
    lines: { po_line: number; quantity: string }[];
    irsaliye_no: string;
    irsaliye_date: string | null;
    note: string;
  }) => Promise<void>;
}) {
  const orders = job.returnable_orders ?? [];
  const [po, setPo] = useState<string | null>(orders.length === 1 ? String(orders[0]!.id) : null);
  // Only what the user changed; untouched lines take everything still to come.
  const [quantities, setQuantities] = useState<Record<number, number | string>>({});
  const [irsaliyeNo, setIrsaliyeNo] = useState('');
  const [irsaliyeDate, setIrsaliyeDate] = useState(today);
  const [noIrsaliye, setNoIrsaliye] = useState(false);
  const [note, setNote] = useState('');
  const order = orders.find((o) => String(o.id) === po);

  const save = () => {
    if (!order) {
      notify.warning('Sipariş seçin');
      return;
    }
    if (noIrsaliye) {
      if (!note.trim()) {
        notify.warning('İrsaliye neden yok? Nedenini nota yazın');
        return;
      }
    } else if (!irsaliyeNo.trim()) {
      notify.warning('İrsaliye numarasını girin (irsaliye yoksa "İrsaliye yok" işaretleyin)');
      return;
    }
    const picked = order.lines
      .map((l) => ({ line: l, qty: Number(quantities[l.po_line] ?? l.receivable) || 0 }))
      .filter((r) => r.qty > 0);
    if (!picked.length) {
      notify.warning('Teslim alınan en az bir satır girin');
      return;
    }
    const over = picked.find((r) => r.qty > Number(r.line.receivable));
    if (over) {
      notify.warning(`${over.line.item_name}: en fazla ${Number(over.line.receivable)}`);
      return;
    }
    void onSave({
      purchase_order: order.id,
      lines: picked.map((r) => ({ po_line: r.line.po_line, quantity: String(r.qty) })),
      irsaliye_no: noIrsaliye ? '' : irsaliyeNo.trim(),
      irsaliye_date: noIrsaliye ? null : irsaliyeDate || null,
      note: note.trim(),
    });
  };

  return (
    <FormModal
      opened
      onClose={onClose}
      title="Dönen İşi Teslim Al"
      icon="fas fa-truck-loading"
      size="xl"
      submitLabel="Kaydet ve İşle"
      submitting={busy}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <Stack gap="sm">
        <Select
          label="Sipariş / Tedarikçi"
          data={orders.map((o) => ({ value: String(o.id), label: `#${o.id} · ${o.supplier}` }))}
          value={po}
          onChange={(value) => {
            setPo(value);
            setQuantities({});
          }}
          allowDeselect={false}
        />
        <Group grow align="flex-start">
          <TextInput
            label="İrsaliye No"
            withAsterisk={!noIrsaliye}
            disabled={noIrsaliye}
            value={noIrsaliye ? '' : irsaliyeNo}
            onChange={(e) => setIrsaliyeNo(e.currentTarget.value)}
          />
          <TextInput
            label="İrsaliye Tarihi"
            type="date"
            disabled={noIrsaliye}
            value={noIrsaliye ? '' : irsaliyeDate}
            onChange={(e) => setIrsaliyeDate(e.currentTarget.value)}
          />
        </Group>
        <Checkbox
          label="İrsaliye yok"
          description="İş irsaliyesiz döndüyse işaretleyin; nedenini nota yazın."
          checked={noIrsaliye}
          onChange={(e) => setNoIrsaliye(e.currentTarget.checked)}
        />
        {order ? (
          <Table withTableBorder fz="sm" aria-label="Dönen satırlar">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Kalem</Table.Th>
                <Table.Th>İş No</Table.Th>
                <Table.Th ta="right">Sipariş</Table.Th>
                <Table.Th ta="right">Gelen</Table.Th>
                <Table.Th ta="right">Bu Teslim</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {order.lines.map((l) => (
                <Table.Tr key={l.po_line}>
                  <Table.Td>
                    {l.item_name}
                    {l.description ? ` · ${l.description}` : ''}
                  </Table.Td>
                  <Table.Td>{l.job_no || '-'}</Table.Td>
                  <Table.Td ta="right">
                    {Number(l.ordered)} {l.unit}
                  </Table.Td>
                  <Table.Td ta="right">{Number(l.received)}</Table.Td>
                  <Table.Td ta="right">
                    <NumberInput
                      size="xs"
                      w={100}
                      ml="auto"
                      min={0}
                      max={Number(l.receivable)}
                      aria-label={`Teslim alınan ${l.item_name} ${l.description}`.trim()}
                      value={quantities[l.po_line] ?? Number(l.receivable)}
                      onChange={(value) =>
                        setQuantities((prev) => ({ ...prev, [l.po_line]: value }))
                      }
                    />
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        ) : null}
        <Textarea
          label={noIrsaliye ? 'Not (irsaliye neden yok?)' : 'Not'}
          withAsterisk={noIrsaliye}
          placeholder={noIrsaliye ? 'Örn. elden teslim, irsaliye sonra gelecek' : undefined}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
      </Stack>
    </FormModal>
  );
}
