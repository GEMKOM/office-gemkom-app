import {
  Button,
  Center,
  Loader,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
} from '@mantine/core';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  approvedDepartmentRequestsQueryOptions,
  DEPARTMENT_OPTIONS,
  departmentRequestQueryOptions,
  type DepartmentRequest,
} from '@/api/general/departmentRequests';
import {
  deletePlanningRequestDraft,
  planningRequestDraftKeys,
  planningRequestDraftQueryOptions,
  planningRequestDraftsQueryOptions,
  type PlanningRequestDraft,
} from '@/api/planning/planningRequestDrafts';
import {
  cancelPlanningRequest,
  planningRequestKeys,
  planningRequestQueryOptions,
  planningRequestsQueryOptions,
  type PlanningRequest,
  type PlanningRequestInput,
} from '@/api/planning/planningRequests';
import { userLabel, useUsers, type UserOption } from '@/api/reference';
import { useAuth } from '@/auth/AuthProvider';
import {
  confirm,
  CountBadge,
  DataTable,
  errorMessage,
  FaIcon,
  FilterBar,
  fromOrdering,
  notify,
  PageHeader,
  Panel,
  toOrdering,
  useUrlFilters,
  type FilterConfig,
  type RowAction,
} from '@/ui';
import {
  approvedRequestColumns,
  draftColumns,
  PlanningStatusBadge,
  planningRequestColumns,
} from './columns';
import { DepartmentRequestDetailModal } from './DepartmentRequestDetailModal';
import { canCancelPlanningRequest, PLANNING_STATUS_OPTIONS, PRIORITY_OPTIONS } from './logic';
import { PlanningRequestDetailModal } from './PlanningRequestDetailModal';
import { PlanningRequestFormModal, type PlanningRequestFormMode } from './PlanningRequestFormModal';
import { PlanningLinesView } from './PlanningLinesView';
import { TransferWorkflowModal } from './TransferWorkflowModal';
import {
  CuttingPlansInStockCheck,
  useCuttingPlansInStockCheck,
} from '@/pages/warehouse/cutting-plans/CuttingPlansInStockCheck';

/** organization.UserGroup slug whose members make up the planlama team. */
const PLANNING_TEAM_GROUP = 'planlama';
const PAGE_SIZE = 20;

// One tab per list. `tab` picks it (empty: the first tab with a bubble, else
// Planlama Talepleri) and `view=lines` shows Planlama Talepleri line by line.
// Each table's filters, page and sort live in the URL under its own prefix:
// dr_ approved department requests, erp_ pending ERP entry, pr_ planning
// requests, ln_ their lines (PlanningLinesView), tz_ planning's drafts.
// `cutting` lists the Lineer Kesim plans in the warehouse's stock check (Depo
// onayı): they get a planning request only once the warehouse approves.
// `request` opens a department request, `talep` a planning request by number
// (the link notification e-mails and other pages build).
const TAB_IDS = ['department', 'erp', 'planning', 'cutting', 'drafts'] as const;
type TabId = (typeof TAB_IDS)[number];
const isTabId = (value: string): value is TabId => (TAB_IDS as readonly string[]).includes(value);

const URL_DEFAULTS = {
  tab: '',
  view: '',
  tz_page: '1',
  tz_page_size: '20',
  tz_ordering: '-updated_at',
  dr_department: '',
  dr_priority: '',
  dr_requestor: '',
  dr_job_no: '',
  dr_page: '1',
  dr_page_size: '20',
  dr_ordering: '-id',
  erp_priority: '',
  erp_created_by: '',
  erp_department_request: '',
  erp_job_no: '',
  erp_page: '1',
  erp_page_size: '20',
  erp_ordering: '-id',
  pr_request_number: '',
  pr_status: '',
  pr_priority: '',
  pr_created_by: '',
  pr_department_request: '',
  pr_job_no: '',
  pr_page: '1',
  pr_page_size: '20',
  pr_ordering: '-id',
  request: '',
  talep: '',
};

type DrKeys = 'dr_department' | 'dr_priority' | 'dr_requestor' | 'dr_job_no';
type ErpKeys = 'erp_priority' | 'erp_created_by' | 'erp_department_request' | 'erp_job_no';
type PrKeys =
  | 'pr_request_number'
  | 'pr_status'
  | 'pr_priority'
  | 'pr_created_by'
  | 'pr_department_request'
  | 'pr_job_no';

