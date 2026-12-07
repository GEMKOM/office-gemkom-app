// Planning grid: an Excel-style sheet whose rows ARE its Gantt rows (React port
// of planning/project-planning/grid.js). İmalat Planlama draws its plan with
// it, and so does the plan sheet ("Plan ve Sapmalar": the project-tracking
// meeting slide and the share links) through features/plan-sheet/SheetGrid.
//
// The left columns and the timeline live in the same .pg-row, so a row and its
// bar cannot drift apart. One scroll container holds everything, with the
// header stuck to the top and the grid columns stuck to the left: a frozen-pane
// spreadsheet.
//
//   pg-scroll                     the only scroller (both axes)
//     pg-canvas                   gridWidth + timelineWidth
//       pg-header                 sticky top
//         pg-header-grid          sticky left, above everything
//         pg-header-time          two tiers: month/year over week/day
//       pg-rows
//         pg-bg                   behind the rows: today line, dependency links
//         pg-row *                fixed height, hence perfect alignment
//           pg-row-grid           sticky left, opaque
//           pg-row-time           the bar, positioned by date
//
// Speed: every row is a memoized component and its output is a pure function
// of its row object (plus the shared timeline and column set). The page hands
// over the same object for a row that did not change, so an edit re-renders
// only the rows whose values moved. The legacy grid rebuilt every row through
// innerHTML on each edit. Row-level callbacks (isCellEditable, rowClassName,
// bar, target, actions, barEditing) must therefore read nothing but the row,
// and be stable. Hover, drag and links are handled once, on the rows'
// container, and never re-render a row.
//
// Dates are typed into the grid cells. Where the page allows it (barEditing),
// a bar can also be dragged along its row or by its right edge; the page turns
// that into the same edits a typed date or duration makes.

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react';
import {
  DATE_ENTRY_PLACEHOLDER,
  formatDMY,
  maskDMY,
  optionsWithCurrentValue,
  parseDMY,
  type SelectOption,
} from '@/features/plan-sheet/dateEntry';
import {
  boundaryBackground,
  buildTimeline,
  dateAt,
  dayWidth,
  isZoomUnit,
  nonWorkingBackground,
  timelineTiers,
  toDate,
  toKey,
  type Timeline,
  type ZoomUnit,
} from '@/features/plan-sheet/timeline';
import type { GanttTone } from '@/ui/Gantt';
import { GanttTooltip, type GanttTooltipRect } from '@/ui/Gantt/GanttTooltip';
import { createStore, useStore, type Store } from '@/ui/Gantt/store';
import './grid.css';

export interface GridRowBase {
  key: string;
  /** Rows sharing a groupKey hide when that key is collapsed. */
  groupKey?: string | null;
}

export interface GridColumn<R> {
  field: string;
  label: string;
  /** CSS width, e.g. '96px'. */
  width: string;
  /** Takes the frozen table's spare width when the grip drags it wider. */
  grow?: boolean;
  type?: 'text' | 'number' | 'date' | 'select';
  options?: readonly SelectOption[];
  min?: number;
  max?: number;
  step?: number;
  title?: string;
  headerClass?: string;
  cellClass?: string;
  render: (row: R) => ReactNode;
  /** The value the editor starts from; default `row[field]`. */
  value?: (row: R) => unknown;
}

export interface GridBar {
  start: string | null;
  end: string | null;
  progress?: number;
  state?: string;
  label?: string;
  title?: string;
  /** Printed just past the bar's right edge (dd.mm). */
  endDate?: string | null;
  /** Written instead of dd.mm (e.g. a calendar week), with its hover text. */
  endText?: string;
  endTitle?: string;
  hideEndLabel?: boolean;
  /** Bar colour; by default from `state` (see STATE_TONES). */
  tone?: GanttTone;
  /** A projected overrun: a hatched tail from the bar's end to this date. */
  overrun?: GridOverrun | null;
}

/** The forecast running past the plan: drawn after the bar, hatched. */
export interface GridOverrun {
  /** Inclusive, like the bar's end. */
  end: string;
  /** Printed inside the tail when it is wide enough ("+23"). */
  label?: string;
  title?: string;
  /** Grey instead of red: the overrun is inherited, not the row's own. */
  muted?: boolean;
}

/** The grid's own words; the plan sheet passes English ones on an English link. */
export interface GridLabels {
  expandAll: string;
  collapseAll: string;
  widenColumns: string;
  today: string;
  /** Before the date in the end label's title ("Bitiş: 12.03.2026"). */
  end: string;
  /** The default hover card's progress line. */
  progress: string;
  /** Working days, after the number on the termin tag ("+15g"). */
  daysShort: string;
  /** The hover text of a column's resize edge. */
  resizeColumn: string;
}

/** The grid's words on an English page (plan sheet and offer plan links). */
export const EN_GRID_LABELS: GridLabels = {
  expandAll: 'Expand all',
  collapseAll: 'Collapse all',
  widenColumns: 'Drag to widen the columns',
  today: 'Today',
  end: 'End',
  progress: 'Progress',
  daysShort: 'd',
  resizeColumn: 'Drag to resize · double-click to reset',
};

const DEFAULT_LABELS: GridLabels = {
  expandAll: 'Tümünü aç',
  collapseAll: 'Tümünü kapat',
  widenColumns: 'Sürükleyerek sütun alanını genişletin',
  today: 'Bugün',
  end: 'Bitiş',
  progress: 'İlerleme',
  daysShort: 'g',
  resizeColumn: 'Genişletmek için sürükleyin · sıfırlamak için çift tıklayın',
};

/** What a row's bar may be dragged for; null or both false = fixed. */
export interface GridBarEditing {
  /** Drag the whole bar: a new start, the same length. */
  move?: boolean;
  /** Drag the right edge: a new end. */
  resize?: boolean;
}

/** A finished bar drag, in whole calendar days. */
export interface GridBarChange {
  mode: 'move' | 'end';
  start: string;
  end: string;
  /** How far the dragged edge moved, in days (negative = earlier). */
  days: number;
}

/** Finish-to-start: `to` follows `from` (row keys). */
export interface GridLink {
  from: string;
  to: string;
}

/** The hover card over a bar. */
export interface GridTooltip {
  title: ReactNode;
  lines: readonly ReactNode[];
}

