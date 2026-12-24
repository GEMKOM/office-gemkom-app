import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// How long findBy... and waitFor keep looking (1 s by default): a busy build
// machine needs more, and a passing test never waits it out.
configure({ asyncUtilTimeout: 5_000 });

// Tests that opt into the node environment (vite/*.test.ts) have no window.
if (typeof window !== 'undefined') {
  // Mantine reads these on mount; jsdom does not implement them.
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });

  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  window.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;

  // jsdom never loads images, so an <img> would stay incomplete for ever;
  // printing waits for its images. Tests that need a loading image override
  // `complete` on that element.
  Object.defineProperty(HTMLImageElement.prototype, 'complete', {
    configurable: true,
    get: () => true,
  });
}
