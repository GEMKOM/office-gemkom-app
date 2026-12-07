import { pieceSizeLabel, piecesParts, shareSizeParts, sizePartsText } from './sizeParts';

const BAR = {
  size_parts: { pieces: '4 adet × 0,05 m', total: 'toplam 0,2 m · 3 kg' },
  piece_length_mm: '50.00',
  piece_quantity: '0.050',
};
const PLATE = {
  size_parts: { pieces: '4 adet × 1500×6000 mm', total: 'toplam 2.826 kg' },
  piece_width_mm: '1500.0',
  piece_length_mm: '6000.0',
  piece_quantity: '706.500',
};

it('names one piece: plates in mm, bars in metres', () => {
  expect(pieceSizeLabel(PLATE)).toBe('1500×6000 mm');
  expect(pieceSizeLabel(BAR)).toBe('0,05 m');
  expect(pieceSizeLabel({ piece_length_mm: null })).toBeNull();
});

it('builds pieces-first parts', () => {
  expect(piecesParts(3, '0,05 m', 0.15, 'metre')).toEqual({
    pieces: '3 adet × 0,05 m',
    total: 'toplam 0,15 metre',
  });
});

it("gives the line's own parts when the share is all of it", () => {
  expect(shareSizeParts(BAR, '0.200', { lineQuantity: '0.200', unit: 'metre' })).toBe(
    BAR.size_parts,
  );
});

it('counts a share in whole pieces', () => {
  expect(shareSizeParts(BAR, '0.150', { lineQuantity: '0.200', unit: 'metre' })).toEqual({
    pieces: '3 adet × 0,05 m',
    total: 'toplam 0,15 metre',
  });
  expect(shareSizeParts(PLATE, '1413', { lineQuantity: '2826', unit: 'kg' })).toEqual({
    pieces: '2 adet × 1500×6000 mm',
    total: 'toplam 1.413 kg',
  });
});

it('gives nothing for a share that is not whole pieces, nothing, or an older backend', () => {
  expect(shareSizeParts(BAR, '0.125', { lineQuantity: '0.200', unit: 'metre' })).toBeNull();
  expect(shareSizeParts(BAR, '0', { lineQuantity: '0.200', unit: 'metre' })).toBeNull();
  expect(
    shareSizeParts({ ...BAR, size_parts: undefined }, '0.200', {
      lineQuantity: '0.200',
      unit: 'metre',
    }),
  ).toBeNull();
  expect(
    shareSizeParts({ ...BAR, piece_quantity: null }, '0.150', {
      lineQuantity: '0.200',
      unit: 'metre',
    }),
  ).toBeNull();
});

it('writes the parts as one text for exports', () => {
  expect(sizePartsText(BAR.size_parts)).toBe('4 adet × 0,05 m (toplam 0,2 m · 3 kg)');
  expect(sizePartsText({ pieces: '0,05 m boy', total: '' })).toBe('0,05 m boy');
  expect(sizePartsText(null)).toBe('');
});
