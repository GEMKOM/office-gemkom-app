import { Button, TextInput, UnstyledButton } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  reportListQueryOptions,
  type ReportScope,
  type SavedReportSummary,
} from '@/api/customReports';
import { formatDate } from '@/lib/format';
import { askNeo } from '@/neo/neoStore';
import { useNeoAccess } from '@/neo/queries';
import { FaIcon, PageHeader, Panel } from '@/ui';
import { VISUAL_META } from './format';
import classes from './MyReports.module.css';

const TABS: Record<ReportScope, { label: string; icon: string; empty: string }> = {
  mine: {
    label: 'Raporlarım',
    icon: 'fa-chart-pie',
    empty:
      'Henüz raporunuz yok. Kendiniz kurun ya da ne görmek istediğinizi Neo’ya anlatın, raporu o hazırlasın.',
  },
  shared: {
    label: 'Benimle Paylaşılanlar',
    icon: 'fa-share-nodes',
    empty: 'Sizinle paylaşılan rapor yok.',
  },
  hidden: {
    label: 'Gizlenenler',
    icon: 'fa-eye-slash',
    empty: 'Gizlediğiniz rapor yok. Raporlar silinmez; gizlenenler burada durur.',
  },
};

const ROLE_BADGE = {
  owner: null,
  editor: { label: 'Düzenleyen', icon: 'fa-pen' },
  viewer: { label: 'Görüntüleyen', icon: 'fa-eye' },
};

function ReportCard({
  report,
  onOpen,
}: {
  report: SavedReportSummary;
  onOpen: (id: number) => void;
}) {
  const meta = VISUAL_META[report.visual_type] ?? VISUAL_META.table;
  const role = ROLE_BADGE[report.my_role];
  return (
    <UnstyledButton
      className={classes.card}
      onClick={() => onOpen(report.id)}
      data-type={report.visual_type}
    >
      <span className={classes.cardIcon} aria-hidden>
        <FaIcon icon={meta.icon} />
      </span>
      <span className={classes.cardBody}>
        <span className={classes.cardTitle}>{report.title}</span>
        {report.description ? <span className={classes.cardText}>{report.description}</span> : null}
        <span className={classes.cardMeta}>
          <span className={classes.cardTag}>{report.dataset_label}</span>
          <span className={classes.cardTag}>{meta.label}</span>
          {role ? (
            <span className={classes.cardTag} data-role={report.my_role}>
              <FaIcon icon={`fas ${role.icon}`} /> {role.label}
            </span>
          ) : null}
          {report.my_role === 'owner' && report.share_count > 0 ? (
            <span className={classes.cardTag} title="Paylaşılan kişi sayısı">
              <FaIcon icon="fas fa-user-group" /> {report.share_count}
            </span>
          ) : null}
        </span>
      </span>
      <span className={classes.cardFoot}>
        {report.my_role === 'owner' ? 'Siz' : report.owner.name} · {formatDate(report.updated_at)}
      </span>
    </UnstyledButton>
  );
}

export function ReportList({
  scope,
  onScope,
  onOpen,
  onNew,
}: {
  scope: ReportScope;
  onScope: (scope: ReportScope) => void;
  onOpen: (id: number) => void;
  onNew: () => void;
}) {
  const [search, setSearch] = useState('');
  const [q] = useDebouncedValue(search.trim(), 300);
  const list = useQuery(reportListQueryOptions(scope, q));
  // Only reads what the panel already learned; no request of its own.
  const { locked: neoLocked } = useNeoAccess(false);
  const askNeoForReport = () => void askNeo('Rapor oluşturmak istiyorum', 'suggestion');
  const reports = list.data ?? [];

  return (
    <>
      <PageHeader
        title="Raporlarım"
        subtitle="Kendi raporlarınızı kurun, paylaşın ve Neo'dan değiştirmesini isteyin. Veri her açılışta canlı okunur."
        icon="fas fa-chart-pie"
        actions={
          <>
            {neoLocked ? null : (
              <Button
                variant="default"
                leftSection={<FaIcon icon="fas fa-robot" />}
                onClick={askNeoForReport}
              >
                Neo ile oluştur
              </Button>
            )}
            <Button leftSection={<FaIcon icon="fas fa-plus" />} onClick={onNew}>
              Yeni Rapor
            </Button>
          </>
        }
      />
      <Panel
        padded={false}
        headerLeft={
          <TextInput
            className={classes.search}
            placeholder="Rapor ara"
            leftSection={<FaIcon icon="fas fa-search" />}
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
            aria-label="Rapor ara"
            size="sm"
          />
        }
      >
        <div className={classes.toolbar}>
          <div className={classes.tabs} role="tablist" aria-label="Raporlar">
            {(Object.keys(TABS) as ReportScope[]).map((key) => (
              <UnstyledButton
                key={key}
                role="tab"
                aria-selected={scope === key}
                className={classes.tab}
                data-active={scope === key || undefined}
                onClick={() => scope !== key && onScope(key)}
              >
                <FaIcon icon={`fas ${TABS[key].icon}`} />
                {TABS[key].label}
                {scope === key && list.data ? (
                  <span className={classes.tabCount}>{reports.length}</span>
                ) : null}
              </UnstyledButton>
            ))}
          </div>
        </div>
        <div
          className={classes.grid}
          data-stale={(list.isFetching && !list.isPending) || undefined}
        >
          {list.isPending ? (
            Array.from({ length: 6 }, (_, i) => <div key={i} className={classes.cardSkeleton} />)
          ) : list.isError ? (
            <div className={classes.empty}>
              <FaIcon icon="fas fa-circle-exclamation" /> Raporlar yüklenemedi.
            </div>
          ) : reports.length ? (
            reports.map((report) => <ReportCard key={report.id} report={report} onOpen={onOpen} />)
          ) : (
            <div className={classes.empty}>
              <FaIcon icon={`fas ${TABS[scope].icon}`} />
              <p>{q ? 'Aramaya uyan rapor yok.' : TABS[scope].empty}</p>
              {scope === 'mine' && !q ? (
                <div className={classes.emptyActions}>
                  <Button
                    variant="light"
                    leftSection={<FaIcon icon="fas fa-plus" />}
                    onClick={onNew}
                  >
                    İlk raporu oluştur
                  </Button>
                  {neoLocked ? null : (
                    <Button
                      variant="default"
                      leftSection={<FaIcon icon="fas fa-robot" />}
                      onClick={askNeoForReport}
                    >
                      Neo’ya anlatın
                    </Button>
                  )}
                </div>
              ) : null}
            </div>
          )}
        </div>
      </Panel>
    </>
  );
}
