import {
  Alert,
  Anchor,
  Badge,
  Button,
  Center,
  Group,
  Loader,
  NumberInput,
  SimpleGrid,
  Stack,
  Table,
  Text,
} from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError } from '@/api/client';
import {
  drawingQualityReportQueryOptions,
  drawingReturnsQueryOptions,
  reviewSettingsQueryOptions,
  useUpdateSamplePercent,
  type ApproverRow,
  type BreakdownRow,
  type DrawingQualityReport,
  type ReleaserRow,
  type ReportFilters,
  type ReturnListParams,
} from '@/api/design/drawingQuality';
import type { DrawingReturn } from '@/api/projects/design';
import { formatDateTime } from '@/lib/format';
import {
  DataTable,
  DetailModal,
  FaIcon,
  FilterBar,
  notify,
  PageHeader,
  Panel,
  StatCards,
  useUrlFilters,
  type DataTableColumn,
  type FilterConfig,
} from '@/ui';
import { formatDuration, VOTE_ROLE_LABELS } from '../drawing-review/checklist';
import { apiErrorText } from '../drawing-review/apiErrorText';
import { ConfirmReturnModal } from '../drawing-review/ConfirmReturnModal';
import { ConfirmedBadge } from '../drawing-review/ReturnCard';

const RELEASE_LINK = '/design/release-approvals';
const URL_DEFAULTS = { date_from: '', date_to: '', job_order: '' };
type FilterKeys = keyof typeof URL_DEFAULTS;

const FILTERS: FilterConfig<FilterKeys>[] = [
  { type: 'date', key: 'date_from', label: 'Başlangıç' },
  { type: 'date', key: 'date_to', label: 'Bitiş' },
  {
    type: 'text',
    key: 'job_order',
    label: 'İş Emri',
    placeholder: 'İş emri no',
    suggestions: 'jobOrders',
  },
];

/** What a drill-down lists: a title for the window and the filter it adds to the report's. */
interface DrillDown {
  title: string;
  params: Omit<ReturnListParams, keyof ReportFilters | 'page' | 'page_size'>;
}

function ReleaseLink({ releaseId, children }: { releaseId: number; children: ReactNode }) {
  return (
    <Anchor component={Link} to={`${RELEASE_LINK}?release_id=${releaseId}`} size="sm">
      {children}
    </Anchor>
  );
}

function share(part: number, whole: number): string {
  if (!whole) return '-';
  return `%${((part / whole) * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`;
}

function amount(value: string | number | null | undefined, unit: string): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '-';
  return `${n.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ${unit}`;
}

/**
 * A report table that scrolls sideways inside its own panel when the screen is
 * narrower than it, instead of running out of the panel and widening the page.
 */
function ScrollTable({ minWidth, children }: { minWidth: number; children: ReactNode }) {
  return (
    <Table.ScrollContainer minWidth={minWidth}>
      <Table fz="sm" verticalSpacing={6} horizontalSpacing="md">
        {children}
      </Table>
    </Table.ScrollContainer>
  );
}

/** A count that opens the returns behind it; plain text when it is zero. */
function CountLink({ count, label, onOpen }: { count: number; label: string; onOpen: () => void }) {
  if (!count) return <>0</>;
  return (
    <Anchor component="button" type="button" size="sm" aria-label={label} onClick={onOpen}>
      {count.toLocaleString('tr-TR')}
    </Anchor>
  );
}

