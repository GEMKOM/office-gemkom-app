import { hasRouteAccess } from '@/auth/accessControl';
import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { AppLink, useAppNavigate } from '@/shell/AppLink';
import { FaIcon } from './FaIcon';
import { PageHeader, type PageFigure } from './PageHeader';
import { tileFamily } from './StatCards';
import { StatusBadge, type StatusFamily } from './StatusBadge';
import classes from './ui.module.css';

export interface MenuFeature {
  label: ReactNode;
  /** Font Awesome classes. */
  icon?: string;
  /** CSS colour of the icon. Default the card's own colour. */
  iconColor?: string;
  link?: string;
  /**
   * Pages that belong under this one (Stok Kartları › Hammadde, İş Emri…):
   * listed indented below it, each a link of its own.
   */
  children?: MenuFeature[];
}

export interface MenuCard {
  title: ReactNode;
  description?: ReactNode;
  /** Font Awesome classes. */
  icon: string;
  /** Mantine colour or legacy Bootstrap name ('primary', 'success', ...). */
  iconColor?: string;
  link?: string;
  features?: MenuFeature[];
  /**
   * A live figure under the title, e.g. { value: 148, label: 'aktif müşteri' }.
   * An undefined value shows a placeholder bar while it loads.
   */
  stat?: { value: ReactNode | undefined; label: ReactNode };
  /**
   * A status pill beside the stat, e.g. { label: '4 Onay Bekliyor', color: 'yellow' }.
   * With `link` the pill opens that page instead of the card's (e.g. the Onaylar tab).
   */
  badge?: { label: ReactNode; color: StatusFamily; link?: string };
}

export interface MenuCardsProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  /** Key figures for the module, as tiles on the band; give each an icon and a link. */
  stats?: PageFigure[];
  /** Quick actions on the band (white primary, ghost default). */
  actions?: ReactNode;
  /**
   * One-row cards: tile, title and stat (or the description, on one line).
   * For hubs that show panels underneath.
   */
  compact?: boolean;
  cards: MenuCard[];
  /** Panels under the cards, e.g. recent records. */
  children?: ReactNode;
}

/** Stands in for a figure that is still loading; static, nothing moves. */
export function PendingValue() {
  return <span className={classes.pending} aria-label="Yükleniyor" />;
}

// authService fires this after swapping in a fresh permission payload; spelled
// out (as in legacy menu.js) so this file does not pull in authService.
const PERMISSIONS_REFRESHED_EVENT = 'permissions:refreshed';

// Grants are absolute routes; some hub pages write card links relative to
// the page ("finished-timers/"). Resolve before asking hasRouteAccess.
function resolveLink(link: string): string {
  try {
    return new URL(link, window.location.href).pathname;
  } catch {
    return link;
  }
}

/**
 * The features the user may open. A feature with pages under it keeps the
 * ones that are granted; when its own page is not, it stays as their heading
 * (no link) while one of them is left, and goes with the last of them.
 */
function visibleFeatures(features: MenuFeature[]): MenuFeature[] {
  return features.flatMap((feature) => {
    const granted = !feature.link || hasRouteAccess(resolveLink(feature.link));
    if (!feature.children) return granted ? [feature] : [];
    const children = visibleFeatures(feature.children);
    if (granted) return [{ ...feature, children }];
    return children.length > 0 ? [{ ...feature, link: undefined, children }] : [];
  });
}

/**
 * Same rule as legacy MenuComponent.visibleCards(): a card whose own link is
 * not granted goes; ungranted feature links go; a link-less card goes once
 * none of its features is left; a link-less card without features stays.
 */
export function visibleMenuCards(cards: MenuCard[]): MenuCard[] {
  return cards.flatMap((card) => {
    if (card.link && !hasRouteAccess(resolveLink(card.link))) return [];
    const features = card.features ?? [];
    const shown = visibleFeatures(features);
    if (!card.link && features.length > 0 && shown.length === 0) return [];
    return [{ ...card, features: shown }];
  });
}

function usePermissionsVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const onRefresh = (event: Event) => {
      if ((event as CustomEvent<{ changed?: boolean }>).detail?.changed === false) return;
      setVersion((v) => v + 1);
    };
    window.addEventListener(PERMISSIONS_REFRESHED_EVENT, onRefresh);
    return () => window.removeEventListener(PERMISSIONS_REFRESHED_EVENT, onRefresh);
  }, []);
  return version;
}

