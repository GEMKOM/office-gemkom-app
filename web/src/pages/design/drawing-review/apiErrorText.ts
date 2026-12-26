import { ApiError } from '@/api/client';

/**
 * What to tell the user when a request was refused: the backend's own sentence
 * for a refusal it explains (4xx), else the fallback. A server error or a
 * network failure has nothing worth showing.
 */
export function apiErrorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    const message = error.message.trim();
    if (message && !message.startsWith('HTTP ')) return message;
  }
  return fallback;
}
