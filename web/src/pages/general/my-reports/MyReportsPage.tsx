import { useSearchParams } from 'react-router';
import type { ReportScope } from '@/api/customReports';
import { ReportBuilder } from './ReportBuilder';
import { ReportList } from './ReportList';
import { ReportView } from './ReportView';

const SCOPES: ReportScope[] = ['mine', 'shared', 'hidden'];

function idParam(value: string | null): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Raporlarım (user menu): the list with its tabs, one report (?report=),
 * the builder (?new=1, ?edit=). The view lives in the URL, so a report can
 * be bookmarked and Neo's links open it.
 */
export function MyReportsPage() {
  const [params, setParams] = useSearchParams();
  const reportId = idParam(params.get('report'));
  const editId = idParam(params.get('edit'));
  const creating = params.get('new') === '1';
  const tab = params.get('tab');
  const scope: ReportScope = SCOPES.includes(tab as ReportScope) ? (tab as ReportScope) : 'mine';

  const go = (next: Record<string, string>) => {
    setParams(next);
    window.scrollTo({ top: 0 });
  };
  const open = (id: number) => go({ report: String(id) });
  const toList = () => go(scope === 'mine' ? {} : { tab: scope });

  if (creating || editId !== null) {
    return (
      <ReportBuilder
        key={editId ?? 'new'}
        editId={editId}
        onDone={open}
        onCancel={() => (editId !== null ? open(editId) : toList())}
      />
    );
  }
  if (reportId !== null) {
    return (
      <ReportView
        key={reportId}
        id={reportId}
        onEdit={(id) => go({ edit: String(id) })}
        onOpen={open}
        onBack={toList}
      />
    );
  }
  return (
    <ReportList
      scope={scope}
      onScope={(next) => go(next === 'mine' ? {} : { tab: next })}
      onOpen={open}
      onNew={() => go({ new: '1' })}
    />
  );
}
