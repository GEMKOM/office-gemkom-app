/**
 * The offer's manufacturing plan on İmalat Planlama's grid
 * (features/plan-grid): the Plan tab edits it, the customer's link shows it.
 *
 * Phases draw as brackets over their lines (and fold), processes as bars,
 * milestones as diamonds; arrows join lines that follow one another; the
 * customer's requested delivery is the dashed termin line. On the Plan tab
 * every cell takes a click, bars drag (move, or stretch by the right edge)
 * and each row has buttons to add, move, nest and delete.
 */
import { useCallback, useMemo, useState } from 'react';
import {
  EN_GRID_LABELS,
  PlanningGrid,
  type GridAction,
  type GridBar,
  type GridBarChange,
  type GridBarEditing,
  type GridColumn,
  type GridLink,
  type GridTarget,
  type GridTooltip,
} from '@/features/plan-grid/PlanningGrid';
import { EN_PICKER_LABELS, GridColumnPicker } from '@/features/plan-grid/GridColumnPicker';
import type { ZoomUnit } from '@/features/plan-sheet/timeline';
import type { SheetHoliday } from '@/features/plan-sheet/types';
import { createWorkdayCalendar } from '@/features/plan-sheet/workdays';
import {
  addTask,
  buildPlanRows,
  canIndent,
  canOutdent,
  changeKind,
  endAfterWorkdays,
  indentTask,
  moveTask,
  outdentTask,
  removeTask,
  updateTask,
  type PlanRow,
} from './planRows';
import { formatPlanDate, weeksSpanned } from './planDates';
import type { OfferPlanDateMode, OfferPlanKind, OfferPlanLang, OfferPlanTask } from './types';
import classes from './OfferPlanGrid.module.css';

export interface OfferPlanGridProps {
  tasks: readonly OfferPlanTask[];
  holidays?: readonly SheetHoliday[];
  lang?: OfferPlanLang;
  /** 'week': dates are written as calendar weeks and lengths in weeks. */
  dateMode?: OfferPlanDateMode;
  /** Columns a share link keeps from the customer: not shown, not offered. */
  excludeFields?: readonly string[];
  /** The table alone: no timeline, no bars. */
  tableOnly?: boolean;
  zoom: ZoomUnit;
  onZoomChange?: (zoom: ZoomUnit) => void;
  collapsed: ReadonlySet<string>;
  onCollapsedChange: (collapsed: Set<string>) => void;
  /** The customer's requested delivery: the termin line. */
  deliveryDate?: string | null;
  /** The Plan tab: cells, bars and row buttons edit the plan. */
  onChange?: (tasks: OfferPlanTask[]) => void;
  onEditError?: (message: string) => void;
  /** Print geometry (the customer page lays the plan out for A4). */
  gridWidth?: number | null;
  colWidth?: number | null;
  hostWidth?: number | null;
  /** false: the paper copy (no hover cards, no grip). */
  interactive?: boolean;
  /** Tighter columns (the printed copy). */
  compact?: boolean;
  /** The viewer's column choice: hidden fields and dragged widths. */
  columnPrefs?: PlanColumnPrefs;
  /** Present: the header has the column picker and draggable column edges. */
  onColumnPrefsChange?: (prefs: PlanColumnPrefs) => void;
  className?: string;
}

/** What a viewer chose for the columns (kept in their browser). */
export interface PlanColumnPrefs {
  /** Hidden fields; the name column always shows. */
  hidden: string[];
  /** Dragged widths, px by field. */
  widths: Record<string, number>;
}

export const NO_COLUMN_PREFS: PlanColumnPrefs = { hidden: [], widths: {} };

const KIND_OPTIONS = [
  { value: 'phase', label: 'Aşama' },
  { value: 'task', label: 'İş' },
  { value: 'milestone', label: 'Kilometre taşı' },
];

const KIND_ICONS: Record<OfferPlanKind, string> = {
  phase: 'fas fa-layer-group',
  task: 'fas fa-gear',
  milestone: 'fas fa-flag',
};

