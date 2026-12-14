import {
  Button,
  Center,
  Checkbox,
  Loader,
  Popover,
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
  OfferPlanDateMode,
  OfferPlanKind,
  OfferPlanLang,
  OfferPlanLink,
  OfferPlanLinkField,
  OfferPlanView,
} from '@/features/offer-plan/types';
import { ZOOM_UNITS, ZOOMS, type ZoomUnit } from '@/features/plan-sheet/timeline';
import { createWorkdayCalendar } from '@/features/plan-sheet/workdays';
import { confirm, FaIcon, notify } from '@/ui';
import { TabFooter, type TabProps } from '../OfferModal';
import css from './PlanTab.module.css';

const LINK_DAYS = ['7', '14', '30', '60', '90'];

/** What a customer link can show; unticked fields never leave the server. */
const LINK_FIELDS: { field: OfferPlanLinkField; label: string }[] = [
  { field: 'start', label: 'Başlangıç' },
  { field: 'end', label: 'Bitiş' },
  { field: 'duration', label: 'Süre' },
  { field: 'responsible', label: 'Sorumlu' },
  { field: 'note', label: 'Satır açıklamaları' },
  { field: 'notes', label: 'Müşteriye not' },
];

interface LinkChoice {
  days: string;
  hidden: OfferPlanLinkField[];
  dates: OfferPlanDateMode;
  view: OfferPlanView;
}

const LINK_CHOICE_KEY = 'gk.offerPlan.linkOptions';
const DEFAULT_CHOICE: LinkChoice = { days: '14', hidden: [], dates: 'day', view: 'gantt' };

/** The last link's options, so the next one starts from them. */
function readLinkChoice(): LinkChoice {
  try {
    const raw = JSON.parse(
      localStorage.getItem(LINK_CHOICE_KEY) ?? 'null',
    ) as Partial<LinkChoice> | null;
    if (!raw || typeof raw !== 'object') return DEFAULT_CHOICE;
    return {
      days: LINK_DAYS.includes(String(raw.days)) ? String(raw.days) : DEFAULT_CHOICE.days,
      hidden: Array.isArray(raw.hidden)
        ? LINK_FIELDS.map((f) => f.field).filter((f) => raw.hidden!.includes(f))
        : [],
      dates: raw.dates === 'week' ? 'week' : 'day',
      view: raw.view === 'table' ? 'table' : 'gantt',
    };
  } catch {
    return DEFAULT_CHOICE;
  }
}

function writeLinkChoice(choice: LinkChoice) {
  try {
    localStorage.setItem(LINK_CHOICE_KEY, JSON.stringify(choice));
  } catch {
    // Private mode or full storage: the choice is just not remembered.
  }
}

/** One line on what a link shows: "Hafta · gizli: Sorumlu, Not". */
function linkSummary(link: OfferPlanLink): string {
  const parts = [link.options.language === 'en' ? 'EN' : 'TR'];
  if (link.options.view === 'table') parts.push('yalnız tablo');
  if (link.options.dates === 'week') parts.push('yalnız hafta');
  const hidden = link.options.hidden ?? [];
  if (hidden.length) {
    parts.push(
      `gizli: ${LINK_FIELDS.filter((f) => hidden.includes(f.field))
        .map((f) => f.label)
        .join(', ')}`,
    );
  }
  return parts.join(' · ');
}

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

export function LinksPanel({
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
  const [choice, setChoice] = useState<LinkChoice>(readLinkChoice);
  const [open, setOpen] = useState(false);
  const shown = (field: OfferPlanLinkField) => !choice.hidden.includes(field);
  const toggle = (field: OfferPlanLinkField, on: boolean) =>
    setChoice((c) => ({
      ...c,
      hidden: on ? c.hidden.filter((f) => f !== field) : [...c.hidden, field],
    }));
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: offerPlanLinksQueryOptions(offerId).queryKey });

  const issue = useMutation({
    mutationFn: () =>
      issueOfferPlanLink(offerId, {
        days: Number(choice.days),
        language,
        hidden: choice.hidden,
        dates: choice.dates,
        view: choice.view,
      }),
    onSuccess: async (link) => {
      writeLinkChoice(choice);
      setOpen(false);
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
        <Popover
          opened={open}
          onChange={setOpen}
          position="bottom-end"
          shadow="md"
          width={300}
          withinPortal
          trapFocus
        >
          <Popover.Target>
            <Button
              size="xs"
              leftSection={<FaIcon icon="fas fa-share-nodes" />}
              disabled={!planSaved || dirty}
              title={dirty || !planSaved ? 'Önce planı kaydedin' : undefined}
              onClick={() => setOpen((o) => !o)}
            >
              Bağlantı oluştur
            </Button>
          </Popover.Target>
          <Popover.Dropdown>
            <div className={css.linkForm}>
              <div>
                <span className={css.fieldLabel}>Görünüm</span>
                <SegmentedControl
                  size="xs"
                  fullWidth
                  value={choice.view}
                  onChange={(value) => setChoice((c) => ({ ...c, view: value as OfferPlanView }))}
                  data={[
                    { value: 'gantt', label: 'Tablo + Gantt' },
                    { value: 'table', label: 'Yalnız tablo' },
                  ]}
                />
              </div>
              <div>
                <span className={css.fieldLabel}>Müşterinin göreceği alanlar</span>
                <div className={css.linkFields}>
                  {LINK_FIELDS.map((f) => (
                    <Checkbox
                      key={f.field}
                      size="xs"
                      label={f.label}
                      checked={shown(f.field)}
                      onChange={(e) => toggle(f.field, e.currentTarget.checked)}
                    />
                  ))}
                </div>
              </div>
              <div>
                <span className={css.fieldLabel}>Tarihler</span>
                <SegmentedControl
                  size="xs"
                  fullWidth
                  value={choice.dates}
                  onChange={(value) =>
                    setChoice((c) => ({ ...c, dates: value as OfferPlanDateMode }))
                  }
                  data={[
                    { value: 'day', label: 'Gün (12.05.2027)' },
                    { value: 'week', label: "Hafta (H20 '27)" },
                  ]}
                />
                <p className={css.linkFormHint}>
                  {choice.dates === 'week'
                    ? 'Müşteri yalnız takvim haftasını görür; gün bilgisi bağlantıya hiç gönderilmez.'
                    : 'Müşteri başlangıç ve bitişi gün olarak görür.'}
                </p>
              </div>
              <Select
                size="xs"
                label="Geçerlilik"
                value={choice.days}
                onChange={(value) => value && setChoice((c) => ({ ...c, days: value }))}
                data={LINK_DAYS.map((d) => ({ value: d, label: `${d} gün` }))}
                allowDeselect={false}
                comboboxProps={{ withinPortal: false }}
              />
              <Button
                size="xs"
                fullWidth
                leftSection={<FaIcon icon="fas fa-link" />}
                loading={issue.isPending}
                onClick={() => issue.mutate()}
              >
                Oluştur ve kopyala
              </Button>
            </div>
          </Popover.Dropdown>
        </Popover>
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
                {linkSummary(link)} · {fmtDateTime(link.created_at)} ·{' '}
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
