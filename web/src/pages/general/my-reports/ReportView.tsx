import { Button, Menu } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '@/api/client';
import {
  customReportKeys,
  duplicateReport,
  exportReportRows,
  refreshReportRun,
  reportQueryOptions,
  reportRunQueryOptions,
  setReportHidden,
  type SavedReport,
} from '@/api/customReports';
import { NeoAskButton } from '@/neo/NeoAskButton';
import { FaIcon, PageHeader, Panel, notify } from '@/ui';
import { exportToExcel } from '@/ui/DataTable/exportExcel';
import { ageText, VISUAL_META } from './format';
import classes from './MyReports.module.css';
import { ReportChart } from './ReportChart';
import { resultColumns, ReportTable } from './ReportTable';
import { ShareModal } from './ShareModal';

const ROLE_TEXT = {
  owner: 'Sahibi sizsiniz',
  editor: 'Düzenleyebilirsiniz',
  viewer: 'Görüntüleyebilirsiniz',
};

function errorText(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Rapor yüklenemedi.';
}

/** "Veri: Satış teklifleri" → chips under the band. */
function SummaryChips({ summary }: { summary: string }) {
  const lines = summary.split('\n').filter(Boolean);
  return (
    <ul className={classes.chips} aria-label="Rapor tanımı">
      {lines.map((line) => {
        const at = line.indexOf(':');
        const head = at > 0 ? line.slice(0, at) : '';
        const body = at > 0 ? line.slice(at + 1).trim() : line;
        return (
          <li key={line} className={classes.chip}>
            {head ? <span className={classes.chipHead}>{head}</span> : null}
            <span>{body}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function ReportView({
  id,
  onEdit,
  onOpen,
  onBack,
}: {
  id: number;
  onEdit: (id: number) => void;
  onOpen: (id: number) => void;
  onBack: () => void;
}) {
  const queryClient = useQueryClient();
  const detail = useQuery(reportQueryOptions(id));
  const report = detail.data;
  const [page, setPage] = useState(1);
  const canRun = Boolean(report?.can_read_data);
  const run = useQuery({ ...reportRunQueryOptions(id, page), enabled: canRun });
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState<null | 'refresh' | 'export' | 'copy' | 'hide'>(null);

  if (detail.isError) {
    return (
      <>
        <PageHeader
          title="Rapor"
          icon="fas fa-chart-pie"
          backTo="/general/my-reports"
          backLabel="Raporlarım"
        />
        <Panel>
          <div className={classes.state}>
            <FaIcon icon="fas fa-circle-exclamation" />
            <p>{errorText(detail.error)}</p>
            <Button variant="default" onClick={onBack}>
              Raporlarıma dön
            </Button>
          </div>
        </Panel>
      </>
    );
  }

  const meta = VISUAL_META[report?.visual.type ?? 'table'];
  const result = run.data;
  const title = report?.title ?? 'Rapor';

  const refresh = async () => {
    setBusy('refresh');
    try {
      const fresh = await refreshReportRun(id, page);
      queryClient.setQueryData(customReportKeys.run(id, page), fresh);
      if (fresh.cached) notify.info('Veri bir dakikadan yeni; aynı sonuç gösteriliyor.');
    } catch (error) {
      notify.error(error);
    } finally {
      setBusy(null);
    }
  };

  const exportExcel = async () => {
    if (!report) return;
    setBusy('export');
    try {
      const all = result?.mode === 'groups' ? result : await exportReportRows(id);
      const rows = all.mode === 'groups' ? all.groups : all.rows;
      await exportToExcel(rows, resultColumns(all), { fileName: report.title, sheetName: 'Rapor' });
      if (all.truncated) notify.warning("Excel'e ilk 5.000 satır alındı.");
    } catch (error) {
      notify.error(error);
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    setBusy('copy');
    try {
      const created = await duplicateReport(id);
      void queryClient.invalidateQueries({ queryKey: customReportKeys.lists() });
      notify.success('Kopyası Raporlarım’a eklendi');
      onOpen(created.id);
    } catch (error) {
      notify.error(error);
    } finally {
      setBusy(null);
    }
  };

  const toggleHidden = async (r: SavedReport) => {
    setBusy('hide');
    try {
      const updated = await setReportHidden(id, !r.hidden);
      queryClient.setQueryData(customReportKeys.detail(id), updated);
      void queryClient.invalidateQueries({ queryKey: customReportKeys.lists() });
      notify.success(updated.hidden ? 'Rapor listenizden gizlendi' : 'Rapor yeniden listenizde');
    } catch (error) {
      notify.error(error);
    } finally {
      setBusy(null);
    }
  };

  const chart = report && result ? ReportChart({ result, visual: report.visual, title }) : null;
  const runError = run.isError ? errorText(run.error) : null;
  const stale = run.isFetching && !run.isPending;

  return (
    <>
      <PageHeader
        title={title}
        subtitle={
          report ? report.description || `${report.dataset_label} · ${meta.label}` : undefined
        }
        icon={meta.icon}
        backTo="/general/my-reports"
        backLabel="Raporlarım"
        stats={
          report
            ? [
                {
                  id: 'report-count',
                  label: 'Kayıt',
                  value: result ? result.total_matches.toLocaleString('tr-TR') : '–',
                },
                { id: 'report-owner', label: 'Sahibi', value: report.owner.name || '–' },
                { id: 'report-role', label: 'Yetkiniz', value: ROLE_TEXT[report.my_role] ?? '–' },
              ]
            : undefined
        }
        actions={
          report ? (
            <>
              <NeoAskButton
                page={{ type: 'saved_report', id: String(report.id), label: report.title }}
              />
              {report.can_share ? (
                <Button
                  variant="default"
                  leftSection={<FaIcon icon="fas fa-share-nodes" />}
                  onClick={() => setSharing(true)}
                >
                  Paylaş{report.share_count ? ` (${report.share_count})` : ''}
                </Button>
              ) : null}
              {report.can_edit ? (
                <Button
                  leftSection={<FaIcon icon="fas fa-pen" />}
                  onClick={() => onEdit(report.id)}
                >
                  Düzenle
                </Button>
              ) : null}
              <Menu position="bottom-end" withinPortal width={220}>
                <Menu.Target>
                  <Button variant="default" aria-label="Diğer işlemler" px={10}>
                    <FaIcon icon="fas fa-ellipsis" />
                  </Button>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item
                    leftSection={<FaIcon icon="fas fa-file-excel" />}
                    disabled={!result || busy !== null}
                    onClick={exportExcel}
                  >
                    Excel&apos;e aktar
                  </Menu.Item>
                  <Menu.Item
                    leftSection={<FaIcon icon="fas fa-copy" />}
                    disabled={busy !== null}
                    onClick={copy}
                  >
                    Kopyasını oluştur
                  </Menu.Item>
                  <Menu.Divider />
                  <Menu.Item
                    leftSection={
                      <FaIcon icon={report.hidden ? 'fas fa-eye' : 'fas fa-eye-slash'} />
                    }
                    disabled={busy !== null}
                    onClick={() => toggleHidden(report)}
                  >
                    {report.hidden ? 'Listemde göster' : 'Listemden gizle'}
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </>
          ) : null
        }
      />

      {report ? <SummaryChips summary={report.summary} /> : null}

      {report && !report.can_read_data ? (
        <Panel>
          <div className={classes.state}>
            <FaIcon icon="fas fa-lock" />
            <p>
              Bu rapor <strong>{report.dataset_label}</strong> verisini okur ve sizin bu veriye
              erişiminiz yok. Yöneticinizden yetki isteyebilirsiniz.
            </p>
          </div>
        </Panel>
      ) : (
        <>
          {runError ? (
            <Panel>
              <div className={classes.state} data-tone="warn">
                <FaIcon icon="fas fa-triangle-exclamation" />
                <p>{runError}</p>
                <Button variant="default" onClick={() => void run.refetch()}>
                  Tekrar dene
                </Button>
              </div>
            </Panel>
          ) : null}

          {chart ? (
            <Panel
              title={
                report?.visual.type === 'kpi'
                  ? 'Göstergeler'
                  : report?.visual.type === 'gantt'
                    ? 'Takvim'
                    : 'Grafik'
              }
              icon={meta.icon}
              actions={
                <DataAge
                  generatedAt={result?.generated_at}
                  loading={stale || busy === 'refresh'}
                  onRefresh={refresh}
                />
              }
            >
              <div className={classes.chartBody} data-stale={stale || undefined}>
                {chart}
              </div>
              {result?.truncated ? (
                <p className={classes.note}>
                  <FaIcon icon="fas fa-circle-info" /> En büyük{' '}
                  {result.mode === 'groups' ? result.groups.length : ''}{' '}
                  {result.mode === 'groups' ? 'grup' : 'kayıt'} gösteriliyor; daha fazlası için
                  filtre ekleyin.
                </p>
              ) : null}
            </Panel>
          ) : null}

          {report && (result || run.isPending) && report.visual.type !== 'kpi' ? (
            <Panel
              title={chart ? 'Veri' : result?.mode === 'groups' ? 'Özet' : 'Kayıtlar'}
              icon={chart ? 'fas fa-table' : meta.icon}
              padded={false}
              actions={
                <>
                  {chart ? null : (
                    <DataAge
                      generatedAt={result?.generated_at}
                      loading={stale || busy === 'refresh'}
                      onRefresh={refresh}
                    />
                  )}
                  <Button
                    size="xs"
                    variant="default"
                    leftSection={<FaIcon icon="fas fa-file-excel" />}
                    loading={busy === 'export'}
                    disabled={!result}
                    onClick={exportExcel}
                  >
                    Excel
                  </Button>
                </>
              }
            >
              {result ? (
                <div data-stale={stale || undefined} className={classes.tableBody}>
                  <ReportTable result={result} page={page} onPageChange={setPage} />
                </div>
              ) : (
                <div className={classes.loading}>Rapor hazırlanıyor…</div>
              )}
            </Panel>
          ) : null}
        </>
      )}

      {sharing && report ? <ShareModal report={report} onClose={() => setSharing(false)} /> : null}
    </>
  );
}

function DataAge({
  generatedAt,
  loading,
  onRefresh,
}: {
  generatedAt?: string;
  loading: boolean;
  onRefresh: () => void;
}) {
  return (
    <span className={classes.age}>
      {generatedAt ? <span title="Verinin okunduğu an">{ageText(generatedAt)}</span> : null}
      <Button
        size="xs"
        variant="default"
        leftSection={<FaIcon icon="fas fa-rotate" />}
        loading={loading}
        onClick={onRefresh}
      >
        Yenile
      </Button>
    </span>
  );
}