const EMPTY_DEPARTMENT: DepartmentRequest[] = [];
const EMPTY_PLANNING: PlanningRequest[] = [];
const EMPTY_DRAFTS: PlanningRequestDraft[] = [];

const toOptions = (list: readonly { value: string; label: string }[]) =>
  list.map(({ value, label }) => ({ value, label }));

function positiveInt(value: string, fallback: number): number {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function pick<K extends string>(values: Record<string, string>, keys: readonly K[]) {
  return Object.fromEntries(keys.map((k) => [k, values[k] ?? ''])) as Record<K, string>;
}

const DR_KEYS = ['dr_department', 'dr_priority', 'dr_requestor', 'dr_job_no'] as const;
const ERP_KEYS = [
  'erp_priority',
  'erp_created_by',
  'erp_department_request',
  'erp_job_no',
] as const;
const PR_KEYS = [
  'pr_request_number',
  'pr_status',
  'pr_priority',
  'pr_created_by',
  'pr_department_request',
  'pr_job_no',
] as const;

// İş Emri: the requests with a row on the job or one of its sub-jobs
// (293-11 also finds 293-11-04); the backend's job_no filter.
const jobNoFilter = <K extends string>(key: K): FilterConfig<K> => ({
  type: 'text',
  key,
  label: 'İş Emri',
  placeholder: 'İş emri numarası...',
  suggestions: 'jobOrders',
});

const userValue = (u: Pick<UserOption, 'id' | 'username'>) => (u.id ? String(u.id) : u.username);

/** Port of planning/department-requests (department-requests.js + modals.js). */
export function DepartmentRequestsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { values, apply } = useUrlFilters(URL_DEFAULTS);

  // ---- filter options ----
  // "Talep Eden" spans all users: department requests come from every department.
  const allUsers = useUsers();
  const planningUsers = useUsers({ group: PLANNING_TEAM_GROUP });
  const requestorOptions = useMemo(
    () => (allUsers.data ?? []).map((u) => ({ value: userValue(u), label: userLabel(u) })),
    [allUsers.data],
  );
  // "Oluşturan" is the planlama team, plus the current user so they can find their own.
  const createdByOptions = useMemo(() => {
    const options = (planningUsers.data ?? []).map((u) => ({
      value: userValue(u),
      label: userLabel(u),
    }));
    if (user?.id && !options.some((o) => o.value === String(user.id))) {
      options.unshift({
        value: String(user.id),
        label: userLabel(user as unknown as UserOption),
      });
    }
    return options;
  }, [planningUsers.data, user]);
  const createdByPlaceholder = planningUsers.isError ? 'Kullanıcı yüklenemedi' : 'Kullanıcı seçin';

  const drFilters = useMemo<FilterConfig<DrKeys>[]>(
    () => [
      {
        type: 'select',
        key: 'dr_department',
        label: 'Departman',
        placeholder: 'Departman seçin',
        searchable: false,
        options: toOptions(DEPARTMENT_OPTIONS),
      },
      {
        type: 'select',
        key: 'dr_priority',
        label: 'Öncelik',
        placeholder: 'Öncelik seçin',
        searchable: false,
        options: PRIORITY_OPTIONS,
      },
      {
        type: 'select',
        key: 'dr_requestor',
        label: 'Talep Eden',
        placeholder: allUsers.isError ? 'Kullanıcı yüklenemedi' : 'Kullanıcı seçin',
        searchable: true,
        options: requestorOptions,
      },
      jobNoFilter<DrKeys>('dr_job_no'),
    ],
    [requestorOptions, allUsers.isError],
  );
  const erpFilters = useMemo<FilterConfig<ErpKeys>[]>(
    () => [
      {
        type: 'select',
        key: 'erp_priority',
        label: 'Öncelik',
        placeholder: 'Öncelik seçin',
        searchable: false,
        options: PRIORITY_OPTIONS,
      },
      {
        type: 'select',
        key: 'erp_created_by',
        label: 'Oluşturan',
        placeholder: createdByPlaceholder,
        searchable: true,
        options: createdByOptions,
      },
      {
        type: 'text',
        key: 'erp_department_request',
        label: 'Departman Talebi No',
        placeholder: 'Departman talebi numarası',
        inputType: 'number',
      },
      jobNoFilter<ErpKeys>('erp_job_no'),
    ],
    [createdByOptions, createdByPlaceholder],
  );
  const prFilters = useMemo<FilterConfig<PrKeys>[]>(
    () => [
      {
        type: 'text',
        key: 'pr_request_number',
        label: 'Talep Numarası',
        placeholder: 'Talep numarası',
      },
      {
        type: 'select',
        key: 'pr_status',
        label: 'Durum',
        placeholder: 'Durum seçin',
        searchable: false,
        options: PLANNING_STATUS_OPTIONS,
      },
      {
        type: 'select',
        key: 'pr_priority',
        label: 'Öncelik',
        placeholder: 'Öncelik seçin',
        searchable: false,
        options: PRIORITY_OPTIONS,
      },
      {
        type: 'select',
        key: 'pr_created_by',
        label: 'Oluşturan',
        placeholder: createdByPlaceholder,
        searchable: true,
        options: createdByOptions,
      },
      {
        type: 'text',
        key: 'pr_department_request',
        label: 'Departman Talebi No',
        placeholder: 'Departman talebi numarası',
        inputType: 'number',
      },
      jobNoFilter<PrKeys>('pr_job_no'),
    ],
    [createdByOptions, createdByPlaceholder],
  );

  // ---- tabs ----
  // Bubbles: rows waiting on planning, whatever the tab's filters. Every
  // approved department request waits to be transferred, every pending-ERP
  // request for its ERP code, every draft to be sent.
  const approvedCount = useQuery(approvedDepartmentRequestsQueryOptions({ page_size: 1 }));
  const erpCount = useQuery(
    planningRequestsQueryOptions({ status: 'pending_erp_entry', page_size: 1 }),
  );
  const draftCount = useQuery(planningRequestDraftsQueryOptions({ page_size: 1 }));
  // Cutting plans in the warehouse's stock check: their count is the tab's
  // bubble, but they wait on the warehouse, so they never pick the first tab.
  const cuttingPlans = useCuttingPlansInStockCheck();
  const countsSettled = !approvedCount.isPending && !erpCount.isPending && !draftCount.isPending;

  // Without ?tab=, open the first tab with a bubble, else Planlama Talepleri.
  // Settled once, so finishing the last row does not move the user.
  // (Set while rendering, React's pattern for state derived from loaded data.)
  const [defaultTab, setDefaultTab] = useState<TabId | null>(null);
  if (defaultTab === null && countsSettled) {
    const waiting: [TabId, number | undefined][] = [
      ['department', approvedCount.data?.count],
      ['erp', erpCount.data?.count],
      ['drafts', draftCount.data?.count],
    ];
    setDefaultTab(waiting.find(([, n]) => (n ?? 0) > 0)?.[0] ?? 'planning');
  }
  const activeTab: TabId | null = isTabId(values.tab) ? values.tab : defaultTab;
  const showLines = values.view === 'lines';

  // ---- lists (each loads on its own tab) ----
  const drPage = positiveInt(values.dr_page, 1);
  const drPageSize = positiveInt(values.dr_page_size, PAGE_SIZE);
  const drSort = fromOrdering(values.dr_ordering || '-id');
  const approved = useQuery({
    ...approvedDepartmentRequestsQueryOptions({
      page: drPage,
      page_size: drPageSize,
      ordering: toOrdering(drSort.sortBy, drSort.sortDir) ?? '-id',
      department: values.dr_department || undefined,
      priority: values.dr_priority || undefined,
      requestor: values.dr_requestor || undefined,
      job_no: values.dr_job_no.trim() || undefined,
    }),
    placeholderData: keepPreviousData,
    enabled: activeTab === 'department',
  });

  const erpPage = positiveInt(values.erp_page, 1);
  const erpPageSize = positiveInt(values.erp_page_size, PAGE_SIZE);
  const erpSort = fromOrdering(values.erp_ordering || '-id');
  const pendingErp = useQuery({
    ...planningRequestsQueryOptions({
      page: erpPage,
      page_size: erpPageSize,
      ordering: toOrdering(erpSort.sortBy, erpSort.sortDir) ?? '-id',
      status: 'pending_erp_entry',
      priority: values.erp_priority || undefined,
      created_by: values.erp_created_by || undefined,
      department_request: values.erp_department_request.trim() || undefined,
      job_no: values.erp_job_no.trim() || undefined,
    }),
    placeholderData: keepPreviousData,
    enabled: activeTab === 'erp',
  });

  const prPage = positiveInt(values.pr_page, 1);
  const prPageSize = positiveInt(values.pr_page_size, PAGE_SIZE);
  const prSort = fromOrdering(values.pr_ordering || '-id');
  const planning = useQuery({
    ...planningRequestsQueryOptions({
      page: prPage,
      page_size: prPageSize,
      ordering: toOrdering(prSort.sortBy, prSort.sortDir) ?? '-id',
      status: values.pr_status || undefined,
      priority: values.pr_priority || undefined,
      created_by: values.pr_created_by || undefined,
      department_request: values.pr_department_request.trim() || undefined,
      job_no: values.pr_job_no.trim() || undefined,
      request_number: values.pr_request_number.trim() || undefined,
    }),
    placeholderData: keepPreviousData,
    enabled: activeTab === 'planning' && !showLines,
  });

  // Planning's drafts (Taslak): only planning reaches them; nothing is sent yet.
  const tzPage = positiveInt(values.tz_page, 1);
  const tzPageSize = positiveInt(values.tz_page_size, PAGE_SIZE);
  const tzSort = fromOrdering(values.tz_ordering || '-updated_at');
  const drafts = useQuery({
    ...planningRequestDraftsQueryOptions({
      page: tzPage,
      page_size: tzPageSize,
      ordering: toOrdering(tzSort.sortBy, tzSort.sortDir) ?? '-updated_at',
    }),
    placeholderData: keepPreviousData,
    enabled: activeTab === 'drafts',
  });

  useEffect(() => {
    if (drafts.isError) {
      notify.error(`Taslaklar yüklenirken hata oluştu: ${errorMessage(drafts.error)}`);
    }
  }, [drafts.isError, drafts.errorUpdatedAt, drafts.error]);
  useEffect(() => {
    if (approved.isError) {
      notify.error(`Departman talepleri yüklenirken hata oluştu: ${errorMessage(approved.error)}`);
    }
  }, [approved.isError, approved.errorUpdatedAt, approved.error]);
  useEffect(() => {
    if (pendingErp.isError) {
      notify.error(`Planlama talepleri yüklenirken hata oluştu: ${errorMessage(pendingErp.error)}`);
    }
  }, [pendingErp.isError, pendingErp.errorUpdatedAt, pendingErp.error]);
  useEffect(() => {
    if (planning.isError) {
      notify.error(`Planlama talepleri yüklenirken hata oluştu: ${errorMessage(planning.error)}`);
    }
  }, [planning.isError, planning.errorUpdatedAt, planning.error]);

  // ---- department request details (?request=<id>) ----
  const detailId = values.request;
  const departmentDetail = useQuery({
    ...departmentRequestQueryOptions(detailId || 0),
    enabled: Boolean(detailId),
  });
  useEffect(() => {
    if (!detailId || !departmentDetail.isError) return;
    notify.error(
      `Talep detayları yüklenirken hata oluştu: ${errorMessage(departmentDetail.error)}`,
    );
    apply({ request: '' });
  }, [detailId, departmentDetail.isError, departmentDetail.error, apply]);

  // ---- planning request details ----
  // Opens once the record is loaded (legacy fetched, then showed the modal).
  const [planningDetailId, setPlanningDetailId] = useState<number | null>(null);
  const planningDetail = useQuery({
    ...planningRequestQueryOptions(planningDetailId ?? 0),
    enabled: planningDetailId !== null,
    staleTime: 10_000,
  });
  const openPlanningDetail = async (id: number) => {
    try {
      await queryClient.fetchQuery({ ...planningRequestQueryOptions(id), staleTime: 0 });
      setPlanningDetailId(id);
    } catch (error) {
      notify.error(`Planlama talebi detayları yüklenirken hata oluştu: ${errorMessage(error)}`);
    }
  };
  const closePlanningDetail = () => {
    setPlanningDetailId(null);
    if (values.talep) apply({ talep: '' });
  };

  // ?talep=<request number>: a planning request by number, else an approved
  // department request found by search (legacy openModalFromTalepNo).
  const resolvedTalep = useRef('');
  const talep = values.talep;
  useEffect(() => {
    if (!talep || resolvedTalep.current === talep) return;
    resolvedTalep.current = talep;
    void (async () => {
      try {
        const planningMatches = await queryClient.fetchQuery(
          planningRequestsQueryOptions({ request_number: talep }),
        );
        const match = planningMatches.results.find((r) => r.request_number === talep);
        if (match) {
          await queryClient.fetchQuery(planningRequestQueryOptions(match.id));
          setPlanningDetailId(match.id);
          return;
        }
        const departmentMatches = await queryClient.fetchQuery(
          approvedDepartmentRequestsQueryOptions({ search: talep }),
        );
        const department = departmentMatches.results[0];
        if (department) apply({ request: String(department.id) });
        else notify.error(`Talep ${talep} bulunamadı`);
      } catch (error) {
        notify.error(`Talep ${talep} açılırken hata oluştu: ${errorMessage(error)}`);
      }
    })();
  }, [talep, queryClient, apply]);

  // ---- create / edit / transfer ----
  const [formMode, setFormMode] = useState<PlanningRequestFormMode | null>(null);
  const [workflow, setWorkflow] = useState<{
    request: PlanningRequestInput;
    departmentRequestId?: number;
  } | null>(null);
  const [transferring, setTransferring] = useState(false);

  const openDraft = async (id: number) => {
    try {
      const draft = await queryClient.fetchQuery({
        ...planningRequestDraftQueryOptions(id),
        staleTime: 0,
      });
      setFormMode({ kind: 'create', draft });
    } catch (error) {
      notify.error(`Taslak açılırken hata oluştu: ${errorMessage(error)}`);
    }
  };

  const removeDraft = async (row: PlanningRequestDraft) => {
    const ok = await confirm({
      title: 'Taslağı Sil',
      icon: 'fas fa-trash',
      message: `"${row.title || '(Başlıksız)'}" taslağı silinsin mi?`,
      description: 'Taslak ve yalnızca bu taslağa yüklenen dosyalar silinir; geri alınamaz.',
      confirmLabel: 'Evet, Sil',
      cancelLabel: 'Vazgeç',
      danger: true,
    });
    if (!ok) return;
    try {
      await deletePlanningRequestDraft(row.id);
      notify.success('Taslak silindi');
      await queryClient.invalidateQueries({ queryKey: planningRequestDraftKeys.all });
    } catch (error) {
      notify.error(`Taslak silinirken hata oluştu: ${errorMessage(error)}`);
    }
  };

  const transfer = async (id: number) => {
    setTransferring(true);
    try {
      // A draft already started from this department request: carry on with it.
      // The lookup failing only skips that; the transfer goes on.
      const existing = await queryClient
        .fetchQuery({
          ...planningRequestDraftsQueryOptions({ department_request: id, page_size: 1 }),
          staleTime: 0,
        })
        .catch(() => null);
      const draftRow = existing?.results[0];
      if (draftRow) {
        const draft = await queryClient.fetchQuery({
          ...planningRequestDraftQueryOptions(draftRow.id),
          staleTime: 0,
        });
        apply({ request: '', talep: '' });
        setFormMode({ kind: 'create', draft });
        notify.info('Bu departman talebi için kaydedilmiş taslak açıldı');
        return;
      }
      const request = await queryClient.fetchQuery({
        ...departmentRequestQueryOptions(id),
        staleTime: 0,
      });
      apply({ request: '', talep: '' });
      setFormMode({ kind: 'create', departmentRequest: request });
    } catch (error) {
      notify.error(`Departman talebi yüklenirken hata oluştu: ${errorMessage(error)}`);
    } finally {
      setTransferring(false);
    }
  };

  const edit = async (id: number) => {
    try {
      const request = await queryClient.fetchQuery({
        ...planningRequestQueryOptions(id),
        staleTime: 0,
      });
      setFormMode({ kind: 'edit', request });
    } catch (error) {
      notify.error(`Planlama talebi düzenlenirken hata oluştu: ${errorMessage(error)}`);
    }
  };

  const cancel = async (id: number) => {
    let request: PlanningRequest;
    try {
      request = await queryClient.fetchQuery({ ...planningRequestQueryOptions(id), staleTime: 0 });
    } catch (error) {
      notify.error(`Planlama talebi iptal edilirken hata oluştu: ${errorMessage(error)}`);
      return;
    }
    if (request.status === 'cancelled') {
      notify.warning('Bu planlama talebi zaten iptal edilmiş');
      return;
    }
    if (!canCancelPlanningRequest(request.status)) {
      notify.error('Dönüştürülmüş veya tamamlanmış planlama talepleri iptal edilemez');
      return;
    }
    const ok = await confirm({
      title: 'Planlama Talebi İptali',
      icon: 'fas fa-times-circle',
      message: 'Bu planlama talebini iptal etmek istediğinizden emin misiniz?',
      description: 'İptal edilen talepler geri alınamaz.',
      details: (
        <SimpleGrid cols={2} spacing={4}>
          <Text size="sm">
            <strong>Talep No:</strong> #{request.id}
          </Text>
          <Text size="sm">
            <strong>Talep Numarası:</strong> {request.request_number || '-'}
          </Text>
          <Text size="sm" style={{ gridColumn: '1 / -1' }}>
            <strong>Başlık:</strong> {request.title || '-'}
          </Text>
          <Text size="sm" component="div">
            <strong>Durum:</strong> <PlanningStatusBadge row={request} />
          </Text>
          <Text size="sm">
            <strong>Ürün Sayısı:</strong> {request.items?.length || 0} ürün
          </Text>
        </SimpleGrid>
      ),
      confirmLabel: 'Evet, İptal Et',
      cancelLabel: 'Vazgeç',
      danger: true,
    });
    if (!ok) return;
    try {
      await cancelPlanningRequest(id);
      notify.success('Planlama talebi başarıyla iptal edildi');
      await queryClient.invalidateQueries({ queryKey: planningRequestKeys.all });
    } catch (error) {
      notify.error(`Planlama talebi iptal edilirken hata oluştu: ${errorMessage(error)}`);
    }
  };

  // ---- row actions ----
  const approvedActions = (row: DepartmentRequest): RowAction<DepartmentRequest>[] => [
    {
      key: 'view',
      label: 'Detayları Görüntüle',
      icon: 'fas fa-eye',
      color: 'primary',
      onClick: () => apply({ request: String(row.id) }),
    },
    {
      key: 'transfer',
      label: 'Transfer Et',
      icon: 'fas fa-exchange-alt',
      color: 'info',
      onClick: () => void transfer(row.id),
      hidden: row.status !== 'approved',
    },
  ];
  const planningActions = (row: PlanningRequest): RowAction<PlanningRequest>[] => [
    {
      key: 'view',
      label: 'Detayları Görüntüle',
      icon: 'fas fa-eye',
      color: 'primary',
      onClick: () => void openPlanningDetail(row.id),
    },
    {
      key: 'edit',
      label: 'Düzenle',
      icon: 'fas fa-edit',
      color: 'success',
      onClick: () => void edit(row.id),
    },
    {
      key: 'cancel',
      label: 'İptal Et',
      icon: 'fas fa-times-circle',
      color: 'danger',
      onClick: () => void cancel(row.id),
      hidden: !canCancelPlanningRequest(row.status),
    },
  ];
  const draftActions = (row: PlanningRequestDraft): RowAction<PlanningRequestDraft>[] => [
    {
      key: 'edit',
      label: 'Düzenle / Gönder',
      icon: 'fas fa-edit',
      color: 'success',
      onClick: () => void openDraft(row.id),
    },
    {
      key: 'delete',
      label: 'Sil',
      icon: 'fas fa-trash',
      color: 'danger',
      onClick: () => void removeDraft(row),
    },
  ];
  const pendingErpActions = (row: PlanningRequest): RowAction<PlanningRequest>[] => [
    {
      key: 'view',
      label: 'Detayları Görüntüle',
      icon: 'fas fa-eye',
      color: 'primary',
      onClick: () => void openPlanningDetail(row.id),
    },
  ];

  const filtersCleared = () => notify.info('Filtreler temizlendi');

  const tabs: { id: TabId; label: string; icon: string; count?: number; countLabel?: string }[] = [
    {
      id: 'department',
      label: 'Departman Talepleri',
      icon: 'fas fa-check-circle',
      count: approvedCount.data?.count,
      countLabel: 'aktarılmayı bekliyor',
    },
    {
      id: 'erp',
      label: 'ERP Girişi Bekleyen',
      icon: 'fas fa-clock',
      count: erpCount.data?.count,
      countLabel: 'ERP kodu bekliyor',
    },
    { id: 'planning', label: 'Planlama Talepleri', icon: 'fas fa-clipboard-list' },
    {
      id: 'cutting',
      label: 'Stok Kontrolündeki Kesim Planları',
      icon: 'fas fa-ruler-horizontal',
      count: cuttingPlans.data?.results?.length,
      countLabel: 'kesim planı depo stok kontrolünde',
    },
    {
      id: 'drafts',
      label: 'Taslaklar',
      icon: 'fas fa-file-pen',
      count: draftCount.data?.count,
      countLabel: 'gönderilmeyi bekliyor',
    },
  ];

  const viewSwitch = (
    <SegmentedControl
      size="xs"
      aria-label="Görünüm"
      value={showLines ? 'lines' : 'requests'}
      onChange={(next) => apply({ view: next === 'lines' ? 'lines' : '' })}
      data={[
        { value: 'requests', label: 'Talepler' },
        { value: 'lines', label: 'Kalemler' },
      ]}
    />
  );

  return (
    <>
      <PageHeader
        title="Departman Talepleri"
        subtitle="Aktarılacak departman talepleri, ERP girişi bekleyenler, planlama talepleri ve kalemleri"
        icon="boxes"
        backTo="/planning"
        actions={
          <Button
            leftSection={<FaIcon icon="fas fa-plus" />}
            onClick={() => setFormMode({ kind: 'create' })}
          >
            Yeni Planlama Talebi
          </Button>
        }
      />

      <Tabs value={activeTab} onChange={(next) => apply({ tab: next ?? '' })} keepMounted={false}>
        <Stack gap="lg">
          <Panel>
            <Tabs.List aria-label="Departman talepleri sekmeleri">
              {tabs.map((tab) => (
                <Tabs.Tab
                  key={tab.id}
                  value={tab.id}
                  leftSection={<FaIcon icon={tab.icon} />}
                  rightSection={<CountBadge count={tab.count} label={tab.countLabel} />}
                >
                  {tab.label}
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Panel>

          {activeTab === null ? (
            <Panel>
              <Center py="xl">
                <Loader size="sm" />
              </Center>
            </Panel>
          ) : null}

          <Tabs.Panel value="department">
            <DataTable
              columnsKey="planning-department-requests"
              title="Aktarılacak Departman Talepleri"
              icon="fas fa-check-circle"
              filters={
                <FilterBar
                  inline
                  filters={drFilters}
                  values={pick(values, DR_KEYS)}
                  onApply={(next) => apply({ ...next, dr_page: '1' })}
                  onClear={() => {
                    apply({
                      dr_department: '',
                      dr_priority: '',
                      dr_requestor: '',
                      dr_job_no: '',
                      dr_page: '1',
                    });
                    filtersCleared();
                  }}
                />
              }
              data={approved.data?.results ?? EMPTY_DEPARTMENT}
              columns={approvedRequestColumns}
              getRowId={(row) => String(row.id)}
              loading={approved.isFetching}
              sort={{
                sortBy: drSort.sortBy,
                sortDir: drSort.sortDir,
                onSortChange: (sortBy, sortDir) =>
                  apply({ dr_ordering: toOrdering(sortBy, sortDir) ?? '-id', dr_page: '1' }),
              }}
              pagination={{
                page: drPage,
                pageSize: drPageSize,
                total: approved.data?.count ?? 0,
                onPageChange: (next) => apply({ dr_page: String(next) }),
                onPageSizeChange: (size) => apply({ dr_page_size: String(size), dr_page: '1' }),
              }}
              rowActions={approvedActions}
              emptyMessage="Aktarılacak departman talebi bulunamadı."
              onRefresh={() => void approved.refetch()}
            />
          </Tabs.Panel>

          <Tabs.Panel value="erp">
            <DataTable
              columnsKey="planning-requests-pending-erp"
              title="ERP Girişi Bekleyen Planlama Talepleri"
              icon="fas fa-clock"
              filters={
                <FilterBar
                  inline
                  filters={erpFilters}
                  values={pick(values, ERP_KEYS)}
                  onApply={(next) => apply({ ...next, erp_page: '1' })}
                  onClear={() => {
                    apply({
                      erp_priority: '',
                      erp_created_by: '',
                      erp_department_request: '',
                      erp_job_no: '',
                      erp_page: '1',
                    });
                    filtersCleared();
                  }}
                />
              }
              data={pendingErp.data?.results ?? EMPTY_PLANNING}
              columns={planningRequestColumns}
              getRowId={(row) => String(row.id)}
              loading={pendingErp.isFetching}
              sort={{
                sortBy: erpSort.sortBy,
                sortDir: erpSort.sortDir,
                onSortChange: (sortBy, sortDir) =>
                  apply({ erp_ordering: toOrdering(sortBy, sortDir) ?? '-id', erp_page: '1' }),
              }}
              pagination={{
                page: erpPage,
                pageSize: erpPageSize,
                total: pendingErp.data?.count ?? 0,
                onPageChange: (next) => apply({ erp_page: String(next) }),
                onPageSizeChange: (size) => apply({ erp_page_size: String(size), erp_page: '1' }),
              }}
              rowActions={pendingErpActions}
              emptyMessage="ERP girişi bekleyen planlama talebi bulunamadı."
              onRefresh={() => void pendingErp.refetch()}
            />
          </Tabs.Panel>

          <Tabs.Panel value="cutting">
            <CuttingPlansInStockCheck
              link="planning"
              rows={cuttingPlans.data?.results ?? []}
              loading={cuttingPlans.isFetching}
              error={cuttingPlans.isError}
              onRefresh={() => void cuttingPlans.refetch()}
            />
          </Tabs.Panel>

          <Tabs.Panel value="planning">
            {showLines ? (
              <PlanningLinesView
                requestorOptions={requestorOptions}
                createdByOptions={createdByOptions}
                onOpenRequest={(id) => void openPlanningDetail(id)}
                toolbar={viewSwitch}
              />
            ) : (
              <DataTable
                columnsKey="planning-requests"
                title="Planlama Talepleri"
                icon="fas fa-clipboard-list"
                filters={
                  <FilterBar
                    inline
                    filters={prFilters}
                    values={pick(values, PR_KEYS)}
                    onApply={(next) => apply({ ...next, pr_page: '1' })}
                    onClear={() => {
                      apply({
                        pr_request_number: '',
                        pr_status: '',
                        pr_priority: '',
                        pr_created_by: '',
                        pr_department_request: '',
                        pr_job_no: '',
                        pr_page: '1',
                      });
                      filtersCleared();
                    }}
                  />
                }
                toolbar={viewSwitch}
                data={planning.data?.results ?? EMPTY_PLANNING}
                columns={planningRequestColumns}
                getRowId={(row) => String(row.id)}
                loading={planning.isFetching}
                sort={{
                  sortBy: prSort.sortBy,
                  sortDir: prSort.sortDir,
                  onSortChange: (sortBy, sortDir) =>
                    apply({ pr_ordering: toOrdering(sortBy, sortDir) ?? '-id', pr_page: '1' }),
                }}
                pagination={{
                  page: prPage,
                  pageSize: prPageSize,
                  total: planning.data?.count ?? 0,
                  onPageChange: (next) => apply({ pr_page: String(next) }),
                  onPageSizeChange: (size) => apply({ pr_page_size: String(size), pr_page: '1' }),
                }}
                rowActions={planningActions}
                emptyMessage="Planlama talebi bulunamadı."
                onRefresh={() => void planning.refetch()}
              />
            )}
          </Tabs.Panel>

          <Tabs.Panel value="drafts">
            <DataTable
              columnsKey="planning-request-drafts"
              title="Planlama Taslakları"
              icon="fas fa-file-pen"
              data={drafts.data?.results ?? EMPTY_DRAFTS}
              columns={draftColumns}
              getRowId={(row) => String(row.id)}
              loading={drafts.isFetching}
              sort={{
                sortBy: tzSort.sortBy,
                sortDir: tzSort.sortDir,
                onSortChange: (sortBy, sortDir) =>
                  apply({
                    tz_ordering: toOrdering(sortBy, sortDir) ?? '-updated_at',
                    tz_page: '1',
                  }),
              }}
              pagination={{
                page: tzPage,
                pageSize: tzPageSize,
                total: drafts.data?.count ?? 0,
                onPageChange: (next) => apply({ tz_page: String(next) }),
                onPageSizeChange: (size) => apply({ tz_page_size: String(size), tz_page: '1' }),
              }}
              rowActions={draftActions}
              emptyMessage="Taslak yok."
              onRefresh={() => void drafts.refetch()}
            />
          </Tabs.Panel>
        </Stack>
      </Tabs>
      {detailId ? (
        <DepartmentRequestDetailModal
          request={departmentDetail.data}
          loading={departmentDetail.isFetching}
          onClose={() => apply({ request: '', talep: '' })}
          onTransfer={(request) => void transfer(request.id)}
          transferring={transferring}
        />
      ) : null}

      {planningDetailId !== null ? (
        <PlanningRequestDetailModal
          request={planningDetail.data}
          loading={planningDetail.isFetching}
          onClose={closePlanningDetail}
        />
      ) : null}

      {formMode ? (
        <PlanningRequestFormModal
          key={
            formMode.kind === 'edit'
              ? `edit-${formMode.request.id}`
              : formMode.draft
                ? `draft-${formMode.draft.id}`
                : 'create'
          }
          mode={formMode}
          onClose={() => setFormMode(null)}
          onCreateReady={(request, departmentRequestId) =>
            setWorkflow({ request, departmentRequestId })
          }
        />
      ) : null}

      {workflow ? (
        <TransferWorkflowModal
          request={workflow.request}
          departmentRequestId={workflow.departmentRequestId}
          onClose={() => setWorkflow(null)}
        />
      ) : null}
    </>
  );
}