// Bar colour is the SCHEDULE state; the darker fill inside is progress. The
// tones are the Gantt's status families (ui/Gantt), so a bar here reads the
// same as one on the capacity planners.
const STATE_TONES: Record<string, GanttTone> = {
  'on-time': 'blue',
  late: 'red',
  hold: 'yellow',
  done: 'green',
  projected: 'grey',
};

/** The job's termin: a dashed line on the row, and on summary rows a tag. */
export interface GridTarget {
  date: string;
  tag: boolean;
  /** Working days the plan ends after (+) or before (−) the termin. */
  deltaWd?: number | null;
  /** The tag's hover text; by default the termin and the plan's distance. */
  title?: string;
}

export interface GridAction<R> {
  key: string;
  icon: string;
  title: string | ((row: R) => string);
  className?: string;
  visible?: (row: R) => boolean;
  disabled?: (row: R) => boolean;
}

export interface PlanningGridHandle {
  /** Scroll a row into view (vertically centred), optionally pulsing it. */
  scrollToRow(key: string, options?: { pulse?: boolean }): boolean;
  /** Bring today into view, a third of the way into the timeline. */
  scrollToToday(): void;
  /** The rendered sheet: the PDF export clones its rows. */
  element(): HTMLDivElement | null;
  timeline(): Timeline | null;
}

export interface PlanningGridProps<R extends GridRowBase> {
  rows: readonly R[];
  columns: readonly GridColumn<R>[];
  collapsed?: ReadonlySet<string>;
  rowHeight?: number;
  gridWidth?: number;
  /** How far the grip may drag the frozen table. */
  maxGridWidth?: number;
  zoom?: ZoomUnit;
  /** Fixed column width (the PDF export fits a plan to the page). */
  colWidth?: number | null;
  /** Width the timeline must at least fill; default the measured lane. */
  minTimelineWidth?: number;
  isCellEditable?: (row: R, field: string) => boolean;
  rowClassName?: (row: R) => string;
  actions?: readonly GridAction<R>[];
  bar: (row: R) => GridBar | null;
  target?: (row: R) => GridTarget | null;
  isNonWorkingDay?: ((date: string) => boolean) | null;
  today?: Date;
  onEdit?: (row: R, field: string, value: string) => void | Promise<unknown>;
  onEditError?: (error: unknown, row: R, field: string) => void;
  onToggleGroup?: (row: R) => void;
  onToggleAll?: () => void;
  allCollapsed?: boolean;
  onZoomChange?: (zoom: ZoomUnit) => void;
  /** Ctrl/⌘ + wheel: one step in (+1) or out (−1). Without it the wheel
   *  steps the unit through onZoomChange. */
  onZoomStep?: (direction: 1 | -1) => void;
  onGridWidthChange?: (px: number) => void;
  onAction?: (action: string, row: R) => void;
  /** Which bars can be dragged (read only from the row, like the others). */
  barEditing?: (row: R) => GridBarEditing | null;
  /** A dragged bar was dropped; refusals go to onEditError like an edit's. */
  onBarChange?: (row: R, change: GridBarChange) => void | Promise<unknown>;
  /** Hover card body; default: the bar's dates and progress. */
  tooltip?: (row: R) => GridTooltip | null;
  /** Arrows from one row's bar to another's (stage sequence). */
  links?: (rows: readonly R[]) => readonly GridLink[];
  /** Rendered at the right end of the frozen header (the column picker). */
  headerActions?: ReactNode;
  /** Columns take a drag on their header's right edge: the new width in px,
   *  or null after a double-click (back to the column's own width). */
  onColumnResize?: (field: string, width: number | null) => void;
  /** The narrowest a dragged column gets; default 48. */
  minColumnWidth?: number;
  /** No rows yet because they are still loading: placeholder rows. */
  loading?: boolean;
  emptyText?: ReactNode;
  /** false: no grip, no toggles, no editing (the export copy). */
  interactive?: boolean;
  /** The grid's own words (header toggles, tooltips, tags); Turkish by
   *  default. Keep the object stable: every row redraws when it changes. */
  labels?: Partial<GridLabels>;
  className?: string;
  ref?: Ref<PlanningGridHandle>;
}

// Event handlers the rows call; one stable object that reads the latest props.
interface GridCtx<R> {
  edit(row: R, field: string, value: string): void;
  editError(error: unknown, row: R, field: string): void;
  toggleGroup(row: R): void;
  action(key: string, row: R): void;
  scrollToBar(row: R): void;
  barChange(row: R, change: GridBarChange): void;
}

interface HoverState {
  key: string;
  rect: GanttTooltipRect;
}

/** While a bar is dragged: where it would land. */
interface DragTip {
  rect: GanttTooltipRect;
  text: string;
}

interface BarGesture<R> {
  row: R;
  el: HTMLElement;
  mode: 'move' | 'end';
  pointerId: number;
  startX: number;
  startScroll: number;
  left: number;
  width: number;
  dayW: number;
  start: string;
  end: string;
  /** Inclusive length in days, so an end is never dragged before the start. */
  spanDays: number;
  days: number;
  active: boolean;
}

function shiftKey(iso: string, days: number): string {
  const d = toDate(iso);
  if (!d) return iso;
  d.setDate(d.getDate() + days);
  return toKey(d);
}

function rectOf(el: Element): GanttTooltipRect {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, bottom: r.bottom, width: r.width };
}

export function normalizeZoom(zoom: unknown): ZoomUnit {
  return isZoomUnit(zoom) ? zoom : 'week';
}

/** dd.mm: the year is on the header tiers and in every tooltip, and a bar
 *  label has to stay narrow enough not to reach the next row's work. */
function shortDMY(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? '').trim());
  return m ? `${m[3]}.${m[2]}` : '';
}

/** Same geometry: every bar and label lands on the same pixel. */
function sameTimeline(a: Timeline | null, b: Timeline): boolean {
  return (
    !!a &&
    a.unit === b.unit &&
    a.colWidth === b.colWidth &&
    a.columns.length === b.columns.length &&
    a.domainStart.getTime() === b.domainStart.getTime() &&
    a.columns[0]?.top === b.columns[0]?.top
  );
}

/** The CSS variable a column's width can be overridden with while its edge
 *  is dragged (every cell of the column reads it). */
function colVar(field: string): string {
  return `--pgc-${field.replace(/[^\w-]/g, '_')}`;
}

