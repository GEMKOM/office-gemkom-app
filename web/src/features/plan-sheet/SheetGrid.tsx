/**
 * The plan sheet grid: the İmalat Planlama grid (features/plan-grid) fed with
 * the sheet's rows, so the meeting slide, the plan sheet page and its share
 * links draw the same chart as /planning/project-planning.
 *
 * One group row per job, the department tasks beneath it. The BAR is the plan
 * window with the progress fill; a hatched tail after it is the projected
 * overrun (red for the row's own loss, grey when it only inherits the chain);
 * the violet dashed line is the termin, tagged on the job row with how far the
 * projected end sits from it ("+25g"); today is the red line. On an editable
 * link every cell takes a click.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  PlanningGrid,
  type GridBar,
  type GridColumn,
  type GridLabels,
  type GridTarget,
  type GridTooltip,
} from '@/features/plan-grid/PlanningGrid';
import { fmtDateTr } from './planSheetText';
import { pct, sheetLang, tr, wdText } from './sheetLang';
import { SheetCellContent } from './SheetCells';
import {
  applyRowOverrides,
  buildSheetRows,
  columnsWidth,
  EDIT_TYPES,
  groupKeyOf,
  overrideFieldOf,
  rowBar,
  sheetColumns,
  STATUS_OPTIONS,
  type SheetGridRow,
} from './sheetRows';
import type { ZoomUnit } from './timeline';
import type { PlanSheet, RowOverrides } from './types';
import { createWorkdayCalendar } from './workdays';
import classes from './SheetGrid.module.css';

export interface SheetGridProps {
  sheet: PlanSheet;
  /** Column fields to show (Görev always); null or [] = every column. */
  columns?: readonly string[] | null;
  /** Department tasks only: crews and subcontractors hidden. */
  mainOnly?: boolean;
  /** Folded job rows ("job-<job_no>"). */
  collapsed: ReadonlySet<string>;
  onCollapsedChange: (collapsed: Set<string>) => void;
  zoom: ZoomUnit;
  /** Ctrl/⌘ + wheel over the timeline asks for the next zoom. */
  onZoomChange?: (zoom: ZoomUnit) => void;
  /** The frozen table's width; by default the columns' own, then what the grip sets. */
  gridWidth?: number | null;
  onGridWidthChange?: (px: number) => void;
  /** Print geometry: the timeline's column width, and the host's width on paper. */
  colWidth?: number | null;
  hostWidth?: number | null;
  /** Editable link: row key → field → value, laid over the computed rows. */
  overrides?: RowOverrides | null;
  /** Editable link: every cell takes a click; `field` is the override field. */
  onEdit?: (row: SheetGridRow, field: string, value: string) => void | Promise<void>;
  onEditError?: (error: Error) => void;
  today?: Date;
  className?: string;
}

const EN_LABELS: Partial<GridLabels> = {
  expandAll: 'Expand all',
  collapseAll: 'Collapse all',
  widenColumns: 'Drag to widen the columns',
  today: 'Today',
  end: 'End',
  progress: 'Progress',
  daysShort: 'd',
};

const editAny = () => true;

/** The hatched tail: from the plan end to the projected end. */
function overrunOf(row: SheetGridRow): GridBar['overrun'] {
  const planEnd = row.plan_end;
  const projected = row.projected_end;
  if (!planEnd || !projected || projected <= planEnd) return null;
  if (row.kind === 'task' && row.row?.dead) return null;
  const dev = Number(row.deviation || 0);
  // Grey when the row is only late because the one before it is.
  const muted =
    row.kind === 'task' &&
    !row.edited?.has('deviation') &&
    Number(row.row?.own_deviation_wd || 0) <= 0 &&
    Number(row.row?.chain_deviation_wd || 0) > 0;
  const label = `${dev > 0 ? '+' : ''}${dev}`;
  return {
    end: projected,
    label: row.kind === 'group' ? undefined : label,
    muted,
    title: tr(
      `Öngörülen bitiş ${fmtDateTr(projected)}: plana göre ${label} iş günü${muted ? ' (zincir)' : ''}`,
      `Projected end ${fmtDateTr(projected)}: ${label} working days against the plan${muted ? ' (chained)' : ''}`,
    ),
  };
}

