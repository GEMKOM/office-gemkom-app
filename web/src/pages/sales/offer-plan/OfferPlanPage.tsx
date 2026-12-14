/**
 * An offer's manufacturing plan on its own page, for the customer: the offer's
 * number, title and customer, the plan's dates and the Gantt (İmalat
 * Planlama's), nothing else of the app. Two doors in:
 *
 *   ?share=<token>   the customer's temporary link (OfferPlanShareLink), no login.
 *   ?offer=<id>      the office's preview of the saved plan (signed in).
 *
 * Either way "Yazdır / PDF" (or &print=1) opens the browser's print dialog;
 * "Save as PDF" there gives the PDF: by default one wide page holding the
 * whole chart at screen scale (the PDF viewer scrolls it), or A4 landscape.
 * The page speaks the plan's language (the link's, else the plan's). A link
 * may leave fields out and write dates only as calendar weeks; the server
 * has already applied both, the page only follows.
 */
import { Loader } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useMemo, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { useSearchParams } from 'react-router';
import { getOfferPlan, getSharedOfferPlan } from '@/api/sales/offerPlan';
import { COLUMN_PREFS_KEYS, usePlanColumnPrefs } from '@/features/offer-plan/columnPrefs';
import {
  OfferPlanGrid,
  planColumnFields,
  planGridWidth,
  planRowSpan,
  visiblePlanFields,
} from '@/features/offer-plan/OfferPlanGrid';
import { formatPlanDate, weeksSpanned } from '@/features/offer-plan/planDates';
import { buildPlanRows } from '@/features/offer-plan/planRows';
import type { OfferPlanLang, OfferPlanView, SharedOfferPlan } from '@/features/offer-plan/types';
import { formatDMY } from '@/features/plan-sheet/dateEntry';
import { PRINT_W, printLayout, type PrintLayout } from '@/features/plan-sheet/printFit';
import { setSheetLang } from '@/features/plan-sheet/sheetLang';
import { buildTimeline, ZOOM_UNITS, ZOOMS, type ZoomUnit } from '@/features/plan-sheet/timeline';
import { createWorkdayCalendar } from '@/features/plan-sheet/workdays';
import { FaIcon } from '@/ui/FaIcon';
import classes from './OfferPlanPage.module.css';

interface PageData extends SharedOfferPlan {
  lang: OfferPlanLang;
}

type PaperMode = 'full' | 'a4';

/** A PDF page side stays under 200 in (PDF's own limit) at 96 dpi. */
const MAX_PAGE_PX = 19_000;
/** The full-page PDF's margin around the plan. */
const FULL_PAD = 24;
const PAGE_STYLE_ID = 'offer-plan-page-size';

/** The grid's column for each field a link can leave out. */
const LINK_FIELD_COLUMNS: Record<string, string> = {
  responsible: 'responsible',
  start: 'start',
  end: 'end',
  duration: 'wd',
  note: 'note',
};

function setPageSize(width: number | null, height = 0) {
  document.getElementById(PAGE_STYLE_ID)?.remove();
  if (width == null) return;
  const style = document.createElement('style');
  style.id = PAGE_STYLE_ID;
  style.textContent = `@page { size: ${Math.ceil(width)}px ${Math.ceil(height)}px; margin: 0; }`;
  document.head.appendChild(style);
}

export function OfferPlanPage() {
  const [params] = useSearchParams();
  const share = params.get('share');
  const offerId = Number(params.get('offer')) || null;

  const query = useQuery<PageData>({
    queryKey: share ? ['offer-plan', 'shared', share] : ['offer-plan', 'office', offerId],
    queryFn: async ({ signal }) => {
      if (share) {
        const data = await getSharedOfferPlan(share, { lang: params.get('lang'), signal });
        return { ...data, lang: data.link.language === 'en' ? 'en' : 'tr' };
      }
      if (offerId) {
        const data = await getOfferPlan(offerId, signal);
        return {
          link: { token: '', expires_at: '', language: data.language },
          offer: data.offer,
          plan: data.plan,
          holidays: data.holidays,
          lang: data.language === 'en' ? 'en' : 'tr',
        };
      }
      throw new Error('Plan belirtilmedi.');
    },
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });

  // The app is Turkish; whatever this page switched to ends with it.
  useEffect(() => () => setSheetLang('tr'), []);

  // A customer's page is not for search engines.
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  if (query.data) {
    // The timeline's month and day names follow the page (features/plan-sheet).
    setSheetLang(query.data.lang);
    return <PlanView data={query.data} autoPrint={params.get('print') === '1'} />;
  }
  const en = params.get('lang') === 'en';
  return (
    <div className={classes.page}>
      <div className={classes.inner}>
        {query.isError ? (
          <div className={classes.error}>
            <FaIcon icon="fas fa-triangle-exclamation" />{' '}
            {query.error instanceof Error && query.error.message
              ? query.error.message
              : en
                ? 'The plan could not be loaded.'
                : 'Plan yüklenemedi.'}
          </div>
        ) : (
          <div className={classes.loading}>
            <Loader size="sm" />
          </div>
        )}
      </div>
    </div>
  );
}

