import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { selfStartRevision } from '@/api/projects/design';
import type { DepartmentTask } from '@/api/projects/departmentTasks';
import { pickShape as pickOption } from '@/test/plateShape';
import { renderWithProviders } from '@/test/render';
import { DepartmentTasksContext, type DepartmentTasksContextValue } from '../context';
import { SelfStartRevisionDialog } from './ReleaseDialogs';

vi.mock('@/api/projects/design', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/projects/design')>()),
  selfStartRevision: vi.fn(),
}));

const refreshRow = vi.fn();
const onClose = vi.fn();

beforeEach(() => {
  vi.mocked(selfStartRevision).mockReset();
  refreshRow.mockReset();
  onClose.mockReset();
  // Mantine's autosizing textarea asks for the fonts; jsdom has none.
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { addEventListener: () => {}, removeEventListener: () => {} },
  });
});

function renderDialog() {
  return renderWithProviders(
    <DepartmentTasksContext.Provider
      value={{ refreshRow } as unknown as DepartmentTasksContextValue}
    >
      <SelfStartRevisionDialog
        task={{ id: 1, current_release_id: 40 } as unknown as DepartmentTask}
        onClose={onClose}
      />
    </DepartmentTasksContext.Provider>,
  );
}

it('stays open when the revision could not be started, so nothing is typed twice', async () => {
  vi.mocked(selfStartRevision)
    .mockRejectedValueOnce(new Error('500'))
    .mockResolvedValueOnce(undefined);
  renderDialog();
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText(/Revizyon Nedeni/), {
    target: { value: 'Flanş ölçüsü değişti' },
  });
  await pickOption(dialog, 'Neden Türü', 'Müşteri değişikliği');
  await pickOption(dialog, 'Önem Derecesi', 'Orta');

  fireEvent.click(within(dialog).getByRole('button', { name: 'Evet, Başlat' }));
  await waitFor(() => expect(selfStartRevision).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(within(dialog).getByRole('button', { name: 'Evet, Başlat' })).toBeEnabled(),
  );
  // Failed: the window and what was typed are still there.
  expect(onClose).not.toHaveBeenCalled();
  expect(within(dialog).getByLabelText(/Revizyon Nedeni/)).toHaveValue('Flanş ölçüsü değişti');

  // The second try goes through and closes it.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Evet, Başlat' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(vi.mocked(selfStartRevision).mock.calls[1]).toEqual([
    40,
    { reason: 'Flanş ölçüsü değişti', cause: 'customer_change', severity: 'medium' },
  ]);
  expect(refreshRow).toHaveBeenCalledWith(1);
});
