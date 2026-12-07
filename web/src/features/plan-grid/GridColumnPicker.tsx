// The planning grid's column picker: the table-columns button at the right end
// of the frozen header (PlanningGrid's headerActions). İmalat Planlama and the
// offer plan use it; each page keeps its own choice.
import { Checkbox, Popover } from '@mantine/core';

export interface PickerColumn {
  field: string;
  label: string;
  /** Cannot be hidden (the name column). */
  always?: boolean;
}

export interface GridColumnPickerProps {
  columns: readonly PickerColumn[];
  /** The fields shown, in any order; the list's own order is kept. */
  visible: readonly string[];
  onChange: (fields: string[]) => void;
  /** Shown when given: puts every column back to its own width. */
  onResetWidths?: () => void;
  labels?: { button: string; heading: string; always: string; resetWidths: string };
}

const TR_LABELS = {
  button: 'Sütunları seç',
  heading: 'Sütunlar',
  always: 'Her zaman açık',
  resetWidths: 'Genişlikleri sıfırla',
};

export const EN_PICKER_LABELS = {
  button: 'Choose columns',
  heading: 'Columns',
  always: 'Always shown',
  resetWidths: 'Reset widths',
};

export function GridColumnPicker({
  columns,
  visible,
  onChange,
  onResetWidths,
  labels = TR_LABELS,
}: GridColumnPickerProps) {
  const active = new Set(visible);
  return (
    <Popover position="bottom-end" shadow="md" withinPortal>
      <Popover.Target>
        <button
          type="button"
          className="pg-action-btn pg-columns-btn"
          title={labels.button}
          aria-label={labels.button}
        >
          <i className="fas fa-table-columns" />
        </button>
      </Popover.Target>
      <Popover.Dropdown p={5}>
        <div className="pg-picker-head">{labels.heading}</div>
        {columns.map((c) => (
          <label key={c.field} className="pg-picker-item">
            <Checkbox
              size="xs"
              color="#8b0000"
              checked={c.always || active.has(c.field)}
              disabled={c.always}
              onChange={(e) => {
                const next = new Set(active);
                columns.forEach((col) => col.always && next.add(col.field));
                if (e.currentTarget.checked) next.add(c.field);
                else next.delete(c.field);
                onChange(columns.filter((col) => next.has(col.field)).map((col) => col.field));
              }}
            />
            <span>{c.label}</span>
            {c.always ? <i className="fas fa-lock pg-picker-lock" title={labels.always} /> : null}
          </label>
        ))}
        {onResetWidths ? (
          <button type="button" className="pg-picker-reset" onClick={onResetWidths}>
            <i className="fas fa-arrows-left-right" /> {labels.resetWidths}
          </button>
        ) : null}
      </Popover.Dropdown>
    </Popover>
  );
}