function isFromLink(event: MouseEvent) {
  return event.target instanceof Element && event.target.closest('a') !== null;
}

/** A card's pages, one row each; a page's own pages follow it, indented. */
function FeatureLinks({ features, className }: { features: MenuFeature[]; className?: string }) {
  return (
    <ul className={className}>
      {features.map((feature, index) => {
        const content = (
          <>
            {feature.icon ? (
              <FaIcon
                icon={feature.icon}
                color={feature.iconColor ?? 'var(--fam-fg)'}
                style={{ width: 16 }}
              />
            ) : null}
            {feature.label}
            {feature.link ? (
              <i className={`fas fa-chevron-right ${classes.hubLinkChevron}`} aria-hidden />
            ) : null}
          </>
        );
        return (
          <li key={index}>
            {feature.link ? <AppLink to={feature.link}>{content}</AppLink> : <span>{content}</span>}
            {feature.children && feature.children.length > 0 ? (
              <FeatureLinks features={feature.children} className={classes.hubSubLinks} />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Card({ card, compact }: { card: MenuCard; compact: boolean }) {
  const navigate = useAppNavigate();
  const { link, stat, badge } = card;
  // A compact card shows its figure, or its description when it has none.
  const showText = Boolean(card.description) && (!compact || !stat);
  return (
    <article
      className={classes.hubCard}
      // The area's family colours the border, the figure and the corner icon.
      data-family={tileFamily(card.iconColor)}
      data-link={link ? true : undefined}
      data-compact={compact || undefined}
      // The whole card is clickable like legacy; the title link keeps
      // middle-click / new tab working. Feature links handle themselves.
      onClick={link ? (event) => !isFromLink(event) && navigate(link) : undefined}
    >
      <FaIcon icon={card.icon} className={classes.hubWatermark} />
      {link ? <FaIcon icon="fas fa-arrow-right" className={classes.hubArrow} /> : null}
      <h3 className={classes.hubTitle}>
        <FaIcon icon={card.icon} className={classes.hubTitleIcon} />
        {link ? <AppLink to={link}>{card.title}</AppLink> : card.title}
      </h3>
      {showText ? <p className={classes.hubText}>{card.description}</p> : null}
      {stat || badge ? (
        <div className={classes.hubFigure}>
          {stat ? (
            <>
              <span className={classes.hubFigureValue}>
                {stat.value === undefined ? <PendingValue /> : stat.value}
              </span>{' '}
              <span className={classes.hubFigureLabel}>{stat.label}</span>
            </>
          ) : null}
          {badge ? (
            badge.link ? (
              <AppLink
                to={badge.link}
                aria-label={typeof badge.label === 'string' ? badge.label : undefined}
              >
                <StatusBadge color={badge.color}>{badge.label}</StatusBadge>
              </AppLink>
            ) : (
              <StatusBadge color={badge.color}>{badge.label}</StatusBadge>
            )
          ) : null}
        </div>
      ) : null}
      {card.features && card.features.length > 0 ? (
        <FeatureLinks features={card.features} className={classes.hubLinks} />
      ) : null}
    </article>
  );
}

/**
 * Replaces components/menu/menu.js on the section hub pages: the band (with
 * the module's figures and quick actions), the cards, then any panels.
 */
export function MenuCards({
  title,
  subtitle,
  stats,
  actions,
  compact = false,
  cards,
  children,
}: MenuCardsProps) {
  const permissionsVersion = usePermissionsVersion();
  const visible = useMemo(
    () => visibleMenuCards(cards),
    // permissionsVersion re-runs the access check after a permission refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards, permissionsVersion],
  );
  const single = visible.length === 1;

  return (
    <>
      {title || subtitle || stats?.length || actions ? (
        <PageHeader
          title={title ?? ''}
          subtitle={subtitle}
          stats={stats}
          figureStyle="tiles"
          actions={actions}
        />
      ) : null}
      <div
        className={classes.hubGrid}
        style={single ? { maxWidth: 520, gridTemplateColumns: 'minmax(0, 1fr)' } : undefined}
      >
        {visible.map((card, index) => (
          <Card key={card.link ?? index} card={card} compact={compact} />
        ))}
      </div>
      {children ? <div className={classes.hubSection}>{children}</div> : null}
    </>
  );
}
