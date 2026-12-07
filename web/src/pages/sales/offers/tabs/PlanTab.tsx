import {
  Button,
  Center,
  Loader,
  SegmentedControl,
  Select,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  issueOfferPlanLink,
  offerPlanLinksQueryOptions,
  offerPlanPreviewUrl,
  offerPlanQueryOptions,
  offerPlanShareUrl,
  revokeOfferPlanLink,
  saveOfferPlan,
} from '@/api/sales/offerPlan';
import { COLUMN_PREFS_KEYS, usePlanColumnPrefs } from '@/features/offer-plan/columnPrefs';
import { OfferPlanGrid } from '@/features/offer-plan/OfferPlanGrid';
import { addTask, planProblem } from '@/features/offer-plan/planRows';
import type {
  OfferPlanData,
  OfferPlanInput,
  OfferPlanKind,
  OfferPlanLang,
} from '@/features/offer-plan/types';
import { ZOOM_UNITS, ZOOMS, type ZoomUnit } from '@/features/plan-sheet/timeline';
import { createWorkdayCalendar } from '@/features/plan-sheet/workdays';
import { confirm, FaIcon, notify } from '@/ui';
import { TabFooter, type TabProps } from '../OfferModal';
import css from './PlanTab.module.css';

const LINK_DAYS = ['7', '14', '30', '60', '90'];

function inputOf(data: OfferPlanData): OfferPlanInput {
  return { title: data.title, notes: data.notes, language: data.language, tasks: data.tasks };
}

function fmtDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString('tr-TR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
}

/**
 * Plan: the manufacturing plan we promise the customer with this offer, on
 * İmalat Planlama's Gantt. Everything is entered by hand (phases, processes,
 * milestones, dates, who does it, notes), saved with the offer, and shown to
 * the customer through a temporary link that also prints to PDF.
 */
export function PlanTab({ offer }: TabProps) {
  const query = useQuery(offerPlanQueryOptions(offer.id));
  if (!query.data) {
    return (
      <Center py="xl">
        {query.isError ? <span className={css.error}>Plan yüklenemedi.</span> : <Loader />}
      </Center>
    );
  }
  return <PlanEditor offerId={offer.id} data={query.data} />;
}