function Breakdown({
  title,
  icon,
  rows,
  filterKey,
  onOpen,
}: {
  title: string;
  icon: string;
  rows: BreakdownRow[];
  filterKey: 'cause' | 'error_type' | 'severity' | 'caught_at' | 'kind';
  onOpen: (drill: DrillDown) => void;
}) {
  return (
    <Panel title={title} icon={icon} padded={false}>
      {rows.length ? (
        <ScrollTable minWidth={360}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{title}</Table.Th>
              <Table.Th ta="right">Adet</Table.Th>
              <Table.Th ta="right">Nedeni Doğrulanmamış</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((row) => (
              <Table.Tr key={row.code}>
                <Table.Td>{row.label}</Table.Td>
                <Table.Td ta="right">
                  <CountLink
                    count={row.count}
                    label={`${title}: ${row.label}, ${row.count} geri dönüş`}
                    onOpen={() =>
                      onOpen({
                        title: `${title}: ${row.label}`,
                        // The error type rows count design errors only; without the
                        // cause, "Belirtilmemiş" would list every return of any cause.
                        params:
                          filterKey === 'error_type'
                            ? { error_type: row.code, cause: 'design_error' }
                            : { [filterKey]: row.code },
                      })
                    }
                  />
                </Table.Td>
                <Table.Td ta="right">{row.unconfirmed || '-'}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </ScrollTable>
      ) : (
        <Text c="dimmed" size="sm" p="md">
          Bu aralıkta kayıt yok.
        </Text>
      )}
    </Panel>
  );
}

function ReleaserTable({
  rows,
  onOpen,
}: {
  rows: ReleaserRow[];
  onOpen: (drill: DrillDown) => void;
}) {
  return (
    <Panel title="Yayınlayana Göre" icon="fas fa-user-pen" padded={false}>
      {rows.length ? (
        <ScrollTable minWidth={560}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Yayınlayan</Table.Th>
              <Table.Th ta="right">Yayın</Table.Th>
              <Table.Th ta="right">Geri Dönüş</Table.Th>
              <Table.Th ta="right">Tasarım Hatası</Table.Th>
              <Table.Th ta="right">Hata / Yayın</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((row) => (
              <Table.Tr key={row.user_id ?? row.name}>
                <Table.Td>{row.name}</Table.Td>
                <Table.Td ta="right">{row.releases}</Table.Td>
                <Table.Td ta="right">
                  <CountLink
                    count={row.returns}
                    label={`${row.name}: ${row.returns} geri dönüş`}
                    onOpen={() =>
                      onOpen({
                        title: `${row.name}: yayınladığı çizimlerin geri dönüşleri`,
                        params: { released_by: String(row.user_id ?? '') },
                      })
                    }
                  />
                </Table.Td>
                <Table.Td ta="right">
                  <CountLink
                    count={row.design_errors}
                    label={`${row.name}: ${row.design_errors} tasarım hatası`}
                    onOpen={() =>
                      onOpen({
                        title: `${row.name}: yayınladığı çizimlerde tasarım hatası`,
                        params: { released_by: String(row.user_id ?? ''), cause: 'design_error' },
                      })
                    }
                  />
                  {row.design_errors_unconfirmed ? (
                    <Text span size="xs" c="dimmed">
                      {' '}
                      ({row.design_errors_unconfirmed} doğrulanmamış)
                    </Text>
                  ) : null}
                </Table.Td>
                <Table.Td ta="right">{share(row.design_errors, row.releases)}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </ScrollTable>
      ) : (
        <Text c="dimmed" size="sm" p="md">
          Bu aralıkta yayın yok.
        </Text>
      )}
      <Text c="dimmed" size="xs" px="md" pb="sm">
        Yayın: bu aralıkta gönderilen yayınlar. Geri dönüş ve tasarım hatası: bu aralıkta geri dönen
        çizimler; çizimin kendisi daha önce yayınlanmış olabilir, bu yüzden oran %100&apos;ü
        geçebilir.
      </Text>
    </Panel>
  );
}

function ApproverTable({
  rows,
  onOpen,
}: {
  rows: ApproverRow[];
  onOpen: (drill: DrillDown) => void;
}) {
  return (
    <Panel title="Onaylayana Göre" icon="fas fa-user-check" padded={false}>
      {rows.length ? (
        <ScrollTable minWidth={820}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Onaylayan</Table.Th>
              <Table.Th ta="right">Onay</Table.Th>
              <Table.Th ta="right">Onayladığı Çizimlerde Tasarım Hatası</Table.Th>
              <Table.Th ta="right">Medyan Süre</Table.Th>
              <Table.Th ta="right">En Hızlı</Table.Th>
              <Table.Th ta="right">5 dk Altında</Table.Th>
              <Table.Th ta="right">Kontrol Listesi Yok</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((row) => (
              <Table.Tr key={row.user_id ?? row.name}>
                <Table.Td>{row.name}</Table.Td>
                <Table.Td ta="right">{row.approvals}</Table.Td>
                <Table.Td ta="right">
                  <CountLink
                    count={row.design_errors}
                    label={`${row.name}: onayladığı çizimlerde ${row.design_errors} tasarım hatası`}
                    onOpen={() =>
                      onOpen({
                        title: `${row.name}: onayladığı çizimlerde tasarım hatası`,
                        params: { approver: String(row.user_id ?? ''), cause: 'design_error' },
                      })
                    }
                  />
                  {row.design_errors_unconfirmed ? (
                    <Text span size="xs" c="dimmed">
                      {' '}
                      ({row.design_errors_unconfirmed} doğrulanmamış)
                    </Text>
                  ) : null}
                </Table.Td>
                <Table.Td ta="right">{formatDuration(row.median_seconds)}</Table.Td>
                <Table.Td ta="right">{formatDuration(row.fastest_seconds)}</Table.Td>
                <Table.Td ta="right">
                  {row.timed_approvals
                    ? `${row.within_5_minutes} (${share(row.within_5_minutes, row.timed_approvals)})`
                    : '-'}
                </Table.Td>
                <Table.Td ta="right">{row.without_checklist || '-'}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </ScrollTable>
      ) : (
        <Text c="dimmed" size="sm" p="md">
          Bu aralıkta onay yok.
        </Text>
      )}
      <Text c="dimmed" size="xs" px="md" pb="sm">
        Onay: bu aralıkta verilen tasarım onayları ve dış inceleme onayları. Tasarım hatası: bu
        aralıkta geri dönen çizimlerden bu kişinin onayladıkları; onayın kendisi daha önce verilmiş
        olabilir.
      </Text>
    </Panel>
  );
}

function FastestApprovals({ report }: { report: DrawingQualityReport }) {
  const rows = report.fastest_approvals;
  return (
    <Panel title="En Hızlı Onaylar" icon="fas fa-bolt" padded={false}>
      {rows.length ? (
        <ScrollTable minWidth={760}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Yayın</Table.Th>
              <Table.Th>Onaylayan</Table.Th>
              <Table.Th>Tür</Table.Th>
              <Table.Th ta="right">Gönderimden Sonra</Table.Th>
              <Table.Th>Onay Tarihi</Table.Th>
              <Table.Th>Kontrol Listesi</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((row) => (
              <Table.Tr key={row.approval_id}>
                <Table.Td>
                  <ReleaseLink releaseId={row.release_id}>
                    {row.job_order_no} · {row.revision}
                  </ReleaseLink>
                  {row.review_round > 1 ? ` (${row.review_round}. tur)` : ''}
                </Table.Td>
                <Table.Td>{row.approver_name}</Table.Td>
                <Table.Td>{VOTE_ROLE_LABELS[row.role] ?? row.role}</Table.Td>
                <Table.Td ta="right">{formatDuration(row.seconds)}</Table.Td>
                <Table.Td>{formatDateTime(row.approved_at)}</Table.Td>
                <Table.Td>{row.has_checklist ? 'Var' : 'Yok'}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </ScrollTable>
      ) : (
        <Text c="dimmed" size="sm" p="md">
          Bu aralıkta süresi bilinen onay yok.
        </Text>
      )}
    </Panel>
  );
}

function WaitingExternalReview({ report }: { report: DrawingQualityReport }) {
  const rows = report.waiting_external_review;
  return (
    <Panel
      title="Dış İnceleme Gereken Bekleyen Yayınlar"
      icon="fas fa-user-shield"
      badge={rows.length || undefined}
      padded={false}
    >
      {rows.length ? (
        <ScrollTable minWidth={760}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Yayın</Table.Th>
              <Table.Th>Yayınlayan</Table.Th>
              <Table.Th>Gönderim</Table.Th>
              <Table.Th>Neden</Table.Th>
              <Table.Th>Durum</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((row) => (
              <Table.Tr key={row.release_id}>
                <Table.Td>
                  <ReleaseLink releaseId={row.release_id}>
                    {row.job_order_no} · {row.revision}
                  </ReleaseLink>
                </Table.Td>
                <Table.Td>{row.released_by_name || '-'}</Table.Td>
                <Table.Td>{row.submitted_at ? formatDateTime(row.submitted_at) : '-'}</Table.Td>
                <Table.Td>{(row.reasons ?? []).join(', ') || '-'}</Table.Td>
                <Table.Td>
                  {row.has_external_approval ? (
                    <Badge color="green" variant="light">
                      Dış inceleme onayı alındı
                    </Badge>
                  ) : row.waits_for_external_review === false ? (
                    <Badge color="gray" variant="light">
                      İnceleyici yok, beklenmiyor
                    </Badge>
                  ) : (
                    <Badge color="grape" variant="light">
                      Dış inceleme bekleniyor
                    </Badge>
                  )}
                  {row.design_approvals_done ? (
                    <Text span size="xs" c="dimmed">
                      {' '}
                      Tasarım onayları tamam
                    </Text>
                  ) : null}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </ScrollTable>
      ) : (
        <Text c="dimmed" size="sm" p="md">
          Dış inceleme gereken bekleyen yayın yok.
        </Text>
      )}
    </Panel>
  );
}

/** The typed sample rate as a whole number from 0 to 100, or null when it is not one. */
export function samplePercent(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const percent = Number(value);
  return Number.isInteger(percent) && percent >= 0 && percent <= 100 ? percent : null;
}

function SampleSettings({ report }: { report: DrawingQualityReport }) {
  const settings = useQuery(reviewSettingsQueryOptions());
  const update = useUpdateSamplePercent();
  const [draft, setDraft] = useState<number | string | null>(null);
  const saved = settings.data?.external_sample_percent ?? report.sample_percent;
  const value = draft ?? saved;
  const canEdit = settings.data?.can_edit === true;
  const [rateError, setRateError] = useState<string | null>(null);
  const save = async () => {
    // An emptied field is not 0, and 150 is not 100: only a whole number from
    // 0 to 100 that was really typed is saved.
    const percent = samplePercent(value);
    if (percent === null) {
      setRateError('0 ile 100 arasında bir tam sayı girin');
      return;
    }
    try {
      await update.mutateAsync(percent);
      setDraft(null);
      notify.success('Örneklem oranı kaydedildi');
    } catch (error) {
      console.error('Error saving sample percent:', error);
      notify.error(apiErrorText(error, 'Örneklem oranı kaydedilirken hata oluştu'));
    }
  };
  return (
    <Panel title="Dış İnceleme Ayarları" icon="fas fa-sliders">
      <Stack gap="sm">
        <Text size="sm">
          <strong>Dış inceleyiciler:</strong>{' '}
          {report.external_reviewers.length
            ? report.external_reviewers.join(', ')
            : 'Bu yetkiye sahip aktif kullanıcı yok. Bu durumda yayınlar dış inceleme beklemeden iki tasarım onayıyla yayınlanır.'}
        </Text>
        <Group align="flex-end" gap="sm">
          <NumberInput
            label="Rastgele örneklem oranı (%)"
            description="Yeni gönderilen yayınların bu kadarı dış inceleme için rastgele seçilir"
            min={0}
            max={100}
            clampBehavior="none"
            allowNegative={false}
            allowDecimal={false}
            w={320}
            value={value}
            error={rateError}
            readOnly={!canEdit}
            onChange={(next) => {
              setDraft(next);
              setRateError(null);
            }}
          />
          {canEdit ? (
            <Button
              loading={update.isPending}
              disabled={draft === null || samplePercent(draft) === saved}
              leftSection={<FaIcon icon="fas fa-save" />}
              onClick={() => void save()}
            >
              Kaydet
            </Button>
          ) : null}
        </Group>
        {!canEdit ? (
          <Text size="xs" c="dimmed">
            Oranı yalnızca süper kullanıcı değiştirebilir.
          </Text>
        ) : null}
      </Stack>
    </Panel>
  );
}

const RETURN_PAGE_SIZE = 20;

function ReturnsDrillDown({
  drill,
  filters,
  onClose,
}: {
  drill: DrillDown;
  filters: ReportFilters;
  onClose: () => void;
}) {
  const [page, setPage] = useState(1);
  const [confirming, setConfirming] = useState<DrawingReturn | null>(null);
  const list = useQuery({
    ...drawingReturnsQueryOptions({
      ...filters,
      ...drill.params,
      page,
      page_size: RETURN_PAGE_SIZE,
    }),
    placeholderData: keepPreviousData,
  });
  // A correction can take the last row of the last page out of the list: that
  // page is then gone (404), and the one before it is the last.
  // Adjusted while rendering: the new page is a new query, so this runs once.
  if (list.error instanceof ApiError && list.error.status === 404 && page > 1) {
    setPage(page - 1);
  }
  const columns: DataTableColumn<DrawingReturn>[] = [
    {
      key: 'release',
      header: 'Yayın',
      width: 150,
      render: (row) => (
        <ReleaseLink releaseId={row.release}>
          {row.job_order_no} · {row.revision}
        </ReleaseLink>
      ),
    },
    { key: 'kind_display', header: 'Tür', width: 150, render: (row) => row.kind_display || '-' },
    {
      key: 'effective_cause_display',
      header: 'Neden',
      width: 220,
      render: (row) => (
        <Group gap={6} wrap="nowrap">
          <span>
            {row.effective_cause_display || 'Sınıflandırılmamış'}
            {row.effective_error_type_display ? ` · ${row.effective_error_type_display}` : ''}
          </span>
          <ConfirmedBadge drawingReturn={row} />
        </Group>
      ),
    },
    {
      key: 'severity_display',
      header: 'Önem',
      width: 90,
      render: (row) => row.severity_display || '-',
    },
    {
      key: 'caught_at_display',
      header: 'Fark Edildiği Yer',
      width: 140,
      render: (row) => row.caught_at_display || '-',
    },
    {
      key: 'released_by_name',
      header: 'Yayınlayan',
      width: 140,
      render: (row) => row.released_by_name || '-',
    },
    { key: 'reason', header: 'Açıklama', render: (row) => row.reason || '-' },
    {
      key: 'created_at',
      header: 'Tarih',
      width: 140,
      render: (row) => (row.created_at ? formatDateTime(row.created_at) : '-'),
    },
  ];
  return (
    <>
      <DetailModal
        opened={!confirming}
        onClose={onClose}
        size="full"
        icon="fas fa-rotate-left"
        title="Geri Dönüşler"
        subtitle={drill.title}
        sections={[
          {
            title: drill.title,
            icon: 'fas fa-list',
            content: (
              <DataTable
                data={list.data?.results ?? []}
                columns={columns}
                getRowId={(row) => String(row.id)}
                loading={list.isFetching}
                pagination={{
                  page,
                  pageSize: RETURN_PAGE_SIZE,
                  total: list.data?.count ?? 0,
                  onPageChange: setPage,
                }}
                rowActions={() => [
                  {
                    key: 'confirm',
                    label: 'Nedeni doğrula / düzelt',
                    icon: 'fas fa-clipboard-check',
                    onClick: setConfirming,
                  },
                ]}
                emptyMessage="Geri dönüş bulunamadı."
              />
            ),
          },
        ]}
      />
      {confirming ? (
        <ConfirmReturnModal drawingReturn={confirming} onClose={() => setConfirming(null)} />
      ) : null}
    </>
  );
}

/**
 * Çizim Kalite Raporu: why drawings come back, who released and approved
 * them, and how fast they were approved. For superusers and holders of the
 * external reviewer permission; the API refuses everyone else.
 */
export function DrawingQualityPage() {
  const { values, apply, reset } = useUrlFilters(URL_DEFAULTS);
  const filters: ReportFilters = {
    date_from: values.date_from,
    date_to: values.date_to,
    job_order: values.job_order,
  };
  const report = useQuery({
    ...drawingQualityReportQueryOptions(filters),
    placeholderData: keepPreviousData,
  });
  const [drill, setDrill] = useState<DrillDown | null>(null);
  const data = report.data;
  const totals = data?.totals;
  const forbidden = report.error instanceof ApiError && report.error.status === 403;

  return (
    <>
      <PageHeader
        title="Çizim Kalite Raporu"
        subtitle="Çizimler neden geri dönüyor, kim yayınladı, kim onayladı ve ne kadar hızlı onaylandı"
        icon="fas fa-chart-column"
        backTo="/design/"
        actions={
          <Button
            variant="default"
            leftSection={<FaIcon icon="fas fa-sync-alt" />}
            onClick={() => void report.refetch()}
          >
            Yenile
          </Button>
        }
      />

      <FilterBar filters={FILTERS} values={values} onApply={apply} onClear={reset} />

      {report.isError ? (
        <Alert color="red" icon={<FaIcon icon="fas fa-triangle-exclamation" />} mt="md">
          {forbidden
            ? 'Bu raporu yalnızca süper kullanıcılar ve dış inceleyici yetkisi olanlar görebilir.'
            : apiErrorText(report.error, 'Rapor yüklenirken hata oluştu.')}
        </Alert>
      ) : null}

      {report.isPending ? (
        <Center mt="xl" role="status">
          <Group gap="sm">
            <Loader size="sm" />
            <Text c="dimmed">Rapor yükleniyor…</Text>
          </Group>
        </Center>
      ) : null}

      {data && totals ? (
        <Stack gap="md" mt="md">
          <StatCards
            loading={report.isFetching && !report.data}
            cards={[
              {
                id: 'returns',
                title: 'Geri Dönen Çizim',
                value: totals.returns.toLocaleString('tr-TR'),
                icon: 'fas fa-rotate-left',
                color: 'warning',
                onClick: totals.returns
                  ? () => setDrill({ title: 'Tüm geri dönüşler', params: {} })
                  : undefined,
              },
              {
                id: 'design-errors',
                title: 'Tasarım Hatası',
                value: totals.design_errors.toLocaleString('tr-TR'),
                icon: 'fas fa-triangle-exclamation',
                color: 'danger',
                onClick: totals.design_errors
                  ? () => setDrill({ title: 'Tasarım hataları', params: { cause: 'design_error' } })
                  : undefined,
              },
              {
                id: 'releases',
                title: 'Gönderilen Yayın',
                value: totals.releases.toLocaleString('tr-TR'),
                icon: 'fas fa-file-export',
                color: 'primary',
              },
              {
                id: 'approvals',
                title: 'Onay',
                value: totals.approvals.toLocaleString('tr-TR'),
                icon: 'fas fa-check',
                color: 'success',
              },
              {
                id: 'median',
                title: 'Medyan Onay Süresi',
                value: formatDuration(totals.median_seconds),
                icon: 'fas fa-stopwatch',
                color: 'info',
                tooltip: 'Gönderimden onaya kadar geçen sürenin ortancası',
              },
              {
                id: 'quick',
                title: '5 dk Altında Onay',
                value: totals.timed_approvals
                  ? `${totals.within_5_minutes} (${share(totals.within_5_minutes, totals.timed_approvals)})`
                  : '-',
                icon: 'fas fa-bolt',
                color: 'warning',
              },
            ]}
          />

          <Text size="sm" c="dimmed">
            Nedeni doğrulanmamış geri dönüş: {totals.unconfirmed_returns} · Sınıflandırılmamış:{' '}
            {totals.uncategorized_returns} · Kontrol listesi olmayan onay:{' '}
            {totals.approvals_without_checklist} · Tahmini maliyet:{' '}
            {amount(totals.estimated_cost_eur, 'EUR')} · Kaybedilen süre:{' '}
            {amount(totals.hours_lost, 'saat')}
            {totals.unrecorded_revisions
              ? ` · Nedeni hiç kaydedilmemiş eski revizyon: ${totals.unrecorded_revisions}`
              : ''}
            {totals.requests_pending
              ? ` · Karar bekleyen revizyon talebi (sayılmadı): ${totals.requests_pending}`
              : ''}
            {totals.requests_refused
              ? ` · Reddedilen revizyon talebi (sayılmadı): ${totals.requests_refused}`
              : ''}
            . Dış inceleyicinin doğruladığı bir neden varsa o sayılır; yoksa geri gönderenin seçtiği
            neden sayılır ve &quot;doğrulanmamış&quot; olarak gösterilir. Günler Türkiye saatine
            göredir.
          </Text>

          {/* Each panel in its own box: the shared ".panel + .panel" margin would shift all but the first. */}
          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
            <div>
              <Breakdown
                title="Neden"
                icon="fas fa-circle-question"
                rows={data.by_cause}
                filterKey="cause"
                onOpen={setDrill}
              />
            </div>
            <div>
              <Breakdown
                title="Hata Türü"
                icon="fas fa-bug"
                rows={data.by_error_type}
                filterKey="error_type"
                onOpen={setDrill}
              />
            </div>
            <div>
              <Breakdown
                title="Önem Derecesi"
                icon="fas fa-gauge-high"
                rows={data.by_severity}
                filterKey="severity"
                onOpen={setDrill}
              />
            </div>
            <div>
              <Breakdown
                title="Nerede Fark Edildi"
                icon="fas fa-location-dot"
                rows={data.by_caught_at}
                filterKey="caught_at"
                onOpen={setDrill}
              />
            </div>
          </SimpleGrid>

          <div>
            <Breakdown
              title="Geri Dönüş Türü"
              icon="fas fa-rotate-left"
              rows={data.by_kind}
              filterKey="kind"
              onOpen={setDrill}
            />
          </div>
          <div>
            <ReleaserTable rows={data.by_releaser} onOpen={setDrill} />
          </div>
          <div>
            <ApproverTable rows={data.by_approver} onOpen={setDrill} />
          </div>
          <div>
            <FastestApprovals report={data} />
          </div>
          <div>
            <WaitingExternalReview report={data} />
          </div>
          <div>
            <SampleSettings report={data} />
          </div>
        </Stack>
      ) : null}

      {drill ? (
        <ReturnsDrillDown
          key={JSON.stringify(drill.params)}
          drill={drill}
          filters={filters}
          onClose={() => setDrill(null)}
        />
      ) : null}
    </>
  );
}