const ACTION_WIDTH = 6 * 25 + 14;

interface EditRow extends PlanRow {
  canUp: boolean;
  canDown: boolean;
  canIndent: boolean;
  canOutdent: boolean;
}

/** The frozen columns (some only when a line uses them, on the customer's copy). */
export function planColumnFields(
  tasks: readonly OfferPlanTask[],
  editable: boolean,
  exclude: readonly string[] = [],
): string[] {
  const fields = ['name'];
  if (editable) fields.push('kind');
  if (editable || tasks.some((t) => t.responsible.trim())) fields.push('responsible');
  fields.push('start', 'end', 'wd');
  if (editable || tasks.some((t) => t.note.trim())) fields.push('note');
  return fields.filter((f) => f === 'name' || !exclude.includes(f));
}

const WIDTHS: Record<string, number> = {
  name: 280,
  kind: 112,
  responsible: 130,
  start: 96,
  end: 96,
  wd: 70,
  note: 220,
};

/** On paper the chart gets the room: the columns tighten. */
const COMPACT_WIDTHS: Record<string, number> = {
  ...WIDTHS,
  name: 210,
  responsible: 92,
  start: 78,
  end: 78,
  wd: 52,
  note: 150,
};

/** Each field's width: the viewer's dragged one, else the default. */
export function planColumnWidths(
  compact = false,
  overrides: Readonly<Record<string, number>> = {},
): Record<string, number> {
  return { ...(compact ? COMPACT_WIDTHS : WIDTHS), ...overrides };
}

/** The fields shown: what the plan uses, minus what the viewer hid. */
export function visiblePlanFields(
  fields: readonly string[],
  prefs: PlanColumnPrefs = NO_COLUMN_PREFS,
): string[] {
  const hidden = new Set(prefs.hidden);
  return fields.filter((f) => f === 'name' || !hidden.has(f));
}

/** The frozen table's width for these fields (and the row buttons). */
export function planGridWidth(
  fields: readonly string[],
  editable: boolean,
  compact = false,
  overrides: Readonly<Record<string, number>> = {},
): number {
  const widths = planColumnWidths(compact, overrides);
  return fields.reduce((sum, f) => sum + (widths[f] ?? 100), 0) + (editable ? ACTION_WIDTH : 0);
}

/** The span a row draws (the print layout sizes the timeline from it). */
export function planRowSpan(row: PlanRow): { start: string; end: string } | null {
  return row.start && row.end ? { start: row.start, end: row.end } : null;
}

