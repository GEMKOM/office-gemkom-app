import { fireEvent, screen, within } from '@testing-library/react';
import type { PieceCountLine } from '@/api/warehouse/counts';
import { renderWithProviders } from '@/test/render';
import { SheetCodes } from './SheetCodes';

const CODES = ['S27-00001', 'S27-00002', 'S27-00003', 'S27-00004'];

const line = (over: Partial<PieceCountLine>): PieceCountLine => ({
  id: 1,
  item: 10,
  item_code: '0100 0000 0010 000 000',
  item_name: '10 mm ST 37-2 SAC',
  kind: 'plate',
  piece: null,
  piece_code: null,
  code: '',
  location: 8,
  location_code: 'S-01',
  sheet: 21,
  sheet_number: 1,
  auto_zero: false,
  width_mm: '1000',
  length_mm: '2000',
  shape: 'rectangle',
  area_m2: null,
  job_no: '',
  counted_quantity: 1,
  counted_at: null,
  counted_by_name: 'Depo',
  recount: false,
  system_quantity: null,
  difference: null,
  over_limit: null,
  unit_kg: null,
  counted_kg: null,
  heat_number: 'H-7',
  certificate_no: '',
  note: '',
  result_piece: null,
  ...over,
});

// One reserved code typed in, and one sheet that had its own code (not the föy's).
const LINES = [
  line({ id: 5, code: 'S27-00002' }),
  line({ id: 6, piece: 3, piece_code: 'S26-00450' }),
];

it('shows how many of the föy codes are used, free ones to pick and used ones to open', () => {
  const onPick = vi.fn();
  const onOpen = vi.fn();
  renderWithProviders(
    <SheetCodes codes={CODES} lines={LINES} picked="S27-00003" onPick={onPick} onOpen={onOpen} />,
  );
  expect(screen.getByTestId('sheet-codes-used')).toHaveTextContent('1 / 4 kod kullanıldı');
  const list = screen.getByRole('list', { name: 'Föyün kodları' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(4);

  // The used code: greyed with its sheet's size; a click opens its line.
  const used = within(list).getByRole('button', { name: 'S27-00002 kullanıldı, satırı düzelt' });
  expect(used).toHaveTextContent('1000 × 2000 mm');
  fireEvent.click(used);
  expect(onOpen).toHaveBeenCalledWith(LINES[0]);

  // The code now in Kod is marked; a free one is written into Kod.
  const picked = within(list).getByRole('button', { name: 'S27-00003 boş, Kod alanına yaz' });
  expect(picked).toHaveAttribute('aria-pressed', 'true');
  expect(picked).toHaveTextContent('Kod alanında');
  fireEvent.click(within(list).getByRole('button', { name: 'S27-00001 boş, Kod alanına yaz' }));
  expect(onPick).toHaveBeenCalledWith('S27-00001');

  // Only the free ones, then only the used ones.
  fireEvent.click(screen.getByText('Kullanılmayan (3)'));
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((li) => li.textContent?.slice(0, 9)),
  ).toEqual(['S27-00001', 'S27-00003', 'S27-00004']);
  fireEvent.click(screen.getByText('Kullanılan (1)'));
  expect(within(list).getAllByRole('listitem')).toHaveLength(1);
});

it('is read only without handlers, and says when every code is typed in', () => {
  renderWithProviders(
    <SheetCodes
      codes={['S27-00001', 'S27-00002']}
      lines={[line({ id: 5, code: 'S27-00001' }), line({ id: 7, code: 'S27-00002' })]}
    />,
  );
  expect(screen.getByTestId('sheet-codes-used')).toHaveTextContent('2 / 2 kod kullanıldı');
  expect(screen.getByText('Föyün bütün kodları girildi.')).toBeInTheDocument();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  expect(screen.getByLabelText('S27-00001 kullanıldı')).toBeInTheDocument();
});
