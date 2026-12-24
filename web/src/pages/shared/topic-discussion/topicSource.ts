import type { TopicSource, TopicSourceTarget } from '@/api/projects/topics';
import { hasRouteAccess } from '@/auth/accessControl';

/**
 * Where a discussion topic belongs (Bağlı olduğu kayıt) and how to get there.
 * The backend lists the pages that open the record, best first for the user
 * (an offer consultation: the department task for the department, the offer
 * for whoever asked); these keep the ones the user may open.
 */

/** "/sales/offers/?a=1" → "/sales/offers": the page a link opens. */
export function linkPath(link: string): string {
  const path = link.split(/[?#]/)[0] || '/';
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

/** The source's pages the user may open, best first; `exceptPath` drops the page they are on. */
export function openableTargets(
  source: TopicSource | null | undefined,
  exceptPath?: string,
): Required<TopicSourceTarget>[] {
  const targets = source?.targets?.length
    ? source.targets
    : source?.link
      ? [{ label: 'Kaynağa git', link: source.link }]
      : [];
  const except = exceptPath ? linkPath(exceptPath) : null;
  return targets
    .filter((t): t is Required<TopicSourceTarget> => Boolean(t.link))
    .map((t) => ({ label: t.label || 'Kaynağa git', link: t.link }))
    .filter((t) => hasRouteAccess(t.link) && linkPath(t.link) !== except);
}

/** The first page of the source the user may open, or null (the topic is then read in place). */
export function topicSourceLink(source: TopicSource | null | undefined, exceptPath?: string) {
  return openableTargets(source, exceptPath)[0]?.link ?? null;
}

/** "Teklif danışması OF-2026-0375 · Dizayn · TUNDISH · ASIL CELIK" — '' when the topic has no record. */
export function topicSourceText(source: TopicSource | null | undefined): string {
  if (!source?.label) return '';
  const head = [source.kind_display, source.label].filter(Boolean).join(' ');
  return [head, source.detail, source.customer].filter(Boolean).join(' · ');
}