export function OfferPlanGrid({
  tasks,
  holidays = [],
  lang = 'tr',
  dateMode = 'day',
  excludeFields = [],
  tableOnly = false,
  zoom,
  onZoomChange,
  collapsed,
  onCollapsedChange,
  deliveryDate = null,
  onChange,
  onEditError,
  gridWidth: gridWidthProp = null,
  colWidth = null,
  hostWidth = null,
  interactive = true,
  compact = false,
  columnPrefs = NO_COLUMN_PREFS,
  onColumnPrefsChange,
  className,
}: OfferPlanGridProps) {
  const editable = typeof onChange === 'function';
  const t = useCallback((tr: string, en: string) => (lang === 'en' ? en : tr), [lang]);
  const weeks = dateMode === 'week';
  const fmt = useCallback(
    (iso: string | null | undefined, long = false) => formatPlanDate(iso, dateMode, lang, long),
    [dateMode, lang],
  );
  const calendar = useMemo(() => createWorkdayCalendar(holidays), [holidays]);

  const rows = useMemo<EditRow[]>(() => {
    const built = buildPlanRows(tasks, collapsed, calendar);
    return built.map((row, i) => {
      const parent = row.task.parent_key;
      const prevSibling = built.slice(0, i).some((r) => r.task.parent_key === parent);
      const nextSibling = built
        .slice(i + 1)
        .some((r) => r.task.parent_key === parent && r.depth === row.depth);
      return {
        ...row,
        canUp: prevSibling,
        canDown: nextSibling,
        canIndent: editable && canIndent(tasks, row.key),
        canOutdent: editable && canOutdent(tasks, row.key),
      };
    });
  }, [tasks, collapsed, calendar, editable]);

  const excludeKey = excludeFields.join(',');
  const available = useMemo(
    () => planColumnFields(tasks, editable, excludeKey ? excludeKey.split(',') : []),
    [tasks, editable, excludeKey],
  );
  const fields = useMemo(() => visiblePlanFields(available, columnPrefs), [available, columnPrefs]);
  const widths = useMemo(
    () => planColumnWidths(compact, columnPrefs.widths),
    [compact, columnPrefs.widths],
  );
  const ownWidth = planGridWidth(fields, editable, compact, columnPrefs.widths);
  // What the grip set, until the columns change again.
  const [userWidth, setUserWidth] = useState<{ width: number; basis: number } | null>(null);
  const gridWidth =
    gridWidthProp ?? (userWidth && userWidth.basis === ownWidth ? userWidth.width : ownWidth);

  const columnLabel = useCallback(
    (field: string) =>
      ({
        name: t('İş / Aşama', 'Task / Phase'),
        kind: 'Tür',
        responsible: t('Sorumlu', 'Owner'),
        start: t('Başlangıç', 'Start'),
        end: t('Bitiş', 'End'),
        wd: weeks ? t('Hafta', 'Weeks') : t('Süre', 'Days'),
        note: t('Açıklama', 'Notes'),
      })[field] ?? field,
    [t, weeks],
  );

  const columns = useMemo<GridColumn<EditRow>[]>(() => {
    const all: Record<string, GridColumn<EditRow>> = {
      name: {
        field: 'name',
        label: columnLabel('name'),
        width: `${widths.name}px`,
        value: (row) => row.task.name,
        render: (row) => (
          <span className={classes.name} data-kind={row.kind}>
            {row.kind === 'phase' && row.hasChildren ? (
              <i
                className={`fas ${row.collapsed ? 'fa-chevron-right' : 'fa-chevron-down'} pg-toggle`}
              />
            ) : (
              <span className={classes.toggleSpace} />
            )}
            <i className={`${KIND_ICONS[row.kind]} ${classes.icon}`} aria-hidden />
            <span className="pg-title" title={row.task.name}>
              {row.task.name}
            </span>
          </span>
        ),
      },
      kind: {
        field: 'kind',
        label: columnLabel('kind'),
        width: `${widths.kind}px`,
        type: 'select',
        options: KIND_OPTIONS,
        value: (row) => row.kind,
        render: (row) => KIND_OPTIONS.find((o) => o.value === row.kind)?.label ?? row.kind,
      },
      responsible: {
        field: 'responsible',
        label: columnLabel('responsible'),
        width: `${widths.responsible}px`,
        value: (row) => row.task.responsible,
        render: (row) => <span className={classes.muted}>{row.task.responsible}</span>,
      },
      start: {
        field: 'start',
        label: columnLabel('start'),
        width: `${widths.start}px`,
        type: 'date',
        cellClass: 'col-date',
        value: (row) => row.start,
        render: (row) => (
          <span className={classes.date} data-derived={row.derived || undefined}>
            {fmt(row.start)}
          </span>
        ),
      },
      end: {
        field: 'end',
        label: columnLabel('end'),
        width: `${widths.end}px`,
        type: 'date',
        cellClass: 'col-date',
        value: (row) => row.end,
        render: (row) => (
          <span className={classes.date} data-derived={row.derived || undefined}>
            {fmt(row.end)}
          </span>
        ),
      },
      wd: {
        field: 'wd',
        label: columnLabel('wd'),
        title: weeks ? t('Takvim haftası', 'Calendar weeks') : t('İş günü', 'Working days'),
        width: `${widths.wd}px`,
        type: 'number',
        min: 1,
        headerClass: 'col-center',
        cellClass: 'col-center col-num',
        value: (row) => row.wd,
        render: (row) =>
          row.kind === 'milestone' ? (
            <span className={classes.muted}>—</span>
          ) : weeks && row.start && row.end ? (
            <span>
              {weeksSpanned(row.start, row.end)}
              <span className={classes.unit}>{t(' hf', ' wk')}</span>
            </span>
          ) : row.wd != null ? (
            <span>
              {row.wd}
              <span className={classes.unit}>{t(' ig', ' d')}</span>
            </span>
          ) : (
            '—'
          ),
      },
      note: {
        field: 'note',
        label: columnLabel('note'),
        width: `${widths.note}px`,
        grow: true,
        value: (row) => row.task.note,
        render: (row) => (
          <span className={classes.note} title={row.task.note}>
            {row.task.note}
          </span>
        ),
      },
    };
    return fields.map((f) => all[f]!);
  }, [fields, t, widths, columnLabel, fmt, weeks]);

  const isCellEditable = useCallback(
    (row: EditRow, field: string) => {
      if (!editable) return false;
      if (field === 'wd') return row.kind === 'task';
      if ((field === 'start' || field === 'end') && row.kind === 'phase') return !row.derived;
      if (field === 'end' && row.kind === 'milestone') return false;
      return true;
    },
    [editable],
  );

  const onEdit = (row: EditRow, field: string, value: string) => {
    if (!onChange) return;
    const task = row.task;
    switch (field) {
      case 'name': {
        const name = value.trim();
        if (!name) throw new Error('Ad boş olamaz.');
        onChange(updateTask(tasks, task.key, { name }));
        return;
      }
      case 'kind':
        onChange(changeKind(tasks, task.key, value as OfferPlanKind));
        return;
      case 'responsible':
      case 'note':
        onChange(updateTask(tasks, task.key, { [field]: value.trim() }));
        return;
      case 'start': {
        if (task.kind === 'milestone') {
          onChange(updateTask(tasks, task.key, { start_date: value, end_date: value }));
          return;
        }
        // A new start keeps the job's length in working days.
        const end =
          row.wd && task.start_date && task.end_date
            ? endAfterWorkdays(calendar, value, row.wd)
            : task.end_date && task.end_date >= value
              ? task.end_date
              : value;
        onChange(updateTask(tasks, task.key, { start_date: value, end_date: end }));
        return;
      }
      case 'end': {
        const start = task.start_date ?? value;
        if (value < start) throw new Error('Bitiş başlangıçtan önce olamaz.');
        onChange(updateTask(tasks, task.key, { start_date: start, end_date: value }));
        return;
      }
      case 'wd': {
        const wd = Number(value);
        if (!Number.isFinite(wd) || wd < 1) throw new Error('Süre en az 1 iş günü olmalı.');
        const start = task.start_date ?? row.start;
        if (!start) throw new Error('Önce başlangıç tarihini girin.');
        onChange(
          updateTask(tasks, task.key, {
            start_date: start,
            end_date: endAfterWorkdays(calendar, start, wd),
          }),
        );
        return;
      }
    }
  };

  const bar = useCallback(
    (row: EditRow): GridBar | null => {
      if (!row.start || !row.end) return null;
      return {
        start: row.start,
        end: row.end,
        // A phase's bracket is drawn solid (its "progress" fill), a process
        // as the soft bar: a quoted plan has no progress yet.
        progress: row.kind === 'phase' ? 100 : 0,
        state: 'on-time',
        tone: row.kind === 'phase' ? 'brand' : row.kind === 'milestone' ? 'purple' : 'blue',
        label: row.task.name,
        title: `${row.task.name} · ${fmt(row.start)} – ${fmt(row.end)}`,
        // Every bar says where it ends, phase brackets included.
        endDate: row.end,
        ...(weeks ? { endText: fmt(row.end), endTitle: fmt(row.end, true) } : {}),
      };
    },
    [fmt, weeks],
  );

  const barEditing = useCallback(
    (row: EditRow): GridBarEditing | null => {
      if (!editable) return null;
      if (row.kind === 'milestone') return { move: true };
      if (row.kind === 'phase' && row.derived) return null;
      return { move: true, resize: true };
    },
    [editable],
  );

  const onBarChange = (row: EditRow, change: GridBarChange) => {
    if (!onChange) return;
    if (row.kind === 'milestone') {
      onChange(updateTask(tasks, row.key, { start_date: change.start, end_date: change.start }));
      return;
    }
    onChange(updateTask(tasks, row.key, { start_date: change.start, end_date: change.end }));
  };

  const firstKey = rows[0]?.key ?? null;
  const target = useCallback(
    (row: EditRow): GridTarget | null =>
      deliveryDate
        ? {
            date: deliveryDate,
            tag: row.key === firstKey,
            title: t(
              `İstenen teslim: ${fmt(deliveryDate, true)}`,
              `Requested delivery: ${fmt(deliveryDate, true)}`,
            ),
          }
        : null,
    [deliveryDate, firstKey, t, fmt],
  );

  // Arrows between lines of one phase that follow each other.
  const links = useCallback((visible: readonly EditRow[]): GridLink[] => {
    const out: GridLink[] = [];
    for (let i = 1; i < visible.length; i++) {
      const a = visible[i - 1]!;
      const b = visible[i]!;
      if (a.kind === 'phase' || b.kind === 'phase') continue;
      if (a.task.parent_key !== b.task.parent_key) continue;
      if (a.end && b.start && b.start > a.end) out.push({ from: a.key, to: b.key });
    }
    return out;
  }, []);

  const tooltip = useCallback(
    (row: EditRow): GridTooltip | null => {
      if (!row.start) return null;
      const lines: string[] = [
        row.kind === 'milestone'
          ? fmt(row.start, true)
          : weeks && row.end
            ? `${fmt(row.start)} – ${fmt(row.end)} · ${weeksSpanned(row.start, row.end)} ${t('hafta', 'weeks')}`
            : `${fmt(row.start)} – ${fmt(row.end)}${row.wd != null ? ` · ${row.wd} ${t('iş günü', 'working days')}` : ''}`,
      ];
      if (row.task.responsible) lines.push(`${t('Sorumlu', 'Owner')}: ${row.task.responsible}`);
      if (row.task.note) lines.push(row.task.note);
      return { title: row.task.name, lines };
    },
    [t, fmt, weeks],
  );

  const rowClassName = useCallback(
    (row: EditRow) =>
      [
        row.kind === 'phase' ? 'pg-row-group' : '',
        row.depth > 1 ? `pg-indent-${Math.min(row.depth - 1, 4)}` : '',
        row.kind === 'milestone' ? 'op-row-milestone' : '',
      ]
        .filter(Boolean)
        .join(' '),
    [],
  );

  const actions = useMemo<GridAction<EditRow>[] | undefined>(
    () =>
      editable
        ? [
            {
              key: 'add',
              icon: 'fas fa-plus',
              title: (row) => (row.kind === 'phase' ? 'Bu aşamaya iş ekle' : 'Altına iş ekle'),
            },
            {
              key: 'up',
              icon: 'fas fa-arrow-up',
              title: 'Yukarı taşı',
              disabled: (row) => !row.canUp,
            },
            {
              key: 'down',
              icon: 'fas fa-arrow-down',
              title: 'Aşağı taşı',
              disabled: (row) => !row.canDown,
            },
            {
              key: 'indent',
              icon: 'fas fa-indent',
              title: 'Üstteki aşamanın içine al',
              disabled: (row) => !row.canIndent,
            },
            {
              key: 'outdent',
              icon: 'fas fa-outdent',
              title: 'Aşamadan çıkar',
              disabled: (row) => !row.canOutdent,
            },
            { key: 'delete', icon: 'fas fa-trash', title: 'Sil', className: classes.deleteBtn },
          ]
        : undefined,
    [editable],
  );

  const onAction = (key: string, row: EditRow) => {
    if (!onChange) return;
    switch (key) {
      case 'add': {
        const next = addTask(tasks, calendar, { kind: 'task', after: row.key });
        if (collapsed.has(row.key)) {
          const open = new Set(collapsed);
          open.delete(row.key);
          onCollapsedChange(open);
        }
        onChange(next.tasks);
        return;
      }
      case 'up':
        onChange(moveTask(tasks, row.key, -1));
        return;
      case 'down':
        onChange(moveTask(tasks, row.key, 1));
        return;
      case 'indent':
        onChange(indentTask(tasks, row.key));
        return;
      case 'outdent':
        onChange(outdentTask(tasks, row.key));
        return;
      case 'delete':
        onChange(removeTask(tasks, row.key));
        return;
    }
  };

  const phaseKeys = useMemo(() => rows.filter((r) => r.hasChildren).map((r) => r.key), [rows]);
  const allCollapsed = phaseKeys.length > 0 && phaseKeys.every((k) => collapsed.has(k));

  return (
    <PlanningGrid<EditRow>
      rows={rows}
      columns={columns}
      collapsed={collapsed}
      gridWidth={gridWidth}
      maxGridWidth={Math.max(1100, ownWidth + 400)}
      zoom={zoom}
      colWidth={colWidth}
      minTimelineWidth={hostWidth != null ? Math.max(0, hostWidth - gridWidth - 2) : undefined}
      isCellEditable={isCellEditable}
      rowClassName={rowClassName}
      actions={actions}
      bar={bar}
      target={target}
      barEditing={barEditing}
      onBarChange={onBarChange}
      tooltip={tooltip}
      links={links}
      isNonWorkingDay={calendar.isNonWorkingDay}
      onEdit={onEdit}
      onEditError={(error) => onEditError?.(error instanceof Error ? error.message : String(error))}
      onToggleGroup={(row) => {
        const next = new Set(collapsed);
        if (next.has(row.key)) next.delete(row.key);
        else next.add(row.key);
        onCollapsedChange(next);
      }}
      onToggleAll={() => onCollapsedChange(allCollapsed ? new Set() : new Set(phaseKeys))}
      allCollapsed={allCollapsed}
      onZoomChange={onZoomChange}
      onGridWidthChange={(width) => setUserWidth({ width, basis: ownWidth })}
      onColumnResize={
        onColumnPrefsChange
          ? (field, width) => {
              const next = { ...columnPrefs.widths };
              if (width == null) delete next[field];
              else next[field] = width;
              onColumnPrefsChange({ ...columnPrefs, widths: next });
            }
          : undefined
      }
      minColumnWidth={44}
      headerActions={
        onColumnPrefsChange ? (
          <GridColumnPicker
            columns={available.map((f) => ({
              field: f,
              label: columnLabel(f),
              always: f === 'name',
            }))}
            visible={fields}
            onChange={(shown) =>
              onColumnPrefsChange({
                ...columnPrefs,
                hidden: available.filter((f) => !shown.includes(f)),
              })
            }
            onResetWidths={
              Object.keys(columnPrefs.widths).length
                ? () => onColumnPrefsChange({ ...columnPrefs, widths: {} })
                : undefined
            }
            labels={lang === 'en' ? EN_PICKER_LABELS : undefined}
          />
        ) : undefined
      }
      onAction={onAction}
      emptyText={
        editable
          ? 'Plan boş. Yukarıdaki düğmelerle aşama, iş ya da kilometre taşı ekleyin.'
          : t('Bu planda henüz satır yok.', 'This plan has no lines yet.')
      }
      interactive={interactive}
      labels={lang === 'en' ? EN_GRID_LABELS : undefined}
      className={[classes.plan, tableOnly ? classes.tableOnly : '', className]
        .filter(Boolean)
        .join(' ')}
    />
  );
}
