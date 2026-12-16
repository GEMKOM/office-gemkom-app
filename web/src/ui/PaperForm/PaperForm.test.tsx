import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { PaperForm, PaperPrintCopy, usePaperPrint } from './PaperForm';

function Printable() {
  const { printing, print } = usePaperPrint('Form 1');
  return (
    <>
      <button onClick={print}>Yazdır</button>
      {printing ? (
        <PaperPrintCopy>
          <PaperForm org="GEMKOM · Test" title="Test Formu">
            <p>gövde</p>
          </PaperForm>
        </PaperPrintCopy>
      ) : null}
    </>
  );
}

// The print copy mounts just before printing, so its logo is still loading:
// printing then waits for it, or the paper comes out without the logo.
describe('usePaperPrint and the logo', () => {
  const complete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete')!;
  beforeEach(() => {
    Object.defineProperty(HTMLImageElement.prototype, 'complete', {
      configurable: true,
      get(this: HTMLImageElement) {
        return this.dataset.loaded === '1';
      },
    });
  });
  afterEach(() => {
    Object.defineProperty(HTMLImageElement.prototype, 'complete', complete);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const logo = () =>
    document.querySelector<HTMLImageElement>('div[class*="printRoot"] img[alt="GEMKOM"]')!;

  it('prints once the logo has loaded', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderWithProviders(<Printable />);
    fireEvent.click(screen.getByRole('button', { name: 'Yazdır' }));

    expect(logo()).toBeInTheDocument();
    expect(logo().getAttribute('src')).toMatch(/gemkom-logo/);
    await act(async () => {});
    expect(print).not.toHaveBeenCalled();
    expect(document.title).toBe('Form 1');

    logo().dataset.loaded = '1';
    fireEvent.load(logo());
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it('still prints when the logo fails to load', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderWithProviders(<Printable />);
    fireEvent.click(screen.getByRole('button', { name: 'Yazdır' }));
    fireEvent.error(logo());
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it('does not wait for a slow logo for ever', async () => {
    vi.useFakeTimers();
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderWithProviders(<Printable />);
    fireEvent.click(screen.getByRole('button', { name: 'Yazdır' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2900);
    });
    expect(print).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(print).toHaveBeenCalledTimes(1);
  });
});
