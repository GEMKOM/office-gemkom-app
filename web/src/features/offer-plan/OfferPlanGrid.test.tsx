import { MantineProvider } from '@mantine/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { theme } from '@/theme';
import { NO_COLUMN_PREFS, OfferPlanGrid, type PlanColumnPrefs } from './OfferPlanGrid';
import type { OfferPlanTask } from './types';

const PLAN: OfferPlanTask[] = [
  {
    key: 'p1',
    parent_key: null,
    kind: 'phase',
    name: 'Tasarım',
    start_date: null,
    end_date: null,
    responsible: '',
    note: '',
  },
  {
    key: 'a',
    parent_key: 'p1',
    kind: 'task',
    name: 'Dizayn',
    start_date: '2027-01-04',
    end_date: '2027-01-08',
    responsible: 'GEMKOM',
    note: '',
  },
  {
    key: 'b',
    parent_key: 'p1',
    kind: 'milestone',
    name: 'Müşteri onayı',
    start_date: '2027-01-11',
    end_date: '2027-01-11',
    responsible: '',
    note: '',
  },
];

function Harness({
  onChange,
  lang,
}: {
  onChange?: (t: OfferPlanTask[]) => void;
  lang?: 'tr' | 'en';
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  return (
    <OfferPlanGrid
      tasks={PLAN}
      zoom="week"
      collapsed={collapsed}
      onCollapsedChange={setCollapsed}
      onChange={onChange}
      lang={lang}
      deliveryDate="2027-02-01"
      hostWidth={1800}
    />
  );
}

const cell = (c: HTMLElement, key: string, field: string) =>
  c.querySelector<HTMLElement>(`.pg-row[data-row="${key}"] [data-field="${field}"]`)!;

describe('OfferPlanGrid', () => {
  it('draws phases as groups over their lines, with derived dates and working days', () => {
    const { container } = render(<Harness />);
    expect(container.querySelector('.pg-row[data-row="p1"]')).toHaveClass('pg-row-group');
    expect(container.querySelector('.pg-row[data-row="b"]')).toHaveClass('op-row-milestone');
    expect(cell(container, 'p1', 'start')).toHaveTextContent('04.01.2027');
    expect(cell(container, 'p1', 'end')).toHaveTextContent('11.01.2027');
    expect(cell(container, 'a', 'wd')).toHaveTextContent('5 ig');
    // The requested delivery is tagged once, on the first row.
    expect(container.querySelectorAll('.pg-target-tag')).toHaveLength(1);
    // Phase brackets print their end date too.
    expect(container.querySelector('.pg-row[data-row="p1"] .pg-bar-end')).toHaveTextContent(
      '11.01',
    );
  });

  it('is read-only and drops unused columns on the customer copy', () => {
    const { container } = render(<Harness lang="en" />);
    expect(container.querySelector('[data-field="kind"]')).toBeNull();
    expect(container.querySelector('[data-field="note"]')).toBeNull();
    expect(container).toHaveTextContent('Owner');
    fireEvent.click(cell(container, 'a', 'name'));
    expect(cell(container, 'a', 'name').querySelector('input')).toBeNull();
  });

  it('edits a cell and keeps the length when the start moves', () => {
    const onChange = vi.fn();
    const { container } = render(<Harness onChange={onChange} />);
    fireEvent.click(cell(container, 'a', 'name'));
    const input = cell(container, 'a', 'name').querySelector('input')!;
    fireEvent.change(input, { target: { value: 'Detay tasarım' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange.mock.lastCall![0][1]).toMatchObject({ key: 'a', name: 'Detay tasarım' });

    fireEvent.click(cell(container, 'a', 'start'));
    const start = cell(container, 'a', 'start').querySelector('input')!;
    fireEvent.change(start, { target: { value: '11.01.2027' } });
    fireEvent.keyDown(start, { key: 'Enter' });
    expect(onChange.mock.lastCall![0][1]).toMatchObject({
      start_date: '2027-01-11',
      end_date: '2027-01-15',
    });

    // A phase's dates come from its lines.
    fireEvent.click(cell(container, 'p1', 'start'));
    expect(cell(container, 'p1', 'start').querySelector('input')).toBeNull();
  });

  it('adds, moves and deletes from the row buttons', () => {
    const onChange = vi.fn();
    const { container } = render(<Harness onChange={onChange} />);
    const button = (key: string, action: string) =>
      container.querySelector<HTMLButtonElement>(
        `.pg-row[data-row="${key}"] [data-pg-action="${action}"]`,
      )!;
    fireEvent.click(button('p1', 'add'));
    const added = onChange.mock.lastCall![0] as OfferPlanTask[];
    expect(added).toHaveLength(4);
    expect(added[3]).toMatchObject({ parent_key: 'p1', kind: 'task' });

    expect(button('a', 'up')).toBeDisabled();
    fireEvent.click(button('b', 'up'));
    expect((onChange.mock.lastCall![0] as OfferPlanTask[]).map((t) => t.key)).toEqual([
      'p1',
      'b',
      'a',
    ]);

    fireEvent.click(button('p1', 'delete'));
    expect(onChange.mock.lastCall![0]).toEqual([]);
  });

  describe('columns', () => {
    function ColumnsHarness({ onPrefs }: { onPrefs: (p: PlanColumnPrefs) => void }) {
      const [prefs, setPrefs] = useState<PlanColumnPrefs>(NO_COLUMN_PREFS);
      return (
        <MantineProvider theme={theme}>
          <OfferPlanGrid
            tasks={PLAN}
            zoom="week"
            collapsed={new Set()}
            onCollapsedChange={() => {}}
            hostWidth={1800}
            columnPrefs={prefs}
            onColumnPrefsChange={(p) => {
              onPrefs(p);
              setPrefs(p);
            }}
          />
        </MantineProvider>
      );
    }

    it('drops hidden columns and offers the picker', () => {
      const { container } = render(
        <MantineProvider theme={theme}>
          <OfferPlanGrid
            tasks={PLAN}
            zoom="week"
            collapsed={new Set()}
            onCollapsedChange={() => {}}
            hostWidth={1800}
            columnPrefs={{ hidden: ['responsible', 'name'], widths: {} }}
            onColumnPrefsChange={() => {}}
          />
        </MantineProvider>,
      );
      expect(container.querySelector('[data-field="responsible"]')).toBeNull();
      // The name column cannot be hidden.
      expect(container.querySelector('[data-field="name"]')).not.toBeNull();
      expect(screen.getByRole('button', { name: 'Sütunları seç' })).toBeInTheDocument();
    });

    it('resizes a column by dragging its edge, and a double-click resets it', () => {
      const onPrefs = vi.fn();
      const { container } = render(<ColumnsHarness onPrefs={onPrefs} />);
      const edges = container.querySelectorAll<HTMLElement>('.pg-header .pg-col-resize');
      expect(edges.length).toBeGreaterThan(0);
      const nameEdge = edges[0]!;
      fireEvent.pointerDown(nameEdge, { clientX: 100 });
      fireEvent.pointerMove(window, { clientX: 520 });
      fireEvent.pointerUp(window);
      expect(onPrefs).toHaveBeenLastCalledWith({ hidden: [], widths: { name: 420 } });
      expect(cell(container, 'a', 'name').style.width).toContain('420px');

      fireEvent.doubleClick(nameEdge);
      expect(onPrefs).toHaveBeenLastCalledWith({ hidden: [], widths: {} });
    });
  });
});

describe('OfferPlanGrid on a week-only link', () => {
  it('writes dates as calendar weeks, lengths in weeks, and drops excluded columns', () => {
    const { container } = render(
      <MantineProvider theme={theme}>
        <OfferPlanGrid
          tasks={PLAN}
          zoom="week"
          collapsed={new Set()}
          onCollapsedChange={() => {}}
          lang="en"
          dateMode="week"
          excludeFields={['responsible', 'end']}
          hostWidth={1800}
        />
      </MantineProvider>,
    );
    const text = container.textContent ?? '';
    expect(text).toContain("W1 '27");
    expect(text).toContain("W2 '27");
    expect(text).toContain('Weeks');
    expect(text).not.toContain('04.01.2027');
    expect(text).not.toContain('Owner');
    expect(text).not.toContain('GEMKOM');
    expect(screen.queryByText('End')).toBeNull();
  });
});
