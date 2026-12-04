import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { SizedQuantity } from './SizedQuantity';

it('shows the pieces on top and the total small under them', () => {
  renderWithProviders(
    <SizedQuantity
      sizeParts={{ pieces: '3 adet × 0,05 m', total: 'toplam 0,15 m · 2,3 kg' }}
      quantity="0.150"
      unit="metre"
    />,
  );
  const pieces = screen.getByText('3 adet × 0,05 m');
  const total = screen.getByText('toplam 0,15 m · 2,3 kg');
  expect(pieces.compareDocumentPosition(total) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // The parts replace the figure in the card's unit.
  expect(screen.queryByText(/metre/)).not.toBeInTheDocument();
});

it('leaves the total out when the backend sends none', () => {
  renderWithProviders(<SizedQuantity sizeParts={{ pieces: '2 adet × 1500×6000 mm', total: '' }} />);
  expect(screen.getByTestId('sized-quantity')).toHaveTextContent(/^2 adet × 1500×6000 mm$/);
});

it('falls back to the quantity and unit without size_parts (older backend, unsized line)', () => {
  const { rerender } = renderWithProviders(<SizedQuantity quantity="3.000" unit="metre" />);
  expect(screen.getByText('3 metre')).toBeInTheDocument();
  expect(screen.queryByTestId('sized-quantity')).not.toBeInTheDocument();
  rerender(<SizedQuantity sizeParts={null} quantity="1234.5" />);
  expect(screen.getByText('1.234,5')).toBeInTheDocument();
});
