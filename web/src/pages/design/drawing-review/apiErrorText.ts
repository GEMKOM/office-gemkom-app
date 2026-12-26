import { ApiError } from '@/api/client';

/**
 * What to tell the user when a request was refused: the sentence the backend
 * wrote for this refusal, else the fallback. Only its own `message` field is
 * shown: that one is written in Turkish for the user. The framework's stock
 * answers (`detail`, field errors) are English and name internals.
 */
export function apiErrorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    const data: unknown = error.data;
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const message = (data as Record<string, unknown>).message;
      if (typeof message === 'string' && message.trim()) return message.trim();
    }
  }
  return fallback;
}