function colStyle(col: { field: string; width: string; grow?: boolean }): CSSProperties {
  const width = `var(${colVar(col.field)}, ${col.width})`;
  return col.grow ? { width, flex: `1 0 ${width}` } : { width };
}

function fieldValue<R>(row: R, col: GridColumn<R>): unknown {
  return col.value ? col.value(row) : (row as Record<string, unknown>)[col.field];
}

/** Keeps the previous value while `same(prev, next)` holds, so memoized
 *  children see one object until something they draw actually changes. */
function useStable<T>(value: T, same: (a: T, b: T) => boolean): T {
  const [kept, setKept] = useState(value);
  const keep = kept === value || same(kept, value);
  if (!keep) setKept(value);
  return keep ? kept : value;
}

// ---- cell editor ------------------------------------------------------------

interface EditorProps {
  type: GridColumn<unknown>['type'];
  options?: readonly SelectOption[];
  min?: number;
  max?: number;
  step?: number;
  initial: unknown;
  onDone: (commit: boolean, raw: string) => void;
}

function CellEditor({ type, options, min, max, step, initial, onDone }: EditorProps) {
  const [text, setText] = useState(() =>
    type === 'date' ? formatDMY(initial as string | null) : String(initial ?? ''),
  );
  const done = useRef(false);
  const input = useRef<HTMLInputElement & HTMLSelectElement>(null);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    if (el instanceof HTMLInputElement) el.select();
  }, []);

  const finish = (commit: boolean, raw: string) => {
    if (done.current) return;
    done.current = true;
    onDone(commit, raw);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement | HTMLSelectElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      finish(true, e.currentTarget.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finish(false, e.currentTarget.value);
    }
  };

  if (type === 'select') {
    const opts = optionsWithCurrentValue(options, initial);
    // Selects commit on change. Blur without a change must not commit: an
    // unmatched current value used to look like "pending" and a click away
    // would write that.
    return (
      <select
        ref={input}
        className="pg-editor pg-editor-select"
        defaultValue={String(initial ?? '')}
        onChange={(e) => finish(true, e.currentTarget.value)}
        onBlur={(e) => finish(false, e.currentTarget.value)}
        onKeyDown={onKeyDown}
      >
        {opts.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }

  if (type === 'date') {
    // Day-first text, never a native date input: see dateEntry.ts.
    return (
      <input
        ref={input}
        className="pg-editor pg-editor-date"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        placeholder={DATE_ENTRY_PLACEHOLDER}
        value={text}
        onChange={(e) => {
          const el = e.currentTarget;
          // Only reformat while the caret is at the end: masking mid-string
          // would jump it, and a pasted ISO date has to survive to be parsed.
          setText(el.selectionStart !== el.value.length ? el.value : maskDMY(el.value));
        }}
        onBlur={(e) => finish(true, e.currentTarget.value)}
        onKeyDown={onKeyDown}
      />
    );
  }

  return (
    <input
      ref={input}
      className="pg-editor"
      type={type === 'number' ? 'number' : 'text'}
      min={min}
      max={max}
      step={step}
      value={text}
      onChange={(e) => setText(e.currentTarget.value)}
      onBlur={(e) => finish(true, e.currentTarget.value)}
      onKeyDown={onKeyDown}
    />
  );
}

// ---- bar lane ---------------------------------------------------------------

function BarLane({
  rowKey,
  bar,
  target,
  timeline,
  editing,
  interactive,
  labels,
}: {
  rowKey: string;
  bar: GridBar | null;
  target: GridTarget | null;
  timeline: Timeline;
  editing: GridBarEditing | null;
  interactive: boolean;
  labels: GridLabels;
}) {
  const oneUnit = dayWidth(timeline);
  const startX = bar ? timeline.xOf(bar.start || bar.end) : null;
  const endX = bar ? timeline.xOf(bar.end || bar.start) : null;
  const drawn = bar && startX !== null && endX !== null ? { startX, endX } : null;

  let targetLine: ReactNode = null;
  let targetTag: ReactNode = null;
  if (target) {
    const tx = timeline.xOf(target.date);
    if (tx !== null) {
      // A GUIDE, not a mark: one hairline on every row of the job, so it
      // reads as one continuous rule down the group.
      const x = tx + oneUnit;
      targetLine = <div className="pg-target-line" style={{ left: x }} />;
      // ONE tag per job, on the line, carrying the termin and how far the
      // plan sits from it.
      if (target.tag) {
        const delta = Number(target.deltaWd || 0);
        const late = delta > 0;
        const tone = delta ? (late ? ' is-late' : ' is-early') : '';
        const gap = delta ? ` ${late ? '+' : '−'}${Math.abs(delta)}${labels.daysShort}` : '';
        const why = delta
          ? ` — planlanan bitiş ${Math.abs(delta)} iş günü ${late ? 'sonra' : 'önce'}`
          : '';
        // Right of the line by default; flip left only when a bar starting
        // after the line makes that the clear side.
        const flip = !!drawn && drawn.startX >= x;
        targetTag = (
          <div
            className={`pg-target-tag${tone}${flip ? ' flip' : ''}`}
            style={{ left: x }}
            title={target.title ?? `Termin ${formatDMY(target.date)}${why}`}
          >
            <i className="fas fa-flag-checkered" />
            {formatDMY(target.date)}
            {gap}
          </div>
        );
      }
    }
  }

  if (!bar || !drawn) {
    return (
      <div className="pg-row-time">
        {targetLine}
        {targetTag}
      </div>
    );
  }
  // The end date is inclusive (a same-day task is one day long), so the bar
  // runs to the END of that unit.
  const width = Math.max(6, drawn.endX - drawn.startX + oneUnit);
  const pct = Math.max(0, Math.min(100, Number(bar.progress || 0)));
  let barEnd = drawn.startX + width;
  // The forecast past the plan: hatched, from the plan's end to the
  // projected one, and the end label moves past it.
  let overrun: ReactNode = null;
  const ov = bar.overrun;
  const ovX = ov && bar.end && ov.end > bar.end ? timeline.xOf(ov.end) : null;
  if (ov && ovX !== null) {
    const ovWidth = Math.max(4, ovX + oneUnit - barEnd);
    overrun = (
      <div
        className="pg-bar-overrun"
        data-muted={ov.muted || undefined}
        style={{ left: barEnd, width: ovWidth }}
        title={ov.title}
      >
        {ov.label && ovWidth > 34 ? <span>{ov.label}</span> : null}
      </div>
    );
    barEnd += ovWidth;
  }
  const state = bar.state || 'on-time';
  const move = interactive && !!editing?.move;
  const resize = interactive && !!editing?.resize;
  return (
    <div className="pg-row-time">
      {targetLine}
      {targetTag}
      <div
        className={`pg-bar pg-bar-${state}`}
        data-tone={bar.tone ?? STATE_TONES[state] ?? 'blue'}
        data-bar={rowKey}
        data-move={move || undefined}
        style={{ left: drawn.startX, width }}
        // On screen the hover card says this; paper keeps the plain title.
        title={interactive ? undefined : bar.title || ''}
        aria-label={bar.title || bar.label || undefined}
      >
        <div className="pg-bar-fill" style={{ width: `${pct}%` }} />
        {width > 54 ? <span className="pg-bar-label">{bar.label || ''}</span> : null}
        {width > 130 && pct > 0 ? <span className="pg-bar-pct">%{Math.round(pct)}</span> : null}
        {resize ? <span className="pg-bar-handle" data-handle="end" /> : null}
      </div>
      {overrun}
      {bar.endDate && !bar.hideEndLabel ? (
        <div
          className="pg-bar-end"
          style={{ left: barEnd }}
          title={`${labels.end}: ${bar.endTitle ?? formatDMY(bar.endDate)}`}
        >
          {bar.endText ?? shortDMY(bar.endDate)}
        </div>
      ) : null}
    </div>
  );
}

// ---- row --------------------------------------------------------------------

interface GridRowProps<R extends GridRowBase> {
  row: R;
  columns: readonly GridColumn<R>[];
  timeline: Timeline;
  isCellEditable?: (row: R, field: string) => boolean;
  rowClassName?: (row: R) => string;
  actions?: readonly GridAction<R>[];
  bar: (row: R) => GridBar | null;
  target?: (row: R) => GridTarget | null;
  barEditing?: (row: R) => GridBarEditing | null;
  ctx: GridCtx<R>;
  interactive: boolean;
  labels: GridLabels;
}

function GridRowInner<R extends GridRowBase>({
  row,
  columns,
  timeline,
  isCellEditable,
  rowClassName,
  actions,
  bar,
  target,
  barEditing,
  ctx,
  interactive,
  labels,
}: GridRowProps<R>) {
  const [editing, setEditing] = useState<string | null>(null);

  const finish = (col: GridColumn<R>, commit: boolean, raw: string) => {
    setEditing(null);
    if (!commit) return;
    let next = raw;
    if (col.type === 'date') {
      const parsed = parseDMY(raw);
      if (parsed === null) {
        // Same channel as a rule the page refuses: the old value stays and
        // the planner is told why.
        ctx.editError(
          new Error(`Geçerli bir tarih girin (${DATE_ENTRY_PLACEHOLDER}).`),
          row,
          col.field,
        );
        return;
      }
      next = parsed;
    }
    if (String(next) === String(fieldValue(row, col) ?? '')) return;
    ctx.edit(row, col.field, next);
  };

  const onGridClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!interactive) return;
    const target = e.target as HTMLElement;
    if (target.closest('.pg-toggle')) {
      e.preventDefault();
      e.stopPropagation();
      ctx.toggleGroup(row);
    }
  };

  const cells = columns.map((col) => {
    const canEdit = interactive && !!isCellEditable?.(row, col.field);
    const isEditing = canEdit && editing === col.field;
    const cls = ['pg-cell', col.cellClass, col.grow ? 'pg-grow' : '', canEdit ? 'pg-editable' : '']
      .filter(Boolean)
      .join(' ');
    return (
      <div
        key={col.field}
        className={cls}
        style={colStyle(col)}
        data-field={col.field}
        data-row={row.key}
        onClick={
          interactive
            ? (e) => {
                if ((e.target as HTMLElement).closest('.pg-toggle')) return;
                // Clicking a row's name scrolls the timeline to its bar.
                if (col.field === 'title') ctx.scrollToBar(row);
                if (canEdit && !isEditing) setEditing(col.field);
              }
            : undefined
        }
      >
        {isEditing ? (
          <CellEditor
            type={col.type}
            options={col.options}
            min={col.min}
            max={col.max}
            step={col.step}
            initial={fieldValue(row, col)}
            onDone={(commit, raw) => finish(col, commit, raw)}
          />
        ) : (
          col.render(row)
        )}
      </div>
    );
  });

  const buttons = interactive
    ? (actions || [])
        .filter((a) => !a.visible || a.visible(row))
        .map((a) => (
          <button
            key={a.key}
            type="button"
            className={`pg-action-btn${a.className ? ` ${a.className}` : ''}`}
            data-pg-action={a.key}
            title={(typeof a.title === 'function' ? a.title(row) : a.title) || ''}
            aria-label={(typeof a.title === 'function' ? a.title(row) : a.title) || a.key}
            disabled={!!a.disabled?.(row)}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              ctx.action(a.key, row);
            }}
          >
            <i className={a.icon} />
          </button>
        ))
    : null;

  return (
    <div className={`pg-row${rowClassName ? ` ${rowClassName(row)}` : ''}`} data-row={row.key}>
      <div className="pg-row-grid" onClick={onGridClick}>
        {cells}
        <div className="pg-cell pg-cell-actions">{buttons}</div>
      </div>
      <BarLane
        rowKey={row.key}
        bar={bar(row)}
        target={target ? target(row) : null}
        timeline={timeline}
        editing={barEditing ? barEditing(row) : null}
        interactive={interactive}
        labels={labels}
      />
    </div>
  );
}