function PlanView({ data, autoPrint }: { data: PageData; autoPrint: boolean }) {
  const { offer, plan, holidays, lang } = data;
  const t = (tr: string, en: string) => (lang === 'en' ? en : tr);
  const dateMode = data.link.dates === 'week' ? 'week' : 'day';
  const linkHidden = data.link.hidden ?? [];
  const excludeFields = linkHidden.flatMap((f) => LINK_FIELD_COLUMNS[f] ?? []);
  const fmt = (iso: string | null | undefined) => formatPlanDate(iso, dateMode, lang, true);
  const [zoom, setZoom] = useState<ZoomUnit>('week');
  const [paper, setPaper] = useState<PaperMode>('full');
  // The link says which view the page opens with; the viewer may switch.
  const [view, setView] = useState<OfferPlanView>(data.link.view === 'table' ? 'table' : 'gantt');
  const tableOnly = view === 'table';
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [print, setPrint] = useState<PrintLayout | null>(null);
  // The customer's own column choice, kept in their browser; the PDF follows it.
  const [columnPrefs, setColumnPrefs] = usePlanColumnPrefs(COLUMN_PREFS_KEYS.customer);
  const calendar = useMemo(() => createWorkdayCalendar(holidays), [holidays]);
  const totalWd = calendar.workingDaysInclusive(plan.start, plan.end);
  const weeks =
    plan.start && plan.end
      ? Math.max(
          1,
          Math.ceil(
            (Date.parse(plan.end) - Date.parse(plan.start) + 86_400_000) / (7 * 86_400_000),
          ),
        )
      : null;

  const docTitle = `${t('İmalat Planı', 'Manufacturing Plan')} · ${offer.offer_no}`;
  useEffect(() => {
    const previous = document.title;
    document.title = docTitle;
    return () => {
      document.title = previous;
    };
  }, [docTitle]);

  // ---- printing: the browser snapshots right after beforeprint, so the paper
  // layout is rendered synchronously there; afterprint brings the screen back.
  const fitForPrint = useEffectEvent(() => {
    const rows = buildPlanRows(plan.tasks, collapsed, calendar).filter((r) => !r.groupKey);
    const fields = visiblePlanFields(
      planColumnFields(plan.tasks, false, excludeFields),
      columnPrefs,
    );
    if (tableOnly) {
      // The table alone: A4 zooms it down only when it is wider than the
      // page; the full page is as wide as the table.
      const tableW = planGridWidth(fields, false, paper === 'a4', columnPrefs.widths) + 2;
      const scale = paper === 'a4' && tableW > PRINT_W ? PRINT_W / tableW : 1;
      const layout: PrintLayout = {
        zoom,
        colWidth: ZOOMS[zoom].colWidth,
        gridWidth: tableW,
        hostWidth: paper === 'a4' ? Math.max(tableW, Math.floor(PRINT_W / scale)) : tableW,
        scale,
        full: paper === 'full',
      };
      flushSync(() => setPrint(layout));
      if (paper === 'full') {
        const root = document.querySelector<HTMLElement>('[data-offer-plan-page]');
        const height = Math.min(MAX_PAGE_PX, (root?.scrollHeight ?? 1200) + 4);
        setPageSize(Math.max(tableW, 900) + 2 * FULL_PAD, height);
      }
      return;
    }
    if (paper === 'a4') {
      const width = planGridWidth(fields, false, true, columnPrefs.widths);
      flushSync(() => setPrint(printLayout(rows, zoom, width, new Date(), planRowSpan)));
      return;
    }
    // One page as wide as the whole chart at screen scale; a coarser scale
    // only when even a PDF page could not hold it.
    const tableW = planGridWidth(fields, false, false, columnPrefs.widths) + 2;
    let unit = zoom;
    for (const u of ZOOM_UNITS.slice(Math.max(0, ZOOM_UNITS.indexOf(zoom)))) {
      unit = u;
      const count = buildTimeline(rows, u, new Date(), planRowSpan, 0).columns.length;
      if (tableW + count * ZOOMS[u].colWidth + 2 * FULL_PAD <= MAX_PAGE_PX) break;
    }
    const count = buildTimeline(rows, unit, new Date(), planRowSpan, 0).columns.length;
    const layout: PrintLayout = {
      zoom: unit,
      colWidth: ZOOMS[unit].colWidth,
      gridWidth: tableW,
      hostWidth: tableW + count * ZOOMS[unit].colWidth + 2,
      scale: 1,
      full: true,
    };
    flushSync(() => setPrint(layout));
    // The grid may draw a little more than counted (the termin line, its own
    // margins): size the page from what it drew.
    const drawn = document.querySelector<HTMLElement>('[data-grid-scroll]')?.scrollWidth ?? 0;
    if (drawn > layout.hostWidth) {
      layout.hostWidth = drawn + 2;
      flushSync(() => setPrint({ ...layout }));
    }
    const root = document.querySelector<HTMLElement>('[data-offer-plan-page]');
    const height = Math.min(MAX_PAGE_PX, (root?.scrollHeight ?? 1200) + 4);
    setPageSize(layout.hostWidth + 2 * FULL_PAD, height);
  });
  useEffect(() => {
    const before = () => fitForPrint();
    const after = () => {
      setPageSize(null);
      setPrint(null);
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      setPageSize(null);
    };
  }, []);
  useEffect(() => {
    if (!autoPrint) return;
    const timer = setTimeout(() => window.print(), 500);
    return () => clearTimeout(timer);
  }, [autoPrint]);

  const figures: { label: string; value: string; strong?: boolean }[] = [];
  if (!linkHidden.includes('start')) {
    figures.push({ label: t('Başlangıç', 'Start'), value: fmt(plan.start) });
  }
  if (!linkHidden.includes('end')) {
    figures.push({ label: t('Bitiş', 'Completion'), value: fmt(plan.end), strong: true });
  }
  if (!linkHidden.includes('duration')) {
    const spanWeeks = plan.start && plan.end ? weeksSpanned(plan.start, plan.end) : null;
    figures.push({
      label: t('Süre', 'Duration'),
      value:
        dateMode === 'week'
          ? spanWeeks != null
            ? t(`${spanWeeks} hafta`, `${spanWeeks} weeks`)
            : '—'
          : totalWd != null
            ? t(`${totalWd} iş günü · ${weeks} hafta`, `${totalWd} working days · ${weeks} weeks`)
            : '—',
    });
  }
  if (offer.delivery_date_requested) {
    figures.push({
      label: t('İstenen teslim', 'Requested delivery'),
      value:
        dateMode === 'week'
          ? fmt(offer.delivery_date_requested)
          : formatDMY(offer.delivery_date_requested),
    });
  }

  const stamp = new Date().toLocaleDateString(lang === 'en' ? 'en-GB' : 'tr-TR');

  return (
    <div
      className={classes.page}
      data-offer-plan-page
      data-paper={print?.full ? 'full' : undefined}
      // Uppercase labels follow the page's language ("COMPLETION", not "COMPLETİON").
      lang={lang}
      style={
        print && print.scale < 1 ? ({ zoom: String(print.scale) } as CSSProperties) : undefined
      }
    >
      <div
        className={classes.inner}
        style={
          print?.full ? { width: print.hostWidth + 2 * FULL_PAD, maxWidth: 'none' } : undefined
        }
      >
        <header className={classes.brand}>
          <span className={classes.logo}>GEMKOM</span>
          <span className={classes.doc}>{t('İMALAT PLANI', 'MANUFACTURING PLAN')}</span>
          <span className={classes.offerNo}>
            {t('Teklif', 'Quotation')} {offer.offer_no}
          </span>
        </header>

        <section className={classes.hero}>
          <div className={classes.heroId}>
            <h1 className={classes.title}>{offer.title}</h1>
            <div className={classes.customer}>
              {offer.customer_name}
              {offer.customer_inquiry_ref ? (
                <span className={classes.ref}>
                  {' '}
                  · {t('Referans', 'Reference')}: {offer.customer_inquiry_ref}
                </span>
              ) : null}
            </div>
          </div>
          <dl className={classes.figures}>
            {figures.map((f) => (
              <div key={f.label} className={classes.figure} data-strong={f.strong || undefined}>
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <div className={classes.tools}>
          <span className={classes.legend}>
            <span>
              <i data-lg="phase" />
              {t('aşama', 'phase')}
            </span>
            <span>
              <i data-lg="task" />
              {t('iş', 'work')}
            </span>
            <span>
              <i data-lg="milestone" />
              {t('kilometre taşı', 'milestone')}
            </span>
            {offer.delivery_date_requested && !tableOnly ? (
              <span>
                <i data-lg="termin" />
                {t('istenen teslim', 'requested delivery')}
              </span>
            ) : null}
            {tableOnly ? null : (
              <span>
                <i data-lg="today" />
                {t('bugün', 'today')}
              </span>
            )}
          </span>
          <span
            className={`${classes.zoomGroup} ${classes.printHide}`}
            role="group"
            aria-label={t('Görünüm', 'View')}
          >
            <button
              type="button"
              className={classes.zoomBtn}
              aria-pressed={!tableOnly}
              onClick={() => setView('gantt')}
            >
              {t('Tablo + Gantt', 'Table + Gantt')}
            </button>
            <button
              type="button"
              className={classes.zoomBtn}
              aria-pressed={tableOnly}
              onClick={() => setView('table')}
            >
              {t('Yalnız tablo', 'Table only')}
            </button>
          </span>
          {tableOnly ? null : (
            <span
              className={`${classes.zoomGroup} ${classes.printHide}`}
              role="group"
              aria-label={t('Ölçek', 'Scale')}
            >
              {ZOOM_UNITS.map((z) => (
                <button
                  key={z}
                  type="button"
                  className={classes.zoomBtn}
                  aria-pressed={zoom === z}
                  onClick={() => setZoom(z)}
                >
                  {lang === 'en' ? ZOOMS[z].labelEn : ZOOMS[z].label}
                </button>
              ))}
            </span>
          )}
          <span
            className={`${classes.zoomGroup} ${classes.printHide}`}
            role="group"
            aria-label={t('PDF sayfası', 'PDF page')}
          >
            <button
              type="button"
              className={classes.zoomBtn}
              aria-pressed={paper === 'full'}
              onClick={() => setPaper('full')}
              title={t(
                'Tüm plan tek, geniş bir sayfada; PDF görüntüleyicide yana kaydırılır',
                'The whole plan on one wide page; scroll sideways in the PDF viewer',
              )}
            >
              {t('Tam sayfa', 'Full page')}
            </button>
            <button
              type="button"
              className={classes.zoomBtn}
              aria-pressed={paper === 'a4'}
              onClick={() => setPaper('a4')}
              title={t('A4 yatay sayfalara sığdırılır', 'Fitted to A4 landscape pages')}
            >
              A4
            </button>
          </span>
          <button
            type="button"
            className={`${classes.printBtn} ${classes.printHide}`}
            onClick={() => window.print()}
            title={t(
              'Tarayıcının yazdırma penceresi açılır; PDF olarak kaydedebilirsiniz',
              "Opens the browser's print dialog; choose Save as PDF there",
            )}
          >
            <FaIcon icon="fas fa-file-pdf" /> {t('Yazdır / PDF', 'Print / PDF')}
          </button>
        </div>

        <div className={classes.sheet} style={print ? { width: print.hostWidth } : undefined}>
          <OfferPlanGrid
            key={lang}
            tasks={plan.tasks}
            holidays={holidays}
            lang={lang}
            dateMode={dateMode}
            excludeFields={excludeFields}
            tableOnly={tableOnly}
            zoom={print?.zoom ?? zoom}
            onZoomChange={setZoom}
            collapsed={collapsed}
            onCollapsedChange={setCollapsed}
            deliveryDate={offer.delivery_date_requested}
            gridWidth={print?.gridWidth ?? null}
            colWidth={print?.colWidth ?? null}
            hostWidth={print?.hostWidth ?? null}
            compact={!!print && !print.full}
            columnPrefs={columnPrefs}
            onColumnPrefsChange={setColumnPrefs}
          />
        </div>

        {plan.notes ? (
          <section className={classes.note}>
            <strong>{t('Notlar', 'Notes')}</strong>
            <p>{plan.notes}</p>
          </section>
        ) : null}

        <footer className={classes.foot}>
          GEMKOM · {t('Teklif', 'Quotation')} {offer.offer_no} · {stamp}
        </footer>
      </div>
    </div>
  );
}