function PlanEditor({ offerId, data }: { offerId: number; data: OfferPlanData }) {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState<OfferPlanData>(data);
  const [draft, setDraft] = useState<OfferPlanInput>(() => inputOf(data));
  const [zoom, setZoom] = useState<ZoomUnit>('week');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [columnPrefs, setColumnPrefs] = usePlanColumnPrefs(COLUMN_PREFS_KEYS.editor);
  const calendar = useMemo(() => createWorkdayCalendar(saved.holidays), [saved.holidays]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(inputOf(saved));

  const save = useMutation({
    mutationFn: () => saveOfferPlan(offerId, draft),
    onSuccess: (next) => {
      setSaved(next);
      setDraft(inputOf(next));
      setCollapsed(new Set());
      queryClient.setQueryData(offerPlanQueryOptions(offerId).queryKey, next);
      notify.success('Plan kaydedildi.');
    },
    onError: (error) => notify.error(error, { fallback: 'Plan kaydedilemedi.' }),
  });

  const onSave = () => {
    const problem = planProblem(draft.tasks);
    if (problem) {
      notify.warning(problem);
      return;
    }
    save.mutate();
  };

  const add = (kind: OfferPlanKind) => {
    const next = addTask(draft.tasks, calendar, { kind });
    setDraft({ ...draft, tasks: next.tasks });
  };

  const onDiscard = async () => {
    if (
      !(await confirm({
        title: 'Değişiklikler geri alınsın mı?',
        message: 'Kaydedilmemiş değişiklikler silinir.',
      }))
    )
      return;
    setDraft(inputOf(saved));
  };

  return (
    <div className={css.tab}>
      <div className={css.toolbar}>
        <TextInput
          className={css.titleInput}
          label="Plan başlığı"
          placeholder={saved.offer.title || 'Teklif başlığı'}
          value={draft.title}
          onChange={(e) => setDraft({ ...draft, title: e.currentTarget.value })}
        />
        <div className={css.field}>
          <span className={css.fieldLabel}>Müşteri sayfasının dili</span>
          <SegmentedControl
            size="xs"
            value={draft.language}
            onChange={(value) => setDraft({ ...draft, language: value as OfferPlanLang })}
            data={[
              { value: 'tr', label: 'Türkçe' },
              { value: 'en', label: 'English' },
            ]}
          />
        </div>
        <div className={css.spacer} />
        <div className={css.addGroup}>
          <Button
            size="xs"
            variant="default"
            leftSection={<FaIcon icon="fas fa-layer-group" />}
            onClick={() => add('phase')}
          >
            Aşama
          </Button>
          <Button
            size="xs"
            variant="default"
            leftSection={<FaIcon icon="fas fa-plus" />}
            onClick={() => add('task')}
          >
            İş
          </Button>
          <Button
            size="xs"
            variant="default"
            leftSection={<FaIcon icon="fas fa-flag" />}
            onClick={() => add('milestone')}
          >
            Kilometre taşı
          </Button>
        </div>
        <span className={css.zoomGroup} role="group" aria-label="Ölçek">
          {ZOOM_UNITS.map((z) => (
            <button
              key={z}
              type="button"
              className={css.zoomBtn}
              aria-pressed={zoom === z}
              onClick={() => setZoom(z)}
            >
              {ZOOMS[z]?.label ?? z}
            </button>
          ))}
        </span>
      </div>

      <p className={css.hint}>
        Hücreye tıklayıp değiştirin; çubukları sürükleyerek kaydırın ya da sağ kenarından uzatın.
        Satır sonundaki düğmelerle iş ekleyin, sırayı değiştirin, bir aşamanın içine alın ya da
        silin. Aşamanın tarihleri altındaki satırlardan gelir.
      </p>

      <div className={css.gridBox}>
        <OfferPlanGrid
          tasks={draft.tasks}
          holidays={saved.holidays}
          zoom={zoom}
          onZoomChange={setZoom}
          collapsed={collapsed}
          onCollapsedChange={setCollapsed}
          deliveryDate={saved.offer.delivery_date_requested}
          onChange={(tasks) => setDraft((d) => ({ ...d, tasks }))}
          onEditError={(message) => notify.warning(message)}
          columnPrefs={columnPrefs}
          onColumnPrefsChange={setColumnPrefs}
        />
      </div>

      <div className={css.bottom}>
        <Textarea
          className={css.notes}
          label="Müşteriye not"
          description="Planın altında müşteriye gösterilir (ör. tarihlerin neye bağlı olduğu)."
          autosize
          minRows={2}
          maxRows={6}
          value={draft.notes}
          onChange={(e) => setDraft({ ...draft, notes: e.currentTarget.value })}
        />
        <LinksPanel
          offerId={offerId}
          planSaved={saved.exists && saved.tasks.length > 0}
          dirty={dirty}
          language={saved.language}
        />
      </div>

      <div className={css.status}>
        {dirty ? (
          <span className={css.dirty}>
            <FaIcon icon="fas fa-circle" /> Kaydedilmemiş değişiklikler var
          </span>
        ) : saved.updated_at ? (
          <span>
            Son kayıt: {saved.updated_by ? `${saved.updated_by}, ` : ''}
            {fmtDateTime(saved.updated_at)}
          </span>
        ) : (
          <span>Bu teklif için henüz plan kaydedilmedi.</span>
        )}
      </div>

      <TabFooter>
        <Button
          variant="default"
          leftSection={<FaIcon icon="fas fa-file-pdf" />}
          disabled={dirty || !saved.exists}
          title={
            dirty
              ? 'Önce planı kaydedin'
              : 'Kaydedilmiş planı müşterinin göreceği gibi açar; oradan PDF alabilirsiniz'
          }
          onClick={() => window.open(offerPlanPreviewUrl(offerId), '_blank', 'noopener')}
        >
          Önizle / PDF
        </Button>
        {dirty ? (
          <Button variant="default" onClick={() => void onDiscard()}>
            Geri al
          </Button>
        ) : null}
        <Button
          leftSection={<FaIcon icon="fas fa-save" />}
          disabled={!dirty}
          loading={save.isPending}
          onClick={onSave}
        >
          Planı kaydet
        </Button>
      </TabFooter>
    </div>
  );
}

function LinksPanel({
  offerId,
  planSaved,
  dirty,
  language,
}: {
  offerId: number;
  planSaved: boolean;
  dirty: boolean;
  language: OfferPlanLang;
}) {
  const queryClient = useQueryClient();
  const links = useQuery(offerPlanLinksQueryOptions(offerId));
  const [days, setDays] = useState('14');
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: offerPlanLinksQueryOptions(offerId).queryKey });

  const issue = useMutation({
    mutationFn: () => issueOfferPlanLink(offerId, { days: Number(days), language }),
    onSuccess: async (link) => {
      void refresh();
      try {
        await navigator.clipboard.writeText(offerPlanShareUrl(link.token));
        notify.success('Bağlantı oluşturuldu ve kopyalandı.');
      } catch {
        notify.success('Bağlantı oluşturuldu.');
      }
    },
    onError: (error) => notify.error(error, { fallback: 'Bağlantı oluşturulamadı.' }),
  });

  const revoke = useMutation({
    mutationFn: (token: string) => revokeOfferPlanLink(offerId, token),
    onSuccess: () => {
      void refresh();
      notify.success('Bağlantı iptal edildi.');
    },
    onError: (error) => notify.error(error, { fallback: 'Bağlantı iptal edilemedi.' }),
  });

  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(offerPlanShareUrl(token));
      notify.success('Bağlantı kopyalandı.');
    } catch {
      notify.warning(offerPlanShareUrl(token));
    }
  };

  return (
    <div className={css.links}>
      <div className={css.linksHead}>
        <span className={css.fieldLabel}>
          <FaIcon icon="fas fa-link" /> Müşteri bağlantısı
        </span>
        <Select
          size="xs"
          className={css.daysSelect}
          aria-label="Geçerlilik"
          value={days}
          onChange={(value) => value && setDays(value)}
          data={LINK_DAYS.map((d) => ({ value: d, label: `${d} gün geçerli` }))}
          allowDeselect={false}
        />
        <Button
          size="xs"
          leftSection={<FaIcon icon="fas fa-share-nodes" />}
          disabled={!planSaved || dirty}
          title={dirty || !planSaved ? 'Önce planı kaydedin' : undefined}
          loading={issue.isPending}
          onClick={() => issue.mutate()}
        >
          Bağlantı oluştur
        </Button>
      </div>
      <p className={css.linksHint}>
        Müşteri girişsiz açar; fiyat görmez, planı görüntüler ve PDF alır. Bağlantı her zaman
        kaydedilmiş son planı gösterir.
      </p>
      {links.data?.length ? (
        <ul className={css.linkList}>
          {links.data.map((link) => (
            <li key={link.token}>
              <span className={css.linkMeta}>
                {link.options.language === 'en' ? 'EN' : 'TR'} · {fmtDateTime(link.created_at)} ·{' '}
                {new Date(link.expires_at).toLocaleDateString('tr-TR')} tarihine kadar ·{' '}
                {link.view_count} görüntülenme
              </span>
              <span className={css.linkActions}>
                <Button size="compact-xs" variant="subtle" onClick={() => void copy(link.token)}>
                  Kopyala
                </Button>
                <Button
                  size="compact-xs"
                  variant="subtle"
                  component="a"
                  href={offerPlanShareUrl(link.token)}
                  target="_blank"
                  rel="noopener"
                >
                  Aç
                </Button>
                <Button
                  size="compact-xs"
                  variant="subtle"
                  color="red"
                  loading={revoke.isPending && revoke.variables === link.token}
                  onClick={() => revoke.mutate(link.token)}
                >
                  İptal et
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={css.linksEmpty}>Açık bağlantı yok.</p>
      )}
    </div>
  );
}