function sheetBar(row: SheetGridRow): GridBar | null {
  const bar = rowBar(row);
  if (!bar) return null;
  const overrun = bar.state === 'projected' ? null : overrunOf(row);
  return {
    start: bar.start,
    end: bar.end,
    progress: bar.progress,
    state: bar.state,
    label: bar.label,
    title: bar.title,
    overrun,
    // Where the drawing stops: the projected end when it runs past the plan.
    endDate: overrun ? overrun.end : bar.end,
    // A job row's termin tag sits there instead.
    hideEndLabel: row.kind === 'group',
  };
}

function sheetTarget(row: SheetGridRow): GridTarget | null {
  if (!row.job_target) return null;
  const delta = Number(row.job_target_delta_wd || 0);
  const late = delta > 0;
  return {
    date: row.job_target,
    tag: row.kind === 'group',
    deltaWd: delta,
    title: delta
      ? tr(
          `Termin ${fmtDateTr(row.job_target)}: öngörülen bitiş termini ${Math.abs(delta)} iş günü ${late ? 'aşıyor' : 'önce'}`,
          `Due date ${fmtDateTr(row.job_target)}: the projected end is ${wdText(delta)} ${late ? 'past it' : 'before it'}`,
        )
      : tr(`Termin ${fmtDateTr(row.job_target)}`, `Due date ${fmtDateTr(row.job_target)}`),
  };
}

function sheetTooltip(row: SheetGridRow): GridTooltip | null {
  const bar = rowBar(row);
  if (!bar) return null;
  const lines: string[] = [];
  if (bar.state === 'projected') {
    lines.push(tr('Plan girilmemiş', 'No plan entered'));
    lines.push(`${tr('Öngörülen', 'Projected')}: ${fmtDateTr(bar.start)} – ${fmtDateTr(bar.end)}`);
  } else {
    lines.push(`Plan: ${fmtDateTr(bar.start)} – ${fmtDateTr(bar.end)}`);
    const projected = row.projected_end;
    if (projected && projected !== bar.end) {
      const dev = Number(row.deviation || 0);
      lines.push(
        `${tr('Öngörülen', 'Projected')}: ${fmtDateTr(projected)} (${dev > 0 ? '+' : ''}${dev} ${tr('iş günü', 'working days')})`,
      );
    }
  }
  lines.push(`${tr('İlerleme', 'Progress')}: ${pct(bar.progress)}`);
  return { title: row.title, lines };
}

