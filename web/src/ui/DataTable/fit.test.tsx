import { fireEvent, screen, within } from '@testing-library/react';
import { Table } from '@mantine/core';
import { renderWithProviders } from '@/test/render';
import { resetColumnLayoutStore } from './columnLayout';
import { DataTable } from './DataTable';
import type { DataTableColumn } from './types';

// Fitting a table to the screen: clipped cells, columns that start hidden on a
// narrow screen, and the Sütunlar menu that shows them again.

interface Part {
  id: number;
  name: string;
  note: string;
  weight: number;
}

const parts: Part[] = [
  { id: 1, name: 'Flanş', note: 'Sertleştirme sonrası taşlama yapılacak', weight: 12 },
  { id: 2, name: 'Mil', note: '', weight: 3 },
];

const getRowId = (row: Part) => String(row.id);

const realMatchMedia = window.matchMedia;

/** A viewport `width` px wide, as far as `(max-width: …)` queries go. */
function viewport(width: number) {
  window.matchMedia = ((query: string) => {
    const max = /max-width:\s*([\d.]+)px/.exec(query);
    return {
      matches: max ? width <= Number(max[1]) : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    };
  }) as typeof window.matchMedia;
}

function headers() {
  return screen.getAllByRole('columnheader').map((th) => th.textContent);
}

afterEach(() => {
  window.matchMedia = realMatchMedia;
  localStorage.clear();
  resetColumnLayoutStore();
});

describe('DataTable maxWidth', () => {
  const columns: DataTableColumn<Part>[] = [
    { key: 'name', header: 'Ad' },
    { key: 'note', header: 'Not', maxWidth: 120 },
  ];

  it('clips the cell to the width and titles it on hover only when cut', () => {
    renderWithProviders(<DataTable data={parts} columns={columns} getRowId={getRowId} />);
    const clip = screen.getByText('Sertleştirme sonrası taşlama yapılacak');
    expect(clip).toHaveStyle({ maxWidth: '120px' });

    // jsdom has no layout: say the text is wider than its box.
    Object.defineProperty(clip, 'scrollWidth', { configurable: true, value: 300 });
    Object.defineProperty(clip, 'clientWidth', { configurable: true, value: 120 });
    fireEvent.mouseEnter(clip);
    expect(clip).toHaveAttribute('title', 'Sertleştirme sonrası taşlama yapılacak');

    Object.defineProperty(clip, 'scrollWidth', { configurable: true, value: 100 });
    fireEvent.mouseEnter(clip);
    expect(clip).not.toHaveAttribute('title');
  });

  it('uses cellTitle for the hover text', () => {
    renderWithProviders(
      <DataTable
        data={parts}
        columns={[
          { key: 'name', header: 'Ad', maxWidth: 60, cellTitle: (row) => `#${row.id} ${row.name}` },
        ]}
        getRowId={getRowId}
      />,
    );
    const clip = screen.getByText('Flanş');
    Object.defineProperty(clip, 'scrollWidth', { configurable: true, value: 90 });
    Object.defineProperty(clip, 'clientWidth', { configurable: true, value: 60 });
    fireEvent.mouseEnter(clip);
    expect(clip).toHaveAttribute('title', '#1 Flanş');
  });

  it('sizes the header by minWidth', () => {
    renderWithProviders(
      <DataTable
        data={parts}
        columns={[{ key: 'name', header: 'Ad', minWidth: 90 }]}
        getRowId={getRowId}
      />,
    );
    expect(screen.getByRole('columnheader', { name: 'Ad' })).toHaveStyle({ minWidth: '90px' });
  });
});