const GridRow = memo(GridRowInner) as <R extends GridRowBase>(
  props: GridRowProps<R>,
) => ReactElement;

// ---- header -----------------------------------------------------------------

interface HeaderProps {
  columns: readonly {
    field: string;
    label: string;
    width: string;
    grow?: boolean;
    title?: string;
    headerClass?: string;
  }[];
  timeline: Timeline;
  todayX: number | null;
  allCollapsed: boolean;
  interactive: boolean;
  labels: GridLabels;
  headerActions?: ReactNode;
  onToggleAll?: () => void;
  onGripDown?: (e: ReactPointerEvent<HTMLDivElement>) => void;
  /** Present when columns can be resized. */
  onColumnResizeDown?: (e: ReactPointerEvent<HTMLSpanElement>, field: string) => void;
  onColumnResizeReset?: (field: string) => void;
}

const GridHeader = memo(function GridHeader({
  columns,
  timeline,
  todayX,
  allCollapsed,
  interactive,
  labels,
  headerActions,
  onToggleAll,
  onGripDown,
  onColumnResizeDown,
  onColumnResizeReset,
}: HeaderProps) {
  const tiers = timelineTiers(timeline);
  // Today's column is marked on the scale itself, so its label stays legible.
  const todayCol = todayX === null ? -1 : Math.floor(todayX / timeline.colWidth);
  const toggleTitle = allCollapsed ? labels.expandAll : labels.collapseAll;
  return (
    <div className="pg-header">
      <div className="pg-header-grid">
        {columns.map((c, i) => (
          <div
            key={c.field}
            className={['pg-hcell', c.headerClass, c.grow ? 'pg-grow' : '']
              .filter(Boolean)
              .join(' ')}
            style={colStyle(c)}
            title={c.title}
          >
            {i === 0 && interactive ? (
              <i
                className={`fas ${allCollapsed ? 'fa-angles-down' : 'fa-angles-up'} pg-toggle-all`}
                title={toggleTitle}
                role="button"
                aria-label={toggleTitle}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onToggleAll?.();
                }}
              />
            ) : null}
            {c.label}
            {interactive && onColumnResizeDown ? (
              <span
                className="pg-col-resize"
                title={labels.resizeColumn}
                aria-hidden
                onPointerDown={(e) => onColumnResizeDown(e, c.field)}
                onDoubleClick={() => onColumnResizeReset?.(c.field)}
              />
            ) : null}
          </div>
        ))}
        <div className="pg-hcell pg-hcell-actions">{interactive ? headerActions : null}</div>
        {interactive ? (
          <div className="pg-grip" title={labels.widenColumns} onPointerDown={onGripDown} />
        ) : null}
      </div>
      <div className="pg-header-time" style={{ width: timeline.width }}>
        <div className="pg-tier pg-tier-top">
          {tiers.map((t, i) => (
            <div
              key={`${t.label}-${i}`}
              className="pg-tier-cell"
              style={{ width: t.span * timeline.colWidth }}
            >
              <span>{t.label}</span>
            </div>
          ))}
        </div>
        <div className="pg-tier pg-tier-bottom">
          {timeline.columns.map((c, i) => (
            <div
              key={c.start.getTime()}
              className="pg-tier-cell"
              data-boundary={c.boundary || undefined}
              data-today={i === todayCol || undefined}
              style={{ width: timeline.colWidth }}
            >
              <span className="pg-tick">{c.label}</span>
              {/* A day column too narrow for "Pt" keeps just its number. */}
              {c.sub && timeline.colWidth >= 24 ? (
                <span className="pg-tick-sub">{c.sub}</span>
              ) : null}
            </div>
          ))}
        </div>
        {todayX === null ? null : (
          <span
            className="pg-today-tag"
            style={{ left: todayX }}
            title={labels.today}
            aria-hidden
          />
        )}
      </div>
    </div>
  );
});

