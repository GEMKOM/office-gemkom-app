import { MantineProvider } from '@mantine/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { theme } from '@/theme';
import { GridColumnPicker } from './GridColumnPicker';

const COLUMNS = [
  { field: 'name', label: 'Ad', always: true },
  { field: 'start', label: 'Başlangıç' },
  { field: 'note', label: 'Not' },
];

function renderPicker(props: Partial<Parameters<typeof GridColumnPicker>[0]> = {}) {
  const onChange = vi.fn();
  render(
    <MantineProvider theme={theme}>
      <GridColumnPicker
        columns={COLUMNS}
        visible={['name', 'start', 'note']}
        onChange={onChange}
        {...props}
      />
    </MantineProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Sütunları seç' }));
  return onChange;
}

describe('GridColumnPicker', () => {
  it('hides a column and keeps the locked one', async () => {
    const onChange = renderPicker();
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    expect(boxes[0]).toBeDisabled();
    fireEvent.click(boxes[1]!);
    expect(onChange).toHaveBeenCalledWith(['name', 'note']);
  });

  it('offers to reset widths only when given', async () => {
    const onReset = vi.fn();
    renderPicker({ onResetWidths: onReset });
    fireEvent.click(await screen.findByRole('button', { name: /Genişlikleri sıfırla/ }));
    expect(onReset).toHaveBeenCalled();
  });
});