describe('DataTable hideBelow and the Sütunlar menu', () => {
  const columns: DataTableColumn<Part>[] = [
    { key: 'name', header: 'Ad' },
    { key: 'note', header: 'Not' },
    { key: 'weight', header: 'Ağırlık', hideBelow: 1600 },
  ];

  it('shows every column on a wide screen', () => {
    viewport(1920);
    renderWithProviders(<DataTable data={parts} columns={columns} getRowId={getRowId} />);
    expect(headers()).toEqual(['Ad', 'Not', 'Ağırlık']);
    expect(screen.getByRole('button', { name: 'Sütunlar' })).toBeInTheDocument();
  });

  it('starts the column hidden on a narrow screen and the menu brings it back', async () => {
    viewport(1440);
    const footer = vi.fn(({ columns: shown }: { columns: readonly DataTableColumn<Part>[] }) => (
      <Table.Tr>
        {shown.map((c) => (
          <Table.Td key={c.key}>{c.key}</Table.Td>
        ))}
      </Table.Tr>
    ));
    renderWithProviders(
      <DataTable data={parts} columns={columns} getRowId={getRowId} footer={footer} />,
    );
    expect(headers()).toEqual(['Ad', 'Not']);
    expect(screen.queryByText('12')).not.toBeInTheDocument();
    // The footer lines up with the columns on screen.
    expect(footer.mock.lastCall?.[0].columns.map((c) => c.key)).toEqual(['name', 'note']);

    fireEvent.click(screen.getByRole('button', { name: 'Sütunlar (1 gizli)' }));
    const item = await screen.findByRole('checkbox', { name: 'Ağırlık' });
    expect(item).not.toBeChecked();
    fireEvent.click(item);
    expect(headers()).toEqual(['Ad', 'Not', 'Ağırlık']);
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sütunlar' })).toBeInTheDocument();
    expect(footer.mock.lastCall?.[0].columns.map((c) => c.key)).toEqual(['name', 'note', 'weight']);

    // Any column can be hidden; Varsayılana dön goes back to the screen's default.
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Not' }));
    expect(headers()).toEqual(['Ad', 'Ağırlık']);
    fireEvent.click(await screen.findByRole('button', { name: 'Varsayılana dön' }));
    expect(headers()).toEqual(['Ad', 'Not']);
  });

  it('keeps the last column on screen', async () => {
    viewport(1920);
    renderWithProviders(
      <DataTable
        data={parts}
        columns={[{ key: 'name', header: 'Ad' }]}
        getRowId={getRowId}
        columnsKey="test-parts"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sütunlar' }));
    const menu = await screen.findByRole('group', { name: 'Görünen sütunlar' });
    expect(await within(menu).findByRole('checkbox', { name: 'Ad' })).toBeDisabled();
  });

  it('remembers the choices under columnsKey', async () => {
    viewport(1440);
    const { unmount } = renderWithProviders(
      <DataTable data={parts} columns={columns} getRowId={getRowId} columnsKey="test-parts" />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sütunlar (1 gizli)' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Ağırlık' }));
    unmount();

    renderWithProviders(
      <DataTable data={parts} columns={columns} getRowId={getRowId} columnsKey="test-parts" />,
    );
    expect(headers()).toEqual(['Ad', 'Not', 'Ağırlık']);
  });

  it('has no menu when no column can start hidden and there is no columnsKey', () => {
    renderWithProviders(
      <DataTable
        data={parts}
        columns={[{ key: 'name', header: 'Ad' }]}
        getRowId={getRowId}
        title="Parçalar"
      />,
    );
    expect(screen.queryByRole('button', { name: /Sütunlar/ })).not.toBeInTheDocument();
  });

  it('reorders columns with the arrows and remembers the order', async () => {
    viewport(1920);
    const { unmount } = renderWithProviders(
      <DataTable data={parts} columns={columns} getRowId={getRowId} columnsKey="test-parts" />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sütunlar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ağırlık sütununu yukarı taşı' }));
    expect(headers()).toEqual(['Ad', 'Ağırlık', 'Not']);
    fireEvent.click(screen.getByRole('button', { name: 'Ad sütununu aşağı taşı' }));
    expect(headers()).toEqual(['Ağırlık', 'Ad', 'Not']);
    // The first column cannot go further up.
    expect(screen.getByRole('button', { name: 'Ağırlık sütununu yukarı taşı' })).toBeDisabled();
    // Hiding keeps the order.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ad' }));
    expect(headers()).toEqual(['Ağırlık', 'Not']);
    unmount();

    renderWithProviders(
      <DataTable data={parts} columns={columns} getRowId={getRowId} columnsKey="test-parts" />,
    );
    expect(headers()).toEqual(['Ağırlık', 'Not']);
    fireEvent.click(screen.getByRole('button', { name: 'Sütunlar (1 gizli)' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Varsayılana dön' }));
    expect(headers()).toEqual(['Ad', 'Not', 'Ağırlık']);
  });

  it('keeps visibility-only choices saved by the old menu', () => {
    viewport(1920);
    localStorage.setItem('gk.tableColumns.test-parts', JSON.stringify({ note: false }));
    renderWithProviders(
      <DataTable data={parts} columns={columns} getRowId={getRowId} columnsKey="test-parts" />,
    );
    expect(headers()).toEqual(['Ad', 'Ağırlık']);
  });

  it('offers no ordering without a columnsKey', async () => {
    viewport(1440);
    renderWithProviders(<DataTable data={parts} columns={columns} getRowId={getRowId} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sütunlar (1 gizli)' }));
    await screen.findByRole('checkbox', { name: 'Ağırlık' });
    expect(screen.queryByRole('button', { name: /sütununu yukarı taşı/ })).not.toBeInTheDocument();
  });
});

describe('DataTable column resizing', () => {
  const columns: DataTableColumn<Part>[] = [
    { key: 'name', header: 'Ad' },
    { key: 'note', header: 'Not' },
    { key: 'weight', header: 'Ağırlık' },
  ];

  const handle = (label: string) =>
    document.querySelector<HTMLElement>(`[data-resize-handle="${label}"]`)!;
  const header = (name: string) => screen.getByRole('columnheader', { name });

  function drag(label: string, by: number) {
    const el = handle(label);
    fireEvent.pointerDown(el, { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(el, { clientX: 100 + by, pointerId: 1 });
    fireEvent.pointerUp(el, { clientX: 100 + by, pointerId: 1 });
  }

  // jsdom lays nothing out: a header measures 0 px, so a drag starts at the
  // narrowest width, 40 px.
  beforeEach(() => viewport(1920));

  it('every table can drag a column to a width, even without a columnsKey', () => {
    renderWithProviders(<DataTable data={parts} columns={columns} getRowId={getRowId} />);
    drag('Not', 180);
    expect(header('Not')).toHaveStyle({ width: '220px', minWidth: '220px', maxWidth: '220px' });
    // Longer text ends in "…" inside the narrower cell.
    expect(screen.getByText('Sertleştirme sonrası taşlama yapılacak').closest('div')).toHaveStyle({
      maxWidth: '204px',
    });
    // Double-click goes back to the column's own width.
    fireEvent.doubleClick(handle('Not'));
    expect(header('Not').style.maxWidth).toBe('');
  });

  it('remembers widths under columnsKey and keeps them through other changes', async () => {
    const { unmount } = renderWithProviders(
      <DataTable data={parts} columns={columns} getRowId={getRowId} columnsKey="test-parts" />,
    );
    drag('Ağırlık', 50);
    expect(header('Ağırlık')).toHaveStyle({ width: '90px' });
    fireEvent.click(screen.getByRole('button', { name: 'Sütunlar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ağırlık sütununu yukarı taşı' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ad' }));
    expect(headers()).toEqual(['Ağırlık', 'Not']);
    expect(header('Ağırlık')).toHaveStyle({ width: '90px' });
    unmount();

    renderWithProviders(
      <DataTable data={parts} columns={columns} getRowId={getRowId} columnsKey="test-parts" />,
    );
    expect(headers()).toEqual(['Ağırlık', 'Not']);
    expect(header('Ağırlık')).toHaveStyle({ width: '90px' });
    // Varsayılana dön clears widths too.
    fireEvent.click(screen.getByRole('button', { name: 'Sütunlar (1 gizli)' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Varsayılana dön' }));
    expect(headers()).toEqual(['Ad', 'Not', 'Ağırlık']);
    expect(header('Ağırlık').style.width).toBe('');
  });

  it('a click without moving changes nothing', () => {
    renderWithProviders(
      <DataTable data={parts} columns={columns} getRowId={getRowId} columnsKey="test-parts" />,
    );
    drag('Ad', 0);
    expect(header('Ad').style.width).toBe('');
    expect(localStorage.getItem('gk.tableLayouts.anon')).toBeNull();
  });
});