// ---- overlays ---------------------------------------------------------------

interface LinkPath {
  key: string;
  d: string;
  /** `to` starts before `from` ends: the sequence is broken. */
  broken: boolean;
}

/** Dependency arrows, behind the rows (finish → start, elbowed). */
const LinkLayer = memo(function LinkLayer({
  paths,
  width,
  height,
}: {
  paths: readonly LinkPath[];
  width: number;
  height: number;
}) {
  // Per chart: the PDF export renders a second grid on the same page.
  const id = `pg-arrow${useId().replace(/[^\w-]/g, '')}`;
  if (!paths.length) return null;
  return (
    <svg className="pg-links" width={width} height={height} aria-hidden>
      <defs>
        <marker
          id={id}
          viewBox="0 0 6 6"
          refX="5"
          refY="3"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M0,0 L6,3 L0,6 z" className="pg-link-head" />
        </marker>
        <marker
          id={`${id}-broken`}
          viewBox="0 0 6 6"
          refX="5"
          refY="3"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M0,0 L6,3 L0,6 z" className="pg-link-head pg-link-broken" />
        </marker>
      </defs>
      {paths.map((p) => (
        <path
          key={p.key}
          d={p.d}
          className={p.broken ? 'pg-link pg-link-broken' : 'pg-link'}
          markerEnd={p.broken ? `url(#${id}-broken)` : `url(#${id})`}
        />
      ))}
    </svg>
  );
});

function HoverCard<R extends GridRowBase>({
  hover,
  drag,
  rowsByKey,
  bar,
  tooltip,
  progressLabel,
}: {
  hover: Store<HoverState | null>;
  drag: Store<DragTip | null>;
  rowsByKey: ReadonlyMap<string, R>;
  bar: (row: R) => GridBar | null;
  tooltip?: (row: R) => GridTooltip | null;
  progressLabel: string;
}) {
  const h = useStore(hover, (v) => v);
  const d = useStore(drag, (v) => v);
  if (d) return <GanttTooltip rect={d.rect}>{d.text}</GanttTooltip>;
  if (!h) return null;
  const row = rowsByKey.get(h.key);
  if (!row) return null;
  const custom = tooltip?.(row);
  if (custom) {
    return (
      <GanttTooltip rect={h.rect} title={custom.title}>
        {custom.lines.map((line, i) => (
          <div key={i}>{line}</div>
        ))}
      </GanttTooltip>
    );
  }
  const b = bar(row);
  if (!b) return null;
  return (
    <GanttTooltip rect={h.rect} title={b.label}>
      <div>
        {formatDMY(b.start)} – {formatDMY(b.end)}
      </div>
      {b.progress != null ? (
        <div>
          {progressLabel}: %{Math.round(b.progress)}
        </div>
      ) : null}
    </GanttTooltip>
  );
}

// ---- grid -------------------------------------------------------------------

const ZOOM_ORDER: ZoomUnit[] = ['month', 'week', 'day'];
/** Pointer travel before a press on a bar becomes a drag. */
const DRAG_THRESHOLD = 4;
const DAY_MS = 86_400_000;

