import { expect, it } from 'vitest';
import { ApiError } from '@/api/client';
import { apiErrorText } from './apiErrorText';

const FALLBACK = 'Kaydedilirken hata oluştu';

it("shows the backend's own Turkish sentence for a refusal", () => {
  const refused = new ApiError(
    403,
    { status: 'error', message: 'Kendi yayınladığınız çizimin nedenini doğrulayamazsınız.' },
    'x',
  );
  expect(apiErrorText(refused, FALLBACK)).toBe(
    'Kendi yayınladığınız çizimin nedenini doğrulayamazsınız.',
  );
});

it("never shows the framework's English answers or a server error", () => {
  const notFound = new ApiError(404, { detail: 'No release matches the given query.' }, 'x');
  const fieldError = new ApiError(400, { cause: ['"x" is not a valid choice.'] }, 'x');
  const serverError = new ApiError(500, { message: 'Traceback' }, 'x');
  for (const error of [notFound, fieldError, serverError, new Error('network'), null]) {
    expect(apiErrorText(error, FALLBACK)).toBe(FALLBACK);
  }
});