function sheetRowClass(row: SheetGridRow): string {
  const task = row.kind === 'task' ? row.row : undefined;
  const late = !!task && Number(row.deviation || 0) > 0;
  const chain =
    !!task && Number(task.chain_deviation_wd || 0) > 0 && Number(task.own_deviation_wd || 0) <= 0;
  return [
    row.kind === 'group' ? 'pg-row-group' : '',
    row.indent ? `pg-indent-${Math.min(row.indent, 4)}` : '',
    late ? 'ps-row-late' : '',
    chain ? 'ps-row-chain' : '',
    task?.kind === 'block' ? 'pg-row-block' : '',
    task?.dead ? 'pg-row-cancelled' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function SheetGrid({
  sheet,
  columns: fields = null,
  mainOnly = false,
  collapsed,
  onCollapsedChange,
  zoom,
  onZoomChange,
  gridWidth: gridWidthProp = null,
  onGridWidthChange,
  colWidth = null,
  hostWidth = null,
  overrides = null,
  onEdit,
  onEditError,
  today,
  className,
}: SheetGridProps) {
  const editable = typeof onEdit === 'function';

  const columns = useMemo(() => sheetColumns(fields), [fields]);
  const columnsKey = columns.map((c) => c.field).join(',');
  // What the grip set; a new column set takes its own width again.
  const [userWidth, setUserWidth] = useState<{ key: string; px: number } | null>(null);
  const ownWidth = columnsWidth(columns);
  const gridWidth =
    gridWidthProp ?? (userWidth && userWidth.key === columnsKey ? userWidth.px : ownWidth);

  const calendar = useMemo(() => createWorkdayCalendar(sheet.holidays || []), [sheet.holidays]);
  const rows = useMemo(
    () =>
      applyRowOverrides(
        buildSheetRows(sheet, collapsed, { mainOnly }),
        editable ? overrides : null,
      ),
    [sheet, collapsed, mainOnly, editable, overrides],
  );

  const groupKeys = useMemo(() => (sheet.nodes || []).map(groupKeyOf), [sheet.nodes]);
  const allCollapsed = groupKeys.length > 0 && groupKeys.every((k) => collapsed.has(k));

  const toggleGroup = (key: string) => {
    const next = new Set(collapsed);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onCollapsedChange(next);
  };
  // The cells' fold buttons read the latest through a ref, so the columns
  // (and with them every memoized row) stay the same object across folds.
  const toggleRef = useRef(toggleGroup);
  useLayoutEffect(() => {
    toggleRef.current = toggleGroup;
  });

  // The header's double chevron: fold every job, or open every job.
  const toggleAll = () => {
    const next = new Set(collapsed);
    if (allCollapsed) groupKeys.forEach((k) => next.delete(k));
    else groupKeys.forEach((k) => next.add(k));
    onCollapsedChange(next);
  };

  const gridColumns = useMemo<GridColumn<SheetGridRow>[]>(
    () =>
      columns.map((col) => ({
        field: col.field,
        label: col.label,
        title: col.title,
        width: `${col.width}px`,
        grow: col.grow,
        headerClass: col.center ? 'col-center' : undefined,
        cellClass: col.center ? 'col-center' : undefined,
        type: EDIT_TYPES[col.field],
        options: col.field === 'status' ? STATUS_OPTIONS : undefined,
        min: col.field === 'progress' ? 0 : undefined,
        max: col.field === 'progress' ? 100 : undefined,
        // A job row's Görev cell shows its number and name; the name is what changes.
        value:
          col.field === 'title'
            ? (row) => (row.kind === 'group' ? row.job_title : row.title)
            : undefined,
        render: (row) => (
          <SheetCellContent
            field={col.field}
            row={row}
            onToggle={() => toggleRef.current(row.key)}
          />
        ),
      })),
    [columns],
  );

  // Module constant per language: the sheet remounts when the language changes.
  const labels = sheetLang() === 'en' ? EN_LABELS : undefined;

  return (
    <PlanningGrid<SheetGridRow>
      rows={rows}
      columns={gridColumns}
      collapsed={collapsed}
      gridWidth={gridWidth}
      maxGridWidth={Math.max(1100, ownWidth + 400)}
      zoom={zoom}
      colWidth={colWidth}
      minTimelineWidth={hostWidth != null ? Math.max(0, hostWidth - gridWidth - 2) : undefined}
      isCellEditable={editable ? editAny : undefined}
      rowClassName={sheetRowClass}
      bar={sheetBar}
      target={sheetTarget}
      tooltip={sheetTooltip}
      isNonWorkingDay={calendar.isNonWorkingDay}
      today={today}
      onEdit={(row, field, value) => onEdit?.(row, overrideFieldOf(row, field), value)}
      onEditError={(error) =>
        onEditError?.(error instanceof Error ? error : new Error(String(error)))
      }
      onToggleAll={toggleAll}
      allCollapsed={allCollapsed}
      onZoomChange={onZoomChange}
      onGridWidthChange={(px) => {
        setUserWidth({ key: columnsKey, px });
        onGridWidthChange?.(px);
      }}
      emptyText={tr('Bu iş emrinde plan satırı yok.', 'This job order has no plan rows.')}
      labels={labels}
      className={[classes.sheet, className].filter(Boolean).join(' ')}
    />
  );
}