export function PlanningGrid<R extends GridRowBase>(props: PlanningGridProps<R>) {
  const {
    rows,
    columns,
    collapsed,
    rowHeight = 30,
    gridWidth = 560,
    zoom = 'week',
    colWidth = null,
    minTimelineWidth,
    isCellEditable,
    rowClassName,
    actions,
    bar,
    target,
    barEditing,
    links,
    tooltip,
    isNonWorkingDay,
    today,
    allCollapsed = false,
    headerActions,
    loading = false,
    emptyText = 'Bu kaynağa atanmış iş yok. "İş Ekle" ile başlayın.',
    interactive = true,
    labels: labelOverrides,
    className,
    ref,
  } = props;
  // Pass a stable `labels` object: the memoized rows redraw when it changes.
  const labels = useMemo(() => ({ ...DEFAULT_LABELS, ...labelOverrides }), [labelOverrides]);

  const hostRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });

  const [todayDate] = useState(() => today ?? new Date());
  const effectiveToday = today ?? todayDate;

  // The lane's own width decides how far the timeline has to run.
  const [hostWidth, setHostWidth] = useState(0);
  useEffect(() => {
    const el = hostRef.current;
    if (!el || minTimelineWidth != null || typeof ResizeObserver === 'undefined') return;
    // Fires once on observe, then on every resize of the pane.
    const observer = new ResizeObserver(() => setHostWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [minTimelineWidth]);
  const lane = minTimelineWidth ?? Math.max(0, hostWidth - gridWidth - 2);

  // Rows inside a collapsed group are dropped before render: the canvas
  // height and the today line depend on the real row count.
  const visible = useMemo(
    () => (collapsed?.size ? rows.filter((r) => !(r.groupKey && collapsed.has(r.groupKey))) : rows),
    [rows, collapsed],
  );
  const rowsByKey = useMemo(() => new Map(visible.map((r) => [r.key, r])), [visible]);

  // The domain runs to the end of an overrun too, so a tail never leaves the lane.
  const domainBar = useCallback(
    (row: R) => {
      const b = bar(row);
      return b?.overrun && b.end && b.overrun.end > b.end ? { ...b, end: b.overrun.end } : b;
    },
    [bar],
  );
  const rawTimeline = useMemo(
    () => buildTimeline(visible, zoom, effectiveToday, domainBar, lane, colWidth),
    [visible, zoom, effectiveToday, domainBar, lane, colWidth],
  );
  const timeline = useStable(rawTimeline, sameTimeline);
  const timelineRef = useRef<Timeline | null>(null);
  useLayoutEffect(() => {
    timelineRef.current = timeline;
  }, [timeline]);

  const nonWorkBg = useMemo(
    () => nonWorkingBackground(timeline, isNonWorkingDay),
    [timeline, isNonWorkingDay],
  );
  const boundaryBg = useMemo(() => boundaryBackground(timeline), [timeline]);

  // Finish-to-start arrows between visible rows that both have a bar.
  const linkPaths = useMemo<LinkPath[]>(() => {
    if (!links || !visible.length) return [];
    const index = new Map(visible.map((r, i) => [r.key, i]));
    const one = dayWidth(timeline);
    const out: LinkPath[] = [];
    for (const link of links(visible)) {
      const a = index.get(link.from);
      const b = index.get(link.to);
      if (a === undefined || b === undefined || b <= a) continue;
      const from = bar(visible[a]!);
      const to = bar(visible[b]!);
      const endX = from ? timeline.xOf(from.end || from.start) : null;
      const x2 = to ? timeline.xOf(to.start || to.end) : null;
      if (endX === null || x2 === null) continue;
      const x1 = endX + one;
      const y1 = a * rowHeight + rowHeight / 2;
      const y2 = b * rowHeight + rowHeight / 2;
      const elbow = x1 + 5;
      // Room for a straight drop: down from just past the end, then in.
      // Otherwise along the gap above the next bar's row, then down to it.
      const d =
        x2 >= elbow + 4
          ? `M${x1},${y1} H${elbow} V${y2} H${x2 - 1}`
          : `M${x1},${y1} H${elbow} V${b * rowHeight} H${x2 - 8} V${y2} H${x2 - 1}`;
      out.push({ key: `${link.from}>${link.to}`, d, broken: x2 < x1 - 0.5 });
    }
    return out;
  }, [links, visible, bar, timeline, rowHeight]);

  const toggleAll = useCallback(() => latest.current.onToggleAll?.(), []);

  const laneWidth = useCallback(
    () => (scrollRef.current?.clientWidth ?? 0) - (latest.current.gridWidth ?? 560),
    [],
  );

  const scrollToBar = useCallback(
    (row: R) => {
      const tl = timelineRef.current;
      const scroller = scrollRef.current;
      const b = latest.current.bar(row);
      if (!b || !tl || !scroller) return;
      const x = tl.xOf(b.start || b.end);
      if (x === null) return;
      // Left-ish rather than centred so what comes after it is visible too.
      // Assigned, not animated: a jump is the useful answer to "take me there".
      scroller.scrollLeft = Math.max(0, x - Math.max(40, laneWidth() * 0.15));
    },
    [laneWidth],
  );

  const scrollToToday = useCallback(() => {
    const tl = timelineRef.current;
    const scroller = scrollRef.current;
    if (!tl || !scroller) return;
    const x = tl.xOf(toKey(latest.current.today ?? todayDate));
    if (x === null) return;
    scroller.scrollLeft = Math.max(0, Math.round(x - laneWidth() / 3));
  }, [laneWidth, todayDate]);

  const ctx = useMemo<GridCtx<R>>(() => {
    // The page owns the rules; it hands the reason back so the planner is
    // told WHY the edit was refused.
    const guarded = (run: () => unknown, row: R, field: string) => {
      try {
        const result = run();
        if (result && typeof (result as Promise<unknown>).catch === 'function') {
          (result as Promise<unknown>).catch((err) =>
            latest.current.onEditError?.(err, row, field),
          );
        }
      } catch (err) {
        latest.current.onEditError?.(err, row, field);
      }
    };
    return {
      edit(row, field, value) {
        guarded(() => latest.current.onEdit?.(row, field, value), row, field);
      },
      editError(error, row, field) {
        latest.current.onEditError?.(error, row, field);
      },
      toggleGroup(row) {
        latest.current.onToggleGroup?.(row);
      },
      action(key, row) {
        latest.current.onAction?.(key, row);
      },
      scrollToBar,
      barChange(row, change) {
        const field = change.mode === 'move' ? 'start_date' : 'duration_wd';
        guarded(() => latest.current.onBarChange?.(row, change), row, field);
      },
    };
  }, [scrollToBar]);

  useImperativeHandle(
    ref,
    () => ({
      scrollToRow(key, options) {
        const el = hostRef.current?.querySelector<HTMLElement>(
          `.pg-row[data-row="${CSS.escape(key)}"]`,
        );
        if (!el) return false;
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        if (options?.pulse) {
          el.classList.add('pg-row-pulse');
          window.setTimeout(() => el.classList.remove('pg-row-pulse'), 1600);
        }
        return true;
      },
      scrollToToday,
      element: () => hostRef.current,
      timeline: () => timelineRef.current,
    }),
    [scrollToToday],
  );

  // ---- horizontal position: today on arrival, the same date across zooms ----
  // The date in the middle of the lane is kept as the planner scrolls. A new
  // geometry (another zoom, a longer domain) brings that date back to the
  // middle, instead of leaving the scroll at a pixel that now means another
  // week.
  const centre = useRef<Date | null>(null);
  const hasRows = visible.length > 0;
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!interactive || !scroller || !hostWidth) return;
    const visibleLane = laneWidth();
    if (visibleLane <= 0) return;
    if (!centre.current) {
      // A plan longer than the lane would open on its distant past.
      if (timeline.width > visibleLane) scrollToToday();
    } else {
      const x = timeline.xOf(toKey(centre.current));
      if (x !== null) scroller.scrollLeft = Math.max(0, Math.round(x - visibleLane / 2));
    }
    centre.current = dateAt(timeline, scroller.scrollLeft + visibleLane / 2);
  }, [timeline, hostWidth, hasRows, interactive, laneWidth, scrollToToday]);

  // ---- hover card and bar drag (delegated on the rows) ----
  const [stores] = useState(() => ({
    hover: createStore<HoverState | null>(null),
    drag: createStore<DragTip | null>(null),
  }));
  const gesture = useRef<BarGesture<R> | null>(null);
  const stopGesture = useRef<(() => void) | null>(null);
  useEffect(() => () => stopGesture.current?.(), []);

  const onScroll = () => {
    const scroller = scrollRef.current;
    const tl = timelineRef.current;
    if (scroller && tl) centre.current = dateAt(tl, scroller.scrollLeft + laneWidth() / 2);
    if (stores.hover.get()) stores.hover.set(null);
  };

  const onPointerOver = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (gesture.current?.active) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('.pg-bar[data-bar]');
    if (!el) return;
    stores.hover.set({ key: el.dataset.bar!, rect: rectOf(el) });
  };
  const onPointerOut = (e: ReactPointerEvent<HTMLDivElement>) => {
    const from = (e.target as HTMLElement).closest('.pg-bar');
    const to = (e.relatedTarget as HTMLElement | null)?.closest?.('.pg-bar');
    if (from && from !== to) stores.hover.set(null);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || gesture.current) return;
    const target = e.target as HTMLElement;
    const el = target.closest<HTMLElement>('.pg-bar[data-bar]');
    if (!el) return;
    const mode = target.closest('[data-handle="end"]') ? 'end' : 'move';
    if (mode === 'move' && !el.hasAttribute('data-move')) return;
    const row = rowsByKey.get(el.dataset.bar!);
    const b = row ? bar(row) : null;
    const start = b ? b.start || b.end : null;
    const end = b ? b.end || b.start : null;
    const s = toDate(start);
    const en = toDate(end);
    if (!row || !start || !end || !s || !en) return;
    e.preventDefault();
    gesture.current = {
      row,
      el,
      mode,
      pointerId: e.pointerId,
      startX: e.clientX,
      startScroll: scrollRef.current?.scrollLeft ?? 0,
      left: el.offsetLeft,
      width: el.offsetWidth,
      dayW: dayWidth(timeline),
      start,
      end,
      spanDays: Math.round((en.getTime() - s.getTime()) / DAY_MS) + 1,
      days: 0,
      active: false,
    };

    const landing = (g: BarGesture<R>) => ({
      start: g.mode === 'move' ? shiftKey(g.start, g.days) : g.start,
      end: shiftKey(g.end, g.days),
    });
    const move = (ev: PointerEvent) => {
      const g = gesture.current;
      if (!g || ev.pointerId !== g.pointerId) return;
      const dx = ev.clientX - g.startX + ((scrollRef.current?.scrollLeft ?? 0) - g.startScroll);
      if (!g.active) {
        if (Math.abs(dx) < DRAG_THRESHOLD) return;
        g.active = true;
        stores.hover.set(null);
        document.body.classList.add('pg-dragging');
        g.el.classList.add('pg-bar-dragging');
      }
      let days = Math.round(dx / g.dayW);
      // The end never crosses the start: a one-day bar is the shortest.
      if (g.mode === 'end') days = Math.max(days, 1 - g.spanDays);
      g.days = days;
      if (g.mode === 'move') g.el.style.left = `${g.left + days * g.dayW}px`;
      else g.el.style.width = `${Math.max(g.dayW, g.width + days * g.dayW)}px`;
      const to = landing(g);
      stores.drag.set({
        rect: rectOf(g.el),
        text:
          g.mode === 'move'
            ? `${formatDMY(to.start)} – ${formatDMY(to.end)}`
            : `Bitiş ${formatDMY(to.end)}`,
      });
    };
    const finish = (commit: boolean) => {
      const g = gesture.current;
      gesture.current = null;
      stopGesture.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', onKey, true);
      stores.drag.set(null);
      document.body.classList.remove('pg-dragging');
      if (!g) return;
      // Back where React drew it; an accepted change redraws it from the row.
      g.el.classList.remove('pg-bar-dragging');
      g.el.style.left = `${g.left}px`;
      g.el.style.width = `${g.width}px`;
      if (!commit || !g.active || !g.days) return;
      ctx.barChange(g.row, { mode: g.mode, ...landing(g), days: g.days });
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      finish(false);
    };
    stopGesture.current = cancel;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', onKey, true);
  };

  // Ctrl/⌘ + wheel over the timeline zooms. Native and non-passive: React's
  // wheel listener cannot preventDefault.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !interactive) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      if (!(e.target as HTMLElement).closest('.pg-row-time, .pg-header-time')) return;
      e.preventDefault();
      const p = latest.current;
      if (p.onZoomStep) {
        p.onZoomStep(e.deltaY < 0 ? 1 : -1);
        return;
      }
      const current = p.zoom ?? 'week';
      const at = ZOOM_ORDER.indexOf(current);
      const next =
        ZOOM_ORDER[Math.min(ZOOM_ORDER.length - 1, Math.max(0, at + (e.deltaY < 0 ? 1 : -1)))];
      if (next && next !== current) p.onZoomChange?.(next);
    };
    host.addEventListener('wheel', onWheel, { passive: false });
    return () => host.removeEventListener('wheel', onWheel);
  }, [interactive]);

  // Dragging the grip re-sizes the frozen column block, live: the CSS
  // variable moves under the pointer and React hears the final width.
  const onGripDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const host = hostRef.current;
    if (!host) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = latest.current.gridWidth ?? 560;
    const maxW = latest.current.maxGridWidth ?? 1100;
    let width = startW;
    document.body.classList.add('pg-resizing');
    const move = (ev: PointerEvent) => {
      width = Math.max(260, Math.min(maxW, startW + (ev.clientX - startX)));
      host.style.setProperty('--pg-grid-w', `${width}px`);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('pg-resizing');
      latest.current.onGridWidthChange?.(width);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }, []);

  // Dragging a column's edge: the column's variable and the frozen pane's
  // width move under the pointer; the page hears the final width.
  const onColumnResizeDown = useCallback(
    (e: ReactPointerEvent<HTMLSpanElement>, field: string) => {
      const host = hostRef.current;
      const cell = (e.currentTarget as HTMLElement).parentElement;
      if (!host || !cell) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startW = cell.getBoundingClientRect().width;
      const startGrid = latest.current.gridWidth ?? 560;
      const min = latest.current.minColumnWidth ?? 48;
      const name = colVar(field);
      let width = startW;
      document.body.classList.add('pg-resizing');
      const move = (ev: PointerEvent) => {
        width = Math.max(min, Math.round(startW + (ev.clientX - startX)));
        host.style.setProperty(name, `${width}px`);
        host.style.setProperty('--pg-grid-w', `${startGrid + (width - startW)}px`);
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        document.body.classList.remove('pg-resizing');
        host.style.removeProperty(name);
        host.style.removeProperty('--pg-grid-w');
        if (Math.round(width) !== Math.round(startW)) latest.current.onColumnResize?.(field, width);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    },
    [],
  );
  const onColumnResizeReset = useCallback((field: string) => latest.current.onColumnResize?.(field, null), []);
  const resizable = !!props.onColumnResize;

  const todayX = timeline.xOf(toKey(effectiveToday));
  const style = {
    '--pg-grid-w': `${gridWidth}px`,
    '--pg-row-h': `${rowHeight}px`,
    '--pg-col-w': `${timeline.colWidth}px`,
    '--pg-time-w': `${timeline.width}px`,
    '--pg-nonwork-bg': nonWorkBg,
    '--pg-boundary-bg': boundaryBg,
  } as CSSProperties;

  let body: ReactNode;
  if (visible.length) {
    body = (
      <div
        ref={scrollRef}
        className="pg-scroll"
        data-grid-scroll
        onScroll={interactive ? onScroll : undefined}
      >
        <div className="pg-canvas">
          <GridHeader
            columns={columns}
            timeline={timeline}
            todayX={todayX}
            allCollapsed={allCollapsed}
            interactive={interactive}
            labels={labels}
            headerActions={headerActions}
            onToggleAll={toggleAll}
            onGripDown={onGripDown}
            onColumnResizeDown={resizable ? onColumnResizeDown : undefined}
            onColumnResizeReset={resizable ? onColumnResizeReset : undefined}
          />
          <div
            className="pg-rows"
            onPointerDown={interactive ? onPointerDown : undefined}
            onPointerOver={interactive ? onPointerOver : undefined}
            onPointerOut={interactive ? onPointerOut : undefined}
          >
            {/* Painted before the rows, so the frozen columns cover it and
                the bars sit on top of it. */}
            <div className="pg-bg" aria-hidden>
              <LinkLayer
                paths={linkPaths}
                width={timeline.width}
                height={visible.length * rowHeight}
              />
              {todayX === null ? null : (
                <div
                  className="pg-today"
                  style={{ left: `calc(var(--pg-grid-w) + ${todayX}px)` }}
                />
              )}
            </div>
            {visible.map((row) => (
              <GridRow
                key={row.key}
                row={row}
                columns={columns}
                timeline={timeline}
                isCellEditable={isCellEditable}
                rowClassName={rowClassName}
                actions={actions}
                bar={bar}
                target={target}
                barEditing={barEditing}
                ctx={ctx}
                interactive={interactive}
                labels={labels}
              />
            ))}
          </div>
        </div>
      </div>
    );
  } else if (loading) {
    body = (
      <div className="pg-skeleton" role="status" aria-label="Plan yükleniyor">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="pg-skeleton-row">
            <span className="pg-skeleton-cell" style={{ width: `${18 + ((i * 17) % 12)}%` }} />
            <span
              className="pg-skeleton-bar"
              style={{ marginLeft: `${6 + ((i * 23) % 30)}%`, width: `${10 + ((i * 13) % 20)}%` }}
            />
          </div>
        ))}
      </div>
    );
  } else {
    body = (
      <div className="pg-empty">
        <span className="pg-empty-icon" aria-hidden>
          <i className="fas fa-chart-gantt" />
        </span>
        <div className="pg-empty-text">{emptyText}</div>
      </div>
    );
  }

  return (
    <div ref={hostRef} className={className ? `pg ${className}` : 'pg'} style={style}>
      {body}
      {interactive ? (
        <HoverCard
          hover={stores.hover}
          drag={stores.drag}
          rowsByKey={rowsByKey}
          bar={bar}
          tooltip={tooltip}
          progressLabel={labels.progress}
        />
      ) : null}
    </div>
  );
}
